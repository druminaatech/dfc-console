import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { surepassRequest, SurepassError } from '../../services/surepass.client.js';

// Production stays off until it is approved separately: any other SUREPASS_API_URL means no call at all
export const SANDBOX_URL = 'https://sandbox.surepass.app';
const PATH = '/api/v1/credit-report-cibil/fetch-report-pdf';
const API_TIMEOUT_MS = 60000;
const PDF_TIMEOUT_MS = 30000;
const PDF_MAX_BYTES = 10 * 1024 * 1024;

export const cibilReady = () => config.surepass.apiUrl === SANDBOX_URL && !!config.surepass.token;

/** credit_score is a string; only a whole number from 300 to 900 counts as a score */
export function parseScore(raw) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 300 && n <= 900 ? n : null;
}

/**
 * One report request, never retried (a repeat may be charged and counted as a new bureau enquiry).
 * outcome: SUCCESS | NOT_FOUND | NO_BALANCE | UNAUTHORIZED | REJECTED | UNAVAILABLE | TIMEOUT
 * Logs only the step, HTTP status and outcome: never PAN, mobile, score or the PDF link.
 */
export async function fetchCibilReportPdf({ name, pan, mobile, gender, userEmail }) {
  const payload = { name, pan, mobile, gender, consent: 'Y', ...(userEmail && { user_email: userEmail }) };
  let res;
  let body;
  try {
    ({ res, body } = await surepassRequest(PATH, { body: payload, timeoutMs: API_TIMEOUT_MS }));
  } catch (err) {
    if (!(err instanceof SurepassError)) throw err;
    const outcome = err.kind === 'TIMEOUT' ? 'TIMEOUT' : 'UNAVAILABLE';
    logger.warn({ step: 'cibil-pdf', outcome, netCode: err.netCode }, '[CIBIL] Surepass request failed');
    return { outcome };
  }

  // The body repeats the status code; check both before reading data (a 422 example in the spec still carries a score)
  const code = Number(body?.status_code ?? res.status);
  const d = body?.data;
  let result;
  if (body?.message_code === 'balance_exhausted') result = { outcome: 'NO_BALANCE' };
  else if (res.status === 401 || res.status === 403 || code === 401 || code === 403) result = { outcome: 'UNAUTHORIZED' };
  else if (res.status === 422 || code === 422) result = { outcome: 'NOT_FOUND' };
  else if (res.status >= 500 || !body) result = { outcome: 'UNAVAILABLE' };
  else if (!res.ok || code !== 200 || body.success !== true || !d || typeof d !== 'object') result = { outcome: 'REJECTED' };
  else {
    result = {
      outcome: 'SUCCESS',
      score: parseScore(d.credit_score),
      clientId: typeof d.client_id === 'string' && d.client_id.length <= 100 ? d.client_id : null,
      link: typeof d.credit_report_link === 'string' ? d.credit_report_link : null,
      base64: typeof d.credit_report_base64 === 'string' ? d.credit_report_base64 : null,
    };
  }
  // Surepass's own reason on failure (e.g. "Unauthorized", "IP not whitelisted"): generic text, never the request data
  const reason = result.outcome === 'SUCCESS' ? {} : {
    messageCode: typeof body?.message_code === 'string' ? body.message_code.slice(0, 60) : undefined,
    surepassMessage: typeof body?.message === 'string' ? body.message.slice(0, 200) : undefined,
  };
  logger.info({ step: 'cibil-pdf', httpStatus: res.status, outcome: result.outcome, ...reason }, '[CIBIL] Surepass answered');
  return result;
}

const isPdf = (buf) => buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';

/** The signed link expires in about 10 minutes, so this runs straight after the report call. Returns null on any failure. */
export async function downloadReportPdf({ link, base64 }) {
  try {
    if (base64) {
      const buf = Buffer.from(base64, 'base64');
      if (isPdf(buf)) return buf;
    }
    if (!link || new URL(link).protocol !== 'https:') return null;
    const res = await fetch(link, { signal: AbortSignal.timeout(PDF_TIMEOUT_MS), redirect: 'error' });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length <= PDF_MAX_BYTES && isPdf(buf) ? buf : null;
  } catch {
    return null;
  }
}
