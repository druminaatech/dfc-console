import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../config/database.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';

const router = Router();
router.use(authenticateUser);

const KEYS = ['emailLoanUpdates', 'emailEmiReminders', 'emailCollections', 'emailReports'];
const DEFAULTS = { emailLoanUpdates: true, emailEmiReminders: true, emailCollections: false, emailReports: false };
const prefsSchema = z.object(Object.fromEntries(KEYS.map((k) => [k, z.boolean()]))).strict();
const pick = (row) => Object.fromEntries(KEYS.map((k) => [k, row[k]]));

router.get('/notification-prefs', asyncHandler(async (req, res) => {
  const row = await prisma.userNotificationPrefs.findUnique({ where: { userId: req.user.id } });
  ApiResponse.success(res, row ? pick(row) : DEFAULTS, 'Notification preferences fetched');
}));

router.put('/notification-prefs', validate(prefsSchema), asyncHandler(async (req, res) => {
  const row = await prisma.userNotificationPrefs.upsert({
    where: { userId: req.user.id },
    create: { userId: req.user.id, ...req.body },
    update: req.body,
  });
  ApiResponse.success(res, pick(row), 'Notification preferences saved');
}));

export default router;
