import { Router } from 'express';
import reportService from '../reports/report.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { branchOf } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser);

router.get('/', requirePermission(PERMISSIONS.DASHBOARD_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await reportService.getDashboard({ branchId: branchOf(req.user) }), 'Dashboard fetched');
}));

export default router;
