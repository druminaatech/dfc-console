/**
 * Deleting a loan. A disbursed loan is real money, so it must stay in the books. Database is mocked.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  loan: { findUnique: jest.fn(), update: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: {} }));

const { default: loans } = await import('../loan.service.js');

describe('deleting a loan', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.loan.update.mockResolvedValue({ id: 'L1' });
  });

  it.each(['ACTIVE', 'COMPLETED', 'WRITTEN_OFF'])('refuses a disbursed %s loan, so it cannot vanish from the reports', async (status) => {
    prismaMock.loan.findUnique.mockResolvedValue({ id: 'L1', loanNo: 'L1', status, disbursedAt: new Date(), deletedAt: null });
    await expect(loans.delete('L1', 'u1')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.loan.update).not.toHaveBeenCalled();
  });

  it('allows a loan never paid out, and records who deleted it', async () => {
    prismaMock.loan.findUnique.mockResolvedValue({ id: 'L1', loanNo: 'L1', status: 'DRAFT', disbursedAt: null, deletedAt: null });
    await loans.delete('L1', 'u1');
    expect(prismaMock.loan.update.mock.calls[0][0].data.deletedBy).toBe('u1');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', loanId: 'L1', action: 'LOAN_DELETED', entity: 'Loan', entityId: 'L1' });
  });
});
