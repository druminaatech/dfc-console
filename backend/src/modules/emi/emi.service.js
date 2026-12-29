import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { generateReceiptNos } from '../../utils/idGenerator.js';
import { allocatePayment } from '../../utils/emiCalculator.js';
import Decimal from 'decimal.js';
import emailService from '../../services/email.service.js';
import sms from '../sms/sms.service.js';
import { generateReceiptPdf, queueReceiptEmail } from '../../services/receipt.service.js';
import { logger } from '../../utils/logger.js';
import { dayStart, dayEnd, todayIST } from '../../utils/ist.js';
import { loanInBranch, paymentInBranch } from '../../utils/branchScope.js';
import { closeLoanIfSettled, reopenLoanIfClosed, assertReversible, leftOnEmi, REVERSAL_INCLUDE, OPEN_EMI } from '../loans/loan-settlement.js';

const LIST_CAP = 500;
const EXPORT_CAP = 20000;

const fmtDate = (d) =>
  d ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(d)) : '';

// Money columns are floats, so sums can land a hair under the real figure. Compare in whole paise.
const money = (n) => new Decimal(n).toDecimalPlaces(2);

const STALE = 'This EMI was just changed by someone else. Reload and try again.';

class EMIService {
  async getByLoan(loanId, branchId) {
    const loan = await prisma.loan.findFirst({ where: { id: loanId, ...loanInBranch(branchId) } });
    if (!loan) throw new AppError('Loan not found', 404);
    return prisma.eMISchedule.findMany({
      where: { loanId },
      include: { payments: { where: { isReversed: false }, orderBy: { paidAt: 'desc' } } },
      orderBy: { emiNumber: 'asc' },
    });
  }

  async getCalendar({ month, year, loanId }, branchId) {
    const mm = String(month).padStart(2, '0');
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return prisma.eMISchedule.findMany({
      where: {
        ...(loanId && { loanId }),
        dueDate: { gte: dayStart(`${year}-${mm}-01`), lte: dayEnd(`${year}-${mm}-${lastDay}`) },
        loan: { deletedAt: null, ...loanInBranch(branchId) },
      },
      include: { loan: { include: { customer: { select: { id: true, name: true, phone: true } } } } },
      orderBy: { dueDate: 'asc' },
    });
  }

  async getUpcoming(days = 7, branchId) {
    const today = new Date();
    const future = new Date(today.getTime() + parseInt(days) * 86400000);
    return prisma.eMISchedule.findMany({
      where: { status: { in: ['PENDING', 'PARTIAL'] }, dueDate: { gte: today, lte: future }, loan: { deletedAt: null, ...loanInBranch(branchId) } },
      include: { loan: { include: { customer: { select: { id: true, name: true, phone: true, email: true } } } } },
      orderBy: { dueDate: 'asc' },
    });
  }

