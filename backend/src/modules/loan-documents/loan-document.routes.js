import { Router } from 'express';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { getCharges, getLoanData, logAction, getHistory, saveToVault, saveVerification } from './loan-document.controller.js';
import { logActionSchema, verificationSchema } from './loan-document.service.js';
import { PERMISSIONS } from '../../config/permissions.js';
import prisma from '../../config/database.js';
import { requireInBranch, loanInBranch } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser);
router.param('loanId', requireInBranch((id, branchId) => prisma.loan.findFirst({ where: { id, ...loanInBranch(branchId) }, select: { id: true } })));

// For the agreement on the new-loan screen, before the loan exists. Staff there may not be allowed to see Settings.
router.get('/charges',         requirePermission(PERMISSIONS.LOAN_VIEW),       getCharges);
router.get('/:loanId/data',    requirePermission(PERMISSIONS.DOCUMENT_VIEW),   getLoanData);
// Anyone who can open a document can print it, so anyone who can open one must leave a record
router.post('/:loanId/log',    requirePermission(PERMISSIONS.DOCUMENT_VIEW),   validate(logActionSchema), logAction);
router.get('/:loanId/history', requirePermission(PERMISSIONS.DOCUMENT_VIEW),   getHistory);
// The same right as editing the loan's guarantors and document details
router.put('/:loanId/verification', requirePermission(PERMISSIONS.LOAN_UPDATE), validate(verificationSchema), saveVerification);
router.post('/:loanId/vault',  requirePermission(PERMISSIONS.DOCUMENT_UPLOAD),  saveToVault);

export default router;
