import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { cibilReady, fetchCibilScore } from './surepass-cibil.js';

// ── Provider adapters ─────────────────────────────────────────────────────────

const REQUEST_TIMEOUT_MS = 15000;

async function sandboxDotInFetchScore(pan, name, phone) {
  const apiKey    = config.creditScore.apiKey    || config.sandbox.apiKey;
  const apiSecret = config.creditScore.apiSecret || config.sandbox.apiSecret;
  const baseUrl   = config.creditScore.apiUrl    || config.sandbox.apiUrl || 'https://api.sandbox.co.in';
  const apiVersion = config.sandbox.apiVersion   || '2.0';

  if (!apiKey)    throw Object.assign(new Error('CREDIT_SCORE_API_KEY / SANDBOX_API_KEY not configured'), { code: 'CONFIG_ERROR' });
  if (!apiSecret) throw Object.assign(new Error('SANDBOX_API_SECRET not configured'), { code: 'CONFIG_ERROR' });

  // Step 1: Authenticate
  const authController = new AbortController();
  const authTimer = setTimeout(() => authController.abort(), REQUEST_TIMEOUT_MS);
  let token;
  try {
    const authRes = await fetch(`${baseUrl}/authenticate`, {
      method: 'POST',
      headers: {
        'x-api-key':     apiKey,
        'x-api-secret':  apiSecret,
        'x-api-version': apiVersion,
        'Content-Type':  'application/json',
      },
      signal: authController.signal,
    });
    const authData = await authRes.json();
    logger.info({ httpStatus: authRes.status }, '[CREDIT-SCORE] Sandbox auth response');
    if (!authData?.access_token) {
      throw Object.assign(
        new Error(authData?.message || 'Authentication failed with Sandbox.co.in'),
        { code: 'AUTH_FAILED' }
      );
    }
    token = authData.access_token;
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('Credit score service timed out'), { code: 'SERVICE_UNAVAILABLE' });
    if (err.code) throw err;
    throw Object.assign(new Error('Credit score service unreachable'), { code: 'SERVICE_UNAVAILABLE' });
  } finally {
    clearTimeout(authTimer);
  }

  // Step 2: Fetch CIBIL score — token used raw (no Bearer prefix per Sandbox.co.in spec)
  const scoreController = new AbortController();
  const scoreTimer = setTimeout(() => scoreController.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/cibil/fetch-score`, {
      method: 'POST',
      headers: {
        'authorization': token,
        'x-api-key':     apiKey,
        'x-api-version': apiVersion,
        'Content-Type':  'application/json',
      },
      body: JSON.stringify({
        '@entity': 'in.co.sandbox.cibil.fetch_score.request',
        pan,
        name,
        phone,
      }),
      signal: scoreController.signal,
    });
    const data = await res.json();

    logger.info({ httpStatus: res.status, code: data?.code, message: data?.message }, '[CREDIT-SCORE] Sandbox.co.in score response');

    if (res.status !== 200 || !data?.data) {
      throw Object.assign(
        new Error(data?.message || 'Credit score fetch failed'),
        { code: res.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'FETCH_FAILED' }
      );
    }

    const d = data.data;
    return {
      score: d.score ?? d.credit_score ?? null,
      bureau: 'CIBIL',
      reportId: d.report_id || d.reference_id || `SANDBOX-${Date.now()}`,
      reportDate: new Date().toISOString(),
      summary: {
        accounts: d.total_accounts ?? null,
        activeAccounts: d.active_accounts ?? null,
        overdueAccounts: d.overdue_accounts ?? null,
      },
    };
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('Credit score service timed out'), { code: 'SERVICE_UNAVAILABLE' });
    if (err.code) throw err;
    throw Object.assign(new Error('Credit score service unreachable'), { code: 'SERVICE_UNAVAILABLE' });
  } finally {
    clearTimeout(scoreTimer);
  }
}

async function decentroFetchScore(mobile, name) {
  const clientId = config.creditScore.decentroClientId;
  const clientSecret = config.creditScore.decentroClientSecret;
  const baseUrl = config.creditScore.decentroApiUrl || 'https://in.staging.decentro.tech';

  if (!clientId || !clientSecret) {
    throw Object.assign(new Error('DECENTRO_CLIENT_ID or DECENTRO_CLIENT_SECRET not configured'), { code: 'CONFIG_ERROR' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}/v2/bytes/credit-score`, {
      method: 'POST',
      headers: {
        'client_id': clientId,
        'client_secret': clientSecret,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mobile, name }),
      signal: controller.signal,
    });

    const data = await res.json();
    logger.info({ httpStatus: res.status, responseCode: data?.responseCode, status: data?.status, message: data?.message }, '[CREDIT-SCORE] Decentro response');

    if (data?.responseCode === 'E00058') {
      throw Object.assign(new Error('Credit score not found for this customer'), { code: 'NOT_FOUND' });
    }

    if (data?.responseCode === 'E00002' || (data?.message || '').toLowerCase().includes('subscription')) {
      throw Object.assign(new Error('Credit score service not available. Please contact your administrator to activate the subscription.'), { code: 'NOT_SUBSCRIBED' });
    }

    if (res.status === 400 || data?.status === 'FAILURE') {
      throw Object.assign(new Error(data?.message || 'Credit score fetch failed'), { code: 'FETCH_FAILED' });
    }

    if (data?.status !== 'SUCCESS' || !data?.data?.scoreDetails?.length) {
      throw Object.assign(new Error(data?.message || 'No score data returned'), { code: 'FETCH_FAILED' });
    }

    const scoreDetail = data.data.scoreDetails[0];
    return {
      score: parseInt(scoreDetail.value, 10),
      bureau: 'Equifax',
      reportId: data.decentroTxnId || `DECENTRO-${Date.now()}`,
      reportDate: new Date().toISOString(),
      summary: {
        scoringModel: scoreDetail.name,
        scoringElements: scoreDetail.scoringElements ?? [],
      },
    };
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('Credit score service timed out'), { code: 'SERVICE_UNAVAILABLE' });
    if (err.code) throw err;
    throw Object.assign(new Error('Credit score service unreachable'), { code: 'SERVICE_UNAVAILABLE' });
  } finally {
    clearTimeout(timer);
  }
}

