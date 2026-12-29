/**
 * SandboxAadhaarOkycProvider
 *
 * @deprecated UIDAI has deprecated the direct Aadhaar OTP API (OKYC).
 * This integration is intentionally isolated behind the KycProvider interface
 * so it can be replaced with DigiLockerKycProvider without touching any other code.
 * To migrate: set KYC_PROVIDER=sandbox_digilocker and implement DigiLockerKycProvider.
 *
 * Sandbox.co.in Aadhaar OKYC API adapter.
 * Docs: https://docs.sandbox.co.in/#aadhaar-okyc
 *
 * Auth: POST /authenticate { x-api-key, x-api-secret } -> access_token
 * Use:  authorization: <token>  (NO "Bearer" prefix per Sandbox.co.in spec)
 *
 * Env vars required:
 *   SANDBOX_API_URL     — https://test-api.sandbox.co.in (test) or https://api.sandbox.co.in (live)
 *   SANDBOX_API_KEY     — key_test_xxx  (must match environment)
 *   SANDBOX_API_SECRET  — secret_test_xxx
 *   SANDBOX_API_VERSION — 2.0
 */

import { KycProvider } from '../kyc-provider.interface.js';
import { logger } from '../../../utils/logger.js';

const BASE_URL    = process.env.SANDBOX_API_URL     || 'https://test-api.sandbox.co.in';
const API_KEY     = process.env.SANDBOX_API_KEY;
const API_SECRET  = process.env.SANDBOX_API_SECRET;
const API_VERSION = process.env.SANDBOX_API_VERSION || '2.0';
const TIMEOUT_MS  = 15_000;

// ── Token cache (in-process, prevents simultaneous refreshes) ─────────────────
let _token       = null;
let _tokenExpiry = 0;
let _refreshing  = null;
const BUFFER_MS  = 5 * 60 * 1000;

async function getToken() {
  if (_token && Date.now() < _tokenExpiry - BUFFER_MS) return _token;
  if (_refreshing) return _refreshing;

  _refreshing = (async () => {
    const ctrl  = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res  = await fetch(`${BASE_URL}/authenticate`, {
        method: 'POST',
        headers: {
          'x-api-key':     API_KEY,
          'x-api-secret':  API_SECRET,
          'x-api-version': API_VERSION,
          'Content-Type':  'application/json',
        },
        signal: ctrl.signal,
      });
      const data = await res.json();
      if (!data?.access_token) {
        logger.error({ status: res.status, msg: data?.message }, '[KYC] Sandbox auth failed');
        throw Object.assign(new Error('KYC provider authentication failed'), { code: 'SERVICE_UNAVAILABLE' });
      }
      _token       = data.access_token;
      const ttlMs  = data.expires_in ? data.expires_in * 1000 : 24 * 60 * 60 * 1000;
      _tokenExpiry = Date.now() + ttlMs;
      logger.info('[KYC] Sandbox access token refreshed');
      return _token;
    } catch (err) {
      if (err.name === 'AbortError') throw Object.assign(new Error('KYC auth timed out'), { code: 'SERVICE_UNAVAILABLE' });
      if (err.code) throw err;
      throw Object.assign(new Error('KYC auth unreachable'), { code: 'SERVICE_UNAVAILABLE' });
    } finally {
      clearTimeout(timer);
      _refreshing = null;
    }
  })();

  return _refreshing;
}

function makeShareCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

async function sandboxPost(path, body, retried = false) {
  const token = await getToken();
  const ctrl  = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res, data;
  try {
    res  = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'authorization': token,
        'x-api-key':     API_KEY,
        'x-api-version': API_VERSION,
        'Content-Type':  'application/json',
        'Accept':        'application/json',
      },
      body:   JSON.stringify(body),
      signal: ctrl.signal,
    });
    data = await res.json();
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('Aadhaar verification service timed out'), { code: 'SERVICE_UNAVAILABLE' });
    if (err.code) throw err;
    throw Object.assign(new Error('Aadhaar verification service unreachable'), { code: 'SERVICE_UNAVAILABLE' });
  } finally {
    clearTimeout(timer);
  }

  // Log only safe fields — never log Aadhaar, OTP, or full response body
  logger.info({ path, httpStatus: res.status, code: data?.code, message: data?.message, data: data?.data }, '[KYC] Sandbox API response');

  // Token expired mid-flight — retry once with fresh token
  if ((res.status === 401 || res.status === 403) && !retried) {
    _token = null; _tokenExpiry = 0;
    return sandboxPost(path, body, true);
  }

  return { httpStatus: res.status, data };
}

function mapError(code, httpStatus) {
  const map = {
    '429': 'MAX_ATTEMPTS_EXCEEDED',
    OTP_EXPIRED:       'OTP_EXPIRED',
    INVALID_OTP:       'INVALID_OTP',
    LOCKED:            'LOCKED',
    AADHAAR_NOT_FOUND: 'AADHAAR_NOT_FOUND',
  };
  if (map[String(code)]) return map[String(code)];
  if (httpStatus === 400) return 'VERIFICATION_FAILED';  // invalid request body
  if (httpStatus === 422) return 'VERIFICATION_FAILED';  // bad Aadhaar format
  if (httpStatus === 429) return 'MAX_ATTEMPTS_EXCEEDED';
  if (httpStatus === 503) return 'SERVICE_UNAVAILABLE';  // UIDAI source unavailable
  if (httpStatus >= 500)  return 'SERVICE_UNAVAILABLE';
  return 'VERIFICATION_FAILED';
}

