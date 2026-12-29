import { createHmac } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import prisma from '../../config/database.js';
import redis from '../../config/redis.js';
import { getKycProvider, isInternalMock, getProviderName } from './kyc-provider.factory.js';
import { validateAadhaarOrVid } from '../../utils/verhoeff.js';
import AppError from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { encrypt, decrypt } from '../../utils/encryption.js';
import { sendKycVerifiedEmail } from '../../services/email.service.js';
// ── Constants ─────────────────────────────────────────────────────────────────
const SESSION_TTL_MIN      = parseInt(process.env.KYC_SESSION_TTL_MINUTES, 10) || 15;
const OTP_TTL_MIN          = 10; // OTP valid for exactly 10 minutes
const MAX_VERIFY_ATTEMPTS  = 3;
const MAX_RESEND_COUNT     = 2;
const RESEND_COOLDOWN_SEC  = 60;
const OTP_RATE_WINDOW_SEC  = 10 * 60; // 10-minute rolling window
const OTP_RATE_MAX_USER    = 5;        // per user per 10 min
const OTP_RATE_MAX_AADHAAR = 3;        // per Aadhaar per 10 min (matches UIDAI limit)
const HMAC_KEY             = process.env.ENCRYPTION_KEY || 'fallback-hmac-key-change-in-prod';

const CONSENT_TEXT = 'I voluntarily consent to the use of my Aadhaar details for identity verification and KYC for this loan application.';
const CONSENT_VERSION = '1.0';
const KYC_REASON = 'Customer identity verification and KYC for loan application';

// ── HMAC helpers ──────────────────────────────────────────────────────────────

function hmac(value) {
  if (!value) return null;
  return createHmac('sha256', HMAC_KEY).update(String(value)).digest('hex');
}

// ── Redis key helpers ─────────────────────────────────────────────────────────

const redisKey = {
  session:   (id)     => `kyc:session:${id}`,
  otpRate:   (userId) => `kyc:otp_rate:${userId}`,
  aadhaarRate: (hash) => `kyc:aadhaar_rate:${hash}`,
  replay:    (id)     => `kyc:replay:${id}`,
};

// ── Rate limiting ─────────────────────────────────────────────────────────────

async function checkOtpRateLimit(userId, aadhaarHash) {
  const userKey    = redisKey.otpRate(userId);
  const aadhaarKey = redisKey.aadhaarRate(aadhaarHash);

  // Read current counts BEFORE incrementing — blocked requests don't burn quota
  const [userCount, aadhaarCount] = await Promise.all([
    redis.get(userKey).then(v => parseInt(v || '0', 10)),
    redis.get(aadhaarKey).then(v => parseInt(v || '0', 10)),
  ]);

  if (userCount >= OTP_RATE_MAX_USER) {
    const ttl = await redis.ttl(userKey);
    const wait = ttl > 0 ? ` Try again in ${Math.ceil(ttl / 60)} minute(s).` : '';
    throw new AppError(`Too many OTP requests.${wait}`, 429);
  }
  if (aadhaarCount >= OTP_RATE_MAX_AADHAAR) {
    const ttl = await redis.ttl(aadhaarKey);
    const wait = ttl > 0 ? ` Try again in ${Math.ceil(ttl / 60)} minute(s).` : '';
    throw new AppError(`Too many OTP requests for this Aadhaar.${wait}`, 429);
  }

  // Only increment after the check passes
  const [newUser, newAadhaar] = await Promise.all([
    redis.incr(userKey),
    redis.incr(aadhaarKey),
  ]);
  if (newUser === 1)    await redis.expire(userKey,    OTP_RATE_WINDOW_SEC);
  if (newAadhaar === 1) await redis.expire(aadhaarKey, OTP_RATE_WINDOW_SEC);
}

// ── Audit log ─────────────────────────────────────────────────────────────────

async function audit({ sessionId, customerId, userId, action, status, providerCode, failureCategory, meta }) {
  try {
    await prisma.kycAuditLog.create({
      data: {
        sessionId:       sessionId       || null,
        customerId:      customerId      || null,
        userId:          userId          || null,
        action,
        status:          status          || null,
        providerCode:    providerCode    || null,
        failureCategory: failureCategory || null,
        meta:            meta            || null,
      },
    });
  } catch (err) {
    logger.error({ err: err.message, action }, '[KYC] Audit log write failed');
  }
}

