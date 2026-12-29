/**
 * KYC API Integration Tests
 *
 * Uses the internal_mock provider with fictional Aadhaar numbers.
 * Does NOT connect to UIDAI or any real provider.
 *
 * Sandbox test numbers (fictional):
 *   999999990019 — success (OTP: 123456)
 *   999999990026 — success (OTP: 123456)
 *   999999990035 — OTP_EXPIRED error on verify
 *   999999990042 — MAX_ATTEMPTS_EXCEEDED on generate
 */

import request from 'supertest';

// Pin the mock before the app loads so a real provider in .env is never called
process.env.KYC_PROVIDER = 'internal_mock';
const { default: app } = await import('../../../app.js');
const { default: prisma } = await import('../../../config/database.js');
const { default: redis } = await import('../../../config/redis.js');
const { initKycProvider } = await import('../kyc-provider.factory.js');
await initKycProvider();

let authToken;

beforeAll(async () => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({
      // Defaults match the loan officer created by prisma/seed.js
      email:    process.env.TEST_EMPLOYEE_EMAIL    || 'loanofficer@dadafinance.com',
      password: process.env.TEST_EMPLOYEE_PASSWORD || process.env.SEED_EMPLOYEE_PASSWORD || 'Employee@123456!',
    });

  authToken = loginRes.body?.data?.accessToken;
  if (!authToken) throw new Error(`Could not obtain test auth token (HTTP ${loginRes.status}: ${JSON.stringify(loginRes.body)}). Ensure seed data exists.`);
});

// OTP rate limits (3 per Aadhaar / 5 per user per 10 min) would otherwise trip across tests
beforeEach(async () => {
  const keys = [...await redis.keys('kyc:otp_rate:*'), ...await redis.keys('kyc:aadhaar_rate:*')];
  for (const k of keys) await redis.del(k);
});

afterAll(async () => {
  await prisma.$disconnect();
  if (redis && typeof redis.quit === 'function') {
    await redis.quit();
  }
});

const auth = () => ({ Authorization: `Bearer ${authToken}` });

// ── Helpers ───────────────────────────────────────────────────────────────────

async function recordConsent() {
  const res = await request(app)
    .post('/api/v1/kyc/aadhaar/consent')
    .set(auth())
    .send({ consentGiven: true });
  return res.body.data.consentId;
}

async function generateOtp(aadhaar, consentId) {
  return request(app)
    .post('/api/v1/kyc/aadhaar/generate-otp')
    .set(auth())
    .send({ aadhaar, consentId });
}

async function verifyOtp(sessionId, otp) {
  return request(app)
    .post('/api/v1/kyc/aadhaar/verify-otp')
    .set(auth())
    .send({ sessionId, otp });
}

// ── Consent ───────────────────────────────────────────────────────────────────

describe('POST /api/v1/kyc/aadhaar/consent', () => {
  test('records consent and returns consentId', async () => {
    const res = await request(app)
      .post('/api/v1/kyc/aadhaar/consent')
      .set(auth())
      .send({ consentGiven: true });

    expect(res.status).toBe(201);
    expect(res.body.data.consentId).toBeDefined();
  });

  test('rejects when consentGiven is false', async () => {
    const res = await request(app)
      .post('/api/v1/kyc/aadhaar/consent')
      .set(auth())
      .send({ consentGiven: false });

    expect(res.status).toBe(400);
  });

  test('rejects without auth', async () => {
    const res = await request(app)
      .post('/api/v1/kyc/aadhaar/consent')
      .send({ consentGiven: true });

    expect(res.status).toBe(401);
  });
});

// ── Generate OTP ──────────────────────────────────────────────────────────────

describe('POST /api/v1/kyc/aadhaar/generate-otp', () => {
  test('sends OTP for valid sandbox Aadhaar and returns sessionId', async () => {
    const consentId = await recordConsent();
    const res = await generateOtp('999999990019', consentId);

    expect(res.status).toBe(200);
    expect(res.body.data.sessionId).toBeDefined();
    expect(res.body.data.maskedAadhaar).toBe('XXXX-XXXX-0019');
    // Full Aadhaar must NOT appear in response
    expect(JSON.stringify(res.body)).not.toContain('999999990019');
  });

  test('rejects invalid Aadhaar (bad checksum)', async () => {
    const consentId = await recordConsent();
    const res = await generateOtp('123456789012', consentId);

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/checksum/i);
  });

  test('rejects without consentId', async () => {
    const res = await request(app)
      .post('/api/v1/kyc/aadhaar/generate-otp')
      .set(auth())
      .send({ aadhaar: '999999990019' });

    expect(res.status).toBe(400);
  });

  test('rejects MAX_ATTEMPTS_EXCEEDED sandbox number', async () => {
    const consentId = await recordConsent();
    const res = await generateOtp('999999990042', consentId);

    expect([422, 429]).toContain(res.status);
  });
});

// ── Verify OTP ────────────────────────────────────────────────────────────────

