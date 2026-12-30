import config from '../config/env.js';

/** kind: NOT_SET_UP (no URL or token), TIMEOUT, or UNREACHABLE (no answer at all) */
export class SurepassError extends Error {
  constructor(kind, netCode) {
    super(`Surepass ${kind}`);
    this.kind = kind;
    this.netCode = netCode; // e.g. ECONNRESET, UND_ERR_CONNECT_TIMEOUT: safe to log, holds no request data
  }
}

/**
 * One request to Surepass, never retried. Returns the HTTP response and its JSON body (null when the body is not JSON).
 * Logs nothing: callers log only their step and the status.
 */
export async function surepassRequest(path, { body, timeoutMs }) {
  if (!config.surepass.apiUrl || !config.surepass.token) throw new SurepassError('NOT_SET_UP');
  let res;
  try {
    res = await fetch(`${config.surepass.apiUrl}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${config.surepass.token}`, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new SurepassError(err.name === 'TimeoutError' ? 'TIMEOUT' : 'UNREACHABLE', err.cause?.code);
  }
  let json = null;
  try {
    json = await res.json();
  } catch (err) {
    if (err.name === 'TimeoutError') throw new SurepassError('TIMEOUT');
  }
  return { res, body: json };
}
