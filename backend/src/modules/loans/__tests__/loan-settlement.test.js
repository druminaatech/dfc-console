/**
 * The one rule for closing and reopening a loan, and the two payment paths and renewal that depend on it.
 * Database, SMS, email and receipts are mocked.
 * Run: npm test -- --testPathPattern="loan-settlement"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  user: { findUnique: jest.fn() },
  loan: { findUnique: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  eMISchedule: { findUnique: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
  payment: { create: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn(), findFirst: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  default: { sendLoanClosureEmail: jest.fn().mockResolvedValue() }, sendLoanRenewalEmail: jest.fn(),
}));
jest.unstable_mockModule('../../../services/receipt.service.js', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(), queueReceiptEmail: jest.fn().mockResolvedValue(),
}));
jest.unstable_mockModule('../../../utils/idGenerator.js', () => ({
  generateReceiptNos: jest.fn().mockResolvedValue(['R1']), generateLoanNo: jest.fn(), retryOnLoanNoClash: jest.fn(),
}));

const { closeLoanIfSettled, reopenLoanIfClosed, RUNNING_LOAN, OPEN_EMI } = await import('../loan-settlement.js');
const { default: emiService } = await import('../../emi/emi.service.js');
const { default: renewalService } = await import('../../renewals/renewal.service.js');

const tx = prismaMock;

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.eMISchedule.count.mockResolvedValue(0);
});

describe('status lists', () => {
  it('names the loan and EMI statuses other modules rely on', () => {
    expect(RUNNING_LOAN).toEqual(['DISBURSED', 'ACTIVE', 'OVERDUE']);
    expect(OPEN_EMI).toEqual(['PENDING', 'PARTIAL', 'OVERDUE']);
  });
});

describe('closeLoanIfSettled', () => {
  it('closes a running loan with no open EMIs and records the real previous status', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'OVERDUE' });
    expect(await closeLoanIfSettled(tx, 'L1', 'u1', 'All EMIs paid')).toBe(true);
    const write = prismaMock.loan.updateMany.mock.calls[0][0];
    expect(write.where).toEqual({ id: 'L1', status: 'OVERDUE' });
    expect(write.data.status).toBe('COMPLETED');
    expect(write.data.closedAt).toBeInstanceOf(Date);
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({
      loanId: 'L1', fromStatus: 'OVERDUE', toStatus: 'COMPLETED', changedBy: 'u1', note: 'All EMIs paid',
    });
  });

  it('leaves a loan open while an EMI is open', async () => {
    prismaMock.eMISchedule.count.mockResolvedValue(1);
    expect(await closeLoanIfSettled(tx, 'L1', 'u1', 'x')).toBe(false);
    expect(prismaMock.eMISchedule.count.mock.calls[0][0].where).toEqual({ loanId: 'L1', status: { in: OPEN_EMI } });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('never moves a WRITTEN_OFF loan when its last EMI is paid', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'WRITTEN_OFF' });
    expect(await closeLoanIfSettled(tx, 'L1', 'u1', 'x')).toBe(false);
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('writes no history when someone else closed the loan first', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    expect(await closeLoanIfSettled(tx, 'L1', 'u1', 'x')).toBe(false);
    expect(prismaMock.loanStatusHistory.create).not.toHaveBeenCalled();
  });
});

describe('reopenLoanIfClosed', () => {
  it.each(['COMPLETED', 'CLOSED'])('reopens a %s loan to ACTIVE and clears closedAt', async (status) => {
    prismaMock.loan.findUnique.mockResolvedValue({ status });
    expect(await reopenLoanIfClosed(tx, 'L1', 'u1', 'Bounced')).toBe(true);
    expect(prismaMock.loan.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 'L1', status }, data: { status: 'ACTIVE', closedAt: null },
    });
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({ fromStatus: status, toStatus: 'ACTIVE', note: 'Bounced' });
  });

  it('does nothing when the loan was not closed', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    expect(await reopenLoanIfClosed(tx, 'L1', 'u1', 'x')).toBe(false);
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });
});

const emi = (over = {}) => ({
  id: 'e1', loanId: 'L1', status: 'PENDING', amount: 1000, lateFee: 100, penaltyFee: 50, interest: 100, principal: 900, payments: [],
  loan: { loanNo: 'L1', totalAmount: 1000, customer: { id: 'c1', name: 'Asha', phone: '9876543210' } }, ...over,
});

describe('EMI payments', () => {
  const svc = () => emiService;
  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({ name: 'Staff', branchId: null });
    prismaMock.eMISchedule.findUnique.mockResolvedValue(emi());
    prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.payment.create.mockResolvedValue({ id: 'p1' });
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 1150 } });
  });

  it('closes a finished loan as COMPLETED, from its real status', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'DISBURSED' });
    await svc().collectPayment('e1', { amount: 1150, paymentMode: 'CASH' }, 'u1');
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({ fromStatus: 'DISBURSED', toStatus: 'COMPLETED' });
  });

  it('allocates a payment to late fees before interest, instead of treating them as excess', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    const { allocation } = await svc().collectPayment('e1', { amount: 1150, paymentMode: 'CASH' }, 'u1');
    expect(allocation).toMatchObject({ penalty: '150', interest: '100', principal: '900', excess: '0' });
  });

  it('reopens a closed loan when a payment is reversed', async () => {
    prismaMock.payment.findUnique.mockResolvedValue({ id: 'p1', emiId: 'e1', isReversed: false, emi: emi({ status: 'PAID', paidDate: new Date() }) });
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'COMPLETED' });
    await svc().reversePayment('p1', 'u1', 'Cheque bounced');
    expect(prismaMock.loan.updateMany.mock.calls[0][0].data).toEqual({ status: 'ACTIVE', closedAt: null });
  });
});

describe('renewal', () => {
  it.each(['COMPLETED', 'CLOSED'])('treats a %s loan as eligible', async (status) => {
    prismaMock.loan.findUnique.mockResolvedValue({ id: 'L1', status, customer: { kycVerified: true, dob: new Date('1990-01-01') } });
    const res = await renewalService.checkEligibility('L1');
    expect(res.eligible).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('still refuses a running loan', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ id: 'L1', status: 'ACTIVE', customer: { kycVerified: true, dob: new Date('1990-01-01') } });
    expect((await renewalService.checkEligibility('L1')).eligible).toBe(false);
  });
});
