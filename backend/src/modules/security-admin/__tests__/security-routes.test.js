/**
 * Own sessions (/auth/...) and admin login activity (/admin/...). Signed-in user comes from a test header.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = {
  user: { findFirst: jest.fn() },
  userSession: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
  loginEvent: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), count: jest.fn().mockResolvedValue(0) },
  auditLog: { create: jest.fn().mockResolvedValue({}) },
};
const revokeSessions = jest.fn();
const sendForcedLogoutEmail = jest.fn(async () => {});

jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../config/env.js', () => ({ default: { cors: { origins: ['http://app'] }, rateLimit: {}, isProduction: false } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendForcedLogoutEmail, sendTwoFactorChangedEmail: jest.fn() }));
jest.unstable_mockModule('../../auth/session.service.js', () => ({ revokeSessions }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = JSON.parse(req.get('x-test-user')); next(); },
  requirePermission: (p) => (req, _res, next) =>
    (req.user.role === 'SUPER_ADMIN' || req.user.permissions.includes(p) ? next() : next(Object.assign(new Error('no'), { statusCode: 403 }))),
}));

const { default: adminRoutes } = await import('../security-admin.routes.js');
const { default: accountRoutes } = await import('../../auth/account-security.routes.js');

const app = express();
app.use(express.json());
app.use('/auth', accountRoutes);
app.use('/admin', adminRoutes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const ADMIN = { id: 'admin-1', role: 'ADMIN', permissions: ['security.view', 'security.manage'], sessionId: 'sid-admin' };
const SUPER = { id: 'super-1', role: 'SUPER_ADMIN', permissions: [], sessionId: 'sid-super' };
const OFFICER = { id: 'off-1', role: 'LOAN_OFFICER', permissions: [], sessionId: 'sid-off' };
const as = (req, u) => req.set('x-test-user', JSON.stringify(u));

beforeEach(() => jest.clearAllMocks());

describe('force logout', () => {
  it('an Admin cannot force-logout a Super Admin (answers 404, not 403)', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'super-1', role: 'SUPER_ADMIN', name: 'S', email: 's@x' });
    const res = await as(request(app).post('/admin/users/super-1/force-logout'), ADMIN);
    expect(res.status).toBe(404);
    expect(revokeSessions).not.toHaveBeenCalled();
  });

  it('nobody can force-logout themselves here', async () => {
    const res = await as(request(app).post('/admin/users/admin-1/force-logout'), ADMIN);
    expect(res.status).toBe(400);
  });

  it('needs security.manage', async () => {
    const res = await as(request(app).post('/admin/users/x/force-logout'), { ...ADMIN, permissions: ['security.view'] });
    expect(res.status).toBe(403);
  });

  it('signs the user out everywhere, writes an audit entry and emails them', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'off-1', role: 'LOAN_OFFICER', name: 'O', email: 'o@x' });
    revokeSessions.mockResolvedValue(3);
    const res = await as(request(app).post('/admin/users/off-1/force-logout'), ADMIN);
    expect(res.status).toBe(200);
    expect(revokeSessions).toHaveBeenCalledWith({ userId: 'off-1' }, { by: 'admin-1', reason: 'FORCE_LOGOUT' });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.action).toBe('FORCE_LOGOUT');
    expect(sendForcedLogoutEmail).toHaveBeenCalled();
  });

  it('a Super Admin can force-logout an Admin', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'admin-1', role: 'ADMIN', name: 'A', email: 'a@x' });
    revokeSessions.mockResolvedValue(1);
    expect((await as(request(app).post('/admin/users/admin-1/force-logout'), SUPER)).status).toBe(200);
  });
});

describe('admin login lists', () => {
  it('hide Super Admins from Admins and mask IPs', async () => {
    prismaMock.loginEvent.findMany.mockResolvedValue([{ id: 7n, ip: '103.21.4.9', userAgent: '', success: true, createdAt: new Date(), user: null }]);
    prismaMock.loginEvent.count.mockResolvedValue(1);
    const res = await as(request(app).get('/admin/logins'), ADMIN);
    expect(res.status).toBe(200);
    expect(prismaMock.loginEvent.findMany.mock.calls[0][0].where.OR).toEqual([{ userId: null }, { user: { role: { not: 'SUPER_ADMIN' } } }]);
    expect(res.body.data[0].ip).toBe('103.21.x.x');
    expect(res.body.meta.pagination.limit).toBe(50);
  });

  it('are closed to users without security.view', async () => {
    expect((await as(request(app).get('/admin/logins'), OFFICER)).status).toBe(403);
  });

  it('show the full IP only in the detail view', async () => {
    prismaMock.loginEvent.findFirst.mockResolvedValue({ id: 7n, ip: '103.21.4.9', userAgent: 'UA', success: true, createdAt: new Date(), user: null });
    const res = await as(request(app).get('/admin/logins/7'), ADMIN);
    expect(res.body.data.ip).toBe('103.21.4.9');
  });
});

describe('own sessions', () => {
  it('log out other devices keeps the current session', async () => {
    revokeSessions.mockResolvedValue(2);
    const res = await as(request(app).post('/auth/sessions/revoke-others'), OFFICER);
    expect(res.status).toBe(200);
    expect(revokeSessions).toHaveBeenCalledWith({ userId: 'off-1', id: { not: 'sid-off' } }, { by: 'off-1', reason: 'USER_REVOKED_OTHERS' });
  });

  it('someone else\'s session answers 404', async () => {
    revokeSessions.mockResolvedValue(0);
    const res = await as(request(app).delete('/auth/sessions/other-users-session'), OFFICER);
    expect(res.status).toBe(404);
    expect(revokeSessions).toHaveBeenCalledWith({ id: 'other-users-session', userId: 'off-1' }, expect.any(Object));
  });

  it('there is no route that shows existing recovery codes', () => {
    const routes = accountRoutes.stack.filter((l) => l.route).map((l) => `${Object.keys(l.route.methods)[0]} ${l.route.path}`);
    expect(routes.filter((r) => r.includes('recovery'))).toEqual(['post /2fa/recovery-codes/regenerate']);
  });
});
