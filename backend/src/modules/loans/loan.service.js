import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { generateLoanNo, retryOnLoanNoClash } from '../../utils/idGenerator.js';
import { computeTerms as repaymentTerms, buildSchedule, firstDueDate } from '../../utils/repayment.js';
import { SAFE_DOC_SELECT } from '../loan-drafts/loan-files.js';
import { assertAdult } from '../../utils/age.js';
import { CLOSED_LOAN } from './loan-settlement.js';
import { loanInBranch } from '../../utils/branchScope.js';

// Valid state transitions
const TRANSITIONS = {
  DRAFT: ['NEW', 'CANCELLED'],
  NEW: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'NEW'],
  CHANGES_REQUESTED: ['PENDING_APPROVAL', 'CANCELLED'],
  APPROVED: ['DISBURSEMENT_PENDING', 'REJECTED', 'CHANGES_REQUESTED'],
  DISBURSEMENT_PENDING: ['DISBURSED'],
  DISBURSED: ['ACTIVE', 'OVERDUE', 'COMPLETED', 'WRITTEN_OFF'],
  ACTIVE: ['OVERDUE', 'COMPLETED', 'WRITTEN_OFF'],
  OVERDUE: ['ACTIVE', 'COMPLETED', 'WRITTEN_OFF'],
  REJECTED: [],
  COMPLETED: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
  WRITTEN_OFF: [],
};

// Staff may edit until money moves. Editing an APPROVED loan sends it back for re-review.
export const EDITABLE = ['DRAFT', 'NEW', 'CHANGES_REQUESTED', 'APPROVED'];

/**
 * Who may still change a loan: staff while it is editable, and the person who has just sent an approved loan back
 * for review (so one edit session can change both fields and documents). Nobody else touches a loan under review.
 */
export const canEditLoan = (loan, userId) =>
  EDITABLE.includes(loan.status) || (loan.status === 'PENDING_APPROVAL' && !!userId && loan.updatedBy === userId);
const TERM_FIELDS = ['amount', 'interestRate', 'tenure', 'interestType', 'repaymentInterval'];

// tenure is the loan length in months; installments (and their size) follow from the repayment interval
const computeTerms = ({ amount, interestRate, tenure, interestType, repaymentInterval }) => {
  const t = repaymentTerms({ amount, rate: interestRate, months: tenure, type: interestType, interval: repaymentInterval || 'MONTHLY' });
  return { emiAmount: parseFloat(t.emi), totalAmount: parseFloat(t.total) };
};

// Two people (or a double click) acting at once: only the writer whose view of the status is still true wins.
const claim = async (tx, id, fromStatus, data) => {
  // deletedAt: a deleted loan must never be approved, disbursed or edited again
  const res = await tx.loan.updateMany({ where: { id, status: fromStatus, deletedAt: null }, data });
  if (res.count !== 1) throw new AppError('This loan was just changed by someone else. Reload and try again.', 409);
};

class LoanService {
  async create(data, userId) {
    return retryOnLoanNoClash(() => prisma.$transaction((tx) => this.createWith(tx, data, userId)));
  }

  /** Same as create, inside a caller's transaction (the loan draft uses it so the loan and its files move together). */
  async createWith(tx, data, userId) {
    const customer = await tx.customer.findUnique({ where: { id: data.customerId } });
    if (!customer) throw new AppError('Customer not found', 404);
    assertAdult(customer.dob, 'Customer');

    // loanNo is never taken from the caller: the system assigns it, like customer numbers
    const { createdByEmployeeId, termsAccepted, termsLanguage, termsVersion, loanNo: _ignored, ...cleanData } = data;
    const finalCreatedBy = data.createdBy || createdByEmployeeId || userId;

    const loanNo = await generateLoanNo(tx);
    const { emiAmount, totalAmount } = computeTerms(data);

    const loan = await tx.loan.create({
      data: {
        ...cleanData,
        loanNo,
        loanDate: data.loanDate ?? new Date(),
        repaymentInterval: data.repaymentInterval ?? 'MONTHLY',
        emiAmount,
        totalAmount,
        status: 'DRAFT',
        createdBy: finalCreatedBy,
        // The logged-in user (not the handling employee) is who confirmed the agreement
        ...(termsAccepted && { termsAcceptedAt: new Date(), termsAcceptedBy: userId, termsLanguage, termsVersion }),
      },
    });
    await tx.loanStatusHistory.create({
      data: { loanId: loan.id, toStatus: 'DRAFT', changedBy: finalCreatedBy },
    });
    return tx.loan.findUnique({ where: { id: loan.id }, include: loanInclude });
  }

