import { Router } from 'express';
import { z } from 'zod';
import notificationService from './notification.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import emailService from '../../services/email.service.js';
import { pollingLimiter } from '../../middlewares/security.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { validate } from '../../middlewares/validate.js';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { branchOf, loanInBranch } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser);
router.use(pollingLimiter);

const manualSendSchema = z.object({
  emails: z.array(z.string().email()).min(1, 'At least one email is required'),
  subject: z.string().min(1).max(200),
  message: z.string().min(1).max(5000),
});

// Which email a loan's status allows; anything else (draft, rejected, closed...) sends nothing
const UNDER_REVIEW = ['NEW', 'PENDING_APPROVAL', 'CHANGES_REQUESTED', 'PENDING_VERIFICATION', 'UNDER_REVIEW'];
const APPROVED_OR_RUNNING = ['APPROVED', 'DISBURSEMENT_PENDING', 'DISBURSED', 'ACTIVE', 'OVERDUE'];

/** Email a customer their own loan's details. The loan, address and wording all come from the database, never the request. */
router.post('/send-email', requirePermission(PERMISSIONS.LOAN_VIEW), validate(z.object({ loanId: z.string().uuid() }).strict()), asyncHandler(async (req, res) => {
  const loan = await prisma.loan.findFirst({
    where: { id: req.body.loanId, deletedAt: null, ...loanInBranch(branchOf(req.user)) },
    select: { loanNo: true, status: true, amount: true, tenure: true, interestRate: true, customer: { select: { name: true, email: true } } },
  });
  if (!loan) throw new AppError('Loan not found', 404);
  if (!loan.customer?.email) throw new AppError('This customer has no email address on record', 400);
  const mail = { to: loan.customer.email, name: loan.customer.name, loanNumber: loan.loanNo, amount: loan.amount };
  if (UNDER_REVIEW.includes(loan.status)) await emailService.sendLoanSubmittedEmail(mail);
  else if (APPROVED_OR_RUNNING.includes(loan.status)) await emailService.sendLoanApprovedEmail({ ...mail, tenure: loan.tenure, interestRate: loan.interestRate });
  else throw new AppError('No email can be sent for a loan in this state', 400);
  ApiResponse.success(res, null, 'Email sent successfully');
}));

// Admin: send a manual notification email to one or more recipients
router.post('/send-manual', requirePermission(PERMISSIONS.AUDIT_VIEW), validate(manualSendSchema), asyncHandler(async (req, res) => {
  const results = await notificationService.sendManual({
    emails: req.body.emails,
    subject: req.body.subject,
    message: req.body.message,
    senderName: req.user.name,
  });
  ApiResponse.success(res, results, 'Manual notification sent');
}));

router.get('/me', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await notificationService.listForUser(req.user.id, req.query), 'Notifications fetched');
}));

router.patch('/me/:id/read', asyncHandler(async (req, res) => {
  await notificationService.markRead(req.params.id, req.user.id);
  ApiResponse.success(res, null, 'Marked as read');
}));

router.patch('/me/read-all', asyncHandler(async (req, res) => {
  await notificationService.markAllRead(req.user.id);
  ApiResponse.success(res, null, 'All notifications marked as read');
}));

router.get('/', requirePermission(PERMISSIONS.AUDIT_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await notificationService.listAll(req.query), 'Notifications fetched');
}));

export default router;
