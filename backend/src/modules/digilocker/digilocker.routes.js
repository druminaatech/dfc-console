import { Router } from 'express';
import { z } from 'zod';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import digilockerService, { CONSENT_VERSION, SESSION_ID } from './digilocker.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import config from '../../config/env.js';

const router = Router();
router.use(authenticateUser, requirePermission(PERMISSIONS.CUSTOMER_CREATE));
// Answers hold a short-lived link or Aadhaar details
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const sessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.isProduction ? 10 : 100,
  keyGenerator: (req) => `digilocker:${req.user?.id}:${ipKeyGenerator(req.ip)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many DigiLocker requests. Please try again in 15 minutes.' },
  skip: () => process.env.NODE_ENV === 'development',
});

const initiateSchema = z.object({
  draftId: z.guid(),
  consentVersion: z.literal(CONSENT_VERSION, 'The customer must agree first. Refresh the page if the box is already ticked.'),
  newUser: z.boolean(),
  // Back to this app only: DigiLocker must not send a customer on to a site we do not run
  redirectUrl: z.string().url().refine(
    (u) => config.cors.origins.some((o) => u === o || u.startsWith(`${o}/`)),
    'Redirect URL must be on this app',
  ),
});
const sessionParams = validate(z.object({ sessionId: z.string().regex(SESSION_ID) }), 'params');
const confirmSchema = z.object({ mismatchChecked: z.boolean().default(false) });

// POST /api/v1/digilocker/sessions — start, after the customer agreed
router.post('/sessions', sessionLimiter, validate(initiateSchema), asyncHandler(async (req, res) => {
  const { draftId, newUser, redirectUrl } = req.body;
  const result = await digilockerService.initiateSession({ userId: req.user.id, draftId, newUser, redirectUrl });
  ApiResponse.success(res, result, 'DigiLocker session initiated', 201);
}));

// GET /api/v1/digilocker/sessions/:sessionId/status
router.get('/sessions/:sessionId/status', sessionParams, asyncHandler(async (req, res) => {
  const result = await digilockerService.getSessionStatus({ sessionId: req.params.sessionId, userId: req.user.id });
  ApiResponse.success(res, result, 'Session status fetched');
}));

// GET /api/v1/digilocker/sessions/:sessionId/review — details and photo for the staff member's check
router.get('/sessions/:sessionId/review', sessionParams, asyncHandler(async (req, res) => {
  const result = await digilockerService.getReview({ sessionId: req.params.sessionId, userId: req.user.id });
  ApiResponse.success(res, result, 'Details fetched');
}));

// POST /api/v1/digilocker/sessions/:sessionId/confirm — staff checked the details: KYC becomes verified
router.post('/sessions/:sessionId/confirm', sessionParams, validate(confirmSchema), asyncHandler(async (req, res) => {
  const result = await digilockerService.confirm({
    sessionId: req.params.sessionId, userId: req.user.id, mismatchChecked: req.body.mismatchChecked,
  });
  ApiResponse.success(res, result, 'KYC verified');
}));

export default router;
