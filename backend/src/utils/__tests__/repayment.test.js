/**
 * Repayment intervals: installment counts, month-end due dates, schedules that close to zero.
 * Run: npm test -- --testPathPattern="repayment"
 */
import { describe, it, expect } from '@jest/globals';
import { installmentCount, addInterval, computeTerms, buildSchedule, firstDueDate } from '../repayment.js';

const iso = (d) => d.toISOString().slice(0, 10);
const D = (s) => new Date(`${s}T00:00:00.000Z`);

describe('installmentCount', () => {
  it.each([
    [12, 'MONTHLY', 12], [12, 'DAYS_15', 24], [12, 'DAYS_7', 52], [6, 'DAYS_7', 26], [1, 'DAYS_7', 4], [1, 'DAYS_15', 2],
  ])('%i months, %s -> %i installments', (m, i, n) => expect(installmentCount(m, i)).toBe(n));
});

describe('due dates', () => {
  it('every 7 / 15 days adds exactly that many days', () => {
    expect(iso(addInterval(D('2026-01-01'), 1, 'DAYS_7'))).toBe('2026-01-08');
    expect(iso(addInterval(D('2026-01-01'), 3, 'DAYS_15'))).toBe('2026-02-15');
  });

  it('monthly keeps the original day, and uses the last day when the month is shorter', () => {
    const base = D('2026-01-31');
    expect([0, 1, 2, 3, 4].map((i) => iso(addInterval(base, i, 'MONTHLY')))).toEqual([
      '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31',
    ]);
  });

  it('does not drift: the clamped February date does not pull later months to the 28th', () => {
    expect(iso(addInterval(D('2026-01-31'), 12, 'MONTHLY'))).toBe('2027-01-31');
  });

  it('leap year February', () => {
    expect(iso(addInterval(D('2027-12-31'), 2, 'MONTHLY'))).toBe('2028-02-29');
    expect(iso(addInterval(D('2028-01-30'), 1, 'MONTHLY'))).toBe('2028-02-29');
  });

  it('crosses a year end', () => {
    expect(iso(addInterval(D('2026-11-15'), 3, 'MONTHLY'))).toBe('2027-02-15');
  });

  it('first installment is one interval after disbursement unless staff chose a date', () => {
    expect(iso(firstDueDate({ disbursedAt: D('2026-01-31'), interval: 'MONTHLY' }))).toBe('2026-02-28');
    expect(iso(firstDueDate({ disbursedAt: D('2026-01-31'), interval: 'DAYS_7' }))).toBe('2026-02-07');
    expect(iso(firstDueDate({ emiStartDate: D('2026-03-10'), disbursedAt: D('2026-01-31'), interval: 'MONTHLY' }))).toBe('2026-03-10');
  });
});

describe('computeTerms', () => {
  it('monthly reducing matches the standard EMI formula (100,000 @ 12% for 12 months)', () => {
    expect(computeTerms({ amount: 100000, rate: 12, months: 12 }).emi).toBe('8884.88');
  });

  it('monthly flat: interest = P x rate x years', () => {
    const t = computeTerms({ amount: 100000, rate: 12, months: 12, type: 'FLAT' });
    expect(t).toMatchObject({ n: 12, interest: '12000', total: '112000', emi: '9333.33' });
  });

  it('weekly and 15-day installments are smaller and more numerous than monthly', () => {
    const m = Number(computeTerms({ amount: 100000, rate: 24, months: 12 }).emi);
    const w = Number(computeTerms({ amount: 100000, rate: 24, months: 12, interval: 'DAYS_7' }).emi);
    const f = Number(computeTerms({ amount: 100000, rate: 24, months: 12, interval: 'DAYS_15' }).emi);
    expect(w).toBeLessThan(f);
    expect(f).toBeLessThan(m);
  });

  it('zero interest splits the principal evenly', () => {
    expect(computeTerms({ amount: 12000, rate: 0, months: 12 }).emi).toBe('1000');
  });
});

describe('buildSchedule', () => {
  const cases = [
    ['REDUCING', 'MONTHLY'], ['REDUCING', 'DAYS_15'], ['REDUCING', 'DAYS_7'],
    ['FLAT', 'MONTHLY'], ['FLAT', 'DAYS_15'], ['FLAT', 'DAYS_7'],
  ];

  it.each(cases)('%s / %s: right count, ends at zero, principal adds up to the loan', (type, interval) => {
    const rows = buildSchedule({ amount: 100000, rate: 18, months: 12, type, interval, firstDue: D('2026-01-31') });
    expect(rows).toHaveLength(installmentCount(12, interval));
    expect(Number(rows.at(-1).closingBalance)).toBe(0);
    const principal = rows.reduce((s, r) => s + Number(r.principal), 0);
    expect(principal).toBeCloseTo(100000, 1);
    expect(rows[0].emiNumber).toBe(1);
  });

  it('flat: total interest in the schedule equals the stated interest exactly', () => {
    const rows = buildSchedule({ amount: 100000, rate: 12, months: 12, type: 'FLAT', interval: 'DAYS_7', firstDue: D('2026-01-01') });
    const interest = rows.reduce((s, r) => s + Number(r.interest), 0);
    expect(interest).toBeCloseTo(12000, 2);
  });

  it('dates follow the interval, starting on the first due date', () => {
    const rows = buildSchedule({ amount: 10000, rate: 12, months: 3, interval: 'DAYS_15', firstDue: D('2026-01-01') });
    expect(rows.slice(0, 3).map((r) => iso(r.dueDate))).toEqual(['2026-01-01', '2026-01-16', '2026-01-31']);
  });

  it('monthly schedule from the 31st stays on month ends', () => {
    const rows = buildSchedule({ amount: 10000, rate: 12, months: 4, interval: 'MONTHLY', firstDue: D('2026-01-31') });
    expect(rows.map((r) => iso(r.dueDate))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
});
