import { Router } from 'express';
import { z } from 'zod';
import authController from './auth.controller.js';
import { validate } from '../../middlewares/validate.js';
import { authenticateUser, requireRole } from '../../middlewares/auth.js';
import { authLimiter, loginLimiter, loginIpLimiter, passwordCheckLimiter } from '../../middlewares/security.js';
import { requireCsrfToken } from '../../middlewares/csrf.js';
import enforceJsonContentType from '../../middlewares/contentType.js';

const router = Router();

const registerSchema = z.object({
  name:     z.string().min(2).max(100),
  email:    z.string().email(),
  password: z.string().min(8).max(100),
  phone:    z.string().regex(/^\d{10}$/).optional(),
  dob:      z.string().optional(), // required: the service answers with the age rule's own message
  role:     z.enum(['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'COLLECTION_AGENT', 'ACCOUNTANT', 'VIEWER', 'MANAGER', 'EMPLOYEE', 'USER']).optional(),
});

const loginSchema = z.object({
  email:        z.string().email(),
  password:     z.string().min(1).max(256),
  totpCode:     z.string().regex(/^\d{6}$/).optional(),
  recoveryCode: z.string().min(10).max(20).optional(),
});

// argon2id has no 72-byte limit; 128 keeps hashing cost bounded
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword:     z.string().min(8).max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  token:       z.string().min(1).max(2000),
  newPassword: z.string().min(8).max(100),
});

const assignRoleSchema = z.object({
  userId: z.string().uuid(),
  role:   z.enum(['SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'COLLECTION_AGENT', 'ACCOUNTANT', 'VIEWER', 'MANAGER', 'EMPLOYEE', 'USER']),
});

// Rate limits sit on the credential routes only. A router-wide limiter keyed by IP + email put every
// signed-in call without an email (profile, refresh, logout) into one 5-per-15-min bucket per IP → 429s.
// HTML forms cannot send application/json without a CORS preflight → blocks login CSRF via form posts
router.use(enforceJsonContentType);

// Creates a staff account with a chosen role, so only an admin may call it (it used to be public)
router.post('/register', authenticateUser, requireRole('SUPER_ADMIN', 'ADMIN'), validate(registerSchema), authController.register);
router.post('/login',    loginIpLimiter, loginLimiter, validate(loginSchema), authController.login);
// Only cookie-authenticated endpoint → requires session-bound X-CSRF-Token
router.post('/refresh',  requireCsrfToken, authController.refreshToken);

router.post('/logout',     authenticateUser, authController.logout);
router.post('/logout-all', authenticateUser, authController.logoutAll);

router.get('/profile',  authenticateUser, authController.getProfile);
router.post('/change-password', authenticateUser, passwordCheckLimiter, validate(changePasswordSchema), authController.changePassword);
router.post('/forgot-password', authLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password',  authLimiter, validate(resetPasswordSchema),  authController.resetPassword);

// Role assignment — SUPER_ADMIN and ADMIN only
router.post(
  '/assign-role',
  authenticateUser,
  requireRole('SUPER_ADMIN', 'ADMIN'),
  validate(assignRoleSchema),
  authController.assignRole,
);

export default router;