describe('POST /api/v1/kyc/aadhaar/verify-otp', () => {
  let sessionId;

  beforeEach(async () => {
    const consentId = await recordConsent();
    const otpRes = await generateOtp('999999990019', consentId);
    sessionId = otpRes.body.data.sessionId;
  });

  test('verifies correct OTP and returns all kycData fields', async () => {
    const res = await verifyOtp(sessionId, '123456');

    expect(res.status).toBe(200);
    expect(res.body.data.kycRecordId).toBeDefined();
    expect(res.body.data.maskedAadhaar).toBe('XXXX-XXXX-0019');

    const { kycData } = res.body.data;
    expect(kycData.name).toBe('Ramesh Kumar Sharma');
    expect(kycData.gender).toBe('MALE');
    expect(kycData.dob).toBeDefined();
    expect(kycData.yearOfBirth).toBe('1985');
    expect(kycData.careOf).toBeDefined();
    expect(kycData.address).toBeDefined();
    expect(kycData.address.house).toBeDefined();
    expect(kycData.address.street).toBeDefined();
    expect(kycData.address.village).toBeDefined();
    expect(kycData.address.subdistrict).toBeDefined();
    expect(kycData.address.postOffice).toBeDefined();
    expect(kycData.address.district).toBeDefined();
    expect(kycData.address.state).toBeDefined();
    expect(kycData.address.pincode).toBeDefined();
    expect(kycData.address.country).toBeDefined();
    expect(kycData.mobileHash).toBeDefined();

    // Full Aadhaar must NEVER appear in response
    expect(JSON.stringify(res.body)).not.toContain('999999990019');
    // OTP must NEVER appear in response
    expect(JSON.stringify(res.body)).not.toContain('"otp"');
  });

  test('rejects incorrect OTP', async () => {
    const res = await verifyOtp(sessionId, '000000');

    expect(res.status).toBe(422);
  });

  test('rejects non-6-digit OTP', async () => {
    const res = await verifyOtp(sessionId, '12345');

    expect(res.status).toBe(400);
  });

  test('prevents replay — second use of same sessionId fails', async () => {
    await verifyOtp(sessionId, '123456');
    const replay = await verifyOtp(sessionId, '123456');

    expect(replay.status).toBe(400);
    expect(replay.body.message).toMatch(/already been used/i);
  });

  test('rejects invalid sessionId', async () => {
    const res = await verifyOtp('00000000-0000-0000-0000-000000000000', '123456');

    expect(res.status).toBe(404);
  });
});

// ── Security ──────────────────────────────────────────────────────────────────

describe('Security: sensitive data must not appear in API responses', () => {
  test('Aadhaar number never appears in any response body', async () => {
    const consentId = await recordConsent();
    const otpRes    = await generateOtp('999999990026', consentId);
    const verifyRes = await verifyOtp(otpRes.body.data.sessionId, '123456');

    expect(JSON.stringify(otpRes.body)).not.toContain('999999990026');
    expect(JSON.stringify(verifyRes.body)).not.toContain('999999990026');
  });

  test('kycData does not contain phone, email plaintext, PAN, or bank fields', async () => {
    const consentId = await recordConsent();
    const otpRes    = await generateOtp('999999990019', consentId);
    const verifyRes = await verifyOtp(otpRes.body.data.sessionId, '123456');

    const { kycData } = verifyRes.body.data;
    expect(kycData).not.toHaveProperty('phone');
    expect(kycData).not.toHaveProperty('pan');
    expect(kycData).not.toHaveProperty('bankAccountNo');
    // mobileHash is allowed (it's a hash, not plaintext)
    if (kycData.mobileHash) {
      expect(kycData.mobileHash).toHaveLength(64); // SHA-256 hex
    }
  });
});

// ── Auto-fill mapping ─────────────────────────────────────────────────────────

describe('Auto-fill: all required fields present after successful verification', () => {
  test('complete generate OTP → verify OTP → fetch data → auto-fill workflow', async () => {
    // Step 1: Consent
    const consentId = await recordConsent();
    expect(consentId).toBeDefined();

    // Step 2: Generate OTP
    const otpRes = await generateOtp('999999990026', consentId);
    expect(otpRes.status).toBe(200);
    const { sessionId, maskedAadhaar } = otpRes.body.data;
    expect(maskedAadhaar).toBe('XXXX-XXXX-0026');

    // Step 3: Verify OTP
    const verifyRes = await verifyOtp(sessionId, '123456');
    expect(verifyRes.status).toBe(200);

    const { kycData, kycRecordId } = verifyRes.body.data;
    expect(kycRecordId).toBeDefined();

    // Step 4: Verify all auto-fill fields
    expect(kycData.name).toBe('Priya Devi Patel');
    expect(kycData.dob).toBe('1992-11-22');
    expect(kycData.yearOfBirth).toBe('1992');
    expect(kycData.gender).toBe('FEMALE');
    expect(kycData.careOf).toBe('D/O Ramesh Patel');
    expect(kycData.address.house).toBeDefined();
    expect(kycData.address.street).toBeDefined();
    expect(kycData.address.village).toBeDefined();
    expect(kycData.address.subdistrict).toBeDefined();
    expect(kycData.address.postOffice).toBeDefined();
    expect(kycData.address.district).toBeDefined();
    expect(kycData.address.state).toBeDefined();
    expect(kycData.address.pincode).toBeDefined();
    expect(kycData.address.country).toBeDefined();
    expect(kycData.mobileHash).toBeDefined();
    expect(kycData.emailHash).toBeDefined();
  });
});