  async getAll(query) {
    const { skip, take, page, limit } = paginate(query);
    const where = buildLoanWhere(query);
    const [loans, total] = await Promise.all([
      prisma.loan.findMany({ where, skip, take, include: loanListInclude, orderBy: { createdAt: 'desc' } }),
      prisma.loan.count({ where }),
    ]);
    // Flatten employee name onto each loan for easy frontend access
    const enriched = loans.map(l => ({
      ...l,
      employeeName: l.customer?.employee?.name ?? null,
      employeeCode: l.customer?.employee?.employeeCode ?? null,
    }));
    return { loans: enriched, pagination: paginationMeta(total, page, limit) };
  }

  async delete(id, userId) {
    const loan = await prisma.loan.findUnique({ where: { id } });
    if (!loan) throw new AppError('Loan not found', 404);
    if (loan.deletedAt) throw new AppError('Loan already deleted', 400);
    // Real money went out on a disbursed loan, so it stays in the books and the reports
    if (loan.disbursedAt) throw new AppError('A disbursed loan cannot be deleted. Close it or write it off instead.', 400);
    return prisma.$transaction(async (tx) => {
      const deleted = await tx.loan.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: userId },
      });
      await tx.auditLog.create({
        data: { userId, loanId: id, action: 'LOAN_DELETED', entity: 'Loan', entityId: id, oldValues: { loanNo: loan.loanNo, status: loan.status } },
      });
      return deleted;
    });
  }

  async getById(id) {
    const loan = await prisma.loan.findFirst({ where: { id, deletedAt: null }, include: loanInclude });
    if (!loan) throw new AppError('Loan not found', 404);
    if ((!loan.nominees || loan.nominees.length === 0) && loan.customer?.nominees) {
      loan.nominees = loan.customer.nominees;
    }
    if ((!loan.guarantors || loan.guarantors.length === 0) && loan.customer?.guarantors) {
      loan.guarantors = loan.customer.guarantors;
    }
    return loan;
  }

  async update(id, data, userId) {
    const loan = await prisma.loan.findUnique({ where: { id } });
    if (!loan) throw new AppError('Loan not found', 404);
    if (loan.deletedAt) throw new AppError('Loan not found', 404);
    if (!canEditLoan(loan, userId)) throw new AppError('Loan cannot be edited in current status', 400);

    const { customerId: _customerId, loanNo: _keepId, ...fields } = data; // a loan never moves to another customer, and keeps its number
    const terms = TERM_FIELDS.some((k) => k in fields) ? computeTerms({ ...loan, ...fields }) : {};
    const reReview = loan.status === 'APPROVED';

    await prisma.$transaction(async (tx) => {
      await claim(tx, id, loan.status, {
        ...fields, ...terms, updatedBy: userId,
        ...(reReview && { status: 'PENDING_APPROVAL', approvedBy: null, approvedAt: null, submittedAt: new Date() }),
      });
      if (reReview) {
        await tx.loanStatusHistory.create({
          data: { loanId: id, fromStatus: 'APPROVED', toStatus: 'PENDING_APPROVAL', note: 'Edited after approval, sent for re-review', changedBy: userId },
        });
      } else if (loan.status === 'PENDING_APPROVAL') {
        await tx.loanStatusHistory.create({
          data: { loanId: id, fromStatus: 'PENDING_APPROVAL', toStatus: 'PENDING_APPROVAL', note: 'Edited again while waiting for review', changedBy: userId },
        });
      }
    });
    return prisma.loan.findUnique({ where: { id }, include: loanInclude });
  }

  async transition(id, toStatus, userId, meta = {}) {
    const loan = await prisma.loan.findUnique({ where: { id } });
    if (!loan) throw new AppError('Loan not found', 404);

    const allowed = TRANSITIONS[loan.status] || [];
    if (!allowed.includes(toStatus)) {
      throw new AppError(`Cannot transition from ${loan.status} to ${toStatus}`, 400);
    }

    // Maker-checker: whoever created or submitted the loan cannot be the one who approves it
    if (toStatus === 'APPROVED' && (loan.createdBy === userId || loan.updatedBy === userId)) {
      throw new AppError('You created or submitted this loan, so another person must approve it', 403);
    }

    const updateData = { status: toStatus, updatedBy: userId };
    if (toStatus === 'PENDING_APPROVAL') { updateData.submittedAt = new Date(); updateData.changesRequestedReason = null; }
    if (toStatus === 'CHANGES_REQUESTED') {
      if (!meta.reason) throw new AppError('A reason is required when requesting changes', 400);
      Object.assign(updateData, { changesRequestedReason: meta.reason, changesRequestedBy: userId, changesRequestedAt: new Date(), approvedBy: null, approvedAt: null });
    }
    if (toStatus === 'APPROVED') { updateData.approvedBy = userId; updateData.approvedAt = new Date(); }
    if (toStatus === 'REJECTED') {
      if (!meta.reason) throw new AppError('Rejection reason is required', 400);
      updateData.rejectionReason = meta.reason;
      updateData.approvedBy = userId;
      updateData.approvedAt = new Date();
    }
    if (toStatus === 'DISBURSED') updateData.disbursedAt = meta.disbursedAt ? new Date(meta.disbursedAt) : new Date();
    if (toStatus === 'COMPLETED') updateData.closedAt = new Date();
    if (toStatus === 'CLOSED') updateData.closedAt = new Date();

    return prisma.$transaction(async (tx) => {
      await claim(tx, id, loan.status, updateData);
      await tx.loanStatusHistory.create({
        data: { loanId: id, fromStatus: loan.status, toStatus, note: meta.note || meta.reason, changedBy: userId, ipAddress: meta.ip },
      });
      return tx.loan.findUnique({ where: { id } });
    });
  }

  async disburse(id, userId, disbursementData) {
    const loan = await prisma.loan.findUnique({ where: { id } });
    if (!loan) throw new AppError('Loan not found', 404);
    if (!['APPROVED', 'DISBURSEMENT_PENDING'].includes(loan.status)) throw new AppError('Only an approved loan can be disbursed', 400);

    const disbursedAt = disbursementData.disbursedAt ? new Date(disbursementData.disbursedAt) : new Date();
    // Due dates follow the loan's repayment interval; a staff-chosen first date wins, else one interval after disbursement
    const interval = loan.repaymentInterval ?? 'MONTHLY';
    const schedule = buildSchedule({
      amount: loan.amount, rate: loan.interestRate, months: loan.tenure, type: loan.interestType, interval,
      firstDue: firstDueDate({ emiStartDate: loan.emiStartDate, disbursedAt, interval }),
    });

    return prisma.$transaction(async (tx) => {
      await claim(tx, id, loan.status, {
        status: 'DISBURSED',
        disbursedAt,
        disbursementMode: disbursementData.mode,
        disbursementRef: disbursementData.disbursementRef,
        receiverName: disbursementData.receiverName,
        receiverBank: disbursementData.receiverBank,
        receiverAccount: disbursementData.receiverAccount,
        receiverIfsc: disbursementData.receiverIfsc,
        updatedBy: userId,
      });
      await tx.loanStatusHistory.create({
        data: { loanId: id, fromStatus: loan.status, toStatus: 'DISBURSED', changedBy: userId },
      });
      await tx.eMISchedule.deleteMany({ where: { loanId: id } });
      await tx.eMISchedule.createMany({
        data: schedule.map((e) => ({
          loanId: id,
          emiNumber: e.emiNumber,
          dueDate: e.dueDate,
          amount: parseFloat(e.amount),
          principal: parseFloat(e.principal),
          interest: parseFloat(e.interest),
          balance: parseFloat(e.closingBalance),
        })),
      });
      return tx.loan.findUnique({ where: { id }, include: loanInclude });
    });
  }

  /** A loan holds collateral while securityType is set and collateralReleasedAt is empty. */
  async releaseCollateral(id, { releasedTo, note }, userId, branchId = null) {
    const loan = await prisma.loan.findFirst({ where: { id, deletedAt: null, ...loanInBranch(branchId) } });
    if (!loan) throw new AppError('Loan not found', 404);
    if (!CLOSED_LOAN.includes(loan.status)) throw new AppError('Collateral can be released only after the loan is fully paid and closed', 400);
    if (!loan.securityType) throw new AppError('This loan has no collateral to release', 400);
    if (loan.collateralReleasedAt) throw new AppError('This collateral has already been released', 409);

    const now = new Date();
    return prisma.$transaction(async (tx) => {
      const res = await tx.loan.updateMany({
        where: { id, status: loan.status, collateralReleasedAt: null },
        data: { collateralReleasedAt: now, collateralReleasedBy: userId, collateralReleasedTo: releasedTo, collateralReleaseNote: note ?? null },
      });
      if (res.count !== 1) throw new AppError('This loan was just changed by someone else. Reload and try again.', 409);
      await tx.auditLog.create({
        data: {
          userId, loanId: id, action: 'COLLATERAL_RELEASED', entity: 'Loan', entityId: id,
          newValues: { releasedTo, note: note ?? null, securityType: loan.securityType, securityDesc: loan.securityDesc },
        },
      });
      return { id, collateralReleasedAt: now, collateralReleasedTo: releasedTo };
    });
  }

  async getStatusHistory(id) {
    const loan = await prisma.loan.findUnique({ where: { id } });
    if (!loan) throw new AppError('Loan not found', 404);
    return prisma.loanStatusHistory.findMany({
      where: { loanId: id },
      include: { user: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }
}

function buildLoanWhere(query) {
  const where = { deletedAt: null };
  if (query.status) {
    if (query.status.includes(',')) {
      where.status = { in: query.status.split(',').map(s => s.trim().toUpperCase()) };
    } else {
      where.status = query.status.toUpperCase();
    }
  }
  if (query.customerId) where.customerId = query.customerId;
  if (query.branchId) {
    where.customer = { branchId: query.branchId };
  }
  if (query.loanCategory) where.loanCategory = query.loanCategory;
  if (query.startDate && query.endDate) {
    where.createdAt = { gte: new Date(query.startDate), lte: new Date(query.endDate) };
  }
  if (query.search) {
    where.OR = [
      { loanNo: { contains: query.search, mode: 'insensitive' } },
      { customer: { name: { contains: query.search, mode: 'insensitive' } } },
      { customer: { phone: { contains: query.search } } },
    ];
  }
  return where;
}

const loanListInclude = {
  customer: {
    select: {
      id: true, appNo: true, name: true, phone: true,
      employee: { select: { id: true, name: true, employeeCode: true } },
    },
  },
  creator: { select: { id: true, name: true } },
  _count: { select: { emiSchedules: true } },
};

const loanInclude = {
  customer: {
    include: {
      nominees: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
      guarantors: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
    },
  },
  creator: { select: { id: true, name: true, email: true } },
  approver: { select: { id: true, name: true, email: true } },
  emiSchedules: { orderBy: { emiNumber: 'asc' } },
  guarantors: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
  nominees: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
  documents: { where: { deletedAt: null }, select: SAFE_DOC_SELECT },
  statusHistory: { orderBy: { createdAt: 'asc' }, include: { user: { select: { id: true, name: true } } } },
};

export default new LoanService();
