import Decimal from 'decimal.js';
import { z } from 'zod';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { calcForeclosure } from '../../utils/emiCalculator.js';
import { generateReceiptNos } from '../../utils/idGenerator.js';
import { todayIST, dayEnd } from '../../utils/ist.js';
import { loanInBranch } from '../../utils/branchScope.js';
import { logger } from '../../utils/logger.js';
import settingsService from '../settings/settings.service.js';
import { raiseConfigAlert } from '../settings/config-alert.js';
import sms from '../sms/sms.service.js';
import emailService from '../../services/email.service.js';
import { closeLoanIfSettled, leftOnEmi, OPEN_EMI, RUNNING_LOAN } from './loan-settlement.js';

// Cleared funds only: a cheque or DD can bounce after the loan has closed
const FORECLOSURE_MODES = ['CASH', 'BANK_TRANSFER', 'UPI', 'NEFT', 'RTGS', 'IMPS'];

export const forecloseSchema = z.object({
  paymentMode: z.enum(FORECLOSURE_MODES),
  expectedTotal: z.number().min(0),
  transactionId: z.string().trim().min(1).max(100).optional(),
  remarks: z.string().max(500).optional(),
}).refine((d) => d.paymentMode === 'CASH' || d.transactionId, {
  message: 'A transaction ID is required for this payment mode', path: ['transactionId'],
});

const money = (d) => d.toDecimalPlaces(2).toNumber();

/** What one EMI still owes: existing payments cover fees, then interest, then principal. Future interest is dropped. */
const emiRemainder = (emi, dueBy) => {
  const left = leftOnEmi(emi, emi.paidAmount);
  const isDue = new Date(emi.dueDate) <= dueBy;
  return {
    emiId: emi.id,
    principal: money(left.principal),
    interest: isDue ? money(left.interest) : 0,
    fees: money(left.fees),
    droppedInterest: isDue ? 0 : money(left.interest),
  };
};

/** Pure. `emis` are the loan's open EMIs. The charge goes on the last EMI, so the rows add up to the total exactly. */
export const buildQuote = (emis, chargePercent, now = new Date()) => {
  const dueBy = dayEnd(todayIST(now));
  const sorted = [...emis].sort((a, b) => a.emiNumber - b.emiNumber);
  const parts = sorted.map((emi) => emiRemainder(emi, dueBy));
  const sum = (key) => parts.reduce((s, p) => s.plus(p[key]), new Decimal(0));
  const { principal, interest, foreclosureCharge } = calcForeclosure(sum('principal').toString(), sum('interest').toString(), String(chargePercent));
  const charge = Number(foreclosureCharge);
  const rows = parts.map((p, i) => {
    const rowCharge = i === parts.length - 1 ? charge : 0;
    return { ...p, charge: rowCharge, payable: money(new Decimal(p.principal).plus(p.interest).plus(p.fees).plus(rowCharge)) };
  });
  const total = money(rows.reduce((s, r) => s.plus(r.payable), new Decimal(0)));
  return { principal: Number(principal), interest: Number(interest), fees: money(sum('fees')), charge, total, rows };
};

const readChargePercent = (settings) => {
  const value = Number(settings['foreclosure.chargePercent'] ?? 0);
  if (value >= 0 && value <= 100) return value;
  // Still quote with no charge, but tell the Super Admins instead of hiding it
  raiseConfigAlert('FORECLOSURE_CHARGE_INVALID', 'The foreclosure charge setting is not a number between 0 and 100, so foreclosures are being quoted with no charge. Open Settings → Loan Rules, fix it and have it approved.');
  return 0;
};

const findRunningLoan = async (loanId, branchId) => {
  const loan = await prisma.loan.findFirst({
    where: { id: loanId, deletedAt: null, ...loanInBranch(branchId) },
    include: { customer: { select: { id: true, name: true, phone: true, email: true } } },
  });
  if (!loan) throw new AppError('Loan not found', 404);
  if (!RUNNING_LOAN.includes(loan.status)) throw new AppError(`A ${loan.status} loan cannot be foreclosed`, 400);
  return loan;
};

const openEmis = (db, loanId) => db.eMISchedule.findMany({
  where: { loanId, status: { in: OPEN_EMI } }, orderBy: { emiNumber: 'asc' },
});

class ForeclosureService {
  async getQuote(loanId, branchId = null) {
    await findRunningLoan(loanId, branchId);
    const [emis, settings] = await Promise.all([openEmis(prisma, loanId), settingsService.getAll()]);
    return buildQuote(emis, readChargePercent(settings));
  }