  async getOverdue(query, branchId) {
    const { skip, take, page, limit } = paginate(query);
    const where = { status: { in: OPEN_EMI }, dueDate: { lt: dayStart(todayIST()) }, loan: { deletedAt: null, ...loanInBranch(branchId) } };
    const [emis, total] = await Promise.all([
      prisma.eMISchedule.findMany({
        where, skip, take,
        include: { loan: { include: { customer: { select: { id: true, name: true, phone: true } } } } },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.eMISchedule.count({ where }),
    ]);
    return { emis, pagination: paginationMeta(total, page, limit) };
  }

  /** The day's work list: everything still open and due up to today, oldest first, plus what was collected today. */
  async getTodayCollections(branchId) {
    const today = todayIST();
    const start = dayStart(today);
    const end = dayEnd(today);
    const [emis, collected] = await Promise.all([
      prisma.eMISchedule.findMany({
        where: {
          status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] },
          dueDate: { lte: end },
          loan: { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] }, ...loanInBranch(branchId) },
        },
        include: { loan: { include: { customer: { select: { id: true, name: true, phone: true } } } } },
        orderBy: { dueDate: 'asc' },
        take: LIST_CAP, // shortcut: cards and list stop at 500 open EMIs, add paging if a branch ever has more
      }),
      prisma.payment.aggregate({
        where: { isReversed: false, paidAt: { gte: start, lte: end }, ...paymentInBranch(branchId) },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    return { emis, collectedToday: { count: collected._count._all, amount: collected._sum.amount ?? 0 } };
  }

  /** Real payments (reversed ones excluded). `summary` ignores `mode` so every mode card stays visible while filtering. */
  async listPayments({ from, to, mode, all } = {}, branchId) {
    const where = { isReversed: false, ...paymentInBranch(branchId) };
    if (from || to) {
      where.paidAt = {
        ...(from && { gte: dayStart(from) }),
        ...(to && { lte: dayEnd(to) }),
      };
    }
    const [payments, groups] = await Promise.all([
      prisma.payment.findMany({
        where: mode ? { ...where, paymentMode: mode } : where,
        include: {
          emi: { select: { emiNumber: true, loan: { select: { loanNo: true, customer: { select: { name: true } } } } } },
        },
        orderBy: { paidAt: 'desc' },
        // shortcut: table shows the latest 500 and an export 20,000 (summary stays exact, so the screen warns when an export falls short); add paging if a date range ever has more
        take: all === 'true' ? EXPORT_CAP : LIST_CAP,
      }),
      prisma.payment.groupBy({ by: ['paymentMode'], where, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    return {
      payments,
      summary: groups.map((g) => ({ mode: g.paymentMode, count: g._count._all, amount: g._sum.amount ?? 0 })),
    };
  }

  async collectPayment(emiId, paymentData, userId, branchId) {
    // Load collector info for receipt
    const collector = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, branchId: true },
    });

    const emi = await prisma.eMISchedule.findUnique({
      where: { id: emiId },
      include: {
        loan: { include: { customer: { select: { name: true, phone: true, email: true, id: true, branchId: true } } } },
        payments: { where: { isReversed: false } },
      },
    });
    if (!emi || (branchId && emi.loan.customer?.branchId !== branchId)) throw new AppError('EMI not found', 404);
    if (emi.loan.deletedAt) throw new AppError('This loan has been deleted', 400);
    if (emi.status === 'PAID' || emi.status === 'WAIVED') throw new AppError('EMI already settled', 400);

    const alreadyPaid = emi.payments.reduce((sum, p) => sum.plus(p.amount), new Decimal(0));
    const totalDue    = money(new Decimal(emi.amount).plus(emi.lateFee).plus(emi.penaltyFee));
    const left        = totalDue.minus(alreadyPaid);
    if (new Decimal(paymentData.amount).gt(left)) {
      throw new AppError(`Only Rs. ${left.toFixed(2)} is left to pay on this EMI`, 400);
    }

    const transactionId = paymentData.transactionId || null;
    if (transactionId) {
      // One transfer can cover two EMIs of one customer, but it is not proof of a payment twice on one EMI, or for someone else
      const used = await prisma.payment.findFirst({
        where: {
          transactionId, isReversed: false,
          OR: [{ emiId }, { emi: { loan: { customerId: { not: emi.loan.customerId } } } }],
        },
        select: { id: true },
      });
      if (used) throw new AppError('This transaction ID is already recorded on this EMI or for another customer', 409);
    }

    const unpaid      = leftOnEmi(emi, alreadyPaid);
    const allocation  = allocatePayment(paymentData.amount, { penalty: unpaid.fees, charges: 0, interest: unpaid.interest, principal: unpaid.principal });
    const totalPaid   = money(alreadyPaid.plus(paymentData.amount));
    const newStatus   = totalPaid.gte(totalDue) ? 'PAID' : 'PARTIAL';

    let loanClosed = false;
    const result = await prisma.$transaction(async (tx) => {
      // Before any row lock, in the same order as foreclosure, so the two can never deadlock
      const [receiptNo] = await generateReceiptNos(tx, 1);

      // Only if nobody changed this EMI since it was read: two people saving at once must not overwrite each other's total
      const claim = await tx.eMISchedule.updateMany({
        where: { id: emiId, status: { in: OPEN_EMI }, paidAmount: emi.paidAmount, lateFee: emi.lateFee, penaltyFee: emi.penaltyFee },
        data: { status: newStatus, paidDate: newStatus === 'PAID' ? new Date() : null, paidAmount: totalPaid.toNumber() },
      });
      if (claim.count !== 1) throw new AppError(STALE, 409);

      const payment = await tx.payment.create({
        data: {
          emiId,
          amount:          paymentData.amount,
          // Saved so that income for a past month never changes.
          // shortcut: reversing an earlier part payment does not re-split later ones, add that if part payments are often reversed
          feesPaid:        Number(allocation.penalty),
          interestPaid:    Number(allocation.interest),
          principalPaid:   new Decimal(allocation.principal).plus(allocation.excess).toNumber(), // paise left by EMI rounding
          paymentMode:     paymentData.paymentMode,
          transactionId,
          receiptNo,
          collectedBy:     userId,
          collectedByName: collector?.name || null,
          branchName:      collector?.branchId || null,
          remarks:         paymentData.remarks || null,
          paymentDetails:  paymentData.paymentDetails ?? undefined,
          receiptEmailStatus: 'PENDING',
        },
      });

      await tx.auditLog.create({
        data: {
          userId, loanId: emi.loanId, action: 'EMI_COLLECTED', entity: 'Payment', entityId: payment.id,
          oldValues: { status: emi.status, paidAmount: emi.paidAmount ?? 0 },
          newValues: { amount: paymentData.amount, paymentMode: paymentData.paymentMode, receiptNo, status: newStatus, paidAmount: totalPaid.toNumber() },
        },
      });

      if (newStatus === 'PAID') loanClosed = await closeLoanIfSettled(tx, emi.loanId, userId, 'All EMIs paid');

      return { payment, emi: { id: emiId, status: newStatus, paidAmount: totalPaid.toNumber() }, allocation, receiptNo };
    });
    const { receiptNo } = result;

    // SMS and email only after commit, so a rolled-back payment never produces a confirmation
    const customer = emi.loan.customer;
    const loanNo = emi.loan.loanNo;
    if (loanClosed && customer?.email) {
      prisma.payment.aggregate({ where: { isReversed: false, emi: { loanId: emi.loanId } }, _sum: { amount: true } })
        .then(({ _sum }) => emailService.sendLoanClosureEmail({
          to: customer.email, name: customer.name, loanNumber: loanNo, totalPaid: _sum.amount ?? 0, closedDate: fmtDate(new Date()),
        }))
        .catch((err) => logger.error({ err, loanId: emi.loanId }, 'Loan closure email failed'));
    }
    sms.notify('PAYMENT_RECEIVED', {
      phone: customer?.phone, variables: { name: customer?.name, amount: paymentData.amount, loanNo, receiptNo },
      idempotencyKey: `payment:${result.payment.id}:PAYMENT_RECEIVED`, refType: 'PAYMENT', refId: result.payment.id, customerId: customer?.id, createdBy: userId,
    });
    if (loanClosed) {
      sms.notify('LOAN_CLOSED', {
        phone: customer?.phone, variables: { name: customer?.name, loanNo },
        idempotencyKey: `loan:${emi.loanId}:LOAN_CLOSED`, refType: 'LOAN', refId: emi.loanId, customerId: customer?.id, createdBy: userId,
      });
    }

    // Generate PDF + queue email AFTER transaction (non-blocking, won't cancel payment)
    generateReceiptPdf(result.payment.id)
      .then(() => queueReceiptEmail(result.payment.id))
      .catch((err) => logger.error({ err, paymentId: result.payment.id }, 'Receipt generation failed'));

    return { ...result, receiptEmailQueued: true };
  }

  async reversePayment(paymentId, userId, reason, branchId) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: REVERSAL_INCLUDE });
    if (!payment || (branchId && payment.emi.loan?.customer?.branchId !== branchId)) throw new AppError('Payment not found', 404);
    if (payment.isReversed) throw new AppError('Payment already reversed', 400);
    assertReversible(payment);
    if (!reason) throw new AppError('Reversal reason is required', 400);

    return prisma.$transaction(async (tx) => {
      const claim = await tx.payment.updateMany({
        where: { id: paymentId, isReversed: false },
        data: { isReversed: true, reversedAt: new Date(), reversedBy: userId, reversalReason: reason },
      });
      if (claim.count !== 1) throw new AppError('Payment already reversed', 409);

      // Recalculate EMI status
      const remaining = await tx.payment.aggregate({
        where: { emiId: payment.emiId, isReversed: false },
        _sum: { amount: true },
      });
      const totalPaid = money(remaining._sum.amount || 0);
      const emi = payment.emi;
      const totalDue = money(new Decimal(emi.amount).plus(emi.lateFee).plus(emi.penaltyFee));
      const newStatus = totalPaid.isZero() ? 'PENDING' : totalPaid.gte(totalDue) ? 'PAID' : 'PARTIAL';

      const updated = await tx.eMISchedule.updateMany({
        where: { id: payment.emiId, paidAmount: emi.paidAmount, lateFee: emi.lateFee, penaltyFee: emi.penaltyFee },
        data: { status: newStatus, paidAmount: totalPaid.toNumber(), paidDate: newStatus === 'PAID' ? emi.paidDate : null },
      });
      if (updated.count !== 1) throw new AppError(STALE, 409);

      await tx.auditLog.create({
        data: {
          userId, loanId: emi.loanId, action: 'PAYMENT_REVERSED', entity: 'Payment', entityId: paymentId,
          oldValues: { status: emi.status, paidAmount: emi.paidAmount ?? 0 },
          newValues: { reason, amount: payment.amount, paymentMode: payment.paymentMode, receiptNo: payment.receiptNo, status: newStatus, paidAmount: totalPaid.toNumber() },
        },
      });

      if (newStatus !== 'PAID') await reopenLoanIfClosed(tx, emi.loanId, userId, `Payment reversed: ${reason}`);

      return { reversed: true, paymentId };
    });
  }

