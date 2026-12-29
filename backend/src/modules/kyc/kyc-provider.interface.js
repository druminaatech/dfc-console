/**
 * KycProvider — provider-agnostic interface.
 *
 * All providers MUST implement every method.
 * Swap providers by changing KYC_PROVIDER env var — no controller changes needed.
 *
 * Supported values:
 *   KYC_PROVIDER=sandbox_aadhaar_okyc   — Sandbox.co.in Aadhaar OKYC (deprecated but functional)
 *   KYC_PROVIDER=sandbox_digilocker     — Sandbox.co.in DigiLocker (placeholder)
 *   KYC_PROVIDER=internal_mock          — Fictional mock for dev/test only
 */

export class KycProvider {
  /** Authenticate with the provider and cache the token. */
  async authenticate() {
    throw new Error('authenticate() not implemented');
  }

  /**
   * Request an OTP for the given Aadhaar number.
   * @param {{ aadhaar: string, consentText: string, reason: string }} params
   * @returns {Promise<{ providerReferenceId: string|number, message: string }>}
   */
  // eslint-disable-next-line no-unused-vars
  async generateOtp({ aadhaar, consentText, reason }) {
    throw new Error('generateOtp() not implemented');
  }

  /**
   * Verify OTP and return normalised KYC data.
   * @param {{ providerReferenceId: string|number, otp: string }} params
   * @returns {Promise<NormalisedKycData>}
   */
  // eslint-disable-next-line no-unused-vars
  async verifyOtp({ providerReferenceId, otp }) {
    throw new Error('verifyOtp() not implemented');
  }

  /**
   * Normalise raw provider response into a standard shape.
   * @param {object} raw
   * @returns {NormalisedKycData}
   */
  // eslint-disable-next-line no-unused-vars
  normalizeKycResponse(raw) {
    throw new Error('normalizeKycResponse() not implemented');
  }

  /** Health check — returns true if provider is reachable. */
  async healthCheck() {
    return false;
  }
}

/**
 * @typedef {object} NormalisedKycData
 * @property {string|null}  name
 * @property {string|null}  dob          — "YYYY-MM-DD"
 * @property {string|null}  gender       — "M" | "F" | "T"
 * @property {string|null}  careOf
 * @property {AddressData|null} address
 * @property {string|null}  providerTransactionId
 * @property {string}       responseCode
 */

/**
 * @typedef {object} AddressData
 * @property {string|null} house
 * @property {string|null} street
 * @property {string|null} landmark
 * @property {string|null} locality
 * @property {string|null} postOffice
 * @property {string|null} district
 * @property {string|null} state
 * @property {string|null} pincode
 * @property {string|null} country
 */
