import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../config/database.js';
import service, { CONSENT_VERSION } from './credit-report.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { idempotency } from '../../middlewares/idempotency.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { requireInBranch, branchOf } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser, requirePermission(PERMISSIONS.CREDIT_REPORT_VIEW));
router.param('customerId', requireInBranch((id, branchId) => prisma.customer.findFirst({ where: { id, branchId }, select: { id: true } })));

// Exactly what staff confirmed on screen; the form runs the same checks
const fetchSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid PAN, like ABCDE1234F'),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
  gender: z.enum(['male', 'female'], { error: 'Select male or female, as on the PAN records' }),
  userEmail: z.string().trim().email('Enter a valid email').max(254).optional().or(z.literal('').transform(() => undefined)),
  consent: z.literal('Y', { error: 'The customer must give consent first' }),
  consentVersion: z.literal(CONSENT_VERSION, { error: 'The consent text has changed. Reload the page and ask again.' }),
}).strict();

router.get('/', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await service.listRecent(branchOf(req.user)), 'Recent credit reports');
}));

router.get('/customer/:customerId', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await service.listForCustomer(req.params.customerId), 'Credit reports');
}));

// A bureau enquiry: one per confirmed click (idempotency key), never retried by the server
router.post('/customer/:customerId', requirePermission(PERMISSIONS.CREDIT_REPORT_CHECK), idempotency('cibil-pdf'), validate(fetchSchema),
  asyncHandler(async (req, res) => {
    const report = await service.fetchReport(req.params.customerId, req.user.id, req.body, req.ip);
    ApiResponse.success(res, report, report.hasPdf ? 'Credit report fetched' : 'Score fetched, but the PDF could not be saved', 201);
  }));

router.get('/:id/pdf', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await service.pdfLink(req.params.id, req.user, branchOf(req.user), req.ip), 'PDF link');
}));

export default router;
