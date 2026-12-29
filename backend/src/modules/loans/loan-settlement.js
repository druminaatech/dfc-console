import Decimal from 'decimal.js';
import AppError from '../../utils/appError.js';

export const RUNNING_LOAN = ['DISBURSED', 'ACTIVE', 'OVERDUE'];
export const OPEN_EMI = ['PENDING', 'PARTIAL', 'OVERDUE'];
export const CLOSED_LOAN = ['COMPLETED', 'CLOSED'];

export const REVERSAL_INCLUDE = { emi: { include: { loan: { select: { collateralReleasedAt: true, foreclosedAt: true, customer: { select: { branchId: true } } } } } } };

/** What is still unpaid on an EMI, by part. Money paid so far covers fees, then interest, then principal. */
export const leftOnEmi = (emi, paid) => {
  const floor = (d) => Decimal.max(d, 0);
  const fees = new Decimal(emi.lateFee || 0).plus(emi.penaltyFee || 0);
  const afterFees = floor(new Decimal(paid || 0).minus(fees));
  return {
    fees: floor(fees.minus(paid || 0)),
    interest: floor(new Decimal(emi.interest).minus(afterFees)),
    principal: floor(new Decimal(emi.principal).minus(floor(afterFees.minus(emi.interest)))),
  };
};

/** Some closures cannot be undone by a payment reversal: the gold has left the building, or the schedule was rewritten. */
export const assertReversible = (payment) => {
  if (payment.paymentDetails?.foreclosure) throw new AppError('A foreclosure payment cannot be reversed', 400);
  const loan = payment.emi?.loan;
  if (loan?.foreclosedAt) throw new AppError('This loan was foreclosed, so its payments cannot be reversed', 400);
  if (loan?.collateralReleasedAt) throw new AppError('The collateral has been returned, so this payment cannot be reversed', 400);
};

const moveLoan = async (tx, loanId, fromStatus, toStatus, data, userId, note) => {
  const res = await tx.loan.updateMany({ where: { id: loanId, status: fromStatus }, data: { status: toStatus, ...data } });
  if (res.count !== 1) return false;
  await tx.loanStatusHistory.create({ data: { loanId, fromStatus, toStatus, changedBy: userId, note } });
  return true;
};

/** Closes a running loan once no EMI is open. A written-off loan stays written off, even if fully recovered. */
export const closeLoanIfSettled = async (tx, loanId, userId, note) => {
  const open = await tx.eMISchedule.count({ where: { loanId, status: { in: OPEN_EMI } } });
  if (open > 0) return false;
  const loan = await tx.loan.findUnique({ where: { id: loanId }, select: { status: true } });
  if (!RUNNING_LOAN.includes(loan?.status)) return false;
  return moveLoan(tx, loanId, loan.status, 'COMPLETED', { closedAt: new Date() }, userId, note);
};

/** A reversed payment means the loan is not actually paid off, so a closed loan goes back to running. */
export const reopenLoanIfClosed = async (tx, loanId, userId, reason) => {
  const loan = await tx.loan.findUnique({ where: { id: loanId }, select: { status: true } });
  if (!CLOSED_LOAN.includes(loan?.status)) return false;
  return moveLoan(tx, loanId, loan.status, 'ACTIVE', { closedAt: null }, userId, reason);
};
