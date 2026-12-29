import { Router } from 'express';
import { z } from 'zod';
import * as ctrl from './emi.controller.js';
import { authenticateUser, requirePermission, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { idempotency } from '../../middlewares/idempotency.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { collectSchema, calendarQuerySchema, paymentListQuerySchema } from '../../validators/payment.validator.js';

const router = Router();
router.use(authenticateUser);

const reverseSchema = z.object({ reason: z.string().min(5).max(500) });
const waiveSchema   = z.object({ note:   z.string().min(5).max(500) });

router.get('/calendar',      requirePermission(PERMISSIONS.EMI_VIEW), validate(calendarQuerySchema, 'query'), ctrl.getCalendar);
router.get('/upcoming',      requirePermission(PERMISSIONS.EMI_VIEW), ctrl.getUpcoming);
router.get('/overdue',       requirePermission(PERMISSIONS.EMI_VIEW), ctrl.getOverdue);
router.get('/today',         requirePermission(PERMISSIONS.EMI_VIEW), ctrl.getTodayCollections);
router.get('/loan/:loanId',  requirePermission(PERMISSIONS.EMI_VIEW), ctrl.getByLoan);
router.get('/payments',      requirePermission(PERMISSIONS.PAYMENT_VIEW), validate(paymentListQuerySchema, 'query'), ctrl.listPayments);

router.post('/:id/collect',
  requirePermission(PERMISSIONS.EMI_COLLECT),
  idempotency('emi-collect'),
  validate(collectSchema),
  ctrl.collectPayment,
);
router.post('/payments/:paymentId/reverse',
  requirePermission(PERMISSIONS.PAYMENT_REFUND),
  validate(reverseSchema),
  ctrl.reversePayment,
);
router.post('/:id/waive-late-fee',
  requireRole('SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'),
  validate(waiveSchema),
  ctrl.waiveLateFee,
);

// Receipt actions
router.get('/payments/:paymentId/receipt',       requirePermission(PERMISSIONS.EMI_VIEW),    ctrl.getPaymentReceipt);
router.get('/payments/:paymentId/receipt/pdf',   requirePermission(PERMISSIONS.EMI_VIEW),    ctrl.downloadReceipt);
router.post('/payments/:paymentId/receipt/resend', requirePermission(PERMISSIONS.EMI_COLLECT), ctrl.resendReceiptEmail);

export default router;
