/**
 * Collateral release, and why a reversal is refused once a loan has really been closed out.
 * Database, SMS, email and receipts are mocked.
 * Run: npm test -- --testPathPattern="collateral"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  loan: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  eMISchedule: { updateMany: jest.fn() },
  payment: { findUnique: jest.fn(), updateMany: jest.fn(), aggregate: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: {} }));
jest.unstable_mockModule('../../../services/receipt.service.js', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(), queueReceiptEmail: jest.fn().mockResolvedValue(),
}));

const { default: loanService } = await import('../loan.service.js');
const { default: emiService } = await import('../../emi/emi.service.js');

const closedGoldLoan = (over = {}) => ({ id: 'L1', status: 'COMPLETED', securityType: 'Gold', collateralReleasedAt: null, ...over });
const REQUEST = { releasedTo: 'Asha Patel', note: 'Checked 3 pieces, 20 g' };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.loan.findFirst.mockResolvedValue(closedGoldLoan());
  prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.eMISchedule.updateMany.mockResolvedValue({ count: 1 });
});

describe('releasing collateral', () => {
  it.each(['COMPLETED', 'CLOSED'])('records who took it back from a %s loan', async (status) => {
    prismaMock.loan.findFirst.mockResolvedValue(closedGoldLoan({ status }));
    await loanService.releaseCollateral('L1', REQUEST, 'u1');
    const write = prismaMock.loan.updateMany.mock.calls[0][0];
    expect(write.where).toEqual({ id: 'L1', status, collateralReleasedAt: null });
    expect(write.data).toMatchObject({ collateralReleasedBy: 'u1', collateralReleasedTo: 'Asha Patel', collateralReleaseNote: 'Checked 3 pieces, 20 g' });
    expect(write.data.collateralReleasedAt).toBeInstanceOf(Date);
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1', loanId: 'L1', action: 'COLLATERAL_RELEASED', entity: 'Loan', entityId: 'L1',
      newValues: { releasedTo: 'Asha Patel', securityType: 'Gold' },
    });
  });

  it.each(['ACTIVE', 'OVERDUE', 'DISBURSED', 'WRITTEN_OFF'])('refuses a %s loan', async (status) => {
    prismaMock.loan.findFirst.mockResolvedValue(closedGoldLoan({ status }));
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a loan with no collateral', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(closedGoldLoan({ securityType: null }));
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses collateral that was already released', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(closedGoldLoan({ collateralReleasedAt: new Date() }));
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('a second release that loses the race returns 409 and logs nothing', async () => {
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown or deleted loan', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it("only finds loans in the user's branch", async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(loanService.releaseCollateral('L1', REQUEST, 'u1', 'b1')).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.loan.findFirst.mock.calls.at(-1)[0].where).toMatchObject({ id: 'L1', customer: { branchId: 'b1' } });
  });
});

describe('reversing a payment', () => {
  const svc = () => emiService;
  const payment = (loan) => ({
    id: 'p1', emiId: 'e1', isReversed: false, paymentDetails: null,
    emi: { id: 'e1', loanId: 'L1', amount: 1000, lateFee: 0, penaltyFee: 0, paidDate: new Date(), loan },
  });

  it('is refused once the collateral has gone back to the customer', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(payment({ collateralReleasedAt: new Date(), foreclosedAt: null }));
    await expect(svc().reversePayment('p1', 'u1', 'Cheque bounced')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.payment.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('is refused for an older payment on a foreclosed loan', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(payment({ collateralReleasedAt: null, foreclosedAt: new Date() }));
    await expect(svc().reversePayment('p1', 'u1', 'Wrong entry')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.payment.updateMany).not.toHaveBeenCalled();
  });

  it('still works while the collateral is held, and reopens the loan', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(payment({ collateralReleasedAt: null, foreclosedAt: null }));
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    prismaMock.loan.findUnique.mockResolvedValue({ status: 'COMPLETED' });
    await svc().reversePayment('p1', 'u1', 'Cheque bounced');
    expect(prismaMock.loan.updateMany.mock.calls[0][0].data.status).toBe('ACTIVE');
  });

  it('asks for the loan facts it decides on', async () => {
    prismaMock.payment.findUnique.mockResolvedValue(null);
    await expect(svc().reversePayment('p1', 'u1', 'Cheque bounced')).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.payment.findUnique.mock.calls[0][0].include.emi.include.loan.select).toMatchObject({ collateralReleasedAt: true, foreclosedAt: true });
  });
});
