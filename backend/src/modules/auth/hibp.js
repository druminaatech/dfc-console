import { createHash } from 'crypto';
import { logger } from '../../utils/logger.js';

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';

/**
 * k-anonymity check: only the first 5 hex chars of the SHA-1 leave the server.
 * Fails open: if HIBP can't be reached the password is allowed and a warning is logged.
 */
export const isPwnedPassword = async (password, { fetchImpl = fetch, timeoutMs = 3000 } = {}) => {
  const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(RANGE_URL + prefix, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'loan-crm-password-check' },
      signal: globalThis.AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HIBP status ${res.status}`);
    const body = await res.text();
    return body.split('\n').some((line) => {
      const [s, count] = line.trim().split(':');
      return s === suffix && Number(count) > 0;
    });
  } catch (err) {
    logger.warn({ reason: err.message }, 'Breached-password check unavailable, password allowed');
    return false;
  }
};
