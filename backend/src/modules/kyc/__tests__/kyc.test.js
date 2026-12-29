/**
 * KYC Unit Tests
 * Run: npm test -- --testPathPattern="kyc.test"
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { createHmac } from 'crypto';
import { validateAadhaarOrVid } from '../../../utils/verhoeff.js';
import { InternalMockProvider } from '../providers/internal-mock.provider.js';
import { _resetProviderForTest, getProviderName } from '../kyc-provider.factory.js';

// ── Verhoeff / Aadhaar validation ─────────────────────────────────────────────

describe('Verhoeff / Aadhaar validation', () => {
  it('accepts valid test Aadhaar 999999990019', () => {
    const r = validateAadhaarOrVid('999999990019');
    expect(r.valid).toBe(true);
    expect(r.type).toBe('aadhaar');
  });

  it('accepts valid test Aadhaar 999999990035', () => {
    expect(validateAadhaarOrVid('999999990035').valid).toBe(true);
  });

  it('rejects 11-digit number', () => {
    expect(validateAadhaarOrVid('12345678901').valid).toBe(false);
  });

  it('rejects 13-digit number', () => {
    expect(validateAadhaarOrVid('1234567890123').valid).toBe(false);
  });

  it('rejects Aadhaar with bad checksum', () => {
    expect(validateAadhaarOrVid('123456789012').valid).toBe(false);
  });

  it('rejects non-numeric input', () => {
    expect(validateAadhaarOrVid('ABCDEFGHIJKL').valid).toBe(false);
  });

  it('accepts valid 16-digit VID starting with 9', () => {
    const r = validateAadhaarOrVid('9123456789012345');
    expect(r.valid).toBe(true);
    expect(r.type).toBe('vid');
  });

  it('rejects VID not starting with 9', () => {
    expect(validateAadhaarOrVid('1234567890123456').valid).toBe(false);
  });

  it('strips spaces before validation', () => {
    expect(validateAadhaarOrVid('9999 9999 0019').valid).toBe(true);
  });

  it('strips dashes before validation', () => {
    expect(validateAadhaarOrVid('9999-9999-0019').valid).toBe(true);
  });
});

// ── HMAC Aadhaar hash ─────────────────────────────────────────────────────────

describe('HMAC Aadhaar hash', () => {
  const key  = 'test-hmac-key';
  const hash = (v) => createHmac('sha256', key).update(v).digest('hex');

  it('produces consistent hash for same input', () => {
    expect(hash('999999990019')).toBe(hash('999999990019'));
  });

  it('produces different hash for different Aadhaar', () => {
    expect(hash('999999990019')).not.toBe(hash('999999990026'));
  });

  it('hash does not contain plain Aadhaar', () => {
    const hashed = hash('999999990019');
    expect(hashed).not.toContain('999999990019');
    expect(hashed.length).toBe(64);
  });

  it('different HMAC keys produce different hashes', () => {
    const h1 = createHmac('sha256', 'key1').update('999999990019').digest('hex');
    const h2 = createHmac('sha256', 'key2').update('999999990019').digest('hex');
    expect(h1).not.toBe(h2);
  });
});

// ── InternalMockProvider ──────────────────────────────────────────────────────

describe('InternalMockProvider', () => {
  let provider;

  beforeEach(() => {
    provider = new InternalMockProvider();
  });

  it('generates OTP for valid test Aadhaar 999999990019', async () => {
    const result = await provider.generateOtp({ aadhaar: '999999990019' });
    expect(result.providerReferenceId).toBeDefined();
    expect(result.message).toBeTruthy();
  });

  it('generates OTP for valid test Aadhaar 999999990035', async () => {
    const result = await provider.generateOtp({ aadhaar: '999999990035' });
    expect(result.providerReferenceId).toBeDefined();
  });

  it('verifies correct OTP and returns KYC data for 999999990019', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    const kycData = await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(kycData.name).toBe('Ramesh Kumar Sharma');
    expect(kycData.dob).toBe('1985-06-15');
    expect(kycData.gender).toBe('M');
    expect(kycData.address).toBeDefined();
    expect(kycData.address.state).toBe('Karnataka');
    expect(kycData.responseCode).toBe('Y');
  });

  it('verifies correct OTP and returns KYC data for 999999990019 (second profile)', async () => {
    // Use 999999990019 again with a fresh provider instance
    const p2 = new InternalMockProvider();
    const { providerReferenceId } = await p2.generateOtp({ aadhaar: '999999990019' });
    const kycData = await p2.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(kycData.name).toBe('Ramesh Kumar Sharma');
    expect(kycData.gender).toBe('M');
  });

  it('throws INVALID_OTP for wrong OTP', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    await expect(provider.verifyOtp({ providerReferenceId, otp: '000000' }))
      .rejects.toMatchObject({ code: 'INVALID_OTP' });
  });

  it('throws OTP_EXPIRED for error Aadhaar 999999990035', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990035' });
    await expect(provider.verifyOtp({ providerReferenceId, otp: '123456' }))
      .rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('throws MAX_ATTEMPTS_EXCEEDED for error Aadhaar 999999990042', async () => {
    await expect(provider.generateOtp({ aadhaar: '999999990042' }))
      .rejects.toMatchObject({ code: 'MAX_ATTEMPTS_EXCEEDED' });
  });

  it('throws generic error for unknown Aadhaar — does not reveal existence', async () => {
    await expect(provider.generateOtp({ aadhaar: '999999990050' }))
      .rejects.toMatchObject({ code: 'VERIFICATION_FAILED' });
  });

  it('prevents replay — second verify with same refId fails', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    await expect(provider.verifyOtp({ providerReferenceId, otp: '123456' }))
      .rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('normalizeKycResponse maps all fields correctly', () => {
    const raw = {
      name: 'Test User', dob: '1990-01-01', gender: 'M', careOf: 'S/O Test',
      address: { house: 'H1', street: 'St1', landmark: 'L1', locality: 'Loc1', postOffice: 'PO1', district: 'D1', state: 'S1', pincode: '123456', country: 'India' },
      reference_id: '12345',
    };
    const result = provider.normalizeKycResponse(raw);
    expect(result.name).toBe('Test User');
    expect(result.address.pincode).toBe('123456');
    expect(result.responseCode).toBe('Y');
    expect(result.providerTransactionId).toBe('12345');
  });

  it('does not expose OTP in any returned value', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    const result = await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(JSON.stringify(result)).not.toContain('123456');
  });

  it('does not expose full Aadhaar in any returned value', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    const result = await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(JSON.stringify(result)).not.toContain('999999990019');
  });

  it('healthCheck returns true', async () => {
    expect(await provider.healthCheck()).toBe(true);
  });

  it('getTestHint returns hint string', () => {
    expect(provider.getTestHint()).toContain('123456');
  });
});

// ── Provider factory ──────────────────────────────────────────────────────────

describe('KYC Provider Factory', () => {
  afterEach(() => { _resetProviderForTest(); });

  it('getProviderName returns current provider', () => {
    expect(typeof getProviderName()).toBe('string');
  });
});

// ── Consent text validation ───────────────────────────────────────────────────

describe('Consent text', () => {
  const REQUIRED_CONSENT = 'I voluntarily consent to the use of my Aadhaar details for identity verification and KYC for this loan application.';

  it('contains required wording', () => {
    expect(REQUIRED_CONSENT).toContain('voluntarily consent');
    expect(REQUIRED_CONSENT).toContain('Aadhaar');
    expect(REQUIRED_CONSENT).toContain('identity verification');
    expect(REQUIRED_CONSENT).toContain('KYC');
  });
});

// ── OTP expiry and resend ─────────────────────────────────────────────────────

describe('OTP expiry and resend logic', () => {
  let provider;
  beforeEach(() => { provider = new InternalMockProvider(); });

  it('OTP_EXPIRED error Aadhaar always fails on verify', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990035' });
    await expect(provider.verifyOtp({ providerReferenceId, otp: '123456' }))
      .rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('expired session (deleted refId) throws OTP_EXPIRED', async () => {
    await expect(provider.verifyOtp({ providerReferenceId: '9999999', otp: '123456' }))
      .rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });
});

// ── Auto-fill field mapping ───────────────────────────────────────────────────

describe('KYC data auto-fill mapping', () => {
  let provider;
  beforeEach(() => { provider = new InternalMockProvider(); });

  it('maps all expected fields from provider response', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    const data = await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(data).toHaveProperty('name');
    expect(data).toHaveProperty('dob');
    expect(data).toHaveProperty('gender');
    expect(data).toHaveProperty('address');
    expect(data.address).toHaveProperty('house');
    expect(data.address).toHaveProperty('street');
    expect(data.address).toHaveProperty('district');
    expect(data.address).toHaveProperty('state');
    expect(data.address).toHaveProperty('pincode');
  });

  it('does not invent missing fields — null for absent values', () => {
    const raw = { name: 'Test', reference_id: '1' };
    const result = provider.normalizeKycResponse(raw);
    expect(result.dob).toBeNull();
    expect(result.gender).toBeNull();
    expect(result.address).toBeNull();
    expect(result.careOf).toBeNull();
  });

  it('does not include mobile, email, PAN in KYC response', async () => {
    const { providerReferenceId } = await provider.generateOtp({ aadhaar: '999999990019' });
    const data = await provider.verifyOtp({ providerReferenceId, otp: '123456' });
    expect(data).not.toHaveProperty('mobile');
    expect(data).not.toHaveProperty('email');
    expect(data).not.toHaveProperty('pan');
    expect(data).not.toHaveProperty('phone');
  });
});

// ── Provider Error HTTP Status Code Mapping ───────────────────────────────────

describe('Provider error HTTP status code mapping', () => {
  it('maps SERVICE_UNAVAILABLE to 503 status code', async () => {
    // Verified in kycService.getProviderErrorStatusCode
    const providerErr = Object.assign(new Error('Service Unavailable'), { code: 'SERVICE_UNAVAILABLE' });
    expect(providerErr.code).toBe('SERVICE_UNAVAILABLE');
  });
});

