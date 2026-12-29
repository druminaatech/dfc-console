/**
 * Loan Rules: allowlisted keys, per-key and cross-field validation, and two-person approval.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = {
  settingsChangeRequest: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
  systemSetting: { upsert: jest.fn() },
  user: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
  auditLog: { create: jest.fn().mockResolvedValue({}) },
  eMISchedule: { count: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
const getAll = jest.fn();
const assertCurrentPassword = jest.fn();

jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../auth/password.js', () => ({ assertCurrentPassword }));
jest.unstable_mockModule('../settings.service.js', () => ({
  default: {
    getAll, get: jest.fn(), clearCache: jest.fn(),
    applyChanges: jest.fn(async (tx, changes) => { for (const c of changes) await tx.systemSetting.upsert({ where: { key: c.key } }); }),
  },
}));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = JSON.parse(req.get('x-test-user')); next(); },
  requirePermission: () => (_req, _res, next) => next(),
  requireRole: (...roles) => (req, _res, next) => (roles.includes(req.user.role) ? next() : next(Object.assign(new Error('role'), { statusCode: 403 }))),
}));

const { default: routes } = await import('../settings.routes.js');
const { validateChanges } = await import('../settings.schema.js');

const app = express();
app.use(express.json());
app.use('/settings', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message, errors: err.errors }));

const A1 = { id: 'admin-1', role: 'ADMIN' };
const A2 = { id: 'admin-2', role: 'ADMIN' };
const as = (req, u) => req.set('x-test-user', JSON.stringify(u));
const CURRENT = { 'lateFee.type': 'FIXED', 'lateFee.value': '100', 'lateFee.graceDays': '0', 'lateFee.startDate': '2026-11-01', 'foreclosure.chargePercent': '2' };

beforeEach(() => {
  jest.clearAllMocks();
  getAll.mockResolvedValue({ ...CURRENT });
  prismaMock.settingsChangeRequest.findFirst.mockResolvedValue(null);
  prismaMock.settingsChangeRequest.create.mockImplementation(async ({ data }) => ({ id: 'r1', status: 'PENDING', ...data }));
  prismaMock.settingsChangeRequest.updateMany.mockResolvedValue({ count: 1 });
});

describe('POST /settings/bulk', () => {
  it('rejects unknown keys with 400', async () => {
    const res = await as(request(app).post('/settings/bulk'), A1).send({ settings: [{ key: 'smtp.password', value: 'x' }] });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: 'smtp.password', message: 'Unknown setting' }]);
    expect(prismaMock.settingsChangeRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    [[{ key: 'lateFee.type', value: 'DAILY' }], 'lateFee.type'],
    [[{ key: 'lateFee.graceDays', value: '1.5' }], 'lateFee.graceDays'],
    [[{ key: 'lateFee.startDate', value: '2026-02-30' }], 'lateFee.startDate'],
    [[{ key: 'foreclosure.chargePercent', value: '101' }], 'foreclosure.chargePercent'],
    [[{ key: 'lateFee.value', value: '-5' }], 'lateFee.value'],
    [[{ key: 'lateFee.type', value: 'PERCENTAGE' }, { key: 'lateFee.value', value: '150' }], 'lateFee.value'],
  ])('rejects bad values: %j', async (settings, field) => {
    const res = await as(request(app).post('/settings/bulk'), A1).send({ settings });
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e) => e.field)).toContain(field);
  });

  it('turns a valid change into a proposal with old and new values', async () => {
    const res = await as(request(app).post('/settings/bulk'), A1).send({ settings: [{ key: 'lateFee.value', value: '150' }] });
    expect(res.status).toBe(202);
    expect(prismaMock.settingsChangeRequest.create).toHaveBeenCalledWith({
      data: { changes: [{ key: 'lateFee.value', oldValue: '100', newValue: '150' }], proposedBy: 'admin-1' },
    });
    expect(prismaMock.systemSetting.upsert).not.toHaveBeenCalled();
  });

  it('allows only one open proposal', async () => {
    prismaMock.settingsChangeRequest.findFirst.mockResolvedValue({ id: 'other' });
    const res = await as(request(app).post('/settings/bulk'), A1).send({ settings: [{ key: 'lateFee.value', value: '150' }] });
    expect(res.status).toBe(409);
  });

  it('is closed to roles other than Admin and Super Admin', async () => {
    const res = await as(request(app).post('/settings/bulk'), { id: 'm', role: 'BRANCH_MANAGER' }).send({ settings: [{ key: 'lateFee.value', value: '1' }] });
    expect(res.status).toBe(403);
  });
});

describe('approving a Loan Rules change', () => {
  const pending = (over = {}) => ({ id: 'r1', status: 'PENDING', proposedBy: 'admin-1', changes: [{ key: 'lateFee.value', oldValue: '100', newValue: '150' }], ...over });

  it('an Admin cannot approve their own change', async () => {
    prismaMock.settingsChangeRequest.findUnique.mockResolvedValue(pending());
    const res = await as(request(app).post('/settings/change-requests/r1/approve'), A1).send({ password: 'x' });
    expect(res.status).toBe(403);
    expect(prismaMock.systemSetting.upsert).not.toHaveBeenCalled();
  });

  it('a different Admin approves after re-entering their password', async () => {
    prismaMock.settingsChangeRequest.findUnique.mockResolvedValue(pending());
    prismaMock.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    const res = await as(request(app).post('/settings/change-requests/r1/approve'), A2).send({ password: 'secret' });
    expect(res.status).toBe(200);
    expect(assertCurrentPassword).toHaveBeenCalledWith('admin-2', 'secret');
    expect(prismaMock.systemSetting.upsert).toHaveBeenCalledTimes(1);
  });

  it('refuses when the settings changed after the proposal', async () => {
    prismaMock.settingsChangeRequest.findUnique.mockResolvedValue(pending());
    prismaMock.user.findUnique.mockResolvedValue({ role: 'ADMIN' });
    getAll.mockResolvedValue({ ...CURRENT, 'lateFee.value': '120' });
    const res = await as(request(app).post('/settings/change-requests/r1/approve'), A2).send({ password: 'secret' });
    expect(res.status).toBe(409);
  });

  it('an Admin cannot approve a Super Admin\'s change', async () => {
    prismaMock.settingsChangeRequest.findUnique.mockResolvedValue(pending({ proposedBy: 'super-1' }));
    prismaMock.user.findUnique.mockResolvedValue({ role: 'SUPER_ADMIN' });
    const res = await as(request(app).post('/settings/change-requests/r1/approve'), A2).send({ password: 'secret' });
    expect(res.status).toBe(404);
  });

  it('a request already decided cannot be decided again', async () => {
    prismaMock.settingsChangeRequest.findUnique.mockResolvedValue(pending({ status: 'APPROVED' }));
    const res = await as(request(app).post('/settings/change-requests/r1/approve'), A2).send({ password: 'secret' });
    expect(res.status).toBe(404);
  });
});

describe('validateChanges', () => {
  it('needs a start date when a fee is set', () => {
    expect(() => validateChanges([{ key: 'lateFee.startDate', value: '' }], CURRENT)).toThrow(/Check the settings/);
  });

  it('allows turning fees off with 0', () => {
    expect(validateChanges([{ key: 'lateFee.value', value: '0' }, { key: 'lateFee.startDate', value: '' }], CURRENT)).toHaveLength(2);
  });

  const gold = (type, value, grace) => [
    { key: 'lateFee.GOLD.type', value: type }, { key: 'lateFee.GOLD.value', value }, { key: 'lateFee.GOLD.graceDays', value: grace },
  ];

  it('accepts a loan type with its own complete late fee', () => {
    expect(validateChanges(gold('PERCENTAGE', '2', '5'), CURRENT)).toHaveLength(3);
  });

  it('accepts a loan type that is never charged (0) without a type or grace period', () => {
    expect(() => validateChanges(gold('', '0', ''), CURRENT)).not.toThrow();
  });

  it.each([
    ['no type', gold('', '50', '0'), 'lateFee.GOLD.type'],
    ['no grace period', gold('FIXED', '50', ''), 'lateFee.GOLD.graceDays'],
    ['a percentage over 100', gold('PERCENTAGE', '150', '0'), 'lateFee.GOLD.value'],
    ['a type with no fee, which would be ignored', gold('FIXED', '', ''), 'lateFee.GOLD.value'],
  ])('refuses a loan type rule with %s', (_name, changes, field) => {
    try { validateChanges(changes, CURRENT); throw new Error('accepted'); } catch (e) { expect(e.errors.map((x) => x.field)).toContain(field); }
  });

  it('needs a start date when only a loan type charges a fee', () => {
    const off = { ...CURRENT, 'lateFee.value': '0', 'lateFee.startDate': '' };
    expect(() => validateChanges(gold('FIXED', '50', '0'), off)).toThrow(/Check the settings/);
  });

  it('refuses an unknown loan type', () => {
    expect(() => validateChanges([{ key: 'lateFee.CAR.value', value: '5' }], CURRENT)).toThrow(/Check the settings/);
  });
});

describe('start date preview', () => {
  it('counts unpaid, uncharged EMIs between the new and the old start date', async () => {
    prismaMock.eMISchedule.count.mockResolvedValue(12);
    const res = await as(request(app).get('/settings/late-fee/preview?startDate=2026-10-01&graceDays=0'), A1);
    expect(res.body.data).toEqual({ affected: 12, oldStartDate: '2026-11-01', newStartDate: '2026-10-01' });
    expect(prismaMock.eMISchedule.count.mock.calls[0][0].where.dueDate.gte).toEqual(new Date('2026-10-01T00:00:00+05:30'));
  });
});
