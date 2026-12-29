/**
 * The hourly overdue sweep: EMI and loan status, and one-time late fees. Database and settings are mocked.
 * Run: npm test -- --testPathPattern="overdue"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  eMISchedule: { updateMany: jest.fn(), findMany: jest.fn() },
  loan: { findMany: jest.fn(), updateMany: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
const getAll = jest.fn();
const raiseConfigAlert = jest.fn();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../settings/settings.service.js', () => ({ default: { getAll } }));
jest.unstable_mockModule('../../settings/config-alert.js', () => ({ raiseConfigAlert }));

const { runOverdueSweep } = await import('../overdue.service.js');

const POLICY = { 'lateFee.type': 'PERCENTAGE', 'lateFee.value': '2', 'lateFee.graceDays': '0', 'lateFee.startDate': '2026-11-01' };
const NOW = new Date('2026-11-10T06:00:00Z'); // 10 Nov, 11:30 IST
const istMidnight = (day) => new Date(`${day}T00:00:00+05:30`);
const emi = (over = {}) => ({ id: 'e1', loanId: 'L1', emiNumber: 2, amount: 1000, loan: { createdBy: 'staff1' }, ...over });

const feeQuery = () => prismaMock.eMISchedule.findMany.mock.calls[0][0].where;
const feeWrite = () => prismaMock.eMISchedule.updateMany.mock.calls.at(-1)[0];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.$queryRaw.mockResolvedValue([{ locked: true }]);
  getAll.mockResolvedValue(POLICY);
  prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.eMISchedule.findMany.mockResolvedValue([]);
  prismaMock.loan.findMany.mockResolvedValue([]);
  prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
});

describe('marking EMIs overdue', () => {
  it('marks PENDING EMIs on running loans due before today, leaving PARTIAL as it is', async () => {
    await runOverdueSweep(NOW);
    expect(prismaMock.eMISchedule.updateMany.mock.calls[0][0]).toEqual({
      where: {
        status: 'PENDING',
        dueDate: { lt: istMidnight('2026-11-10') },
        loan: { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] } },
      },
      data: { status: 'OVERDUE' },
    });
  });

  it('does not treat an EMI due today as overdue at 00:30 IST, when UTC is still yesterday', async () => {
    await runOverdueSweep(new Date('2026-11-04T19:00:00Z'));
    expect(prismaMock.eMISchedule.updateMany.mock.calls[0][0].where.dueDate.lt).toEqual(istMidnight('2026-11-05'));
    expect(istMidnight('2026-11-05') > new Date('2026-11-04T18:29:59Z')).toBe(true);
  });

  it('reports how many it marked', async () => {
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 7 });
    expect((await runOverdueSweep(NOW)).emisMarked).toBe(7);
  });
});

describe('late fees', () => {
  it('asks only for open, never-charged EMIs on running loans', async () => {
    await runOverdueSweep(NOW);
    expect(feeQuery()).toMatchObject({
      status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] },
      lateFeeAppliedAt: null,
      loan: { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] } },
    });
  });

  it('applies a 2% fee on 1000 as 20, with its timestamp and an audit row', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([emi()]);
    const res = await runOverdueSweep(NOW);
    expect(feeWrite()).toEqual({
      where: { id: 'e1', lateFeeAppliedAt: null, status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] } },
      data: { lateFee: 20, lateFeeAppliedAt: NOW },
    });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      loanId: 'L1', action: 'LATE_FEE_APPLIED', entity: 'EMISchedule', entityId: 'e1', newValues: { lateFee: 20 },
    });
    expect(res.feesApplied).toBe(1);
  });

  it('applies a fixed fee as the set amount', async () => {
    getAll.mockResolvedValue({ ...POLICY, 'lateFee.type': 'FIXED', 'lateFee.value': '150' });
    prismaMock.eMISchedule.findMany.mockResolvedValue([emi()]);
    await runOverdueSweep(NOW);
    expect(feeWrite().data.lateFee).toBe(150);
  });

  it('never charges an EMI due before lateFee.startDate', async () => {
    await runOverdueSweep(NOW);
    expect(feeQuery().dueDate.gte).toEqual(istMidnight('2026-11-01'));
  });

  it('honours the grace period: with 3 days, charged only from the 4th day late', async () => {
    getAll.mockResolvedValue({ ...POLICY, 'lateFee.graceDays': '3' });
    await runOverdueSweep(NOW);
    const cutoff = feeQuery().dueDate.lt;
    expect(cutoff).toEqual(istMidnight('2026-11-07'));
    expect(istMidnight('2026-11-07') < cutoff).toBe(false); // due 7 Nov, 3 days late on 10 Nov: no fee
    expect(istMidnight('2026-11-06') < cutoff).toBe(true); // due 6 Nov, 4 days late: fee
  });

  it('does not charge again when the guarded write loses a race', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([emi()]);
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 0 });
    const res = await runOverdueSweep(NOW);
    expect(res.feesApplied).toBe(0);
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ['no settings', {}],
    ['no start date', { ...POLICY, 'lateFee.startDate': '' }],
    ['a bad start date', { ...POLICY, 'lateFee.startDate': '10-11-2026' }],
    ['an unknown type', { ...POLICY, 'lateFee.type': 'DAILY' }],
    ['a zero value', { ...POLICY, 'lateFee.value': '0' }],
    ['a negative value', { ...POLICY, 'lateFee.value': '-5' }],
    ['a percentage over 100', { ...POLICY, 'lateFee.value': '101' }],
  ])('with %s, it still marks status but charges nothing', async (_name, settings) => {
    getAll.mockResolvedValue(settings);
    const res = await runOverdueSweep(NOW);
    expect(prismaMock.eMISchedule.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.eMISchedule.findMany).not.toHaveBeenCalled();
    expect(res.feesApplied).toBe(0);
  });

  describe('by loan type', () => {
    const WITH_GOLD = { ...POLICY, 'lateFee.GOLD.type': 'FIXED', 'lateFee.GOLD.value': '300', 'lateFee.GOLD.graceDays': '5' };
    const queries = () => prismaMock.eMISchedule.findMany.mock.calls.map((c) => c[0].where);

    it('charges gold loans by their own rule and every other loan by the default', async () => {
      getAll.mockResolvedValue(WITH_GOLD);
      prismaMock.eMISchedule.findMany
        .mockResolvedValueOnce([emi({ id: 'personal' })])
        .mockResolvedValueOnce([emi({ id: 'gold' })]);
      const res = await runOverdueSweep(NOW);
      const [others, goldQ] = queries();
      expect(others.loan.loanCategory).toEqual({ notIn: ['GOLD'] });
      expect(goldQ.loan.loanCategory).toBe('GOLD');
      expect(goldQ.dueDate.lt).toEqual(istMidnight('2026-11-05')); // its own 5-day grace
      const fees = prismaMock.eMISchedule.updateMany.mock.calls.slice(1).map((c) => [c[0].where.id, c[0].data.lateFee]);
      expect(fees).toEqual([['personal', 20], ['gold', 300]]);
      expect(res.feesApplied).toBe(2);
    });

    it('never charges a loan type set to 0, even when the default charges', async () => {
      getAll.mockResolvedValue({ ...POLICY, 'lateFee.GOLD.value': '0' });
      await runOverdueSweep(NOW);
      expect(queries()).toHaveLength(1);
      expect(queries()[0].loan.loanCategory).toEqual({ notIn: ['GOLD'] });
    });

    it('charges a loan type with its own fee when the default is off', async () => {
      getAll.mockResolvedValue({ ...WITH_GOLD, 'lateFee.value': '0' });
      await runOverdueSweep(NOW);
      expect(queries()).toHaveLength(1);
      expect(queries()[0].loan.loanCategory).toBe('GOLD');
    });

    it('alerts naming the loan type whose rule is broken, and still charges the rest', async () => {
      getAll.mockResolvedValue({ ...POLICY, 'lateFee.GOLD.value': '300' }); // no type
      await runOverdueSweep(NOW);
      expect(raiseConfigAlert).toHaveBeenCalledWith('LATE_FEE_INVALID', expect.stringContaining('GOLD'));
      expect(queries()).toHaveLength(1);
    });
  });

  it('a failure on one EMI does not stop the rest', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([emi({ id: 'bad' }), emi({ id: 'good' })]);
    prismaMock.eMISchedule.updateMany
      .mockResolvedValueOnce({ count: 0 }) // the marking step
      .mockRejectedValueOnce(new Error('db hiccup'))
      .mockResolvedValueOnce({ count: 1 });
    expect((await runOverdueSweep(NOW)).feesApplied).toBe(1);
  });
});

describe('one sweep at a time, and loud failures', () => {
  it('does nothing when another server holds the sweep lock', async () => {
    prismaMock.$queryRaw.mockResolvedValue([{ locked: false }]);
    expect(await runOverdueSweep(NOW)).toEqual({ skipped: expect.any(String) });
    expect(prismaMock.eMISchedule.updateMany).not.toHaveBeenCalled();
  });

  it('alerts when a fee is set but the rule is invalid, and charges nothing', async () => {
    getAll.mockResolvedValue({ ...POLICY, 'lateFee.startDate': '' });
    await runOverdueSweep(NOW);
    expect(raiseConfigAlert).toHaveBeenCalledWith('LATE_FEE_INVALID', expect.any(String));
    expect(prismaMock.eMISchedule.findMany).not.toHaveBeenCalled();
  });

  it('stays quiet when late fees are simply off', async () => {
    getAll.mockResolvedValue({ 'lateFee.value': '0' });
    await runOverdueSweep(NOW);
    expect(raiseConfigAlert).not.toHaveBeenCalled();
  });
});

describe('loan status', () => {
  const late = { status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: istMidnight('2026-11-10') } };

  it('moves DISBURSED and ACTIVE loans with a late EMI to OVERDUE, with history', async () => {
    prismaMock.loan.findMany.mockResolvedValueOnce([{ id: 'L1', status: 'DISBURSED', createdBy: 'staff1' }]).mockResolvedValueOnce([]);
    const res = await runOverdueSweep(NOW);
    expect(prismaMock.loan.findMany.mock.calls[0][0].where).toEqual({
      deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE'] }, emiSchedules: { some: late },
    });
    expect(prismaMock.loan.updateMany.mock.calls[0][0]).toEqual({ where: { id: 'L1', status: 'DISBURSED' }, data: { status: 'OVERDUE' } });
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({
      loanId: 'L1', fromStatus: 'DISBURSED', toStatus: 'OVERDUE', changedBy: 'staff1', note: 'Automatic overdue sweep',
    });
    expect(res.loansOverdue).toBe(1);
  });

  it('moves an OVERDUE loan back to ACTIVE once nothing is late', async () => {
    prismaMock.loan.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'L2', status: 'OVERDUE', createdBy: 'staff1' }]);
    const res = await runOverdueSweep(NOW);
    expect(prismaMock.loan.findMany.mock.calls[1][0].where).toEqual({ deletedAt: null, status: 'OVERDUE', emiSchedules: { none: late } });
    expect(prismaMock.loan.updateMany.mock.calls[0][0].data).toEqual({ status: 'ACTIVE' });
    expect(res.loansCleared).toBe(1);
  });

  it('writes no history when another server moved the loan first', async () => {
    prismaMock.loan.findMany.mockResolvedValueOnce([{ id: 'L1', status: 'ACTIVE', createdBy: 'staff1' }]).mockResolvedValueOnce([]);
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    const res = await runOverdueSweep(NOW);
    expect(prismaMock.loanStatusHistory.create).not.toHaveBeenCalled();
    expect(res.loansOverdue).toBe(0);
  });

  it('a failure on one loan does not stop the rest', async () => {
    prismaMock.loan.findMany
      .mockResolvedValueOnce([{ id: 'bad', status: 'ACTIVE', createdBy: 's' }, { id: 'good', status: 'ACTIVE', createdBy: 's' }])
      .mockResolvedValueOnce([]);
    prismaMock.loan.updateMany.mockRejectedValueOnce(new Error('db hiccup')).mockResolvedValueOnce({ count: 1 });
    expect((await runOverdueSweep(NOW)).loansOverdue).toBe(1);
  });
});