// ── Service ───────────────────────────────────────────────────────────────────

const kycService = {

  /**
   * Record explicit consent before any Aadhaar data is collected.
   */
  async recordConsent({ userId, customerId, consentGiven, ipAddress, userAgent }) {
    if (!consentGiven) throw new AppError('Explicit consent is required to proceed with Aadhaar e-KYC', 400);

    const consent = await prisma.kycConsent.create({
      data: {
        userId,
        customerId:      customerId   || null,
        consentVersion:  CONSENT_VERSION,
        consentText:     CONSENT_TEXT,
        purpose:         KYC_REASON,
        consentGiven:    true,
        ipHash:          hmac(ipAddress),
        userAgentHash:   hmac(userAgent),
      },
    });

    await audit({ userId, customerId, action: 'CONSENT_GIVEN', status: 'SUCCESS', meta: { consentId: consent.id, version: CONSENT_VERSION } });

    return { consentId: consent.id, consentVersion: CONSENT_VERSION };
  },

  /**
   * Generate OTP — calls provider, stores reference ID server-side only.
   */
  async generateOtp({ aadhaar, consentId, userId, customerId, ipAddress, userAgent }) {
    // Validate Aadhaar format + Verhoeff checksum
    const validation = validateAadhaarOrVid(aadhaar);
    if (!validation.valid) throw new AppError(validation.error, 400);

    // Verify consent exists
    const consent = await prisma.kycConsent.findUnique({ where: { id: consentId } });
    if (!consent || !consent.consentGiven) throw new AppError('Valid consent is required before OTP generation', 400);

    const clean        = String(aadhaar).replace(/\D/g, '');
    const last4        = clean.slice(-4);
    const aadhaarHash  = hmac(clean);
    const maskedAadhaar = `XXXX-XXXX-${last4}`;

    await checkOtpRateLimit(userId, aadhaarHash);

    const sessionId  = uuidv4();
    const expiresAt  = new Date(Date.now() + SESSION_TTL_MIN * 60 * 1000);
    const otpExpiry  = new Date(Date.now() + 10 * 60 * 1000); // OTP valid 10 min
    const resendAt   = new Date(Date.now() + RESEND_COOLDOWN_SEC * 1000);

    // Create session record
    const session = await prisma.aadhaarKycSession.create({
      data: {
        id:             sessionId,
        userId,
        customerId:     customerId || null,
        aadhaarLastFour: last4,
        aadhaarHash,
        provider:       getProviderName(),
        status:         'INITIATED',
        expiresAt,
        ipHash:         hmac(ipAddress),
        userAgentHash:  hmac(userAgent),
        requestAttempts: 1,
      },
    });

    // Update consent with session link
    await prisma.kycConsent.update({ where: { id: consentId }, data: { sessionId } });

    let providerReferenceId, shareCode;
    try {
      const provider = getKycProvider();
      const result   = await provider.generateOtp({ aadhaar: clean, reason: KYC_REASON });
      providerReferenceId = result.providerReferenceId;
      shareCode           = result.shareCode;
    } catch (err) {
      await prisma.aadhaarKycSession.update({
        where: { id: session.id },
        data:  { status: 'FAILED', failureReason: err.code || err.message },
      });
      await audit({ sessionId: session.id, userId, customerId, action: 'OTP_GENERATE_FAILED', status: 'FAILURE', providerCode: err.code, failureCategory: 'PROVIDER_ERROR' });
      const statusCode = getProviderErrorStatusCode(err.code, 422);
      throw new AppError(mapProviderError(err.code), statusCode);
    }

    // Store providerReferenceId + encrypted Aadhaar in Redis only — never in DB
    // Aadhaar stored encrypted so resend OTP can reuse it without re-entry
    const encryptedAadhaar = encrypt(clean);
    const sessionPayload = JSON.stringify({ providerReferenceId: String(providerReferenceId), aadhaarHash, last4, encryptedAadhaar, shareCode });
    await redis.setex(redisKey.session(sessionId), SESSION_TTL_MIN * 60, sessionPayload);

    // Verify Redis actually stored the session — if Redis is unavailable (stub returns null)
    // the OTP step would silently fail later with a confusing "session expired" error
    const stored = await redis.get(redisKey.session(sessionId));
    if (!stored) {
      await prisma.aadhaarKycSession.update({ where: { id: session.id }, data: { status: 'FAILED', failureReason: 'REDIS_UNAVAILABLE' } });
      throw new AppError('Verification service is temporarily unavailable. Please try again in a moment.', 503);
    }

    await prisma.aadhaarKycSession.update({
      where: { id: session.id },
      data: {
        status:               'OTP_SENT',
        providerReferenceId:  String(providerReferenceId),
        otpRequestedAt:       new Date(),
        otpExpiresAt:         otpExpiry,
        resendAvailableAt:    resendAt,
        verificationAttempts: 0,   // reset on fresh OTP so prior provider errors don't poison the count
        failureReason:        null,
      },
    });

    await audit({ sessionId: session.id, userId, customerId, action: 'OTP_GENERATED', status: 'SUCCESS', meta: { maskedAadhaar } });

    return {
      sessionId,
      maskedAadhaar,
      otpExpiresAt:      otpExpiry,
      resendAvailableAt: resendAt,
      message:           'OTP sent to your Aadhaar-registered mobile number',
      // Only expose mock hint when using internal mock — never in production
      ...(isInternalMock() && { _mockHint: 'Sandbox mock active — OTP: 123456' }),
    };
  },

  /**
   * Resend OTP — reuses Aadhaar stored (AES-256-GCM) in Redis session, enforces cooldown.
   */
  async resendOtp({ sessionId, userId }) {
    const session = await prisma.aadhaarKycSession.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== userId) throw new AppError('Session not found', 404);

    if (session.status === 'COMPLETED') throw new AppError('Session already completed', 400);
    if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(session.status)) {
      throw new AppError('Session expired or failed. Please start a new verification.', 400);
    }
    if (new Date() > session.expiresAt) {
      await prisma.aadhaarKycSession.update({ where: { id: session.id }, data: { status: 'EXPIRED' } });
      throw new AppError('Session expired. Please start a new verification.', 400);
    }
    if (session.requestAttempts > MAX_RESEND_COUNT + 1) {
      throw new AppError('Maximum OTP resend limit reached (2 resends). Please start a new verification.', 429);
    }
    if (session.resendAvailableAt && new Date() < session.resendAvailableAt) {
      const wait = Math.ceil((session.resendAvailableAt - Date.now()) / 1000);
      throw new AppError(`Please wait ${wait} seconds before resending.`, 429);
    }

    const cached = await redis.get(redisKey.session(sessionId));
    if (!cached) throw new AppError('Session data expired. Please start a new verification.', 400);
    const { aadhaarHash, last4, encryptedAadhaar } = JSON.parse(cached);

    if (!encryptedAadhaar) throw new AppError('Session data incomplete. Please start a new verification.', 400);

    await checkOtpRateLimit(userId, aadhaarHash);

    const clean    = decrypt(encryptedAadhaar);
    const otpExpiry = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000);
    const resendAt  = new Date(Date.now() + RESEND_COOLDOWN_SEC * 1000);

    let providerReferenceId, shareCode;
    try {
      const provider = getKycProvider();
      const result   = await provider.generateOtp({ aadhaar: clean, reason: KYC_REASON });
      providerReferenceId = result.providerReferenceId;
      shareCode           = result.shareCode;
    } catch (err) {
      await audit({ sessionId: session.id, userId, action: 'OTP_RESEND_FAILED', status: 'FAILURE', providerCode: err.code, failureCategory: 'PROVIDER_ERROR' });
      const statusCode = getProviderErrorStatusCode(err.code, 422);
      throw new AppError(mapProviderError(err.code), statusCode);
    }

    // Refresh Redis with new providerReferenceId, keep encryptedAadhaar
    const refreshedPayload = JSON.stringify({ providerReferenceId: String(providerReferenceId), aadhaarHash, last4, encryptedAadhaar, shareCode });
    await redis.setex(redisKey.session(sessionId), SESSION_TTL_MIN * 60, refreshedPayload);
    const resendStored = await redis.get(redisKey.session(sessionId));
    if (!resendStored) throw new AppError('Verification service is temporarily unavailable. Please try again in a moment.', 503);

    await prisma.aadhaarKycSession.update({
      where: { id: session.id },
      data: {
        requestAttempts:   { increment: 1 },
        otpRequestedAt:    new Date(),
        otpExpiresAt:      otpExpiry,
        resendAvailableAt: resendAt,
        providerReferenceId: String(providerReferenceId),
      },
    });

    await audit({ sessionId: session.id, userId, action: 'OTP_RESENT', status: 'SUCCESS', meta: { attempt: session.requestAttempts + 1 } });

    return {
      sessionId,
      maskedAadhaar:     `XXXX-XXXX-${last4}`,
      otpExpiresAt:      otpExpiry,
      resendAvailableAt: resendAt,
      message:           'OTP resent to your Aadhaar-registered mobile number',
      ...(isInternalMock() && { _mockHint: 'Sandbox mock active — OTP: 123456' }),
    };
  },

  /**
   * Verify OTP and return KYC data for form auto-fill.
   */
  async verifyOtp({ sessionId, otp, userId, customerId }) {
    // Replay protection — prevent same sessionId being used twice
    const replayKey = redisKey.replay(sessionId);
    const alreadyUsed = await redis.get(replayKey);
    if (alreadyUsed) throw new AppError('This verification session has already been used.', 400);

    const session = await prisma.aadhaarKycSession.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== userId) throw new AppError('Session not found', 404);

    if (session.status === 'COMPLETED') throw new AppError('This verification session has already been used.', 400);
    if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(session.status)) {
      throw new AppError('Session expired or failed. Please start a new verification.', 400);
    }
    if (new Date() > session.expiresAt) {
      await prisma.aadhaarKycSession.update({ where: { id: session.id }, data: { status: 'EXPIRED' } });
      throw new AppError('OTP has expired. Please start a new verification.', 400);
    }
    if (session.verificationAttempts >= MAX_VERIFY_ATTEMPTS) {
      await prisma.aadhaarKycSession.update({ where: { id: session.id }, data: { status: 'FAILED', failureReason: 'MAX_ATTEMPTS_EXCEEDED' } });
      throw new AppError('Maximum OTP attempts exceeded. Please start a new verification.', 429);
    }

    const cached = await redis.get(redisKey.session(sessionId));
    if (!cached) {
      await prisma.aadhaarKycSession.update({ where: { id: session.id }, data: { status: 'EXPIRED' } });
      throw new AppError('Session data expired. Please start a new verification.', 400);
    }
    const { providerReferenceId, shareCode } = JSON.parse(cached);

    let kycData;
    try {
      const provider = getKycProvider();
      kycData = await provider.verifyOtp({ providerReferenceId, otp, shareCode });
    } catch (err) {
      const isFatal = ['MAX_ATTEMPTS_EXCEEDED', 'LOCKED'].includes(err.code);
      const isWrongOtp = err.code === 'INVALID_OTP';
      // Only increment attempts for actual wrong OTPs — not provider/network errors
      await prisma.aadhaarKycSession.update({
        where: { id: session.id },
        data: {
          ...(isWrongOtp && { verificationAttempts: { increment: 1 } }),
          status:        isFatal ? 'FAILED' : session.status,
          failureReason: err.code || 'VERIFICATION_FAILED',
        },
      });
      await audit({ sessionId: session.id, userId, customerId, action: 'OTP_VERIFY_FAILED', status: 'FAILURE', providerCode: err.code, failureCategory: categoriseError(err.code) });
      const statusCode = getProviderErrorStatusCode(err.code, isWrongOtp ? 422 : 400);
      throw new AppError(mapProviderError(err.code), statusCode);
    }

    // Invalidate Redis session immediately — prevents replay
    await redis.del(redisKey.session(sessionId));
    // Mark session as used for replay protection (keep for 1 hour)
    await redis.setex(replayKey, 3600, '1');

    // Count this as a verification attempt (successful)
    await prisma.aadhaarKycSession.update({
      where: { id: session.id },
      data:  { verificationAttempts: { increment: 1 } },
    });
    const genderMap = { M: 'MALE', F: 'FEMALE', T: 'OTHER' };

    // Build verified fields object — only fields actually returned by provider
    const verifiedFields = {};
    if (kycData.name)        verifiedFields.name        = kycData.name;
    if (kycData.dob)         verifiedFields.dob         = kycData.dob;
    if (kycData.yearOfBirth) verifiedFields.yearOfBirth = kycData.yearOfBirth;
    if (kycData.gender)      verifiedFields.gender      = genderMap[kycData.gender] || kycData.gender;
    if (kycData.careOf)      verifiedFields.careOf      = kycData.careOf;
    if (kycData.address)     verifiedFields.address     = kycData.address;
    // Store hashes only — never plaintext mobile/email
    if (kycData.mobileHash)  verifiedFields.mobileHash  = kycData.mobileHash;
    if (kycData.emailHash)   verifiedFields.emailHash   = kycData.emailHash;
    // Photo stored as base64 in verifiedFields JSON column
    if (kycData.photo)       verifiedFields.photo       = kycData.photo;

    const kycRecord = await prisma.customerKycRecord.create({
      data: {
        customerId:      customerId || session.customerId || null,
        sessionId:       session.id,
        provider:        session.provider,
        verificationType: 'AADHAAR_OKYC',
        maskedIdentifier: `XXXX-XXXX-${session.aadhaarLastFour}`,
        verifiedFields,
        status:          'VERIFIED',
      },
    });

    await prisma.aadhaarKycSession.update({
      where: { id: session.id },
      data: {
        status:               'COMPLETED',
        verifiedAt:           new Date(),
        providerTransactionId: kycData.providerTransactionId || null,
      },
    });

    await audit({ sessionId: session.id, customerId: customerId || session.customerId, userId, action: 'OTP_VERIFIED', status: 'SUCCESS', meta: { kycRecordId: kycRecord.id } });

    // Notify customer of successful KYC verification
    if (customerId || session.customerId) {
      const cid = customerId || session.customerId;
      prisma.customer.findUnique({ where: { id: cid }, select: { email: true, name: true, appNo: true } })
        .then((c) => { if (c?.email) sendKycVerifiedEmail({ to: c.email, name: c.name, appNo: c.appNo }).catch(() => {}); })
        .catch(() => {});
    }

    return {
      kycRecordId:   kycRecord.id,
      maskedAadhaar: `XXXX-XXXX-${session.aadhaarLastFour}`,
      provider:      session.provider,
      isSandboxTest: isInternalMock(),
      kycData: {
        name:        kycData.name        || null,
        dob:         kycData.dob         || null,
        yearOfBirth: kycData.yearOfBirth || null,
        gender:      genderMap[kycData.gender] || kycData.gender || null,
        careOf:      kycData.careOf      || null,
        address:     kycData.address     || null,
        photo:       kycData.photo       || null,
        mobileHash:  kycData.mobileHash  || null,
        emailHash:   kycData.emailHash   || null,
      },
    };
  },

  /** Clean up expired sessions (called by scheduler). */
  async cleanupExpiredSessions() {
    const result = await prisma.aadhaarKycSession.updateMany({
      where: { status: { in: ['INITIATED', 'OTP_SENT'] }, expiresAt: { lt: new Date() } },
      data:  { status: 'EXPIRED' },
    });
    logger.info({ count: result.count }, '[KYC] Expired sessions cleaned up');
    return result.count;
  },
};

