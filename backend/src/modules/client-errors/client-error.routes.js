import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import config from '../../config/env.js';
import { validate } from '../../middlewares/validate.js';
import { logger } from '../../utils/logger.js';
import ApiResponse from '../../utils/apiResponse.js';

const router = Router();

// Public endpoint (logged-out visitors hit 404s too), so keep it cheap to abuse-proof
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many reports. Please try again later.' },
});

const brokenLinkSchema = z.object({
  path: z.string().trim().min(1).max(500).startsWith('/'),
  referrer: z.string().trim().max(500).optional(),
});

/** Who reported it, when signed in. Never throws: an expired/missing token just means "anonymous". */
export const reporterFrom = (req) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const d = jwt.verify(header.slice(7), config.jwt.accessSecret, { algorithms: ['HS256'] });
    return d.userId ? { userId: d.userId, role: d.role ?? null } : null;
  } catch {
    return null;
  }
};

// POST /api/v1/client-errors/broken-link — "Report broken link" on the 404 page
router.post('/broken-link', reportLimiter, validate(brokenLinkSchema), (req, res) => {
  logger.warn({
    event: 'BROKEN_LINK',
    path: req.body.path,
    referrer: req.body.referrer || null,
    user: reporterFrom(req),
    ip: req.ip,
    userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
  }, 'Broken link reported');
  ApiResponse.success(res, null, 'Broken link reported', 201);
});

export default router;
