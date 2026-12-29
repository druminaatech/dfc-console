/**
 * InternalMockProvider
 *
 * Fictional mock for local development and unit tests ONLY.
 * Uses no real Aadhaar numbers, no real OTPs, no external API calls.
 * MUST NOT be used in production.
 *
 * Test Aadhaar numbers (fictional):
 *   999999990019 — success (Ramesh Kumar Sharma)
 *   999999990026 — success (Priya Devi Patel)
 *   999999990035 — always OTP_EXPIRED
 *   999999990042 — always MAX_ATTEMPTS_EXCEEDED
 *
 * OTP for all success numbers: 123456
 */

import { KycProvider } from '../kyc-provider.interface.js';
import { logger } from '../../../utils/logger.js';

const MOCK_OTP = '123456';

const PROFILES = {
  '999999990019': {
    name: 'Ramesh Kumar Sharma', dob: '1985-06-15', yearOfBirth: '1985', gender: 'M', careOf: 'S/O Suresh Sharma',
    mobileHash: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
    emailHash:  null,
    photo:      null,
    address: { house: 'H-42', street: 'MG Road', landmark: 'Near City Mall', village: 'Koramangala', locality: 'Koramangala', subdistrict: 'Bengaluru South', postOffice: 'Koramangala PO', district: 'Bengaluru Urban', state: 'Karnataka', pincode: '560034', country: 'India' },
  },
  '999999990026': {
    name: 'Priya Devi Patel', dob: '1992-11-22', yearOfBirth: '1992', gender: 'F', careOf: 'D/O Ramesh Patel',
    mobileHash: 'b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3',
    emailHash:  'c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
    photo:      null,
    address: { house: 'B-12, Shanti Nagar', street: 'Station Road', landmark: 'Opp. Railway Station', village: 'Andheri West', locality: 'Andheri West', subdistrict: 'Andheri', postOffice: 'Andheri PO', district: 'Mumbai Suburban', state: 'Maharashtra', pincode: '400058', country: 'India' },
  },
  '999999990035': {
    name: 'OTP Expiry Test User', dob: '1980-01-01', yearOfBirth: '1980', gender: 'M', careOf: null,
    mobileHash: null, emailHash: null, photo: null,
    address: { house: 'Test House', street: 'Test Street', landmark: null, village: 'Test Village', locality: 'Test Locality', subdistrict: 'Test Subdist', postOffice: 'Test PO', district: 'Test District', state: 'Test State', pincode: '000000', country: 'India' },
  },
};

const ERROR_NUMBERS = {
  '999999990035': 'OTP_EXPIRED',
  '999999990042': 'MAX_ATTEMPTS_EXCEEDED',
};

// In-memory store: referenceId -> aadhaar (cleared after verify)
const _pendingOtps = new Map();
let _refCounter = 1000000;

export class InternalMockProvider extends KycProvider {
  constructor() {
    super();
    logger.warn('[KYC-MOCK] InternalMockProvider loaded — FICTIONAL DATA ONLY. NOT real Aadhaar.');
  }

  async authenticate() { return 'mock-token'; }

  async generateOtp({ aadhaar }) {
    const clean = String(aadhaar).replace(/\D/g, '');

    if (ERROR_NUMBERS[clean] === 'MAX_ATTEMPTS_EXCEEDED') {
      throw Object.assign(new Error('Maximum OTP attempts exceeded'), { code: 'MAX_ATTEMPTS_EXCEEDED' });
    }
    if (!PROFILES[clean]) {
      // Return same generic message regardless — don't reveal whether Aadhaar exists
      throw Object.assign(new Error('OTP generation failed. Please try again.'), { code: 'VERIFICATION_FAILED' });
    }
    if (ERROR_NUMBERS[clean] === 'OTP_EXPIRED') {
      // Allow OTP generation but it will fail on verify
    }

    const refId = ++_refCounter;
    _pendingOtps.set(String(refId), clean);

    logger.info({ sandbox: true }, '[KYC-MOCK] OTP generated — fictional data');
    return { providerReferenceId: refId, message: 'OTP sent to registered mobile' };
  }

  async verifyOtp({ providerReferenceId, otp }) {
    const refId = String(providerReferenceId);
    const clean = _pendingOtps.get(refId);

    if (!clean) throw Object.assign(new Error('Session not found or expired'), { code: 'OTP_EXPIRED' });

    if (ERROR_NUMBERS[clean] === 'OTP_EXPIRED') {
      _pendingOtps.delete(refId);
      throw Object.assign(new Error('OTP has expired'), { code: 'OTP_EXPIRED' });
    }

    if (String(otp) !== MOCK_OTP) {
      throw Object.assign(new Error('Invalid OTP'), { code: 'INVALID_OTP' });
    }

    _pendingOtps.delete(refId);
    return this.normalizeKycResponse({ ...PROFILES[clean], reference_id: refId });
  }

  normalizeKycResponse(raw) {
    return {
      name:                  raw.name        || null,
      dob:                   raw.dob         || null,
      yearOfBirth:           raw.yearOfBirth || null,
      gender:                raw.gender      || null,
      careOf:                raw.careOf      || null,
      address:               raw.address     || null,
      photo:                 raw.photo       || null,
      mobileHash:            raw.mobileHash  || null,
      emailHash:             raw.emailHash   || null,
      providerTransactionId: raw.reference_id ? String(raw.reference_id) : null,
      responseCode:          'Y',
    };
  }

  async healthCheck() { return true; }

  /** Expose hint only to backend — never forward to frontend directly */
  getTestHint() {
    return 'Mock active — use Aadhaar 999999990019 or 999999990026, OTP: 123456';
  }
}
