import { Router } from 'express';
import reportController from './report.controller.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser, requirePermission(PERMISSIONS.REPORT_VIEW));

router.get('/transaction-history',  reportController.getTransactionHistory);
router.get('/cash-reconciliation',  reportController.getCashReconciliation);
router.get('/outstanding',          reportController.getOutstanding);
router.get('/portfolio-at-risk',    reportController.getPortfolioAtRisk);
router.get('/income',               reportController.getIncomeReport);
router.get('/disbursements',        reportController.getDisbursementReport);

export default router;
