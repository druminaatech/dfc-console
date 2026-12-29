import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../config/database.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { authenticateUser } from '../../middlewares/auth.js';
import { passwordCheckLimiter } from '../../middlewares/security.js';
import { validate } from '../../middlewares/validate.js';
import { revokeSessions } from './session.service.js';
import twoFactorService from './twofa.service.js';
import { describeDevice, maskIp } from './device.js';

// Mounted at /auth ahead of the auth router, with auth per route (this router also sees /auth/login).
const router = Router();
const auth = authenticateUser;

const sessionView = (s, currentId) => ({
  id: s.id,
  deviceLabel: s.deviceLabel || describeDevice(s.userAgent).label,
  deviceKind: describeDevice(s.userAgent).kind,
  city: s.city,
  ip: maskIp(s.ipAddress),
  createdAt: s.createdAt,
  lastSeenAt: s.lastSeenAt,
  authMethod: s.authMethod,
  isCurrent: s.id === currentId,
  isNewDevice: s.isNewDevice,
});

const activeWhere = (userId) => ({ userId, isRevoked: false, expiresAt: { gt: new Date() } });

router.get('/sessions/mine', auth, asyncHandler(async (req, res) => {
  const rows = await prisma.userSession.findMany({ where: activeWhere(req.user.id), orderBy: { lastSeenAt: 'desc' }, take: 50 });
  ApiResponse.success(res, rows.map((s) => sessionView(s, req.user.sessionId)), 'Sessions fetched');
}));

router.post('/sessions/revoke-others', auth, asyncHandler(async (req, res) => {
  const count = await revokeSessions(
    { userId: req.user.id, id: { not: req.user.sessionId } },
    { by: req.user.id, reason: 'USER_REVOKED_OTHERS' },
  );
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SESSIONS_REVOKED', entity: 'User', entityId: req.user.id, ipAddress: req.ip, newValues: { count } } }).catch(() => {});
  ApiResponse.success(res, { count }, count ? `Signed out ${count} other device${count === 1 ? '' : 's'}` : 'No other devices were signed in');
}));

// Someone else's session id answers 404, the same as one that doesn't exist
router.delete('/sessions/:id', auth, asyncHandler(async (req, res) => {
  const count = await revokeSessions({ id: req.params.id, userId: req.user.id }, { by: req.user.id, reason: 'USER_REVOKED' });
  if (!count) throw new AppError('Session not found', 404);
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SESSION_REVOKED', entity: 'UserSession', entityId: req.params.id, ipAddress: req.ip } }).catch(() => {});
  ApiResponse.success(res, { current: req.params.id === req.user.sessionId }, 'Device signed out');
}));

router.get('/logins/mine', auth, asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
  const rows = await prisma.loginEvent.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: limit });
  ApiResponse.success(res, rows.map((e) => ({
    id: String(e.id),
    success: e.success,
    // Coarse reason only: the user sees "wrong password" vs "wrong code", nothing internal
    failureReason: e.success ? null : e.failureReason === 'BAD_SECOND_FACTOR' ? 'Wrong verification code' : 'Wrong password or locked',
    deviceLabel: describeDevice(e.userAgent).label,
    city: e.city,
    ip: maskIp(e.ip),
    isNewDevice: e.isNewDevice,
    createdAt: e.createdAt,
  })), 'Sign-in activity fetched');
}));

// ── Two-factor authentication ────────────────────────────────────────────────
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });
const confirmSchema = z.object({ password: z.string().min(1).max(256), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });

router.get('/2fa/status', auth, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await twoFactorService.status(req.user.id), '2FA status');
}));

router.post('/2fa/setup', auth, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await twoFactorService.setup(req.user), 'Scan the QR code with your authenticator app');
}));

router.post('/2fa/enable', auth, passwordCheckLimiter, validate(codeSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await twoFactorService.enable(req.user, req.body.code, req.ip), 'Two-factor authentication is on');
}));

// New codes are shown once in this response. There is deliberately no endpoint that lists existing codes.
router.post('/2fa/recovery-codes/regenerate', auth, passwordCheckLimiter, validate(confirmSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await twoFactorService.regenerateRecoveryCodes(req.user, req.body, req.ip), 'New recovery codes created');
}));

router.post('/2fa/disable', auth, passwordCheckLimiter, validate(confirmSchema), asyncHandler(async (req, res) => {
  await twoFactorService.disable(req.user, req.body, req.ip);
  ApiResponse.success(res, null, 'Two-factor authentication is off');
}));

export default router;
