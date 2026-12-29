import jwt from 'jsonwebtoken';
import asyncHandler from '../utils/asyncHandler.js';
import AppError from '../utils/appError.js';
import prisma from '../config/database.js';
import config from '../config/env.js';
import { ROLE_PERMISSIONS, TWO_FACTOR_ROLES } from '../config/permissions.js';
import { isSessionActive } from '../modules/auth/session.service.js';

// Until an admin finishes 2FA setup, only these API paths answer.
const SETUP_ALLOWED = /^\/api\/v1\/auth\/(2fa\/(setup|enable|status)|profile|logout)(\/|\?|$)/;

/**
 * Verifies Bearer access token, loads fresh user + permissions from DB.
 * Attaches req.user = { id, email, name, role, branchId, isActive, permissions[] }
 */
export const authenticateUser = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) throw new AppError('Access token required', 401);

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, config.jwt.accessSecret, { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw new AppError('Access token expired', 401);
    throw new AppError('Invalid access token', 401);
  }

  if (!decoded.userId) throw new AppError('Malformed token payload', 401);
  // Tokens issued before sessions were tracked carry no sid: the user signs in again once.
  if (!(await isSessionActive(decoded.sid, decoded.userId))) throw new AppError('Session expired. Please sign in again.', 401);

  // Always load from DB — ensures deactivated/role-changed users are rejected immediately
  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
    select: {
      id: true, email: true, name: true, role: true,
      branchId: true, isActive: true, deletedAt: true,
      userPermissions: {
        select: { permission: { select: { name: true } } },
      },
      totp: { select: { enabledAt: true } },
    },
  });

  if (!user || !user.isActive || user.deletedAt) {
    throw new AppError('User not found or deactivated', 401);
  }

  const twoFactorSetupRequired = TWO_FACTOR_ROLES.includes(user.role) && !user.totp?.enabledAt;
  if (twoFactorSetupRequired && !SETUP_ALLOWED.test(req.originalUrl || '')) {
    throw new AppError('Set up two-factor authentication to continue', 403, { code: 'TWO_FACTOR_SETUP_REQUIRED' });
  }

  const dbPermissions = user.userPermissions.map((up) => up.permission.name);
  const rolePermissions = ROLE_PERMISSIONS[user.role] || [];
  const permissions = [...new Set([...dbPermissions, ...rolePermissions])];

  req.user = {
    id:          user.id,
    email:       user.email,
    name:        user.name,
    role:        user.role,
    branchId:    user.branchId,
    isActive:    user.isActive,
    permissions,
    sessionId:   decoded.sid,
    twoFactorSetupRequired,
  };

  next();
});

// Backward-compat alias
export const authenticate = authenticateUser;

/**
 * Require one of the given roles.
 * @param {...string} roles
 */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(new AppError('Authentication required', 401));
  if (!roles.includes(req.user.role)) {
    return next(new AppError('Insufficient role', 403));
  }
  next();
};

/**
 * Require a specific permission (checked against DB-loaded permissions).
 * SUPER_ADMIN bypasses all permission checks.
 * @param {string} permission
 */
export const requirePermission = (permission) => (req, _res, next) => {
  if (!req.user) return next(new AppError('Authentication required', 401));
  if (req.user.role === 'SUPER_ADMIN') return next();
  if (!req.user.permissions.includes(permission)) {
    return next(new AppError(`Permission denied: ${permission}`, 403));
  }
  next();
};

/**
 * Enforce branch-level isolation.
 * SUPER_ADMIN and ADMIN can access any branch.
 * Everyone else can only access their own branch.
 *
 * Reads branchId from: req.params.branchId || req.query.branchId || req.body.branchId
 */
export const requireBranchAccess = (req, _res, next) => {
  if (!req.user) return next(new AppError('Authentication required', 401));

  const { role, branchId: userBranch } = req.user;

  // Super admins and admins see everything
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') return next();

  const requestedBranch =
    req.params.branchId || req.query.branchId || req.body?.branchId;

  // If no branch filter is requested, scope to user's own branch automatically
  if (!requestedBranch) {
    if (userBranch) req.branchFilter = userBranch;
    return next();
  }

  if (requestedBranch !== userBranch) {
    return next(new AppError('Access denied: cross-branch access not allowed', 403));
  }

  next();
};