const providers = {
  mock: {
    async fetchScore(pan) {
      const seed = pan.split('').reduce((s, c) => s + c.charCodeAt(0), 0);
      const score = 550 + (seed % 300);
      return {
        score,
        bureau: 'MOCK_BUREAU',
        reportId: `MOCK-${Date.now()}`,
        reportDate: new Date().toISOString(),
        summary: { accounts: 3, activeAccounts: 1, overdueAccounts: 0 },
      };
    },
  },
  sandboxdotin: {
    async fetchScore(pan, name, phone) {
      return sandboxDotInFetchScore(pan, name, phone);
    },
  },
  decentro: {
    async fetchScore(pan, name, phone) {
      // Decentro uses mobile + name (no PAN required)
      return decentroFetchScore(phone, name);
    },
  },
};

function getProvider() {
  const name = config.creditScore.provider || 'mock';
  const provider = providers[name];
  if (!provider) {
    logger.warn({ provider: name }, 'Unknown credit score provider, falling back to mock');
    return providers.mock;
  }
  return provider;
}

// ── Surepass CIBIL check ──────────────────────────────────────────────────────

// The civil-score page shows this exact wording. Change both together and raise the version: an old screen is then refused.
export const CIBIL_CONSENT_VERSION = 'cibil-1.0';
const RECENT_DAYS = 30;           // the doc: repeated checks within 30-45 days can lower the score
const RUNNING_MS = 2 * 60 * 1000; // a PENDING check younger than this is still waiting for Surepass
const DAY_MS = 86_400_000;

const FAILURES = {
  NOT_SET_UP:   [503, 'Credit check is not set up. Contact your administrator.'],
  UNAUTHORIZED: [503, 'Credit check is not set up correctly. Contact your administrator.'],
  REJECTED:     [422, 'Surepass did not accept these details. Check them with the customer and try again.'],
  UNAVAILABLE:  [502, 'Surepass is unavailable. Please try again later.'],
  TIMEOUT:      [504, 'Surepass did not answer in time. The result is unknown: do not check again until it has been confirmed with Surepass.'],
};
const STATUS_OF = { SUCCESS: 'SUCCESS', NO_SCORE: 'NO_SCORE', TIMEOUT: 'UNKNOWN' };
const sameName = (a, b) => a.trim().replace(/\s+/g, ' ').toUpperCase() === b.trim().replace(/\s+/g, ' ').toUpperCase();
const maskPan = (pan) => (pan ? `XXXXX${pan.slice(5, 9)}X` : null);