  async foreclose(loanId, data, userId, branchId = null) {
    const loan = await findRunningLoan(loanId, branchId);
    const [settings, collector] = await Promise.all([
      settingsService.getAll(),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true, branchId: true } }),
    ]);
    const chargePercent = readChargePercent(settings);
    const now = new Date();

    const quote = await prisma.$transaction(async (tx) => {
      const emis = await openEmis(tx, loanId);
      const q = buildQuote(emis, chargePercent, now);
      if (!new Decimal(q.total).equals(new Decimal(data.expectedTotal).toDecimalPlaces(2))) {
        throw new AppError('The amount has changed. Refresh the quote.', 409);
      }

      // Before any row lock, in the same order as EMI collection, so the two can never deadlock
      const toPay = q.rows.filter((r) => r.payable > 0);
      const receipts = await generateReceiptNos(tx, toPay.length);

      // Row lock: a second foreclose waits here, then finds the status changed and loses
      const claimed = await tx.loan.updateMany({
        where: { id: loanId, status: loan.status },
        data: { foreclosedAt: now, foreclosedBy: userId, foreclosureAmount: q.total, foreclosureCharge: q.charge, updatedBy: userId },
      });
      if (claimed.count !== 1) throw new AppError('This loan was just changed by someone else. Reload and try again.', 409);

      let paymentIndex = 0;
      for (const [i, emi] of emis.entries()) {
        const row = q.rows[i];
        const settled = await tx.eMISchedule.updateMany({
          // Fees too: the overdue sweep can add a late fee after the quote was read
          where: { id: emi.id, status: { in: OPEN_EMI }, paidAmount: emi.paidAmount, lateFee: emi.lateFee, penaltyFee: emi.penaltyFee },
          data: {
            status: 'PAID',
            paidDate: now,
            paymentMode: data.paymentMode,
            amount: money(new Decimal(emi.amount).minus(row.droppedInterest)),
            interest: money(new Decimal(emi.interest).minus(row.droppedInterest)),
            penaltyFee: money(new Decimal(emi.penaltyFee || 0).plus(row.charge)),
            paidAmount: money(new Decimal(emi.paidAmount || 0).plus(row.payable)),
          },
        });
        if (settled.count !== 1) throw new AppError('A payment was just recorded on this loan. Refresh the quote.', 409);
        if (row.payable > 0) {
          await tx.payment.create({
            data: {
              emiId: emi.id,
              amount: row.payable,
              feesPaid: money(new Decimal(row.fees).plus(row.charge)),
              interestPaid: row.interest,
              principalPaid: row.principal,
              paymentMode: data.paymentMode,
              // The column is unique, so only the first row can carry the transaction id
              transactionId: paymentIndex === 0 ? data.transactionId || null : null,
              receiptNo: receipts[paymentIndex],
              collectedBy: userId,
              collectedByName: collector?.name || null,
              branchName: collector?.branchId || null,
              remarks: data.remarks || 'Loan foreclosure',
              paymentDetails: { foreclosure: true, ...(paymentIndex > 0 && data.transactionId && { transactionId: data.transactionId }) },
              // No receipt email per row: the customer gets one closure message and the No Dues letter
              receiptEmailStatus: 'SKIPPED',
            },
          });
          paymentIndex += 1;
        }
      }

      await tx.auditLog.create({
        data: {
          userId, loanId, action: 'LOAN_FORECLOSED', entity: 'Loan', entityId: loanId,
          oldValues: { emis: emis.map((e) => ({ id: e.id, emiNumber: e.emiNumber, amount: e.amount, interest: e.interest, penaltyFee: e.penaltyFee, paidAmount: e.paidAmount })) },
          newValues: { total: q.total, principal: q.principal, interest: q.interest, fees: q.fees, charge: q.charge, paymentMode: data.paymentMode },
        },
      });
      await closeLoanIfSettled(tx, loanId, userId, 'Foreclosed');
      return q;
    }, { timeout: 20000 });

    // Only after commit, so a rolled-back foreclosure never tells the customer the loan is closed
    const { customer } = loan;
    sms.notify('LOAN_CLOSED', {
      phone: customer?.phone, variables: { name: customer?.name, loanNo: loan.loanNo },
      idempotencyKey: `loan:${loanId}:LOAN_CLOSED`, refType: 'LOAN', refId: loanId, customerId: customer?.id, createdBy: userId,
    });
    if (customer?.email) {
      emailService.sendLoanClosureEmail({
        to: customer.email, name: customer.name, loanNumber: loan.loanNo, totalPaid: quote.total,
        closedDate: new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(now),
      }).catch((err) => logger.warn({ err, loanId }, 'Loan closure email failed'));
    }
    return quote;
  }
}

export default new ForeclosureService();
