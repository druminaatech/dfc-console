/**
 * KYC Provider Factory
 *
 * KYC_PROVIDER values:
 *   sandbox_aadhaar_okyc  — Sandbox.co.in Aadhaar OKYC (requires SANDBOX_API_KEY + SANDBOX_API_SECRET)
 *   sandbox_digilocker    — Sandbox.co.in DigiLocker (placeholder — not yet implemented)
 *   internal_mock         — Fictional mock for dev/test only (blocked in production)
 */

import { logger } from '../../utils/logger.js';

let _instance = null;

export async function initKycProvider() {
  if (_instance) return _instance;

  const PROVIDER = (process.env.KYC_PROVIDER || 'internal_mock').toLowerCase().trim();
  const IS_PROD  = process.env.NODE_ENV === 'production';

  if (PROVIDER === 'internal_mock') {
    if (IS_PROD) {
      logger.error('[KYC] KYC_PROVIDER=internal_mock is not allowed in production.');
      throw new Error('KYC provider misconfigured: internal_mock cannot be used in production.');
    }
    const { InternalMockProvider } = await import('./providers/internal-mock.provider.js');
    _instance = new InternalMockProvider();
    logger.warn('[KYC] Using internal_mock provider — NOT real Aadhaar verification.');
    return _instance;
  }

  if (PROVIDER === 'sandbox_aadhaar_okyc') {
    if (!process.env.SANDBOX_API_KEY)    throw new Error('[KYC] SANDBOX_API_KEY is required for sandbox_aadhaar_okyc');
    if (!process.env.SANDBOX_API_SECRET) throw new Error('[KYC] SANDBOX_API_SECRET is required for sandbox_aadhaar_okyc');
    const { SandboxAadhaarOkycProvider } = await import('./providers/sandbox-aadhaar-okyc.provider.js');
    _instance = new SandboxAadhaarOkycProvider();
    // Warm up token at startup
    await _instance.authenticate();
    logger.info('[KYC] sandbox_aadhaar_okyc provider initialised.');
    return _instance;
  }

  if (PROVIDER === 'sandbox_digilocker') {
    const { DigiLockerKycProvider } = await import('./providers/digilocker.provider.js');
    _instance = new DigiLockerKycProvider();
    return _instance;
  }

  throw new Error(
    `[KYC] Unknown KYC_PROVIDER '${PROVIDER}'. ` +
    'Supported: sandbox_aadhaar_okyc, sandbox_digilocker, internal_mock'
  );
}

export function getKycProvider() {
  if (!_instance) throw new Error('[KYC] initKycProvider() must be called at startup.');
  return _instance;
}

export function isInternalMock() {
  return (process.env.KYC_PROVIDER || 'internal_mock').toLowerCase().trim() === 'internal_mock';
}

export function getProviderName() {
  return (process.env.KYC_PROVIDER || 'internal_mock').toLowerCase().trim();
}

/** Reset for testing only */
export function _resetProviderForTest() {
  _instance = null;
}
