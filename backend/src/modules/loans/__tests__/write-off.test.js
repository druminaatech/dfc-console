/**
 * Write-off: one person requests, a different person approves. Database and settings are mocked.
 * Run: npm test -- --testPathPattern="write-off"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  user: { findUnique: jest.fn() },
  loan: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  eMISchedule: { findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn(), findUnique: jest.fn() },
  payment: { create: jest.fn(), count: jest.fn() },
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../settings/settings.service.js', () => ({ default: { getAll: jest.fn().mockResolvedValue({}) } }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));
jest.unstable_mockModule('../../settings/config-alert.js', () => ({ raiseConfigAlert: jest.fn() }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: { sendLoanClosureEmail: jest.fn().mockResolvedValue() } }));
jest.unstable_mockModule('../../../services/receipt.service.js', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(), queueReceiptEmail: jest.fn().mockResolvedValue(),
}));

const { default: writeOff, WRITE_OFF_MIN_DPD } = await import('../write-off.service.js');
const { default: emiService } = await import('../../emi/emi.service.js');
const { default: reportService } = await import('../../reports/report.service.js');

const DAY = 86400000;
const NOW = new Date('2026-11-10T06:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * DAY);
const lateEmi = (days) => ({
  id: 'e1', emiNumber: 1, status: 'OVERDUE', dueDate: daysAgo(days), amount: 1000, principal: 800, interest: 200, lateFee: 0, penaltyFee: 0, paidAmount: 0,
});
const loan = (over = {}) => ({ id: 'L1', status: 'OVERDUE', writeOffRequestedAt: null, writeOffRequestedBy: null, ...over });
const pending = () => loan({ writeOffRequestedAt: daysAgo(1), writeOffRequestedBy: 'manager1', writeOffReason: 'Customer untraceable' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  prismaMock.loan.findFirst.mockResolvedValue(loan());
  prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.eMISchedule.findMany.mockResolvedValue([lateEmi(120)]);
});

const lastWrite = () => prismaMock.loan.updateMany.mock.calls.at(-1)[0];

describe('requesting a write-off', () => {
  it('uses the 90-day rule', () => expect(WRITE_OFF_MIN_DPD).toBe(90));

  it('records who, why and the unpaid principal, without changing the status', async () => {
    await writeOff.request('L1', 'Customer untraceable', 'manager1');
    expect(lastWrite().where).toEqual({ id: 'L1', status: 'OVERDUE', writeOffRequestedAt: null });
    expect(lastWrite().data).toMatchObject({ writeOffRequestedBy: 'manager1', writeOffReason: 'Customer untraceable', writeOffAmount: 800 });
    expect(lastWrite().data).not.toHaveProperty('status');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'manager1', action: 'WRITE_OFF_REQUESTED', loanId: 'L1' });
  });

  it('refuses a loan less than 90 days late', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([lateEmi(89)]);
    await expect(writeOff.request('L1', 'Too early', 'manager1')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('allows a loan exactly 90 days late', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([lateEmi(90)]);
    await expect(writeOff.request('L1', 'Just in time', 'manager1')).resolves.toBeDefined();
  });

  it('refuses a loan with nothing late', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([]);
    await expect(writeOff.request('L1', 'Nothing late', 'manager1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each(['COMPLETED', 'WRITTEN_OFF', 'APPROVED'])('refuses a %s loan', async (status) => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({ status }));
    await expect(writeOff.request('L1', 'Wrong status', 'manager1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses a second request while one is pending', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(pending());
    await expect(writeOff.request('L1', 'Again', 'manager2')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('a request that loses a race returns 409 and logs nothing', async () => {
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(writeOff.request('L1', 'Racing', 'manager1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown or deleted loan', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(writeOff.request('L1', 'Missing', 'manager1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it("only finds loans in the user's branch", async () => {
    await writeOff.request('L1', 'Customer moved away', 'manager1', 'b1');
    expect(prismaMock.loan.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'L1', customer: { branchId: 'b1' } });
  });
});

describe('approving a write-off', () => {
  beforeEach(() => prismaMock.loan.findFirst.mockResolvedValue(pending()));

  it('moves the loan to WRITTEN_OFF with history, audit and the current amount', async () => {
    await writeOff.approve('L1', 'admin1');
    expect(lastWrite().where).toEqual({ id: 'L1', status: 'OVERDUE', writeOffRequestedAt: { not: null } });
    expect(lastWrite().data).toMatchObject({ status: 'WRITTEN_OFF', writtenOffBy: 'admin1', writeOffAmount: 800 });
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({
      loanId: 'L1', fromStatus: 'OVERDUE', toStatus: 'WRITTEN_OFF', changedBy: 'admin1', note: 'Customer untraceable',
    });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'admin1', action: 'WRITE_OFF_APPROVED' });
  });

  it('refuses the person who requested it', async () => {
    await expect(writeOff.approve('L1', 'manager1')).rejects.toMatchObject({ statusCode: 403 });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('refuses when nothing was requested', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan());
    await expect(writeOff.approve('L1', 'admin1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses a loan paid off since the request', async () => {
    prismaMock.loan.findFirst.mockResolvedValue({ ...pending(), status: 'COMPLETED' });
    await expect(writeOff.approve('L1', 'admin1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('a second approval loses with 409 and writes no history', async () => {
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(writeOff.approve('L1', 'admin1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.loanStatusHistory.create).not.toHaveBeenCalled();
  });
});

describe('rejecting a write-off', () => {
  it('clears the request, leaves the status alone and keeps the reason in the audit log', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(pending());
    await writeOff.reject('L1', 'Customer is paying again', 'admin1');
    expect(lastWrite().data).toEqual({ writeOffRequestedAt: null, writeOffRequestedBy: null, writeOffReason: null, writeOffAmount: null });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'WRITE_OFF_REJECTED', oldValues: { writeOffReason: 'Customer untraceable' }, newValues: { reason: 'Customer is paying again' },
    });
  });

  it('refuses when nothing was requested', async () => {
    await expect(writeOff.reject('L1', 'Nothing here', 'admin1')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('after a write-off', () => {
  it('records money recovered and keeps the loan WRITTEN_OFF', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ name: 'Staff', branchId: null });
    prismaMock.eMISchedule.findUnique.mockResolvedValue({
      id: 'e1', loanId: 'L1', status: 'OVERDUE', amount: 1000, lateFee: 0, penaltyFee: 0, interest: 200, principal: 800, payments: [],
      loan: { loanNo: 'L1', customer: { id: 'c1', name: 'Asha', phone: '9876543210' } },
    });
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.count.mockResolvedValue(0);
    prismaMock.payment.count.mockResolvedValue(0);
    prismaMock.payment.create.mockResolvedValue({ id: 'p1' });
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'WRITTEN_OFF' });
    await emiService.collectPayment('e1', { amount: 1000, paymentMode: 'CASH' }, 'u1');
    expect(prismaMock.payment.create).toHaveBeenCalled();
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('shows written-off totals in the portfolio report', async () => {
    prismaMock.$queryRaw.mockResolvedValue([]);
    prismaMock.loan.aggregate.mockResolvedValue({ _count: { _all: 2 }, _sum: { writeOffAmount: 5000 } });
    const report = await reportService.getPortfolioAtRisk({});
    expect(report.writtenOff).toEqual({ loans: 2, amount: 5000 });
    expect(prismaMock.loan.aggregate.mock.calls[0][0].where).toMatchObject({ status: 'WRITTEN_OFF', deletedAt: null });
  });
});
