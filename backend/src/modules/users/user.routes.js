import { Router } from 'express';
import * as ctrl from './user.controller.js';
import { authenticateUser, requirePermission, requireRole } from '../../middlewares/auth.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

router.get('/',            requirePermission(PERMISSIONS.EMPLOYEE_VIEW), ctrl.list);
router.get('/me',          ctrl.getMe);
router.get('/:id',         requirePermission(PERMISSIONS.EMPLOYEE_VIEW), ctrl.getById);
router.patch('/:id/toggle', requireRole('SUPER_ADMIN', 'ADMIN'), ctrl.toggleActive);

export default router;
