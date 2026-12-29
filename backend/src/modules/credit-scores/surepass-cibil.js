import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { surepassRequest, SurepassError } from '../../services/surepass.client.js';

// Production stays off until it is approved separately: any other SUREPASS_API_URL means no call at all
export const CIBIL_SANDBOX_URL = 'https://sandbox.surepass.app';
const PATH = '/api/v1/credit-report-cibil/score';
const TIMEOUT_MS = 15000;

export const cibilReady = () => config.surepass.apiUrl === CIBIL_SANDBOX_URL && !!config.surepass.token;

/** credit_score is a string; only a whole number from 300 to 900 counts as a score */
export function parseScore(raw) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 300 && n <= 900 ? n : null;
}

/**
 * One CIBIL score request with exactly the values staff typed. Never retried.
 * outcome: SUCCESS | NO_SCORE | UNAUTHORIZED | REJECTED | UNAVAILABLE | TIMEOUT | NOT_SET_UP
 */
export async function fetchCibilScore({ name, pan, mobile, gender }) {
  if (!cibilReady()) return { outcome: 'NOT_SET_UP' };

  let res;
  let body;
  try {
    ({ res, body } = await surepassRequest(PATH, { body: { name, pan, mobile, gender, consent: 'Y' }, timeoutMs: TIMEOUT_MS }));
  } catch (err) {
    if (!(err instanceof SurepassError)) throw err;
    const outcome = err.kind === 'UNREACHABLE' ? 'UNAVAILABLE' : err.kind;
    logger.warn({ step: 'cibil-score', outcome }, '[CIBIL] Surepass request failed');
    return { outcome };
  }

  // The body repeats the status code; an error in either place is an error
  const code = res.ok ? Number(body?.status_code ?? res.status) : res.status;
  let result;
  if (code === 401) result = { outcome: 'UNAUTHORIZED' };
  else if (code >= 500 || !body) result = { outcome: 'UNAVAILABLE' };
  else if (code >= 400 || code < 200 || body.success !== true || !body.data || typeof body.data !== 'object') result = { outcome: 'REJECTED' };
  else {
    const d = body.data;
    const score = parseScore(d.credit_score);
    result = {
      outcome: score === null ? 'NO_SCORE' : 'SUCCESS',
      score,
      clientId: typeof d.client_id === 'string' && d.client_id.length <= 100 ? d.client_id : null,
      returnedName: typeof d.name === 'string' ? d.name : null,
    };
  }
  logger.info({ step: 'cibil-score', httpStatus: res.status, outcome: result.outcome }, '[CIBIL] Surepass answered');
  return result;
}
