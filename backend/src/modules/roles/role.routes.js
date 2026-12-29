import { Router } from 'express';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { ALL_PERMISSION_NAMES, ROLE_PERMISSIONS } from '../../config/permissions.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const ROLES = [
  'SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER',
  'COLLECTION_AGENT', 'ACCOUNTANT', 'VIEWER',
  'MANAGER', 'EMPLOYEE', 'USER',
];

router.get('/', requirePermission(PERMISSIONS.ROLE_VIEW), asyncHandler(async (_req, res) => {
  ApiResponse.success(res, ROLES.map((r) => ({ name: r, permissions: ROLE_PERMISSIONS[r] || [] })), 'Roles fetched');
}));

router.get('/permissions', requirePermission(PERMISSIONS.ROLE_VIEW), asyncHandler(async (_req, res) => {
  ApiResponse.success(res, ALL_PERMISSION_NAMES.map((p) => ({ name: p })), 'Permissions fetched');
}));

export default router;
