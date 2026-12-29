/**
 * Foreclosure: the payoff quote and closing a loan early. Database, settings, SMS and email are mocked.
 * Run: npm test -- --testPathPattern="foreclosure"
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const prismaMock = {
  user: { findUnique: jest.fn() },
  loan: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  eMISchedule: { findMany: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
  payment: { create: jest.fn(), count: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
  $executeRaw: jest.fn(),
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
const getAll = jest.fn();
const notify = jest.fn();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../settings/settings.service.js', () => ({ default: { getAll } }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify } }));
const raiseConfigAlert = jest.fn();
jest.unstable_mockModule('../../settings/config-alert.js', () => ({ raiseConfigAlert }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  default: { sendLoanClosureEmail: jest.fn().mockResolvedValue() },
}));
jest.unstable_mockModule('../../../services/receipt.service.js', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(), queueReceiptEmail: jest.fn().mockResolvedValue(),
}));

const { buildQuote, default: foreclosure, forecloseSchema } = await import('../foreclosure.service.js');
const { default: emiService } = await import('../../emi/emi.service.js');

const NOW = new Date('2026-11-10T06:00:00Z');
const PAST = new Date('2026-11-01T00:00:00Z');
const FUTURE = new Date('2026-12-01T00:00:00Z');

const overdue = (over = {}) => ({
  id: 'e2', emiNumber: 2, status: 'OVERDUE', dueDate: PAST, amount: 1000, principal: 800, interest: 200, lateFee: 100, penaltyFee: 0, paidAmount: 0, ...over,
});
const future = (over = {}) => ({
  id: 'e3', emiNumber: 3, status: 'PENDING', dueDate: FUTURE, amount: 1000, principal: 850, interest: 150, lateFee: 0, penaltyFee: 0, paidAmount: 0, ...over,
});

describe('buildQuote', () => {
  it('adds unpaid principal, due interest, fees and the charge, and drops future interest', () => {
    expect(buildQuote([overdue(), future()], 2, NOW)).toMatchObject({ principal: 1650, interest: 200, fees: 100, charge: 33, total: 1983 });
  });

  it('counts an EMI due today as already due, in India time', () => {
    const dueTodayIST = future({ dueDate: new Date('2026-11-10T00:00:00Z') });
    expect(buildQuote([dueTodayIST], 0, NOW).interest).toBe(150);
  });

  it('credits a future EMI part-payment past its interest to principal', () => {
    expect(buildQuote([future({ status: 'PARTIAL', paidAmount: 900 })], 0, NOW)).toMatchObject({ principal: 100, interest: 0, total: 100 });
  });

  it('credits a small part-payment to fees first, then interest, then principal', () => {
    const q = buildQuote([overdue({ status: 'PARTIAL', paidAmount: 150 })], 0, NOW);
    expect(q).toMatchObject({ fees: 0, interest: 150, principal: 800, total: 950 });
  });

  it('puts the charge on the last EMI, so the rows add up to the total', () => {
    const q = buildQuote([future({ id: 'a', emiNumber: 4 }), future({ id: 'b', emiNumber: 5 })], 2, NOW);
    expect(q.rows.find((r) => r.emiId === 'b')).toMatchObject({ payable: 884, charge: 34 });
    expect(q.rows.find((r) => r.emiId === 'a')).toMatchObject({ payable: 850, charge: 0 });
  });

  it('sums payments and charge to exactly the total, with no paisa lost', () => {
    const emis = [1, 2, 3].map((n) => future({ id: `e${n}`, emiNumber: n, amount: 333.33, principal: 333.33, interest: 0 }));
    const q = buildQuote(emis, 1.5, NOW);
    const sum = q.rows.reduce((s, r) => s + Math.round(r.payable * 100), 0);
    expect(sum).toBe(Math.round(q.total * 100));
    expect(q.total).toBe(1014.99);
  });

  it('reports the interest dropped from each future EMI', () => {
    const q = buildQuote([overdue(), future({ status: 'PARTIAL', paidAmount: 100 })], 0, NOW);
    expect(q.rows.find((r) => r.emiId === 'e2').droppedInterest).toBe(0);
    expect(q.rows.find((r) => r.emiId === 'e3').droppedInterest).toBe(50);
  });
});

describe('forecloseSchema', () => {
  it.each(['CHEQUE', 'DD', 'PAYTM'])('rejects %s', (paymentMode) => {
    expect(forecloseSchema.safeParse({ paymentMode, expectedTotal: 100, transactionId: 'T1' }).success).toBe(false);
  });

  it('accepts cash without a transaction id', () => {
    expect(forecloseSchema.safeParse({ paymentMode: 'CASH', expectedTotal: 100 }).success).toBe(true);
  });

  it('requires a transaction id for bank and UPI modes', () => {
    expect(forecloseSchema.safeParse({ paymentMode: 'UPI', expectedTotal: 100 }).success).toBe(false);
    expect(forecloseSchema.safeParse({ paymentMode: 'UPI', expectedTotal: 100, transactionId: 'T1' }).success).toBe(true);
  });
});

describe('foreclose', () => {
  const LOAN = { id: 'L1', loanNo: 'LOAN-0001', status: 'OVERDUE', totalAmount: 5000, customer: { id: 'c1', name: 'Asha', phone: '9876543210', email: null } };
  const REQUEST = { paymentMode: 'UPI', expectedTotal: 1983, transactionId: 'UTR1', remarks: 'Paid off' };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    getAll.mockResolvedValue({ 'foreclosure.chargePercent': '2' });
    prismaMock.user.findUnique.mockResolvedValue({ name: 'Staff', branchId: null });
    prismaMock.loan.findFirst.mockResolvedValue(LOAN);
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'OVERDUE' });
    prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.findMany.mockResolvedValue([overdue(), future()]);
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.count.mockResolvedValue(0);
    prismaMock.payment.count.mockResolvedValue(10);
    prismaMock.payment.create.mockImplementation(({ data }) => Promise.resolve({ id: `p-${data.emiId}`, ...data }));
  });

  afterEach(() => jest.useRealTimers());

  it('quotes a running loan', async () => {
    expect((await foreclosure.getQuote('L1')).total).toBe(1983);
  });

  it("looks the loan up inside the user's branch, so another branch's loan is not found", async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(foreclosure.foreclose('L1', REQUEST, 'u1', 'b1')).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.loan.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'L1', customer: { branchId: 'b1' } });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('only settles an EMI whose fees have not changed since the quote', async () => {
    await foreclosure.foreclose('L1', REQUEST, 'u1');
    const write = prismaMock.eMISchedule.updateMany.mock.calls.find((c) => c[0].where.id === 'e2')[0];
    expect(write.where).toMatchObject({ paidAmount: 0, lateFee: 100, penaltyFee: 0 });
  });

  it('records one payment per EMI, with unique receipts, and the transaction id only once', async () => {
    await foreclosure.foreclose('L1', REQUEST, 'u1');
    const payments = prismaMock.payment.create.mock.calls.map((c) => c[0].data);
    expect(payments.map((p) => p.amount)).toEqual([1100, 883]);
    expect(payments.map((p) => p.receiptNo)).toEqual(['RCP-00000011', 'RCP-00000012']);
    expect(payments.map((p) => p.transactionId)).toEqual(['UTR1', null]);
    expect(payments.every((p) => p.paymentDetails.foreclosure === true)).toBe(true);
    expect(payments.every((p) => p.receiptEmailStatus === 'SKIPPED')).toBe(true);
  });

  it('rewrites a future EMI without its interest and settles it', async () => {
    await foreclosure.foreclose('L1', REQUEST, 'u1');
    const write = prismaMock.eMISchedule.updateMany.mock.calls.find((c) => c[0].where.id === 'e3')[0];
    expect(write.data).toMatchObject({ status: 'PAID', amount: 850, interest: 0, paidAmount: 883, penaltyFee: 33, paymentMode: 'UPI' });
  });

  it('leaves a due EMI as it is and settles it', async () => {
    await foreclosure.foreclose('L1', REQUEST, 'u1');
    const write = prismaMock.eMISchedule.updateMany.mock.calls.find((c) => c[0].where.id === 'e2')[0];
    expect(write.data).toMatchObject({ status: 'PAID', amount: 1000, interest: 200, paidAmount: 1100, penaltyFee: 0 });
  });

  it('settles a future EMI already covered, with no empty payment', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([future({ status: 'PARTIAL', principal: 850, interest: 150, paidAmount: 1000 })]);
    getAll.mockResolvedValue({});
    await foreclosure.foreclose('L1', { paymentMode: 'CASH', expectedTotal: 0 }, 'u1');
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(prismaMock.eMISchedule.updateMany.mock.calls[0][0].data.status).toBe('PAID');
  });

  it('stamps the loan, closes it, and logs the old schedule', async () => {
    const res = await foreclosure.foreclose('L1', REQUEST, 'u1');
    expect(prismaMock.loan.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'L1', status: 'OVERDUE' },
      data: { foreclosedBy: 'u1', foreclosureAmount: 1983, foreclosureCharge: 33 },
    });
    expect(prismaMock.loan.updateMany.mock.calls[1][0].data.status).toBe('COMPLETED');
    const audit = prismaMock.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ userId: 'u1', loanId: 'L1', action: 'LOAN_FORECLOSED', entity: 'Loan', entityId: 'L1' });
    expect(audit.oldValues.emis[1]).toMatchObject({ id: 'e3', amount: 1000, interest: 150 });
    expect(res.total).toBe(1983);
  });

  it('tells the customer after the transaction', async () => {
    await foreclosure.foreclose('L1', REQUEST, 'u1');
    expect(notify.mock.calls[0][0]).toBe('LOAN_CLOSED');
  });

  it('returns 409 and writes nothing when expectedTotal is stale', async () => {
    await expect(foreclosure.foreclose('L1', { ...REQUEST, expectedTotal: 1900 }, 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('a second concurrent foreclose loses with 409 and creates no payments', async () => {
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(foreclosure.foreclose('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('returns 409 if a payment lands on an EMI at the same moment', async () => {
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 0 });
    await expect(foreclosure.foreclose('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it.each(['COMPLETED', 'WRITTEN_OFF', 'APPROVED'])('rejects a %s loan', async (status) => {
    prismaMock.loan.findFirst.mockResolvedValue({ ...LOAN, status });
    await expect(foreclosure.getQuote('L1')).rejects.toMatchObject({ statusCode: 400 });
    await expect(foreclosure.foreclose('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('returns 404 for an unknown or deleted loan', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(foreclosure.getQuote('L1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('treats a missing or invalid charge setting as no charge, and alerts only for an invalid one', async () => {
    getAll.mockResolvedValue({});
    expect((await foreclosure.getQuote('L1')).charge).toBe(0);
    expect(raiseConfigAlert).not.toHaveBeenCalled();
    getAll.mockResolvedValue({ 'foreclosure.chargePercent': 'abc' });
    expect((await foreclosure.getQuote('L1')).charge).toBe(0);
    expect(raiseConfigAlert).toHaveBeenCalledWith('FORECLOSURE_CHARGE_INVALID', expect.any(String));
  });
});

describe('reversing a foreclosure payment', () => {
  it('is refused', async () => {
    prismaMock.payment.updateMany.mockClear();
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', isReversed: false, paymentDetails: { foreclosure: true }, emi: {} });
    await expect(emiService.reversePayment('p1', 'u1', 'Wrong entry')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.payment.updateMany).not.toHaveBeenCalled();
  });
});
