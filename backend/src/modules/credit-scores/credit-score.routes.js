import { Router } from 'express';
import { z } from 'zod';
import creditScoreService, { CIBIL_CONSENT_VERSION } from './credit-score.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { idempotency } from '../../middlewares/idempotency.js';
import { PERMISSIONS } from '../../config/permissions.js';
import prisma from '../../config/database.js';
import { requireInBranch, branchOf } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser, requirePermission(PERMISSIONS.CREDIT_SCORE_VIEW));
router.param('customerId', requireInBranch((id, branchId) => prisma.customer.findFirst({ where: { id, branchId }, select: { id: true } })));

const manualSchema = z.object({
  consentGiven: z.literal(true, { error: 'Customer consent must be explicitly true' }),
  score: z.number().int().min(300).max(900),
  bureau: z.string().min(1),
  reportId: z.string().optional(),
  reportDate: z.string().optional(),
  accounts: z.number().int().optional(),
  activeAccounts: z.number().int().optional(),
  overdueAccounts: z.number().int().optional(),
});

// Only what staff typed; the form runs the same checks
const cibilSchema = z.object({
  name: z.string().min(1, 'Name is required').max(100, 'Name is too long'),
  pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid PAN, like ABCDE1234F'),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  gender: z.enum(['male', 'female'], { error: 'Select male or female, as on the bank or PAN records' }),
  consent: z.literal(true, { error: 'Customer consent is required' }),
  consentVersion: z.literal(CIBIL_CONSENT_VERSION, { error: 'The consent text has changed. Reload the page and ask again.' }),
  loanId: z.string().uuid('Select a loan from the list').optional(),
  recheckReason: z.string().min(10, 'Give a reason of at least 10 characters').max(300, 'Reason is too long').optional(),
}).strict();

const canCheck = requirePermission(PERMISSIONS.CREDIT_SCORE_CHECK);

// Switched off: no customer to tie the consent and score to, and the old providers must not be used for new checks
const switchedOff = () => { throw new AppError('This credit check is switched off. Use "Check CIBIL score" on a customer.', 410); };
router.post('/lookup', canCheck, switchedOff);
router.post('/customer/:customerId/request', canCheck, switchedOff);

// List all customers with their latest civil score
router.get('/', asyncHandler(async (req, res) => {
  const { search, page = '1', limit = '20' } = req.query;
  const result = await creditScoreService.listAll({
    search: search?.toString(),
    page: Math.max(parseInt(page) || 1, 1),
    limit: Math.min(Math.max(parseInt(limit) || 20, 1), 100),
    branchId: branchOf(req.user),
  });
  ApiResponse.success(res, result, 'Civil scores fetched');
}));

// CIBIL score from Surepass (sandbox): a hard inquiry on the customer's record
router.post('/customer/:customerId/cibil', canCheck, idempotency('cibil-check'), validate(cibilSchema), asyncHandler(async (req, res) => {
  const result = await creditScoreService.checkCibil(req.params.customerId, req.user.id, req.body);
  if (result.recentCheck) {
    return ApiResponse.error(res, `This customer was checked in the last ${result.days} days`, 409, { code: 'RECENT_CHECK', recent: result.recentCheck });
  }
  ApiResponse.success(res, result, result.status === 'SUCCESS' ? 'CIBIL score fetched' : 'No score available', 201);
}));

// Manual entry by officer
router.post('/customer/:customerId/manual', canCheck, validate(manualSchema), asyncHandler(async (req, res) => {
  const result = await creditScoreService.saveManualScore(req.params.customerId, req.user.id, req.body);
  ApiResponse.success(res, result, 'Credit score saved', 201);
}));

router.get('/customer/:customerId/history', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await creditScoreService.getHistory(req.params.customerId), 'Score history fetched');
}));

router.get('/customer/:customerId/latest', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await creditScoreService.getLatest(req.params.customerId), 'Latest score fetched');
}));

export default router;