  /** Undoes a wrongly charged fee. lateFeeAppliedAt stays set, so the overdue sweep cannot charge this EMI again. */
  async waiveLateFee(emiId, userId, note, branchId) {
    const emi = await prisma.eMISchedule.findUnique({
      where: { id: emiId },
      include: { loan: { select: { customer: { select: { branchId: true } } } } },
    });
    if (!emi || (branchId && emi.loan?.customer?.branchId !== branchId)) throw new AppError('EMI not found', 404);
    if (!OPEN_EMI.includes(emi.status)) throw new AppError('This EMI is already settled', 400);
    if (!emi.lateFee) throw new AppError('This EMI has no late fee', 400);

    const covered = money(emi.paidAmount || 0).gte(money(new Decimal(emi.amount).plus(emi.penaltyFee)));
    return prisma.$transaction(async (tx) => {
      const res = await tx.eMISchedule.updateMany({
        where: { id: emiId, lateFee: emi.lateFee, status: { in: OPEN_EMI } },
        data: { lateFee: 0, ...(covered && { status: 'PAID', paidDate: new Date() }) },
      });
      if (res.count !== 1) throw new AppError(STALE, 409);
      await tx.auditLog.create({
        data: {
          userId, loanId: emi.loanId, action: 'LATE_FEE_WAIVED', entity: 'EMISchedule', entityId: emiId,
          oldValues: { lateFee: emi.lateFee }, newValues: { lateFee: 0, note },
        },
      });
      if (covered) await closeLoanIfSettled(tx, emi.loanId, userId, 'All EMIs paid');
      return { id: emiId, lateFee: 0, settled: covered };
    });
  }

}

export default new EMIService();