// ── Service ───────────────────────────────────────────────────────────────────

class CreditScoreService {
  /**
   * One CIBIL check through Surepass with exactly what staff typed. Nothing is read from the customer record.
   * The PENDING row is written before the call, so an inquiry is on record even if saving the answer fails.
   */
  async checkCibil(customerId, requestedBy, { name, pan, mobile, gender, loanId, recheckReason }) {
    if (!cibilReady()) throw new AppError(FAILURES.NOT_SET_UP[1], 503);
    if (loanId) {
      const loan = await prisma.loan.findFirst({ where: { id: loanId, customerId, deletedAt: null }, select: { id: true } });
      if (!loan) throw new AppError('Validation failed', 400, [{ field: 'loanId', message: 'This loan does not belong to this customer' }]);
    }

    const now = new Date();
    const row = await prisma.$transaction(async (tx) => {
      // Locks the customer row: a second click waits here, then sees the first check
      const found = await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} AND "deletedAt" IS NULL FOR UPDATE`;
      if (!found.length) throw new AppError('Customer not found', 404);
      const recent = await tx.creditScoreRequest.findFirst({
        where: { customerId, status: { in: ['SUCCESS', 'UNKNOWN', 'PENDING'] }, createdAt: { gte: new Date(now.getTime() - RECENT_DAYS * DAY_MS) } },
        orderBy: { createdAt: 'desc' },
        select: { status: true, score: true, createdAt: true },
      });
      if (recent?.status === 'PENDING' && now - recent.createdAt < RUNNING_MS) {
        throw new AppError('A CIBIL check for this customer is already running. Wait for its result.', 409, { code: 'CHECK_RUNNING' });
      }
      // Returned, not thrown: the error handler logs thrown errors, and a score must never reach the logs
      if (recent && !recheckReason) return { recent: { status: recent.status, score: recent.score, checkedAt: recent.createdAt } };
      return tx.creditScoreRequest.create({
        data: {
          customerId, requestedBy, loanId: loanId ?? null, provider: 'surepass', bureau: 'CIBIL', status: 'PENDING',
          consentGiven: true, consentAt: now, consentVersion: CIBIL_CONSENT_VERSION, recheckReason: recent ? recheckReason : null,
        },
        select: { id: true },
      });
    });
    if (row.recent) return { recentCheck: row.recent, days: RECENT_DAYS };

    let result;
    try {
      result = await fetchCibilScore({ name, pan, mobile, gender });
    } catch (err) {
      await prisma.creditScoreRequest.update({ where: { id: row.id }, data: { status: 'UNKNOWN', errorMessage: 'INTERNAL' } });
      throw err;
    }

    const status = STATUS_OF[result.outcome] ?? 'FAILED';
    const nameMismatch = result.returnedName ? !sameName(result.returnedName, name) : null;
    const checkedAt = new Date();
    await prisma.$transaction([
      prisma.creditScoreRequest.update({
        where: { id: row.id },
        data: {
          status, score: result.score ?? null, clientId: result.clientId ?? null, nameMismatch, reportDate: checkedAt,
          errorMessage: FAILURES[result.outcome] ? result.outcome : null,
        },
      }),
      ...(status === 'SUCCESS' ? [prisma.customer.update({ where: { id: customerId }, data: { civilScore: result.score, civilScoreDate: checkedAt } })] : []),
    ]);

    if (FAILURES[result.outcome]) {
      const [code, message] = FAILURES[result.outcome];
      throw new AppError(message, code, { code: result.outcome });
    }
    return { id: row.id, status, score: result.score, checkedAt, nameMismatch, returnedName: nameMismatch ? result.returnedName : null };
  }

  async listAll({ search, page = 1, limit = 20, branchId = null } = {}) {
    const skip = (page - 1) * limit;
    const where = {
      deletedAt: null,
      ...(branchId && { branchId }),
      ...(search ? {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { pan: { contains: search, mode: 'insensitive' } },
          { appNo: { contains: search, mode: 'insensitive' } },
        ],
      } : {}),
    };

    const [total, customers] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true, appNo: true, name: true, phone: true, pan: true,
          civilScore: true, civilScoreDate: true,
          creditScoreRequests: {
            where: { status: 'SUCCESS' },
            orderBy: { createdAt: 'desc' },
            take: 3,
            select: { score: true, bureau: true, createdAt: true },
          },
        },
      }),
    ]);

    const scores = customers.map((c) => ({
      customerId: c.id,
      appNo: c.appNo,
      name: c.name,
      phone: c.phone,
      pan: maskPan(c.pan),
      score: c.civilScore ?? null,
      scoreDate: c.civilScoreDate ?? null,
      history: c.creditScoreRequests,
    }));

    return { scores, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async lookupScore({ pan, name, phone }) {
    const provider = getProvider();
    try {
      const data = await provider.fetchScore(pan?.toUpperCase() ?? '', name, phone);
      return {
        score: data.score,
        bureau: data.bureau,
        reportId: data.reportId,
        reportDate: data.reportDate,
        summary: data.summary,
      };
    } catch (err) {
      throw new AppError(err.message || 'Credit score fetch failed', 502);
    }
  }

  async saveManualScore(customerId, requestedBy, body) {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true },
    });
    if (!customer) throw new AppError('Customer not found', 404);

    const record = await prisma.creditScoreRequest.create({
      data: {
        customerId,
        requestedBy,
        provider: 'manual',
        consentGiven: true,
        consentAt: new Date(),
        status: 'SUCCESS',
        score: body.score,
        bureau: body.bureau,
        reportId: body.reportId ?? null,
        reportDate: body.reportDate ? new Date(body.reportDate) : new Date(),
        reportSummary: {
          accounts: body.accounts ?? null,
          activeAccounts: body.activeAccounts ?? null,
          overdueAccounts: body.overdueAccounts ?? null,
        },
        errorMessage: null,
      },
    });

    await prisma.customer.update({
      where: { id: customerId },
      data: { civilScore: body.score, civilScoreDate: new Date() },
    });

    return {
      id: record.id,
      score: record.score,
      bureau: record.bureau,
      status: record.status,
      reportDate: record.reportDate,
      summary: record.reportSummary,
      provider: 'manual',
    };
  }

  async requestScore(customerId, requestedBy, consentGiven) {
    if (!consentGiven) throw new AppError('Customer consent is required for credit score check', 400);

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, pan: true, phone: true },
    });
    if (!customer) throw new AppError('Customer not found', 404);
    if (!customer.pan) throw new AppError('Customer PAN is required for credit score check', 400);

    const provider = getProvider();
    let scoreData = null;
    let errorMessage = null;
    let status = 'SUCCESS';

    try {
      scoreData = await provider.fetchScore(customer.pan, customer.name, customer.phone);
    } catch (err) {
      errorMessage = err.message;
      status = 'FAILED';
      logger.error({ err, customerId }, 'Credit score fetch failed');
    }

    const record = await prisma.creditScoreRequest.create({
      data: {
        customerId,
        requestedBy,
        provider: config.creditScore.provider || 'mock',
        consentGiven: true,
        consentAt: new Date(),
        status,
        score: scoreData?.score ?? null,
        bureau: scoreData?.bureau ?? null,
        reportId: scoreData?.reportId ?? null,
        reportDate: scoreData?.reportDate ? new Date(scoreData.reportDate) : null,
        reportSummary: scoreData?.summary ?? null,
        errorMessage,
      },
    });

    if (scoreData?.score) {
      await prisma.customer.update({
        where: { id: customerId },
        data: { civilScore: scoreData.score, civilScoreDate: new Date() },
      });
    }

    return {
      id: record.id,
      score: record.score,
      bureau: record.bureau,
      status: record.status,
      reportDate: record.reportDate,
      summary: record.reportSummary,
    };
  }

  async getHistory(customerId) {
    return prisma.creditScoreRequest.findMany({
      where: { customerId },
      select: {
        id: true, score: true, bureau: true, status: true, reportDate: true,
        reportSummary: true, provider: true, createdAt: true,
        consentVersion: true, nameMismatch: true, recheckReason: true,
        requester: { select: { id: true, name: true } },
        loan: { select: { id: true, loanNo: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getLatest(customerId) {
    return prisma.creditScoreRequest.findFirst({
      where: { customerId, status: 'SUCCESS' },
      select: { id: true, score: true, bureau: true, reportDate: true, reportSummary: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export default new CreditScoreService();