// ── Error mapping ─────────────────────────────────────────────────────────────

function mapProviderError(code) {
  const map = {
    INVALID_OTP:           'The OTP entered is incorrect. Please try again.',
    OTP_EXPIRED:           'The OTP has expired. Please request a new one.',
    OTP_COOLDOWN:          'OTP already sent. Please wait before requesting a new one.',
    MAX_ATTEMPTS_EXCEEDED: 'Maximum attempts exceeded. Please start a new verification.',
    LOCKED:                'Your Aadhaar is temporarily locked. Please try again later.',
    AADHAAR_NOT_FOUND:     'Verification failed. Please check your details and try again.',
    SERVICE_UNAVAILABLE:   'Verification service is temporarily unavailable. Please try again later.',
    VERIFICATION_FAILED:   'Verification failed. Please try again.',
  };
  return map[code] || 'Verification failed. Please try again.';
}

function categoriseError(code) {
  if (['INVALID_OTP', 'OTP_EXPIRED'].includes(code)) return 'OTP_ERROR';
  if (['MAX_ATTEMPTS_EXCEEDED', 'LOCKED'].includes(code)) return 'RATE_LIMIT';
  if (code === 'SERVICE_UNAVAILABLE') return 'PROVIDER_UNAVAILABLE';
  return 'UNKNOWN';
}

function getProviderErrorStatusCode(code, defaultStatus = 400) {
  if (code === 'SERVICE_UNAVAILABLE') return 503;
  if (code === 'OTP_COOLDOWN' || code === 'MAX_ATTEMPTS_EXCEEDED') return 429;
  if (code === 'INVALID_OTP') return 422;
  return defaultStatus;
}

export default kycService;
