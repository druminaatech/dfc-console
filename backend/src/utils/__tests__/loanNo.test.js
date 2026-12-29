/**
 * Loan numbers: LOAN-0001, LOAN-0002, ... like customer numbers, never reused, safe when two save at once.
 * Run: npm test -- --testPathPattern="loanNo.test"
 */
import { describe, it, expect, jest } from '@jest/globals';

const prismaMock = { loan: { findMany: jest.fn() } };
jest.unstable_mockModule('../../config/database.js', () => ({ default: prismaMock }));
const { generateLoanNo, retryOnLoanNoClash } = await import('../idGenerator.js');

const rows = (...ids) => ids.map((loanNo) => ({ loanNo }));

describe('generateLoanNo', () => {
  it('starts at LOAN-0001', async () => {
    prismaMock.loan.findMany.mockResolvedValue([]);
    expect(await generateLoanNo()).toBe('LOAN-0001');
  });

  it('takes the highest number + 1, so a deleted loan in the middle is not reused', async () => {
    prismaMock.loan.findMany.mockResolvedValue(rows('LOAN-0001', 'LOAN-0005', 'LOAN-0003'));
    expect(await generateLoanNo()).toBe('LOAN-0006');
  });

  it('compares as numbers (past 9999) and ignores old-format ids', async () => {
    prismaMock.loan.findMany.mockResolvedValue(rows('LOAN-9999', 'LOAN-10000', 'LOAN-2026-000123', 'LOAN-abc'));
    expect(await generateLoanNo()).toBe('LOAN-10001');
  });

  it('reads through the transaction it is given', async () => {
    const tx = { loan: { findMany: jest.fn().mockResolvedValue(rows('LOAN-0002')) } };
    expect(await generateLoanNo(tx)).toBe('LOAN-0003');
    expect(tx.loan.findMany).toHaveBeenCalled();
  });
});

describe('retryOnLoanNoClash', () => {
  const clash = () => Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['loan_no'] } });

  it('tries again when the number was just taken', async () => {
    const fn = jest.fn().mockRejectedValueOnce(clash()).mockResolvedValue('ok');
    expect(await retryOnLoanNoClash(fn)).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('gives up after a few tries, and never retries other errors', async () => {
    const always = jest.fn().mockRejectedValue(clash());
    await expect(retryOnLoanNoClash(always, 3)).rejects.toMatchObject({ code: 'P2002' });
    expect(always).toHaveBeenCalledTimes(3);
    const other = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'P2002', meta: { target: ['phone'] } }));
    await expect(retryOnLoanNoClash(other)).rejects.toThrow('x');
    expect(other).toHaveBeenCalledTimes(1);
  });
});
