/**
 * Loan lifecycle: Draft -> Pending Approval -> Approved -> Disbursed, request changes, edit-after-approval.
 * Prisma is mocked: `claim` models the guarded UPDATE (status must still match) so races can be simulated.
 * Run: npm test -- --testPathPattern="loan-lifecycle"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const loan = (over = {}) => ({
  id: 'L1', status: 'PENDING_APPROVAL', amount: 100000, interestRate: 12, tenure: 12, interestType: 'REDUCING',
  deletedAt: null, ...over,
});

const prismaMock = {
  loan: { findUnique: jest.fn(), updateMany: jest.fn() },
  loanStatusHistory: { create: jest.fn() },
  eMISchedule: { deleteMany: jest.fn(), createMany: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { default: svc } = await import('../loan.service.js');

const written = () => prismaMock.loan.updateMany.mock.calls.at(-1)[0];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.loan.updateMany.mockResolvedValue({ count: 1 });
});

describe('guarded status changes', () => {
  it('approve writes only if the loan is still PENDING_APPROVAL', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan());
    await svc.transition('L1', 'APPROVED', 'u1');
    expect(written().where).toEqual({ id: 'L1', status: 'PENDING_APPROVAL', deletedAt: null });
    expect(written().data).toMatchObject({ status: 'APPROVED', approvedBy: 'u1' });
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({ fromStatus: 'PENDING_APPROVAL', toStatus: 'APPROVED', changedBy: 'u1' });
  });

  it('a concurrent second approve loses with 409 and records no history', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan());
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.transition('L1', 'APPROVED', 'u2')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.loanStatusHistory.create).not.toHaveBeenCalled();
  });

  it('the person who created or submitted a loan cannot approve it', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ createdBy: 'maker' }));
    await expect(svc.transition('L1', 'APPROVED', 'maker')).rejects.toMatchObject({ statusCode: 403 });
    prismaMock.loan.findUnique.mockResolvedValue(loan({ createdBy: 'maker', updatedBy: 'submitter' }));
    await expect(svc.transition('L1', 'APPROVED', 'submitter')).rejects.toMatchObject({ statusCode: 403 });
    expect(prismaMock.loan.updateMany).not.toHaveBeenCalled();
  });

  it('a retry after approval is rejected as an invalid transition', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED' }));
    await expect(svc.transition('L1', 'APPROVED', 'u1')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('request changes', () => {
  it('needs a reason', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan());
    await expect(svc.transition('L1', 'CHANGES_REQUESTED', 'u1', {})).rejects.toMatchObject({ statusCode: 400 });
  });

  it('records who/why and clears any approval', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED' }));
    await svc.transition('L1', 'CHANGES_REQUESTED', 'rev1', { reason: 'Gold weight missing' });
    expect(written().data).toMatchObject({
      status: 'CHANGES_REQUESTED', changesRequestedReason: 'Gold weight missing', changesRequestedBy: 'rev1', approvedBy: null, approvedAt: null,
    });
  });

  it('staff can resubmit and the old reason is cleared', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'CHANGES_REQUESTED' }));
    await svc.transition('L1', 'PENDING_APPROVAL', 'staff1');
    expect(written().data).toMatchObject({ status: 'PENDING_APPROVAL', changesRequestedReason: null });
  });
});

describe('editing', () => {
  it('editing an APPROVED loan sends it back for re-review and logs who did it', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED' }));
    await svc.update('L1', { notes: 'fixed address' }, 'staff1');
    expect(written().where).toEqual({ id: 'L1', status: 'APPROVED', deletedAt: null });
    expect(written().data).toMatchObject({ status: 'PENDING_APPROVAL', approvedBy: null, approvedAt: null, updatedBy: 'staff1' });
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({ fromStatus: 'APPROVED', toStatus: 'PENDING_APPROVAL', changedBy: 'staff1' });
  });

  it('recomputes EMI and total when the terms change', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'CHANGES_REQUESTED' }));
    await svc.update('L1', { amount: 50000 }, 'staff1');
    const { emiAmount, totalAmount } = written().data;
    expect(emiAmount).toBeGreaterThan(4400);
    expect(emiAmount).toBeLessThan(4500); // 50,000 @ 12% for 12 months ~ 4,442.44
    expect(totalAmount).toBeCloseTo(emiAmount * 12, 0);
  });

  it('does not touch EMI when no term changes, and never moves the loan to another customer', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'DRAFT' }));
    await svc.update('L1', { notes: 'x', customerId: 'someone-else' }, 'staff1');
    expect(written().data).not.toHaveProperty('emiAmount');
    expect(written().data).not.toHaveProperty('customerId');
    expect(written().data).not.toHaveProperty('status'); // DRAFT stays DRAFT
  });

  it('the person who just sent an approved loan back can keep editing it while it waits; nobody else can', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'PENDING_APPROVAL', updatedBy: 'staff1' }));
    await svc.update('L1', { notes: 'fix' }, 'staff1');
    expect(written().where).toEqual({ id: 'L1', status: 'PENDING_APPROVAL', deletedAt: null });
    expect(written().data).not.toHaveProperty('status');
    expect(prismaMock.loanStatusHistory.create.mock.calls[0][0].data).toMatchObject({ toStatus: 'PENDING_APPROVAL', changedBy: 'staff1' });
    await expect(svc.update('L1', { notes: 'fix' }, 'someone-else')).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each(['DISBURSEMENT_PENDING', 'DISBURSED', 'REJECTED', 'PENDING_APPROVAL'])('cannot edit a %s loan', async (status) => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status }));
    await expect(svc.update('L1', { notes: 'x' }, 'u')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('disbursement', () => {
  const pay = { mode: 'CASH' };
  beforeEach(() => prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED', emiStartDate: null })));

  it('disburses straight from APPROVED and builds the schedule once', async () => {
    await svc.disburse('L1', 'u1', pay);
    expect(written().where).toEqual({ id: 'L1', status: 'APPROVED', deletedAt: null });
    expect(prismaMock.eMISchedule.createMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.eMISchedule.createMany.mock.calls[0][0].data).toHaveLength(12);
  });

  it('a repeated/concurrent disburse is a 409 and never rebuilds the EMI schedule', async () => {
    prismaMock.loan.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.disburse('L1', 'u1', pay)).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.eMISchedule.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.eMISchedule.createMany).not.toHaveBeenCalled();
  });

  it('builds the schedule from the loan\'s repayment interval (every 15 days -> 24 installments)', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED', repaymentInterval: 'DAYS_15', emiStartDate: new Date('2026-01-01T00:00:00Z') }));
    await svc.disburse('L1', 'u1', pay);
    const rows = prismaMock.eMISchedule.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(24);
    expect(rows.slice(0, 3).map((r) => r.dueDate.toISOString().slice(0, 10))).toEqual(['2026-01-01', '2026-01-16', '2026-01-31']);
  });

  it('monthly dates from a staff-chosen 31st fall on month ends, not the next month', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'APPROVED', tenure: 4, repaymentInterval: 'MONTHLY', emiStartDate: new Date('2026-01-31T00:00:00Z') }));
    await svc.disburse('L1', 'u1', pay);
    const rows = prismaMock.eMISchedule.createMany.mock.calls[0][0].data;
    expect(rows.map((r) => r.dueDate.toISOString().slice(0, 10))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('refuses a loan that is already disbursed', async () => {
    prismaMock.loan.findUnique.mockResolvedValue(loan({ status: 'DISBURSED' }));
    await expect(svc.disburse('L1', 'u1', pay)).rejects.toMatchObject({ statusCode: 400 });
  });
});
