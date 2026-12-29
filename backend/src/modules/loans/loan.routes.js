import { Router } from 'express';
import { z } from 'zod';
import * as ctrl from './loan.controller.js';
import { authenticateUser, requirePermission, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { generateLoanNo } from '../../utils/idGenerator.js';
import { requireInBranch, loanInBranch } from '../../utils/branchScope.js';
import loanService, { canEditLoan } from './loan.service.js';
import { receiveFile, saveFile, removeFile, fileUrl } from '../loan-drafts/loan-files.js';
import { disburseSchema } from '../../validators/loan.validator.js';
import { forecloseSchema } from './foreclosure.service.js';
import { writeOffReasonSchema } from './write-off.service.js';

const router = Router();
router.use(authenticateUser);
router.param('id', requireInBranch((id, branchId) => prisma.loan.findFirst({ where: { id, ...loanInBranch(branchId) }, select: { id: true } })));

const createSchema = z.object({
  customerId: z.string().uuid(),
  loanTypeId: z.string().uuid().optional(),
  loanCategory: z.enum(['GOLD', 'PERSONAL', 'VEHICLE', 'BUSINESS', 'EDUCATION', 'HOME', 'AGRICULTURE']).default('PERSONAL'),
  interestType: z.enum(['FLAT', 'REDUCING']).default('REDUCING'),
  amount: z.number().positive(),
  interestRate: z.number().positive().max(100),
  tenure: z.number().int().positive(),
  loanDate: z.coerce.date().optional(),
  repaymentInterval: z.enum(['DAYS_7', 'DAYS_15', 'MONTHLY']).default('MONTHLY'),
  // File Charges is the processing fee; extra charges are kept separate. Zero is fine, negative is not.
  processingFee: z.number().min(0).default(0),
  extraCharges: z.number().min(0).default(0),
  receiverName: z.string().trim().min(2).max(100).optional(),
  receiverMobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number').optional(),
  receiverBank: z.string().trim().max(100).optional(),
  receiverAccount: z.string().trim().max(50).optional(),
  receiverIfsc: z.string().trim().max(20).optional(),
  insuranceAmount: z.number().min(0).default(0),
  purpose: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
  // Handling employee (a user id); defaults to the logged-in user when omitted
  createdBy: z.string().uuid().optional(),
  // Due date of the first EMI; the schedule is built from it at disbursement
  emiStartDate: z.coerce.date().optional(),
  securityType: z.string().max(100).optional(),
  securityDesc: z.string().max(1000).optional(),
  securityValue: z.number().min(0).optional(),
  securityData: z.record(z.string(), z.string().max(300)).optional(),
});

// Creating a loan also needs the agreement to have been accepted (who and when are recorded by the service)
const createWithTermsSchema = createSchema.extend({
  termsAccepted: z.literal(true, { error: 'The loan agreement must be accepted' }),
  termsLanguage: z.enum(['en', 'gu']).default('en'),
  termsVersion: z.string().max(30).optional(),
});

const rejectSchema = z.object({ reason: z.string().min(5).max(500) });
const releaseCollateralSchema = z.object({
  releasedTo: z.string().trim().min(2).max(100),
  note: z.string().trim().max(500).optional(),
});

// The number the next loan will most likely get (shown on the form; the real one is fixed when it is saved)
router.get('/next-id', requirePermission(PERMISSIONS.LOAN_CREATE), asyncHandler(async (_req, res) => {
  ApiResponse.success(res, { loanNo: await generateLoanNo() }, 'Next Loan ID');
}));

router.post('/', requirePermission(PERMISSIONS.LOAN_CREATE), validate(createWithTermsSchema), ctrl.create);
router.get('/', requirePermission(PERMISSIONS.LOAN_VIEW), ctrl.getAll);
router.get('/:id', requirePermission(PERMISSIONS.LOAN_VIEW), ctrl.getById);
router.put('/:id', requirePermission(PERMISSIONS.LOAN_UPDATE), validate(createSchema.partial()), ctrl.update);
router.delete('/:id', requireRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'), ctrl.deleteLoan);
router.post('/:id/submit', requirePermission(PERMISSIONS.LOAN_UPDATE), ctrl.submit);
router.post('/:id/approve', requirePermission(PERMISSIONS.LOAN_APPROVE), ctrl.approve);
router.post('/:id/reject', requirePermission(PERMISSIONS.LOAN_REJECT), validate(rejectSchema), ctrl.reject);
router.post('/:id/request-changes', requirePermission(PERMISSIONS.LOAN_APPROVE), validate(rejectSchema), ctrl.requestChanges);
router.post('/:id/disbursement-pending', requirePermission(PERMISSIONS.LOAN_APPROVE), ctrl.markDisbursementPending);
router.post('/:id/disburse', requirePermission(PERMISSIONS.LOAN_DISBURSE), validate(disburseSchema), ctrl.disburse);
router.post('/:id/cancel', requireRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'), ctrl.cancel);
router.get('/:id/foreclosure-quote', requirePermission(PERMISSIONS.LOAN_VIEW), ctrl.getForeclosureQuote);
router.post('/:id/collateral/release', requirePermission(PERMISSIONS.LOAN_UPDATE), validate(releaseCollateralSchema), ctrl.releaseCollateral);
router.post('/:id/foreclose',requireRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'), validate(forecloseSchema), ctrl.foreclose);
router.post('/:id/write-off/request', requireRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'), validate(writeOffReasonSchema), ctrl.requestWriteOff);
router.post('/:id/write-off/approve', requireRole('SUPER_ADMIN', 'ADMIN'), ctrl.approveWriteOff);
router.post('/:id/write-off/reject', requireRole('SUPER_ADMIN', 'ADMIN'), validate(writeOffReasonSchema), ctrl.rejectWriteOff);
// Security deposit / receiver documents of an existing loan
const loanScope = async (req, { editable }) => {
  const loan = await prisma.loan.findFirst({ where: { id: req.params.id, deletedAt: null }, select: { id: true, loanNo: true, customerId: true, status: true, updatedBy: true } });
  if (!loan) throw new AppError('Loan not found', 404);
  if (editable && !canEditLoan(loan, req.user.id)) throw new AppError('Documents cannot be changed while the loan is with the reviewer or after approval stage', 400);
  return loan;
};
// A document swapped on an approved loan is an edit after approval: it goes back for review, like any other edit
const reReview = (loan, userId) => (loan.status === 'APPROVED' ? loanService.update(loan.id, {}, userId) : null);

router.post('/:id/documents', requirePermission(PERMISSIONS.LOAN_UPDATE), receiveFile, asyncHandler(async (req, res) => {
  const loan = await loanScope(req, { editable: true });
  const doc = await saveFile({ scope: { loan }, kind: String(req.body.kind || ''), file: req.file, userId: req.user.id, ip: req.ip });
  await reReview(loan, req.user.id);
  ApiResponse.success(res, doc, 'Document uploaded', 201);
}));
router.delete('/:id/documents/:docId', requirePermission(PERMISSIONS.LOAN_UPDATE), asyncHandler(async (req, res) => {
  const loan = await loanScope(req, { editable: true });
  await removeFile({ scope: { loan }, docId: req.params.docId, userId: req.user.id });
  await reReview(loan, req.user.id);
  ApiResponse.success(res, null, 'Document removed');
}));
router.get('/:id/documents/:docId/url', requirePermission(PERMISSIONS.LOAN_VIEW), requirePermission(PERMISSIONS.DOCUMENT_DOWNLOAD), asyncHandler(async (req, res) => {
  const loan = await loanScope(req, { editable: false });
  ApiResponse.success(res, await fileUrl({ scope: { loan }, docId: req.params.docId, userId: req.user.id, ip: req.ip }), 'Document link generated');
}));

router.get('/:id/status-history', requirePermission(PERMISSIONS.LOAN_VIEW), ctrl.getStatusHistory);

export default router;
