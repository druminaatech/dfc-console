/**
 * DigiLockerKycProvider — PLACEHOLDER
 *
 * Future replacement for the deprecated Aadhaar OKYC provider.
 * Implement this class when migrating to DigiLocker.
 *
 * Migration guide:
 *   1. Set KYC_PROVIDER=sandbox_digilocker in .env
 *   2. Implement authenticate(), generateOtp(), verifyOtp(), normalizeKycResponse()
 *   3. No changes needed in kyc.service.js, kyc.routes.js, or the frontend
 *
 * DigiLocker API reference: https://docs.sandbox.co.in/#digilocker
 *
 * Required env vars (when implemented):
 *   SANDBOX_API_URL
 *   SANDBOX_API_KEY
 *   SANDBOX_API_SECRET
 *   SANDBOX_API_VERSION
 */

import { KycProvider } from '../kyc-provider.interface.js';

export class DigiLockerKycProvider extends KycProvider {
  constructor() {
    super();
    throw new Error(
      '[KYC] DigiLockerKycProvider is not yet implemented. ' +
      'Set KYC_PROVIDER=sandbox_aadhaar_okyc or KYC_PROVIDER=internal_mock.'
    );
  }

  async authenticate()                          { throw new Error('Not implemented'); }
  async generateOtp()                           { throw new Error('Not implemented'); }
  async verifyOtp()                             { throw new Error('Not implemented'); }
  normalizeKycResponse()                        { throw new Error('Not implemented'); }
  async healthCheck()                           { return false; }
}
