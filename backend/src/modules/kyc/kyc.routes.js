import { Router } from 'express';
import { z } from 'zod';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import kycService from './kyc.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import config from '../../config/env.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser, requirePermission(PERMISSIONS.CUSTOMER_UPDATE));

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.isProduction ? 10 : 100,
  keyGenerator: (req) => `kyc:${req.user?.id}:${ipKeyGenerator(req.ip)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many OTP requests. Please try again in 15 minutes.' },
  skip: () => process.env.NODE_ENV === 'development',
});

const consentSchema = z.object({
  consentGiven: z.literal(true, { error: 'Explicit consent is required to proceed with Aadhaar e-KYC' }),
  customerId:   z.string().uuid().optional(),
});

const generateOtpSchema = z.object({
  aadhaar:    z.string().regex(/^\d{12}$/, 'Enter a valid 12-digit Aadhaar number'),
  consentId:  z.string().uuid('Invalid consent ID'),
  customerId: z.string().uuid().optional(),
});

const verifyOtpSchema = z.object({
  sessionId:  z.string().uuid('Invalid session ID'),
  otp:        z.string().regex(/^\d{6}$/, 'OTP must be exactly 6 digits'),
  customerId: z.string().uuid().optional(),
});

const resendOtpSchema = z.object({
  sessionId:  z.string().uuid('Invalid session ID'),
  customerId: z.string().uuid().optional(),
});

router.post('/aadhaar/consent', validate(consentSchema), asyncHandler(async (req, res) => {
  const result = await kycService.recordConsent({
    userId: req.user.id, customerId: req.body.customerId,
    consentGiven: req.body.consentGiven, ipAddress: req.ip, userAgent: req.headers['user-agent'],
  });
  ApiResponse.success(res, result, 'Consent recorded', 201);
}));

router.post('/aadhaar/generate-otp', otpLimiter, validate(generateOtpSchema), asyncHandler(async (req, res) => {
  const result = await kycService.generateOtp({
    aadhaar: req.body.aadhaar, consentId: req.body.consentId,
    userId: req.user.id, customerId: req.body.customerId,
    ipAddress: req.ip, userAgent: req.headers['user-agent'],
  });
  ApiResponse.success(res, result, 'OTP sent to registered mobile number', 200);
}));

router.post('/aadhaar/resend-otp', otpLimiter, validate(resendOtpSchema), asyncHandler(async (req, res) => {
  const result = await kycService.resendOtp({
    sessionId: req.body.sessionId, userId: req.user.id,
    customerId: req.body.customerId, ipAddress: req.ip, userAgent: req.headers['user-agent'],
  });
  ApiResponse.success(res, result, 'OTP resent to registered mobile number', 200);
}));

router.post('/aadhaar/verify-otp', otpLimiter, validate(verifyOtpSchema), asyncHandler(async (req, res) => {
  const result = await kycService.verifyOtp({
    sessionId: req.body.sessionId, otp: req.body.otp,
    userId: req.user.id, customerId: req.body.customerId,
  });
  ApiResponse.success(res, result, 'Aadhaar e-KYC verified successfully', 200);
}));

export default router;
