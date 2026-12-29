/**
 * The money rules of the reports. Database is mocked; the SQL itself is proved by a throwaway-database check.
 * Run: npm test -- --testPathPattern="reports.test"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  $queryRaw: jest.fn(),
  user: { findMany: jest.fn(), count: jest.fn().mockResolvedValue(0) },
  customer: { count: jest.fn().mockResolvedValue(0) },
  loan: { count: jest.fn(), aggregate: jest.fn(), groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
  eMISchedule: { findMany: jest.fn(), count: jest.fn() },
  payment: { findMany: jest.fn(), groupBy: jest.fn(), aggregate: jest.fn() },
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { default: reports, lastMonthsIST } = await import('../report.service.js');
const { dayStart, dayEnd, todayIST } = await import('../../../utils/ist.js');

const lastCall = (fn) => fn.mock.calls.at(-1)[0];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user.findMany.mockResolvedValue([{ id: 'u1', name: 'Staff One' }, { id: 'u2', name: 'Boss' }]);
  prismaMock.payment.findMany.mockResolvedValue([]);
  prismaMock.payment.groupBy.mockResolvedValue([]);
  prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: null }, _count: { _all: 0 } });
  prismaMock.loan.count.mockResolvedValue(0);
  prismaMock.loan.aggregate.mockResolvedValue({ _sum: { writeOffAmount: 0 }, _count: { _all: 0 } });
  prismaMock.eMISchedule.findMany.mockResolvedValue([]);
  prismaMock.eMISchedule.count.mockResolvedValue(0);
  prismaMock.$queryRaw.mockResolvedValue([]);
});

describe('transaction history', () => {
  it('works out its totals for the whole filter, not one page', async () => {
    prismaMock.payment.groupBy.mockResolvedValue([
      { paymentMode: 'CASH', _sum: { amount: 700.1 }, _count: { _all: 3 } },
      { paymentMode: 'UPI', _sum: { amount: 300.2 }, _count: { _all: 2 } },
    ]);
    prismaMock.loan.count.mockResolvedValue(4);
    expect(await reports.getTransactionHistory({ limit: '1' })).toMatchObject({ totalCount: 5, totalAmount: 1000.3, cashAmount: 700.1, uniqueLoans: 4 });
  });

  it('counts unique loans under the same filter', async () => {
    await reports.getTransactionHistory({ paymentMode: 'UPI' });
    const { where } = lastCall(prismaMock.loan.count);
    expect(where.emiSchedules.some.payments.some.paymentMode).toBe('UPI');
  });

  it('searches on the server: loan, customer, phone, receipt and reference', async () => {
    await reports.getTransactionHistory({ search: 'ravi' });
    const { OR } = lastCall(prismaMock.payment.findMany).where;
    expect(JSON.stringify(OR)).toContain('receiptNo');
    expect(JSON.stringify(OR)).toContain('transactionId');
    expect(JSON.stringify(OR)).toContain('loanNo');
    expect(JSON.stringify(OR)).toContain('phone');
    expect(JSON.stringify(OR)).toContain('"name"');
  });

  it('never asks for payment details, which hold bank account numbers', async () => {
    await reports.getTransactionHistory({});
    expect(lastCall(prismaMock.payment.findMany).select.paymentDetails).toBeUndefined();
  });

  it('shows payments by default, and filters reversals by the day they were reversed', async () => {
    await reports.getTransactionHistory({ from: '2026-11-01', to: '2026-11-02' });
    expect(lastCall(prismaMock.payment.findMany).where).toMatchObject({ isReversed: false, paidAt: { gte: dayStart('2026-11-01') } });
    await reports.getTransactionHistory({ reversed: 'true', from: '2026-11-01', to: '2026-11-02' });
    const { where } = lastCall(prismaMock.payment.findMany);
    expect(where).toMatchObject({ isReversed: true, reversedAt: { gte: dayStart('2026-11-01'), lte: dayEnd('2026-11-02') } });
    expect(where.paidAt).toBeUndefined();
  });

  it('says who reversed a payment and why', async () => {
    prismaMock.payment.findMany.mockResolvedValue([{
      id: 'p1', amount: 100, paymentMode: 'CHEQUE', paidAt: new Date(), collectedBy: 'u1', reversedBy: 'u2', reversedAt: new Date(), reversalReason: 'Bounced',
      emi: { emiNumber: 1, loan: { id: 'L1', loanNo: 'L', customer: { name: 'Asha', phone: '1' } } },
    }]);
    const { transactions: [t] } = await reports.getTransactionHistory({ reversed: 'true' });
    expect(t).toMatchObject({ reversalReason: 'Bounced', reversedByName: 'Boss', loanId: 'L1' });
    expect(t.collectedBy.name).toBe('Staff One');
  });

  it('refuses an unknown payment mode instead of failing', async () => {
    await expect(reports.getTransactionHistory({ paymentMode: 'GOLD' })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('outstanding dues', () => {
  const emi = (over = {}) => ({
    id: 'e', emiNumber: 1, dueDate: new Date(Date.now() - 45 * 86400000), amount: 1000, paidAmount: 0, lateFee: 0, penaltyFee: 0, status: 'OVERDUE',
    loan: { id: 'L1', loanNo: 'L1', customer: { name: 'Asha' } }, ...over,
  });

  it('an EMI due today is not overdue yet', async () => {
    await reports.getOutstanding({});
    expect(lastCall(prismaMock.eMISchedule.findMany).where.dueDate).toEqual({ lt: dayStart(todayIST()) });
  });

  it('counts running loans only, so written-off loans do not inflate what is collectible', async () => {
    await reports.getOutstanding({});
    expect(lastCall(prismaMock.eMISchedule.findMany).where.loan.status).toEqual({ in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] });
  });

  it('labels risk the same way as portfolio at risk', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([emi()]);
    const { accounts: [a] } = await reports.getOutstanding({});
    expect(a.class).toBe('Watch');
  });
});

describe('dashboard', () => {
  it('counts overdue EMIs from before today, on running loans', async () => {
    await reports.getDashboard({});
    const overdue = prismaMock.eMISchedule.count.mock.calls[0][0].where;
    expect(overdue.dueDate).toEqual({ lt: dayStart(todayIST()) });
    expect(overdue.loan.status).toEqual({ in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] });
  });

  it('keeps to the branch it is given', async () => {
    await reports.getDashboard({ branchId: 'b1' });
    expect(prismaMock.loan.count.mock.calls[0][0].where.customer).toEqual({ branchId: 'b1' });
    expect(prismaMock.eMISchedule.count.mock.calls[0][0].where.loan.customer).toEqual({ branchId: 'b1' });
    expect(prismaMock.loan.groupBy.mock.calls[0][0].where.customer).toEqual({ branchId: 'b1' });
    expect(prismaMock.loan.findMany.mock.calls[0][0].where.customer).toEqual({ branchId: 'b1' });
    expect(prismaMock.user.count.mock.calls[0][0].where.branchId).toBe('b1');
  });

  it('the last six months run in Indian time and across the new year', () => {
    expect(lastMonthsIST(6, Date.parse('2027-02-10T00:00:00Z'))).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    // 31 Dec 20:00 UTC is already 1 January in India
    expect(lastMonthsIST(2, Date.parse('2026-12-31T20:00:00Z'))).toEqual(['2026-12', '2027-01']);
  });

  it('adds up the stages, the approval rate and the months from the database', async () => {
    prismaMock.loan.groupBy.mockResolvedValue([
      { status: 'PENDING_APPROVAL', _count: { _all: 2 }, _sum: { amount: 30000 } },
      { status: 'DRAFT', _count: { _all: 1 }, _sum: { amount: 5000 } },
      { status: 'ACTIVE', _count: { _all: 3 }, _sum: { amount: 90000.1 } },
      { status: 'CLOSED', _count: { _all: 1 }, _sum: { amount: 10000 } },
      { status: 'REJECTED', _count: { _all: 1 }, _sum: { amount: 8000 } },
    ]);
    const month = lastMonthsIST(1)[0];
    // created vs disbursed is told apart by the column passed into the query
    prismaMock.$queryRaw.mockImplementation(async (strings, ...values) => {
      if (!strings.join('').includes('AS loans')) return [];
      return JSON.stringify(values).includes('createdAt')
        ? [{ month, loans: 4, amount: '40000' }]
        : [{ month, loans: 2, amount: '25000.5' }];
    });
    const d = await reports.getDashboard({});
    expect(d.pipeline).toEqual({ pending: { count: 3, amount: 35000 }, approved: { count: 0, amount: 0 }, disbursed: { count: 3, amount: 90000.1 } });
    expect(d.portfolio).toEqual({ count: 8, amount: 143000.1 });
    expect(d.approval).toEqual({ approved: 4, decided: 5 });
    expect(d.months).toHaveLength(6);
    expect(d.months.at(-1)).toEqual({ month, loans: 4, amount: 40000, disbursed: 25000.5 });
    expect(d.months[0]).toMatchObject({ loans: 0, amount: 0, disbursed: 0 });
  });
});

describe('cash reconciliation', () => {
  beforeEach(() => {
    prismaMock.payment.findMany.mockResolvedValue([
      { amount: 500, paymentMode: 'CASH', collectedBy: 'u1' },
      { amount: 300, paymentMode: 'CHEQUE', collectedBy: 'u1' },
      { amount: 100, paymentMode: 'DD', collectedBy: 'u1' },
      { amount: 200, paymentMode: 'UPI', collectedBy: 'u1' },
    ]);
  });

  it('keeps cheques and DDs apart from UPI and bank, because they may not have cleared', async () => {
    const r = await reports.getCashReconciliation({ date: '2026-11-05' });
    expect(r.collectors[0]).toMatchObject({ cash: 500, cheque: 400, digital: 200, total: 1100, count: 4 });
    expect(r).toMatchObject({ total: 1100, cashInHand: 500, chequeTotal: 400 });
  });

  it('reports what was reversed that day, so a changed total can be explained', async () => {
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 750 }, _count: { _all: 2 } });
    const r = await reports.getCashReconciliation({ date: '2026-11-05', branchId: 'b1' });
    expect(r.reversed).toEqual({ count: 2, amount: 750 });
    expect(lastCall(prismaMock.payment.aggregate).where).toMatchObject({
      isReversed: true, reversedAt: { gte: dayStart('2026-11-05'), lte: dayEnd('2026-11-05') },
      emi: { loan: { customer: { branchId: 'b1' } } },
    });
  });
});

describe('income', () => {
  it('shows extra charges on their own and keeps them out of total income', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ period: '2026-11-01T00:00:00Z', collected: 1100, interest: 100, principal: 900, fees: 100 }])
      .mockResolvedValueOnce([{ period: '2026-11-01T00:00:00Z', fee: 1000, extra: 500 }]);
    const { rows: [r], totals } = await reports.getIncomeReport({ from: '2026-11-01' });
    expect(r).toMatchObject({ period: '2026-11', interest: 100, lateFees: 100, processingFee: 1000, extraCharges: 500, totalIncome: 1200 });
    expect(totals).toMatchObject({ extraCharges: 500, totalIncome: 1200 });
  });

  it('uses the split saved on a payment, and only estimates older payments', async () => {
    await reports.incomeByPeriod({});
    const sql = lastCall(prismaMock.$queryRaw).join(' ');
    expect(sql).toContain('COALESCE(p."interestPaid"');
    expect(sql).toContain('COALESCE(p."principalPaid"');
    expect(sql).toContain('COALESCE(p."feesPaid"');
  });
});

describe('portfolio at risk', () => {
  it('lists every late loan, however many', async () => {
    const old = new Date(Date.now() - 40 * 86400000);
    prismaMock.$queryRaw.mockResolvedValue(Array.from({ length: 350 }, (_, i) => ({
      loanId: `L${i}`, loanNo: `L${i}`, name: 'A', phone: '1', status: 'ACTIVE', principalOutstanding: 10, overdueAmount: 5, oldestDue: old,
    })));
    const r = await reports.getPortfolioAtRisk({});
    expect(r.loans).toHaveLength(350);
    expect(r.loans[0]).toMatchObject({ loanId: 'L0', class: 'Watch' });
  });
});
