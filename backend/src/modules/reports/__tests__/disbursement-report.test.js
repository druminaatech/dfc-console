/**
 * Disbursement report: which loans were paid out, how, and to whom. Database is mocked.
 * Run: npm test -- --testPathPattern="disbursement-report"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = { loan: { findMany: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { default: reports } = await import('../report.service.js');

const loan = (over = {}) => ({
  id: 'L1', loanNo: 'LOAN-0001', loanCategory: 'GOLD', status: 'DISBURSED', amount: 100000, processingFee: 1000, extraCharges: 500, netDisbursement: null,
  disbursedAt: new Date('2026-11-05T00:00:00Z'), disbursementMode: 'NEFT', disbursementRef: 'UTR123', receiverName: 'Ravi', receiverBank: 'SBI',
  receiverAccount: '123456789012', receiverIfsc: 'SBIN0001234', customer: { name: 'Asha', phone: '9876543210' },
  statusHistory: [{ user: { name: 'Staff One' } }], ...over,
});
const query = () => prismaMock.loan.findMany.mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.loan.findMany.mockResolvedValue([loan()]);
});

describe('which loans it lists', () => {
  it('uses the payout date in India time, whole days at both ends', async () => {
    await reports.getDisbursementReport({ from: '2026-11-01', to: '2026-11-05' });
    expect(query().where.disbursedAt).toEqual({
      gte: new Date('2026-11-01T00:00:00+05:30'), lte: new Date('2026-11-05T23:59:59.999+05:30'),
    });
  });

  it('leaves out deleted loans and loans never paid out, even with no dates', async () => {
    await reports.getDisbursementReport({});
    expect(query().where.deletedAt).toBeNull();
    expect(query().where.disbursedAt).toEqual({ not: null });
  });

  it('keeps closed and written-off loans, since the money did go out', async () => {
    await reports.getDisbursementReport({});
    expect(query().where.status).toBeUndefined();
  });

  it('filters by branch and by mode', async () => {
    await reports.getDisbursementReport({ branchId: 'b1', mode: 'CASH' });
    expect(query().where.customer).toEqual({ branchId: 'b1' });
    expect(query().where.disbursementMode).toBe('CASH');
  });

  it('refuses an unknown mode', async () => {
    await expect(reports.getDisbursementReport({ mode: 'GOLD' })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.loan.findMany).not.toHaveBeenCalled();
  });

  it('refuses a bad date', async () => {
    await expect(reports.getDisbursementReport({ from: 'yesterday' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('lists the newest payout first', async () => {
    await reports.getDisbursementReport({});
    expect(query().orderBy).toEqual({ disbursedAt: 'desc' });
  });
});

describe('each row', () => {
  it('shows the amounts, payment, receiver and who disbursed it', async () => {
    const { rows } = await reports.getDisbursementReport({});
    expect(rows[0]).toMatchObject({
      loanNo: 'LOAN-0001', customer: 'Asha', phone: '9876543210', category: 'GOLD', status: 'DISBURSED',
      amount: 100000, fees: 1500, netPaid: 98500, mode: 'NEFT', reference: 'UTR123', receiver: 'Ravi', bank: 'SBI', ifsc: 'SBIN0001234', disbursedBy: 'Staff One',
    });
  });

  it('never shows a full account number, because reports get exported', async () => {
    const { rows } = await reports.getDisbursementReport({});
    expect(rows[0].account).toBe('XXXX9012');
    expect(JSON.stringify(rows)).not.toContain('123456789012');
  });

  it('asks only for the status change that paid the loan out', async () => {
    await reports.getDisbursementReport({});
    expect(query().select.statusHistory.where).toEqual({ toStatus: 'DISBURSED' });
  });

  it('prefers a saved net amount', async () => {
    prismaMock.loan.findMany.mockResolvedValue([loan({ netDisbursement: 99000 })]);
    expect((await reports.getDisbursementReport({})).rows[0].netPaid).toBe(99000);
  });

  it('copes with older loans that have no receiver, reference or history', async () => {
    prismaMock.loan.findMany.mockResolvedValue([loan({ receiverName: null, receiverAccount: null, disbursementRef: null, disbursementMode: null, statusHistory: [] })]);
    const [row] = (await reports.getDisbursementReport({})).rows;
    expect(row.receiver).toBe('Asha');
    expect(row.account).toBeNull();
    expect(row.reference).toBeNull();
    expect(row.disbursedBy).toBeNull();
    expect(row.mode).toBeNull();
  });
});

describe('totals', () => {
  beforeEach(() => {
    prismaMock.loan.findMany.mockResolvedValue([
      loan(),
      loan({ id: 'L2', amount: 50000.1, processingFee: 0, extraCharges: 0, disbursementMode: 'CASH', disbursementRef: null }),
    ]);
  });

  it('adds up the loans, fees and net paid, with no stray decimals', async () => {
    const { totals } = await reports.getDisbursementReport({});
    expect(totals).toEqual({ loans: 2, amount: 150000.1, fees: 1500, netPaid: 148500.1 });
  });

  it('splits the net paid by mode, so cash can be checked on its own', async () => {
    const { byMode, totals } = await reports.getDisbursementReport({});
    expect(byMode).toEqual(expect.arrayContaining([{ mode: 'NEFT', loans: 1, netPaid: 98500 }, { mode: 'CASH', loans: 1, netPaid: 50000.1 }]));
    expect(totals.loans).toBe(2);
  });

  it('is all zeros with no loans, not an error', async () => {
    prismaMock.loan.findMany.mockResolvedValue([]);
    expect(await reports.getDisbursementReport({})).toMatchObject({ rows: [], byMode: [], totals: { loans: 0, amount: 0, fees: 0, netPaid: 0 } });
  });
});
