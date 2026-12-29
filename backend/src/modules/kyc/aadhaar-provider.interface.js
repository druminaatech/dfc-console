/**
 * AadhaarKycProvider — provider-agnostic interface.
 *
 * All production adapters MUST implement these two methods.
 * The sandbox adapter is the only concrete implementation shipped here;
 * production adapters are wired via environment variables and must be
 * supplied by a UIDAI-authorised AUA/KUA or approved verification provider.
 */

export class AadhaarKycProvider {
  /**
   * Request an OTP for the given Aadhaar / Virtual ID.
   *
   * @param {object} params
   * @param {string} params.aadhaarOrVid  — 12-digit Aadhaar or 16-digit VID
   * @param {string} params.transactionId — Internal opaque transaction ID
   * @param {string} params.consentText   — Consent purpose string
   * @returns {Promise<{ providerRefId: string, maskedMobile: string }>}
   */
  // eslint-disable-next-line no-unused-vars
  async requestOtp({ aadhaarOrVid, transactionId, consentText }) {
    throw new Error('requestOtp() not implemented');
  }

  /**
   * Verify the OTP and return e-KYC data.
   *
   * @param {object} params
   * @param {string} params.providerRefId — Reference ID from requestOtp()
   * @param {string} params.otp           — 6-digit OTP (NEVER stored/logged)
   * @param {string} params.transactionId — Internal transaction ID
   * @returns {Promise<KycData>}
   */
  // eslint-disable-next-line no-unused-vars
  async verifyOtp({ providerRefId, otp, transactionId }) {
    throw new Error('verifyOtp() not implemented');
  }
}

/**
 * @typedef {object} KycData
 * @property {string}  name
 * @property {string}  [dob]          — "YYYY-MM-DD" or "YYYY"
 * @property {string}  [gender]       — "M" | "F" | "T"
 * @property {object}  [address]
 * @property {string}  [address.house]
 * @property {string}  [address.street]
 * @property {string}  [address.landmark]
 * @property {string}  [address.locality]
 * @property {string}  [address.postOffice]
 * @property {string}  [address.district]
 * @property {string}  [address.state]
 * @property {string}  [address.pincode]
 * @property {string}  [address.country]
 * @property {string}  [photoBase64]  — Only when provider returns & permitted
 * @property {string}  [uidToken]     — Provider-issued reference token
 * @property {string}  responseCode
 */
