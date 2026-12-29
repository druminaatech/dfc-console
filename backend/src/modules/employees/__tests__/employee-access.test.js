/**
 * Who may see and manage which employee: branch limits, admin accounts, soft delete.
 * Run: npm test -- --testPathPatterns="employee-access"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);

const prismaMock = {
  user: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), count: jest.fn(), update: jest.fn().mockResolvedValue({}) },
  userPermission: { deleteMany: jest.fn().mockResolvedValue({}) },
  auditLog: { create: jest.fn().mockResolvedValue({}), deleteMany: jest.fn() },
  $transaction: jest.fn(async (ops) => ops),
};
const revokeSessions = jest.fn().mockResolvedValue(1);

jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../auth/session.service.js', () => ({ revokeSessions }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendEmployeeWelcomeEmail: jest.fn() }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn(), isVerified: jest.fn() } }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ uploadFile: jest.fn(), getPresignedUrl: jest.fn() }));
jest.unstable_mockModule('../../../middlewares/upload.js', () => ({ upload: { fields: () => (_req, _res, next) => next() } }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = JSON.parse(req.get('x-test-user')); next(); },
  requirePermission: () => (_req, _res, next) => next(),
  requireRole: (...roles) => (req, _res, next) =>
    (roles.includes(req.user.role) ? next() : next(Object.assign(new Error('no'), { statusCode: 403 }))),
}));

const { default: routes, assertCanSetBranch } = await import('../employee.routes.js');

const app = express();
app.use(express.json());
app.use('/employees', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const SUPER = { id: 'super-1', role: 'SUPER_ADMIN' };
const ADMIN = { id: 'admin-1', role: 'ADMIN' };
const MANAGER = { id: 'mgr-1', role: 'BRANCH_MANAGER', branchId: 'b1' };
const as = (req, u) => req.set('x-test-user', JSON.stringify(u));

beforeEach(() => jest.clearAllMocks());

describe('branch limits', () => {
  it('a branch manager only lists and finds employees of their own branch', async () => {
    prismaMock.user.count.mockResolvedValue(0);
    await as(request(app).get('/employees?branchId=b2'), MANAGER);
    expect(prismaMock.user.findMany.mock.calls[0][0].where.branchId).toBe('b1');

    prismaMock.user.findFirst.mockResolvedValue(null);
    const res = await as(request(app).get('/employees/emp-9'), MANAGER);
    expect(res.status).toBe(404);
    expect(prismaMock.user.findFirst.mock.calls[0][0].where.branchId).toBe('b1');
  });

  it('staff other than admins need a branch, and managers only their own', () => {
    expect(() => assertCanSetBranch(ADMIN, 'LOAN_OFFICER', null)).toThrow('Choose a branch');
    expect(() => assertCanSetBranch(ADMIN, 'ADMIN', null)).not.toThrow();
    expect(() => assertCanSetBranch(MANAGER, 'LOAN_OFFICER', 'b2')).toThrow('own branch');
    expect(() => assertCanSetBranch(MANAGER, 'LOAN_OFFICER', 'b1')).not.toThrow();
  });
});

describe('admin accounts', () => {
  it('a manager cannot reset an admin password or reveal their Aadhaar', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'admin-2', role: 'ADMIN', branchId: 'b1' });
    expect((await as(request(app).post('/employees/admin-2/resend-credentials'), MANAGER)).status).toBe(403);
    expect((await as(request(app).get('/employees/admin-2/aadhaar'), MANAGER)).status).toBe(403);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('an admin cannot deactivate or delete a super admin', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'super-2', role: 'SUPER_ADMIN', isActive: true });
    expect((await as(request(app).patch('/employees/super-2/toggle'), ADMIN)).status).toBe(403);
    expect((await as(request(app).delete('/employees/super-2'), ADMIN)).status).toBe(403);
  });

  it('the last active super admin and your own account cannot be deactivated', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'super-2', role: 'SUPER_ADMIN', isActive: true });
    prismaMock.user.count.mockResolvedValue(1);
    expect((await as(request(app).patch('/employees/super-2/toggle'), SUPER)).status).toBe(400);
    prismaMock.user.findFirst.mockResolvedValue({ id: 'admin-1', role: 'ADMIN', isActive: true });
    expect((await as(request(app).patch('/employees/admin-1/toggle'), ADMIN)).status).toBe(400);
  });

  it('the Aadhaar reveal is written to the audit log', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'emp-1', role: 'LOAN_OFFICER', branchId: 'b1', aadhaar: null });
    expect((await as(request(app).get('/employees/emp-1/aadhaar'), MANAGER)).status).toBe(200);
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ action: 'AADHAAR_REVEALED', entityId: 'emp-1' });
  });
});

describe('roles', () => {
  const edit = (user, role) => as(request(app).put('/employees/emp-1'), user).send({ role, branchId: '11111111-1111-4111-8111-111111111111' });
  beforeEach(() => prismaMock.user.findFirst.mockResolvedValue({ id: 'emp-1', role: 'EMPLOYEE', branchId: '11111111-1111-4111-8111-111111111111' }));

  it.each(['BRANCH_MANAGER', 'LOAN_OFFICER', 'ACCOUNTANT', 'COLLECTION_AGENT', 'VIEWER'])('an admin can give the new role %s', async (role) => {
    expect((await edit(ADMIN, role)).status).toBe(200);
    expect(prismaMock.user.update.mock.calls.at(-1)[0].data.role).toBe(role);
  });

  it('refuses Super Admin and unknown roles, and a manager cannot make an admin', async () => {
    expect((await edit(SUPER, 'SUPER_ADMIN')).status).toBe(422);
    expect((await edit(ADMIN, 'OWNER')).status).toBe(422);
    expect((await edit({ ...MANAGER, branchId: '11111111-1111-4111-8111-111111111111' }, 'ADMIN')).status).toBe(403);
  });
});

describe('delete', () => {
  it('closes the account, keeps the audit trail and signs the employee out', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'emp-1', role: 'LOAN_OFFICER', isActive: true });
    const res = await as(request(app).delete('/employees/emp-1'), ADMIN);
    expect(res.status).toBe(200);
    expect(prismaMock.user.update.mock.calls[0][0].data).toMatchObject({ isActive: false, deletedAt: expect.any(Date) });
    expect(prismaMock.auditLog.deleteMany).not.toHaveBeenCalled();
    expect(revokeSessions).toHaveBeenCalledWith({ userId: 'emp-1' }, { by: 'admin-1', reason: 'EMPLOYEE_DELETED' });
  });
});
