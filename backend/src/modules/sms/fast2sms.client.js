import config from '../../config/env.js';

/**
 * Thin Fast2SMS client. Endpoints/fields verified against https://docs.fast2sms.com/reference/:
 *   POST {base}/bulkV2       (route "dlt": sender_id, message=<Message ID>, variables_values "a|b", numbers)
 *   POST {base}/otp/send     (mobile, otp_id, optional otp_expiry/otp_length/udf1-3)
 *   POST {base}/otp/verify   (mobile, otp)
 *   POST {base}/otp/resend   (mobile)
 * Auth is the raw API key in the `authorization` header. Success is `return: true`.
 */
export class SmsProviderError extends Error {
  constructor(code, message, { retryable = false, providerStatus } = {}) {
    super(message);
    this.name = 'SmsProviderError';
    this.code = code;
    this.retryable = retryable;
    this.providerStatus = providerStatus;
  }
}

// Fast2SMS body.status_code values from https://docs.fast2sms.com/reference/error-code-list.md
const CODE_MAP = {
  411: 'INVALID_NUMBER',
  412: 'AUTH_ERROR', 413: 'AUTH_ERROR',
  414: 'ACCOUNT_ERROR', 415: 'ACCOUNT_ERROR', 996: 'ACCOUNT_ERROR', 999: 'ACCOUNT_ERROR',
  416: 'INSUFFICIENT_BALANCE',
  406: 'TEMPLATE_ERROR', 407: 'TEMPLATE_ERROR', 424: 'TEMPLATE_ERROR', 425: 'TEMPLATE_ERROR', 426: 'TEMPLATE_ERROR', 500: 'TEMPLATE_ERROR',
  995: 'SPAM_BLOCKED',
};

const text = (m) => (Array.isArray(m) ? m.join('; ') : String(m ?? 'Provider rejected the request'));

function classify(httpStatus, body) {
  const providerStatus = body?.status_code ?? httpStatus;
  const message = text(body?.message);
  if (httpStatus === 429) return new SmsProviderError('RATE_LIMIT', message, { retryable: true, providerStatus });
  if (httpStatus >= 500) return new SmsProviderError('PROVIDER_ERROR', message, { retryable: true, providerStatus });
  if (httpStatus === 401 && !CODE_MAP[providerStatus]) return new SmsProviderError('AUTH_ERROR', message, { providerStatus });
  return new SmsProviderError(CODE_MAP[providerStatus] || 'PROVIDER_REJECTED', message, { providerStatus });
}

async function post(path, payload) {
  const { apiKey, baseUrl, timeoutMs } = config.fast2sms;
  if (!apiKey) throw new SmsProviderError('AUTH_ERROR', 'FAST2SMS_API_KEY is not configured');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { authorization: apiKey, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new SmsProviderError('TIMEOUT', 'Fast2SMS request timed out', { retryable: true });
    throw new SmsProviderError('NETWORK_ERROR', 'Could not reach Fast2SMS', { retryable: true });
  } finally {
    clearTimeout(timer);
  }

  const body = await res.json().catch(() => null);
  if (res.ok && (body?.return === true || body?.return === 'true')) return body;
  throw classify(res.status, body);
}

export const sendDlt = ({ number, messageId, variablesValues }) =>
  post('/bulkV2', {
    route: 'dlt',
    sender_id: config.fast2sms.senderId,
    message: Number(messageId),
    variables_values: variablesValues,
    numbers: number,
  });

export const sendOtp = (mobile, expiryMinutes) =>
  post('/otp/send', { mobile, otp_id: config.fast2sms.otpId, ...(expiryMinutes && { otp_expiry: expiryMinutes }) });

export const verifyOtp = (mobile, otp) => post('/otp/verify', { mobile, otp });

export const resendOtp = (mobile) => post('/otp/resend', { mobile });

// Wallet balance: POST {base}/wallet -> { return: true, wallet: "123.45", sms_count: "..." }
export const getWallet = () => post('/wallet', {});
