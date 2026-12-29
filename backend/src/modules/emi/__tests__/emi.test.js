/**
 * EMI collection tests. Database, SMS and receipts are mocked: nothing here touches real data or sends anything.
 * Run: npm test -- --testPathPattern="emi.test"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  user: { findUnique: jest.fn() },
  loan: { findMany: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  eMISchedule: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
  payment: { create: jest.fn(), count: jest.fn().mockResolvedValue(0), findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn(), groupBy: jest.fn() },
  $executeRaw: jest.fn(),
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
const sendLoanClosureEmail = jest.fn().mockResolvedValue();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: { sendLoanClosureEmail } }));
jest.unstable_mockModule('../../../services/receipt.service.js', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(), queueReceiptEmail: jest.fn().mockResolvedValue(),
}));

const { default: emiService } = await import('../emi.service.js');
const { paymentDetailsSchema, paymentListQuerySchema, collectSchema, calendarQuerySchema } = await import('../../../validators/payment.validator.js');
const { dayStart, dayEnd, todayIST } = await import('../../../utils/ist.js');
const { branchOf } = await import('../../../utils/branchScope.js');

describe('overdue statuses', () => {
  beforeEach(() => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([]);
    prismaMock.eMISchedule.count.mockResolvedValue(0);
  });

  it('the overdue list includes EMIs already marked OVERDUE', async () => {
    await emiService.getOverdue({});
    expect(prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0].where.status.in).toEqual(['PENDING', 'PARTIAL', 'OVERDUE']);
  });

  it('an EMI due today is not on the overdue list yet', async () => {
    await emiService.getOverdue({});
    expect(prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0].where.dueDate).toEqual({ lt: dayStart(todayIST()) });
  });

});

describe("today's EMI list", () => {
  beforeEach(() => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([{ id: 'e1' }]);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 1500 }, _count: { _all: 2 } });
  });

  it('asks for open EMIs due up to the end of today, so overdue is in and paid/future are out', async () => {
    await emiService.getTodayCollections();
    const { where, orderBy } = prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0];
    expect(where.status.in).toEqual(['PENDING', 'PARTIAL', 'OVERDUE']);
    expect(where.dueDate.gte).toBeUndefined(); // no lower bound: older unpaid EMIs stay on the list
    expect(where.dueDate.lte).toEqual(dayEnd(todayIST()));
    expect(orderBy).toEqual({ dueDate: 'asc' });
  });

  it('counts collected today by the Indian day, whatever the server clock says', async () => {
    await emiService.getTodayCollections();
    const { paidAt } = prismaMock.payment.aggregate.mock.calls.at(-1)[0].where;
    expect(paidAt).toEqual({ gte: dayStart(todayIST()), lte: dayEnd(todayIST()) });
  });

  it("reports today's collected total from payments that were not reversed", async () => {
    const res = await emiService.getTodayCollections();
    expect(res.collectedToday).toEqual({ count: 2, amount: 1500 });
    expect(prismaMock.payment.aggregate.mock.calls.at(-1)[0].where.isReversed).toBe(false);
  });

  it('reports zero, not null, when nothing was collected', async () => {
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: null }, _count: { _all: 0 } });
    expect((await emiService.getTodayCollections()).collectedToday).toEqual({ count: 0, amount: 0 });
  });
});

describe('payment list', () => {
  beforeEach(() => {
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.groupBy.mockResolvedValue([{ paymentMode: 'UPI', _sum: { amount: 700 }, _count: { _all: 1 } }]);
  });

  it('shows the latest 500 on screen, and goes past that only for an export', async () => {
    await emiService.listPayments({});
    expect(prismaMock.payment.findMany.mock.calls.at(-1)[0].take).toBe(500);
    await emiService.listPayments({ all: 'true' });
    expect(prismaMock.payment.findMany.mock.calls.at(-1)[0].take).toBe(20000);
  });

  it('leaves out reversed payments in both the rows and the totals', async () => {
    await emiService.listPayments({});
    expect(prismaMock.payment.findMany.mock.calls.at(-1)[0].where.isReversed).toBe(false);
    expect(prismaMock.payment.groupBy.mock.calls.at(-1)[0].where.isReversed).toBe(false);
  });

  it('filters rows by mode but keeps totals for every mode', async () => {
    const res = await emiService.listPayments({ mode: 'UPI' });
    expect(prismaMock.payment.findMany.mock.calls.at(-1)[0].where.paymentMode).toBe('UPI');
    expect(prismaMock.payment.groupBy.mock.calls.at(-1)[0].where.paymentMode).toBeUndefined();
    expect(res.summary).toEqual([{ mode: 'UPI', count: 1, amount: 700 }]);
  });

  it('covers the whole of the from and to days, in Indian time', async () => {
    await emiService.listPayments({ from: '2026-11-01', to: '2026-11-04' });
    const { paidAt } = prismaMock.payment.findMany.mock.calls.at(-1)[0].where;
    expect(paidAt.gte).toEqual(new Date('2026-10-31T18:30:00.000Z'));
    expect(paidAt.lte).toEqual(new Date('2026-11-04T18:29:59.999Z'));
  });

  it('rejects a bad date or mode in the query', () => {
    expect(paymentListQuerySchema.safeParse({ from: '04-11-2026' }).success).toBe(false);
    expect(paymentListQuerySchema.safeParse({ mode: 'GOLD' }).success).toBe(false);
  });
});

describe('waiving a late fee', () => {
  const lateEmi = (over = {}) => ({ id: 'e1', loanId: 'l1', status: 'OVERDUE', amount: 1000, lateFee: 100, penaltyFee: 0, paidAmount: 0, ...over });

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.findUnique.mockResolvedValue(lateEmi());
    prismaMock.eMISchedule.count.mockResolvedValue(1);
  });

  const write = () => prismaMock.eMISchedule.updateMany.mock.calls[0][0];

  it('clears the fee without touching lateFeeAppliedAt, so the sweep cannot charge again', async () => {
    await emiService.waiveLateFee('e1', 'u1', 'Bank holiday');
    expect(write().data.lateFee).toBe(0);
    expect(write().data).not.toHaveProperty('lateFeeAppliedAt');
    expect(write().where).toEqual({ id: 'e1', lateFee: 100, status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] } });
  });

  it('keeps the old fee and the reason in the audit log', async () => {
    await emiService.waiveLateFee('e1', 'u1', 'Bank holiday');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1', loanId: 'l1', action: 'LATE_FEE_WAIVED', entity: 'EMISchedule', entityId: 'e1',
      oldValues: { lateFee: 100 }, newValues: { lateFee: 0, note: 'Bank holiday' },
    });
  });

  it('settles the EMI and closes the loan when payments now cover what is owed', async () => {
    prismaMock.eMISchedule.findUnique.mockResolvedValue(lateEmi({ status: 'PARTIAL', paidAmount: 1000 }));
    prismaMock.eMISchedule.count.mockResolvedValue(0);
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'OVERDUE' });
    prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
    await emiService.waiveLateFee('e1', 'u1', 'Bank holiday');
    expect(write().data.status).toBe('PAID');
    expect(write().data.paidDate).toBeInstanceOf(Date);
    expect(prismaMock.loan.updateMany.mock.calls[0][0].data.status).toBe('COMPLETED');
  });

  it('leaves the EMI status alone while money is still owed', async () => {
    await emiService.waiveLateFee('e1', 'u1', 'Bank holiday');
    expect(write().data).not.toHaveProperty('status');
  });

  it.each(['PAID', 'WAIVED'])('refuses a %s EMI', async (status) => {
    prismaMock.eMISchedule.findUnique.mockResolvedValue(lateEmi({ status }));
    await expect(emiService.waiveLateFee('e1', 'u1', 'Bank holiday')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.eMISchedule.updateMany).not.toHaveBeenCalled();
  });

  it('refuses an EMI with no fee', async () => {
    prismaMock.eMISchedule.findUnique.mockResolvedValue(lateEmi({ lateFee: 0 }));
    await expect(emiService.waiveLateFee('e1', 'u1', 'Bank holiday')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('returns 404 for an unknown EMI', async () => {
    prismaMock.eMISchedule.findUnique.mockResolvedValue(null);
    await expect(emiService.waiveLateFee('e1', 'u1', 'Bank holiday')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('a second click loses the guarded write with 409 and logs nothing', async () => {
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 0 });
    await expect(emiService.waiveLateFee('e1', 'u1', 'Bank holiday')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('collecting a payment', () => {
  const emi = {
    id: 'e1', loanId: 'l1', status: 'PENDING', amount: 1000, lateFee: 0, penaltyFee: 0, paidAmount: null, interest: 100, principal: 900, payments: [],
    loan: { loanNo: 'L1', customerId: 'c1', deletedAt: null, customer: { id: 'c1', name: 'Asha', phone: '9876543210', email: 'a@x.in', branchId: 'b1' } },
  };
  const CASH = (amount) => ({ amount, paymentMode: 'CASH' });
  const withEmi = (over) => prismaMock.eMISchedule.findUnique.mockResolvedValue({ ...emi, ...over });
  const claim = () => prismaMock.eMISchedule.updateMany.mock.calls.at(-1)[0];

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue({ name: 'Staff', branchId: null });
    prismaMock.eMISchedule.findUnique.mockResolvedValue(emi);
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.count.mockResolvedValue(1);
    prismaMock.payment.create.mockResolvedValue({ id: 'p1' });
    prismaMock.payment.findFirst.mockResolvedValue(null);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 12345 } });
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
  });

  it('refuses more than is left on the EMI and saves nothing', async () => {
    await expect(emiService.collectPayment('e1', CASH(10000), 'u1')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
  });

  it('counts fees and part payments in what is left', async () => {
    withEmi({ lateFee: 100, status: 'PARTIAL', paidAmount: 400, payments: [{ amount: 400 }] });
    await expect(emiService.collectPayment('e1', CASH(700.01), 'u1')).rejects.toMatchObject({ statusCode: 400 });
    await emiService.collectPayment('e1', CASH(700), 'u1');
    expect(claim().data).toMatchObject({ status: 'PAID', paidAmount: 1100 });
  });

  it('saves how each payment splits: fees, then interest, then principal, counting earlier payments', async () => {
    withEmi({ lateFee: 100, status: 'PARTIAL', paidAmount: 150, payments: [{ amount: 150 }] });
    await emiService.collectPayment('e1', CASH(200), 'u1');
    // 150 already covered the 100 fee and 50 of the 100 interest
    expect(prismaMock.payment.create.mock.calls.at(-1)[0].data).toMatchObject({ feesPaid: 0, interestPaid: 50, principalPaid: 150 });
  });

  it('a part payment leaves the EMI part-paid', async () => {
    await emiService.collectPayment('e1', CASH(400), 'u1');
    expect(claim().data).toMatchObject({ status: 'PARTIAL', paidAmount: 400, paidDate: null });
  });

  it('three part payments that add up exactly settle the EMI despite decimal drift', async () => {
    withEmi({ amount: 1237.13, status: 'PARTIAL', payments: [{ amount: 100.11 }, { amount: 1037.02 }] });
    await emiService.collectPayment('e1', CASH(100), 'u1');
    expect(claim().data).toMatchObject({ status: 'PAID', paidAmount: 1237.13 });
  });

  it('a second person who saved on stale data gets 409, and no payment is created', async () => {
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 0 });
    await expect(emiService.collectPayment('e1', CASH(500), 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(claim().where).toMatchObject({ id: 'e1', paidAmount: null, lateFee: 0, penaltyFee: 0 });
    expect(prismaMock.payment.create).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('takes the receipt lock before counting, so numbers cannot clash', async () => {
    prismaMock.payment.count.mockResolvedValueOnce(5);
    await emiService.collectPayment('e1', CASH(500), 'u1');
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prismaMock.payment.count.mock.invocationCallOrder.at(-1));
    expect(prismaMock.payment.create.mock.calls[0][0].data.receiptNo).toBe('RCP-00000006');
  });

  it('writes who collected what to the audit log', async () => {
    await emiService.collectPayment('e1', CASH(500), 'u1');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1', loanId: 'l1', action: 'EMI_COLLECTED', entity: 'Payment', entityId: 'p1',
      newValues: { amount: 500, paymentMode: 'CASH' },
    });
  });

  it('refuses a payment on a deleted loan', async () => {
    withEmi({ loan: { ...emi.loan, deletedAt: new Date() } });
    await expect(emiService.collectPayment('e1', CASH(500), 'u1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('hides an EMI from another branch', async () => {
    await expect(emiService.collectPayment('e1', CASH(500), 'u1', 'b2')).rejects.toMatchObject({ statusCode: 404 });
    await emiService.collectPayment('e1', CASH(500), 'u1', 'b1');
    expect(prismaMock.payment.create).toHaveBeenCalledTimes(1);
  });

  it('one transfer may pay two EMIs of the same customer, but not the same EMI twice or another customer', async () => {
    const data = { ...CASH(500), paymentMode: 'UPI', transactionId: 'UTR1' };
    await emiService.collectPayment('e1', data, 'u1');
    const { where } = prismaMock.payment.findFirst.mock.calls.at(-1)[0];
    expect(where).toEqual({
      transactionId: 'UTR1', isReversed: false,
      OR: [{ emiId: 'e1' }, { emi: { loan: { customerId: { not: 'c1' } } } }],
    });
    prismaMock.payment.findFirst.mockResolvedValue({ id: 'old' });
    await expect(emiService.collectPayment('e1', data, 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('sends the closure email only after the save, with the real total paid', async () => {
    prismaMock.eMISchedule.count.mockResolvedValue(0);
    prismaMock.auditLog.create.mockImplementationOnce(async () => { expect(sendLoanClosureEmail).not.toHaveBeenCalled(); });
    await emiService.collectPayment('e1', CASH(1000), 'u1');
    await new Promise((resolve) => setTimeout(resolve));
    expect(sendLoanClosureEmail.mock.calls[0][0]).toMatchObject({ to: 'a@x.in', totalPaid: 12345 });
  });

  it('saves the payment details typed in the form', async () => {
    const paymentDetails = { chequeNo: '00123', bankName: 'SBI' };
    await emiService.collectPayment('e1', { amount: 1000, paymentMode: 'CHEQUE', paymentDetails }, 'u1');
    expect(prismaMock.payment.create.mock.calls.at(-1)[0].data.paymentDetails).toEqual(paymentDetails);
  });

  it('keeps leading zeros in a cheque number and rejects part of a note', () => {
    expect(paymentDetailsSchema.parse({ chequeNo: '00123', note500: 2 })).toEqual({ chequeNo: '00123', note500: 2 });
    expect(paymentDetailsSchema.safeParse({ note500: 1.5 }).success).toBe(false);
  });
});

describe('reversing a payment', () => {
  const payment = (emiOver = {}) => ({
    id: 'p1', emiId: 'e1', amount: 100, isReversed: false, paymentMode: 'CHEQUE', receiptNo: 'R1', paymentDetails: null,
    emi: { id: 'e1', loanId: 'l1', amount: 1137.13, lateFee: 0, penaltyFee: 0, paidAmount: 1237.13, paidDate: new Date(), loan: { customer: { branchId: 'b1' } }, ...emiOver },
  });
  const write = () => prismaMock.eMISchedule.updateMany.mock.calls.at(-1)[0];

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.payment.findUnique.mockResolvedValue(payment());
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'ACTIVE' });
  });

  it('what remains after rounding still counts as paid in full', async () => {
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 1137.1299999999999 } });
    await emiService.reversePayment('p1', 'u1', 'Wrong entry');
    expect(write().data).toMatchObject({ status: 'PAID', paidAmount: 1137.13 });
  });

  it('nothing left means pending, some left means part-paid', async () => {
    await emiService.reversePayment('p1', 'u1', 'Cheque bounced');
    expect(write().data).toMatchObject({ status: 'PENDING', paidAmount: 0, paidDate: null });
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 50 } });
    await emiService.reversePayment('p1', 'u1', 'Cheque bounced');
    expect(write().data).toMatchObject({ status: 'PARTIAL', paidAmount: 50 });
  });

  it('a second click gets 409 and changes nothing else', async () => {
    prismaMock.payment.updateMany.mockResolvedValue({ count: 0 });
    await expect(emiService.reversePayment('p1', 'u1', 'Cheque bounced')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.eMISchedule.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('a payment saved at the same moment gets 409 rather than being lost from the total', async () => {
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 0 });
    await expect(emiService.reversePayment('p1', 'u1', 'Cheque bounced')).rejects.toMatchObject({ statusCode: 409 });
    expect(write().where).toMatchObject({ id: 'e1', paidAmount: 1237.13 });
  });

  it('records the reason in the audit log', async () => {
    await emiService.reversePayment('p1', 'u1', 'Cheque bounced');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1', loanId: 'l1', action: 'PAYMENT_REVERSED', entity: 'Payment', entityId: 'p1',
      newValues: { reason: 'Cheque bounced', amount: 100, receiptNo: 'R1' },
    });
  });

  it('hides a payment from another branch', async () => {
    await expect(emiService.reversePayment('p1', 'u1', 'Cheque bounced', 'b2')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('payment form rules in the API', () => {
  const valid = (over) => collectSchema.safeParse({ amount: 1000, paymentMode: 'CASH', ...over }).success;

  it.each(['UPI', 'PAYTM', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS'])('%s needs a transaction ID', (paymentMode) => {
    expect(valid({ paymentMode })).toBe(false);
    expect(valid({ paymentMode, transactionId: 'UTR1' })).toBe(true);
  });

  it.each(['CHEQUE', 'DD'])('%s needs its number, date and bank', (paymentMode) => {
    expect(valid({ paymentMode })).toBe(false);
    expect(valid({ paymentMode, paymentDetails: { chequeNo: '00123', chequeDate: '2026-11-05' } })).toBe(false);
    expect(valid({ paymentMode, paymentDetails: { chequeNo: '00123', chequeDate: '2026-11-05', bankName: 'SBI' } })).toBe(true);
  });

  it('cash notes must match the amount, within a rupee for paise', () => {
    expect(valid({})).toBe(true);
    expect(valid({ paymentDetails: { note500: 1 } })).toBe(false);
    expect(valid({ paymentDetails: { note500: 2 } })).toBe(true);
    expect(valid({ amount: 1000.75, paymentDetails: { note500: 2 } })).toBe(true);
    expect(valid({ amount: 1001.5, paymentDetails: { note500: 2 } })).toBe(false);
  });

  it('refuses part of a paisa', () => {
    expect(valid({ amount: 100.555 })).toBe(false);
    expect(valid({ amount: 100.55 })).toBe(true);
  });
});

describe('EMI calendar', () => {
  beforeEach(() => { prismaMock.eMISchedule.findMany.mockResolvedValue([]); });

  it('asks for one Indian-time month and leaves out deleted loans', async () => {
    await emiService.getCalendar({ month: 11, year: 2026 });
    const { where } = prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0];
    expect(where.dueDate).toEqual({ gte: dayStart('2026-11-01'), lte: dayEnd('2026-11-30') });
    expect(where.loan.deletedAt).toBeNull();
  });

  it('needs a real month and year', () => {
    expect(calendarQuerySchema.safeParse({}).success).toBe(false);
    expect(calendarQuerySchema.safeParse({ month: '13', year: '2026' }).success).toBe(false);
    expect(calendarQuerySchema.parse({ month: '2', year: '2026' })).toEqual({ month: 2, year: 2026 });
  });
});

describe('branches', () => {
  it('limits everyone except admins to their own branch', () => {
    expect(branchOf({ role: 'ADMIN', branchId: 'b1' })).toBeNull();
    expect(branchOf({ role: 'SUPER_ADMIN', branchId: 'b1' })).toBeNull();
    expect(() => branchOf({ role: 'AGENT', branchId: null })).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(branchOf({ role: 'AGENT', branchId: 'b1' })).toBe('b1');
  });

  it('applies the branch to the lists', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([]);
    prismaMock.eMISchedule.count.mockResolvedValue(0);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payment.groupBy.mockResolvedValue([]);
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 }, _count: { _all: 0 } });
    const byBranch = { customer: { branchId: 'b1' } };

    await emiService.getTodayCollections('b1');
    expect(prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0].where.loan).toMatchObject(byBranch);
    expect(prismaMock.payment.aggregate.mock.calls.at(-1)[0].where.emi.loan).toEqual(byBranch);

    await emiService.getOverdue({}, 'b1');
    expect(prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0].where.loan).toMatchObject(byBranch);

    await emiService.getCalendar({ month: 11, year: 2026 }, 'b1');
    expect(prismaMock.eMISchedule.findMany.mock.calls.at(-1)[0].where.loan).toMatchObject(byBranch);

    await emiService.listPayments({}, 'b1');
    expect(prismaMock.payment.findMany.mock.calls.at(-1)[0].where.emi.loan).toEqual(byBranch);
    expect(prismaMock.payment.groupBy.mock.calls.at(-1)[0].where.emi.loan).toEqual(byBranch);
  });
});