export class SandboxAadhaarOkycProvider extends KycProvider {
  constructor() {
    super();
    if (!API_KEY)    throw new Error('[KYC] SANDBOX_API_KEY is required for sandbox_aadhaar_okyc');
    if (!API_SECRET) throw new Error('[KYC] SANDBOX_API_SECRET is required for sandbox_aadhaar_okyc');
    logger.info(`[KYC] SandboxAadhaarOkycProvider ready — ${BASE_URL}`);
  }

  async authenticate() { return getToken(); }

  async generateOtp({ aadhaar, reason }) {
    const shareCode = makeShareCode();
    const { httpStatus, data } = await sandboxPost('/kyc/aadhaar/okyc/otp', {
      '@entity':      'in.co.sandbox.kyc.aadhaar.okyc.otp.request',
      aadhaar_number: String(aadhaar).replace(/\D/g, ''),
      consent:        'Y',
      reason:         reason || 'Customer identity verification and KYC for loan application',
      share_code:     shareCode,
    });

    // Sandbox returns reference_id inside data.data
    // Some responses also include it at the top-level data — check both
    const refId = data?.data?.reference_id ?? data?.reference_id;
    const msg   = data?.data?.message || data?.message || '';

    // Sandbox returns HTTP 200 with a cooldown message when OTP was already sent recently
    const isCooldown = httpStatus === 200 && !refId && /try after/i.test(msg);
    if (isCooldown) {
      const seconds = msg.match(/(\d+)\s*second/i)?.[1] ?? '45';
      throw Object.assign(
        new Error(`OTP already sent. Please wait ${seconds} seconds before requesting a new one.`),
        { code: 'OTP_COOLDOWN' }
      );
    }

    if (httpStatus !== 200 || !refId) {
      const errCode = mapError(data?.code, httpStatus);
      throw Object.assign(new Error(data?.message || 'OTP generation failed'), { code: errCode });
    }

    return {
      providerReferenceId: String(refId),
      shareCode,
      message:             msg || 'OTP sent',
    };
  }

  async verifyOtp({ providerReferenceId, otp, shareCode }) {
    // The share code locks the Aadhaar file; never fall back to a guessable one. Asking for a new OTP makes a fresh code.
    if (!shareCode) throw Object.assign(new Error('Share code missing for this OTP'), { code: 'OTP_EXPIRED' });
    const { httpStatus, data } = await sandboxPost('/kyc/aadhaar/okyc/otp/verify', {
      '@entity':    'in.co.sandbox.kyc.aadhaar.okyc.request',
      reference_id: String(providerReferenceId),
      otp:          String(otp),
      share_code:   shareCode,
    });

    logger.warn({ httpStatus, code: data?.code, message: data?.message, status: data?.data?.status }, '[KYC] verifyOtp raw response');

    // Accept 200 with status VALID, or treat any 2xx with kycData as success
    const kycPayload = data?.data;
    const isValid = httpStatus === 200 && (kycPayload?.status === 'VALID' || kycPayload?.name || kycPayload?.aadhaar_number);

    if (!isValid) {
      const errCode = mapError(data?.code, httpStatus);
      const msg = data?.message || data?.data?.message || 'OTP verification failed';
      logger.error({ httpStatus, code: data?.code, errCode, msg }, '[KYC] verifyOtp failed');
      throw Object.assign(new Error(msg), { code: errCode });
    }

    return this.normalizeKycResponse(kycPayload);
  }

  normalizeKycResponse(raw) {
    return {
      name:                  raw.name           || null,
      dob:                   parseDob(raw.date_of_birth),
      yearOfBirth:           raw.year_of_birth  || extractYear(raw.date_of_birth, null),
      gender:                raw.gender         || null,
      careOf:                raw.care_of        || null,
      address:               mapAddress(raw.address),
      photo:                 raw.photo          || null,
      mobileHash:            raw.mobile_hash    || null,
      emailHash:             raw.email_hash     || null,
      providerTransactionId: raw.reference_id   ? String(raw.reference_id) : null,
      responseCode:          'Y',
    };
  }

  async healthCheck() {
    try { await getToken(); return true; } catch { return false; }
  }
}

function parseDob(raw) {
  if (!raw) return null;
  const parts = String(raw).split('-');
  // DD-MM-YYYY → convert to YYYY-MM-DD
  if (parts.length === 3 && parts[2].length === 4) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  // Already YYYY-MM-DD
  return raw;
}

function extractYear(dob) {
  if (!dob) return null;
  const parts = String(dob).split('-');
  if (parts.length === 3 && parts[2].length === 4) return parts[2]; // DD-MM-YYYY
  if (parts.length === 3 && parts[0].length === 4) return parts[0]; // YYYY-MM-DD
  return null;
}

function mapAddress(addr) {
  if (!addr) return null;
  return {
    house:       addr.house        || null,
    street:      addr.street       || null,
    landmark:    addr.landmark     || null,
    village:     addr.vtc          || null,
    locality:    addr.loc          || null,
    subdistrict: addr.subdistrict  || addr.subdist || null,
    postOffice:  addr.post_office  || addr.po      || null,
    district:    addr.district     || addr.dist    || null,
    state:       addr.state        || null,
    pincode:     addr.pincode      || addr.pin     || null,
    country:     addr.country      || 'India',
  };
}
