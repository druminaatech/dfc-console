import { z } from 'zod';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { buildQuote } from './foreclosure.service.js';
import { OPEN_EMI, RUNNING_LOAN } from './loan-settlement.js';
import { loanInBranch } from '../../utils/branchScope.js';

export const WRITE_OFF_MIN_DPD = 90;
export const writeOffReasonSchema = z.object({ reason: z.string().trim().min(5).max(500) });

const DAY = 86400000;
const RAN_OUT = 'This loan was just changed by someone else. Reload and try again.';

const findLoan = async (loanId, branchId) => {
  const loan = await prisma.loan.findFirst({ where: { id: loanId, deletedAt: null, ...loanInBranch(branchId) } });
  if (!loan) throw new AppError('Loan not found', 404);
  return loan;
};

const assertRunning = (loan) => {
  if (!RUNNING_LOAN.includes(loan.status)) throw new AppError(`A ${loan.status} loan cannot be written off`, 400);
};

const assertRequested = (loan) => {
  if (!loan.writeOffRequestedAt) throw new AppError('No write-off has been requested for this loan', 400);
};

const openEmis = (loanId) => prisma.eMISchedule.findMany({ where: { loanId, status: { in: OPEN_EMI } }, orderBy: { emiNumber: 'asc' } });

const unpaidPrincipal = (emis) => buildQuote(emis, 0).principal;

const owes = (emi) => emi.amount + (emi.lateFee || 0) + (emi.penaltyFee || 0) - (emi.paidAmount || 0) > 0.5;

// Same measure as the portfolio at risk report: days since the oldest EMI that still owes money
const daysPastDue = (emis, now) => {
  const late = emis.filter((e) => owes(e) && new Date(e.dueDate) < now).map((e) => new Date(e.dueDate).getTime());
  return late.length ? Math.floor((now.getTime() - Math.min(...late)) / DAY) : 0;
};

class WriteOffService {
  async request(loanId, reason, userId, branchId = null) {
    const loan = await findLoan(loanId, branchId);
    assertRunning(loan);
    if (loan.writeOffRequestedAt) throw new AppError('A write-off request is already waiting for approval', 409);

    const emis = await openEmis(loanId);
    const now = new Date();
    const dpd = daysPastDue(emis, now);
    if (dpd < WRITE_OFF_MIN_DPD) throw new AppError(`A loan must be at least ${WRITE_OFF_MIN_DPD} days overdue to be written off. This one is ${dpd} days overdue.`, 400);
    const writeOffAmount = unpaidPrincipal(emis);

    return prisma.$transaction(async (tx) => {
      const res = await tx.loan.updateMany({
        where: { id: loanId, status: loan.status, writeOffRequestedAt: null },
        data: { writeOffRequestedAt: now, writeOffRequestedBy: userId, writeOffReason: reason, writeOffAmount },
      });
      if (res.count !== 1) throw new AppError(RAN_OUT, 409);
      await tx.auditLog.create({
        data: { userId, loanId, action: 'WRITE_OFF_REQUESTED', entity: 'Loan', entityId: loanId, newValues: { reason, writeOffAmount, daysPastDue: dpd } },
      });
      return { id: loanId, writeOffAmount, daysPastDue: dpd };
    });
  }

  async approve(loanId, userId, branchId = null) {
    const loan = await findLoan(loanId, branchId);
    assertRequested(loan);
    assertRunning(loan);
    if (loan.writeOffRequestedBy === userId) throw new AppError('A different person must approve this write-off', 403);

    // Payments may have come in since the request, so the amount is worked out again
    const writeOffAmount = unpaidPrincipal(await openEmis(loanId));
    return prisma.$transaction(async (tx) => {
      const res = await tx.loan.updateMany({
        where: { id: loanId, status: loan.status, writeOffRequestedAt: { not: null } },
        data: { status: 'WRITTEN_OFF', writtenOffAt: new Date(), writtenOffBy: userId, writeOffAmount, updatedBy: userId },
      });
      if (res.count !== 1) throw new AppError(RAN_OUT, 409);
      await tx.loanStatusHistory.create({
        data: { loanId, fromStatus: loan.status, toStatus: 'WRITTEN_OFF', changedBy: userId, note: loan.writeOffReason },
      });
      await tx.auditLog.create({
        data: { userId, loanId, action: 'WRITE_OFF_APPROVED', entity: 'Loan', entityId: loanId, newValues: { writeOffAmount, requestedBy: loan.writeOffRequestedBy } },
      });
      return { id: loanId, status: 'WRITTEN_OFF', writeOffAmount };
    });
  }

  async reject(loanId, reason, userId, branchId = null) {
    const loan = await findLoan(loanId, branchId);
    assertRequested(loan);

    return prisma.$transaction(async (tx) => {
      const res = await tx.loan.updateMany({
        where: { id: loanId, status: loan.status, writeOffRequestedAt: { not: null } },
        data: { writeOffRequestedAt: null, writeOffRequestedBy: null, writeOffReason: null, writeOffAmount: null },
      });
      if (res.count !== 1) throw new AppError(RAN_OUT, 409);
      await tx.auditLog.create({
        data: {
          userId, loanId, action: 'WRITE_OFF_REJECTED', entity: 'Loan', entityId: loanId,
          oldValues: { writeOffReason: loan.writeOffReason, writeOffRequestedBy: loan.writeOffRequestedBy }, newValues: { reason },
        },
      });
      return { id: loanId, writeOffRequestedAt: null };
    });
  }
}

export default new WriteOffService();
