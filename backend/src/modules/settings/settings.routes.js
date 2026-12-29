import { Router } from 'express';
import { z } from 'zod';
import settingsService from './settings.service.js';
import settingsChangeService from './settings-change.service.js';
import { SETTING_SCHEMAS } from './settings.schema.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission, requireRole } from '../../middlewares/auth.js';
import { passwordCheckLimiter } from '../../middlewares/security.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const VIEW = requirePermission(PERMISSIONS.SETTINGS_VIEW);
const REVIEWERS = requireRole('SUPER_ADMIN', 'ADMIN');
const CHANGE = [requirePermission(PERMISSIONS.SETTINGS_UPDATE), REVIEWERS];

const bulkSchema = z.object({
  settings: z.array(z.object({ key: z.string().min(1).max(100), value: z.string().max(100) })).min(1).max(40), // 5 general rules + 3 per loan type
});
const upsertSchema = z.object({ value: z.string().max(100) });
const approveSchema = z.object({ password: z.string().min(1).max(256) });
const rejectSchema = z.object({ reason: z.string().trim().max(300).optional() });
const previewSchema = z.object({ startDate: SETTING_SCHEMAS['lateFee.startDate'].refine(Boolean, 'Choose a date'), graceDays: z.coerce.number().int().min(0).max(999).default(0) });

// Every known setting is a Loan Rule, so saving creates a proposal that another admin approves.
const propose = async (req, res, changes) => {
  const request = await settingsChangeService.propose(changes, req.user, req.ip);
  ApiResponse.success(res, request, 'Sent for approval by another administrator', 202);
};

router.get('/', VIEW, asyncHandler(async (_req, res) => {
  ApiResponse.success(res, await settingsService.getAll(), 'Settings fetched');
}));

router.post('/bulk', ...CHANGE, validate(bulkSchema), asyncHandler((req, res) => propose(req, res, req.body.settings)));

router.get('/change-requests', VIEW, asyncHandler(async (req, res) => {
  const status = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(req.query.status) ? req.query.status : undefined;
  ApiResponse.success(res, await settingsChangeService.list({ status }), 'Change requests fetched');
}));

router.post('/change-requests/:id/approve', ...CHANGE, passwordCheckLimiter, validate(approveSchema), asyncHandler(async (req, res) => {
  await settingsChangeService.approve(req.params.id, req.user, req.body.password, req.ip);
  ApiResponse.success(res, null, 'Approved. The new rules apply from the next hourly check.');
}));

router.post('/change-requests/:id/reject', ...CHANGE, validate(rejectSchema), asyncHandler(async (req, res) => {
  await settingsChangeService.reject(req.params.id, req.user, req.body.reason, req.ip);
  ApiResponse.success(res, null, 'Change rejected');
}));

router.post('/change-requests/:id/cancel', ...CHANGE, asyncHandler(async (req, res) => {
  await settingsChangeService.cancel(req.params.id, req.user, req.ip);
  ApiResponse.success(res, null, 'Change cancelled');
}));

router.get('/late-fee/preview', VIEW, validate(previewSchema, 'query'), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await settingsChangeService.previewStartDate(req.query.startDate, req.query.graceDays), 'Preview ready');
}));

// Keep the /:key routes last so they don't shadow the fixed paths above
router.get('/:key', VIEW, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await settingsService.get(req.params.key), 'Setting fetched');
}));

router.put('/:key', ...CHANGE, validate(upsertSchema), asyncHandler((req, res) => propose(req, res, [{ key: req.params.key, value: req.body.value }])));

export default router;
