/**
 * Test SMS allowlist and limits, safe retries, send caps, masked numbers, booleans-only status.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = {
  smsTestNumber: { findUnique: jest.fn() },
  smsTestBlast: { count: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
  smsMessage: { count: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  customer: { findUnique: jest.fn() },
  eMISchedule: { findUnique: jest.fn() },
  auditLog: { create: jest.fn().mockResolvedValue({}) },
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../sms.queue.js', () => ({ getSmsQueue: () => null }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = { id: 'admin-1', role: 'ADMIN', permissions: ['settings.view', 'settings.update'] }; next(); },
  requirePermission: () => (_req, _res, next) => next(),
}));

const { default: config } = await import('../../../config/env.js');
const { default: smsService } = await import('../sms.service.js');
const { default: routes } = await import('../sms.routes.js');

const app = express();
app.use(express.json());
app.use('/sms', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(config.fast2sms, { enabled: true, dryRun: true });
  Object.assign(config.sms, { perNumberDailyMax: 10, dailyMaxMessages: 2000, testBlastsPerUserPerDay: 3 });
  prismaMock.smsMessage.count.mockResolvedValue(0);
  prismaMock.smsTestBlast.count.mockResolvedValue(0);
  prismaMock.smsTestBlast.findFirst.mockResolvedValue(null);
});

describe('Test SMS blast', () => {
  const blast = (body = {}) => request(app).post('/sms/test-blast').send({ phone: '9876543210', ...body });

  it('rejects a number that is not on the verified test list', async () => {
    prismaMock.smsTestNumber.findUnique.mockResolvedValue(null);
    expect((await blast()).status).toBe(403);
    prismaMock.smsTestNumber.findUnique.mockResolvedValue({ phone: '9876543210', verifiedAt: null });
    expect((await blast()).status).toBe(403);
    expect(prismaMock.smsTestBlast.create).not.toHaveBeenCalled();
  });

  it('allows 3 blasts per user per day', async () => {
    prismaMock.smsTestNumber.findUnique.mockResolvedValue({ verifiedAt: new Date() });
    prismaMock.smsTestBlast.count.mockResolvedValue(3);
    expect((await blast()).status).toBe(429);
  });

  it('runs one blast at a time', async () => {
    prismaMock.smsTestNumber.findUnique.mockResolvedValue({ verifiedAt: new Date() });
    prismaMock.smsTestBlast.findFirst.mockResolvedValue({ id: 'b0' });
    prismaMock.smsMessage.count.mockResolvedValue(2);
    expect((await blast()).status).toBe(409);
  });

  it('rejects sample values with unexpected characters', async () => {
    expect((await blast({ name: '<script>' })).status).toBe(400);
    expect((await blast({ amount: '12abc' })).status).toBe(400);
  });

  it('sends through the normal queue, tagged with the blast id', async () => {
    prismaMock.smsTestNumber.findUnique.mockResolvedValue({ verifiedAt: new Date() });
    prismaMock.smsTestBlast.create.mockResolvedValue({ id: 'b1' });
    const enqueue = jest.spyOn(smsService, 'enqueue').mockResolvedValue({ message: {} });
    const res = await blast();
    expect(res.status).toBe(202);
    expect(enqueue).toHaveBeenCalled();
    for (const [args] of enqueue.mock.calls) expect(args).toMatchObject({ refType: 'TEST_BLAST', refId: 'b1', phone: '9876543210' });
    enqueue.mockRestore();
  });
});

describe('send caps', () => {
  const send = (refType) => smsService.enqueue({ templateKey: 'LOAN_SUBMITTED', phone: '9876543210', variables: { loanNo: 'L1' }, refType });

  beforeEach(() => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(null);
    prismaMock.smsMessage.create.mockImplementation(async ({ data }) => ({ id: 'm1', ...data }));
  });

  it('records a message over the per-number limit as SKIPPED and never sends it', async () => {
    prismaMock.smsMessage.count.mockResolvedValueOnce(10);
    const dispatch = jest.spyOn(smsService, 'dispatch');
    const { message } = await send();
    expect(message).toMatchObject({ status: 'SKIPPED', errorCode: 'NUMBER_DAILY_LIMIT' });
    expect(dispatch).not.toHaveBeenCalled();
    dispatch.mockRestore();
  });

  it('stops everything once the daily cap is reached', async () => {
    prismaMock.smsMessage.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2000);
    expect((await send()).message).toMatchObject({ status: 'SKIPPED', errorCode: 'DAILY_CAP_REACHED' });
  });

  it('exempts verified test blasts from the per-number limit', async () => {
    prismaMock.smsMessage.count.mockResolvedValue(0);
    await send('TEST_BLAST');
    expect(prismaMock.smsMessage.count).toHaveBeenCalledTimes(1); // only the daily cap was checked
  });
});

describe('retry', () => {
  it('is safe to repeat: a second call does not dispatch again', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue({ id: 'm1', status: 'FAILED', templateKey: 'EMI_REMINDER' });
    prismaMock.smsMessage.updateMany.mockResolvedValue({ count: 0 });
    const dispatch = jest.spyOn(smsService, 'dispatch');
    const res = await smsService.retry('m1', 'u1');
    expect(res.alreadyQueued).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('refuses when the customer opted out since', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue({ id: 'm1', status: 'FAILED', templateKey: 'EMI_REMINDER', customerId: 'c1' });
    prismaMock.customer.findUnique.mockResolvedValue({ smsOptOut: true });
    await expect(smsService.retry('m1', 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses when the EMI was paid since', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue({ id: 'm1', status: 'FAILED', templateKey: 'EMI_REMINDER', refType: 'EMI', refId: 'e1' });
    prismaMock.eMISchedule.findUnique.mockResolvedValue({ status: 'PAID' });
    await expect(smsService.retry('m1', 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('what the API reveals', () => {
  it('status returns booleans only', () => {
    Object.assign(config.fast2sms, { senderId: 'DADAFN', apiKey: 'secret-key' });
    const s = smsService.status();
    expect(Object.values(s).every((v) => typeof v === 'boolean')).toBe(true);
    expect(JSON.stringify(s)).not.toMatch(/DADAFN|secret-key/);
  });

  it('history masks numbers and leaves out message variables', async () => {
    prismaMock.smsMessage.findMany.mockResolvedValue([{ id: 'm1', recipient: '9876543210', variables: { name: 'A' }, customerId: null }]);
    prismaMock.smsMessage.count.mockResolvedValue(1);
    const { messages } = await smsService.list({});
    expect(messages[0].recipient).toBe('XXXXXX3210');
    expect(messages[0].variables).toBeUndefined();
  });

  it('the detail view shows the full number to settings.update and audits it', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue({ id: 'm1', recipient: '9876543210', variables: {} });
    const res = await request(app).get('/sms/m1');
    expect(res.body.data.recipient).toBe('9876543210');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.action).toBe('SMS_NUMBER_VIEWED');
  });
});
