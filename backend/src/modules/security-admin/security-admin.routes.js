import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { paginationMeta } from '../../utils/pagination.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS, canActOn } from '../../config/permissions.js';
import { sendForcedLogoutEmail } from '../../services/email.service.js';
import { revokeSessions } from '../auth/session.service.js';
import { describeDevice, maskIp } from '../auth/device.js';
import { ONLINE_WINDOW_MS, eventView, findSuspicious, visibleUsersWhere } from './security-admin.service.js';

const router = Router();
router.use(authenticateUser);
const VIEW = requirePermission(PERMISSIONS.SECURITY_VIEW);
const MANAGE = requirePermission(PERMISSIONS.SECURITY_MANAGE);
const PAGE_SIZE = 50;

const userSelect = { select: { id: true, name: true, email: true, role: true } };

const loginsQuery = z.object({
  userId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  success: z.enum(['true', 'false']).optional(),
  ip: z.union([z.ipv4(), z.ipv6()]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});

router.get('/summary', VIEW, asyncHandler(async (req, res) => {
  const now = new Date();
  const hidden = req.user.role === 'SUPER_ADMIN' ? {} : { role: { not: 'SUPER_ADMIN' } };
  const [onlineNow, failed24h, lockedAccounts, suspicious] = await Promise.all([
    prisma.userSession.count({ where: { isRevoked: false, expiresAt: { gt: now }, lastSeenAt: { gte: new Date(now - ONLINE_WINDOW_MS) }, user: hidden } }),
    prisma.loginEvent.count({ where: { success: false, createdAt: { gte: new Date(now - 86_400_000) }, ...visibleUsersWhere(req.user.role) } }),
    prisma.user.count({ where: { lockedUntil: { gt: now }, deletedAt: null, ...hidden } }),
    findSuspicious(req.user.role, { days: 1, now }),
  ]);
  ApiResponse.success(res, { onlineNow, failed24h, lockedAccounts, suspicious24h: suspicious.length }, 'Security summary');
}));

router.get('/logins', VIEW, validate(loginsQuery, 'query'), asyncHandler(async (req, res) => {
  const { userId, from, to, success, ip } = req.query;
  const page = Number(req.query.page) || 1;
  const where = {
    ...visibleUsersWhere(req.user.role),
    ...(userId && { userId }),
    ...(success && { success: success === 'true' }),
    ...(ip && { ip }),
    ...((from || to) && { createdAt: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) } }),
  };
  const [rows, total] = await Promise.all([
    prisma.loginEvent.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { user: userSelect } }),
    prisma.loginEvent.count({ where }),
  ]);
  ApiResponse.paginated(res, rows.map((e) => eventView(e)), paginationMeta(total, page, PAGE_SIZE), 'Sign-in history fetched');
}));

router.get('/logins/suspicious', VIEW, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await findSuspicious(req.user.role), 'Suspicious sign-ins fetched');
}));

// Detail view is the only place the full IP and user agent are shown
router.get('/logins/:id', VIEW, asyncHandler(async (req, res) => {
  if (!/^\d{1,19}$/.test(req.params.id)) throw new AppError('Sign-in not found', 404);
  const e = await prisma.loginEvent.findFirst({
    where: { id: BigInt(req.params.id), ...visibleUsersWhere(req.user.role) },
    include: { user: userSelect },
  });
  if (!e) throw new AppError('Sign-in not found', 404);
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'LOGIN_EVENT_VIEWED', entity: 'LoginEvent', entityId: req.params.id, ipAddress: req.ip } }).catch(() => {});
  ApiResponse.success(res, eventView(e, { fullIp: true }), 'Sign-in fetched');
}));

router.get('/sessions/active', VIEW, asyncHandler(async (req, res) => {
  const now = new Date();
  const rows = await prisma.userSession.findMany({
    where: {
      isRevoked: false,
      expiresAt: { gt: now },
      lastSeenAt: { gte: new Date(now - ONLINE_WINDOW_MS) },
      ...(req.user.role === 'SUPER_ADMIN' ? {} : { user: { role: { not: 'SUPER_ADMIN' } } }),
    },
    orderBy: { lastSeenAt: 'desc' },
    take: 500,
    include: { user: userSelect },
  });
  ApiResponse.success(res, rows.map((s) => ({
    id: s.id,
    user: s.user,
    deviceLabel: s.deviceLabel || describeDevice(s.userAgent).label,
    ip: maskIp(s.ipAddress),
    city: s.city,
    authMethod: s.authMethod,
    createdAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    canForceLogout: s.user.id !== req.user.id && canActOn(req.user.role, s.user.role),
  })), 'Active sessions fetched');
}));

router.post('/users/:id/force-logout', MANAGE, asyncHandler(async (req, res) => {
  if (req.params.id === req.user.id) throw new AppError('Use "Log out other devices" on your own Security tab instead', 400);
  const target = await prisma.user.findFirst({ where: { id: req.params.id, deletedAt: null }, select: { id: true, name: true, email: true, role: true } });
  // Same answer for a missing user and one above the caller's rank
  if (!target || !canActOn(req.user.role, target.role)) throw new AppError('User not found', 404);

  const count = await revokeSessions({ userId: target.id }, { by: req.user.id, reason: 'FORCE_LOGOUT' });
  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'FORCE_LOGOUT', entity: 'User', entityId: target.id, ipAddress: req.ip, newValues: { sessionsRevoked: count } },
  }).catch(() => {});
  sendForcedLogoutEmail({ to: target.email, name: target.name, resetLink: `${config.cors.origins[0]}/forgot-password` }).catch(() => {});
  ApiResponse.success(res, { count }, `${target.name} was signed out of ${count} device${count === 1 ? '' : 's'}`);
}));

export default router;
