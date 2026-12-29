import { Prisma } from '@prisma/client';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { todayIST, dayStart, dayEnd } from '../../utils/ist.js';
import { PAYMENT_MODES } from '../../validators/payment.validator.js';
import { OPEN_EMI, RUNNING_LOAN } from '../loans/loan-settlement.js';

const DAY = 86400000;
const DISBURSEMENT_CAP = 5000;
const money2 = (n) => Math.round(n * 100) / 100;

const assertMode = (mode) => {
  if (mode && !PAYMENT_MODES.includes(mode)) throw new AppError(`Invalid payment mode: ${mode}`, 400);
};

/** One set of labels for how late a loan is, in every report. */
const riskClass = (days) => (days > 90 ? 'NPA' : days > 60 ? 'Substandard' : days > 30 ? 'Watch' : 'Early');

// An EMI due today is not late until the day is over, in Indian time
const startOfToday = () => dayStart(todayIST());

// ── Date helpers ──────────────────────────────────────────────────────────────────────────────
const cleanDay = (v) => {
  if (!v) return undefined;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw new AppError(`Invalid date: ${v}`, 400);
  return s;
};
/** { from, to } as IST day strings; accepts from/to or startDate/endDate. */
const dayRange = (q = {}) => ({ from: cleanDay(q.from || q.startDate), to: cleanDay(q.to || q.endDate) });
const dateFilter = ({ from, to }) =>
  from || to ? { ...(from && { gte: dayStart(from) }), ...(to && { lte: dayEnd(to) }) } : undefined;

// Local (IST) wall-clock timestamp of a UTC-naive column
const ist = (col) => Prisma.sql`(${Prisma.raw(col)} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')`;

// A moment to compare with those columns. They hold UTC with no zone, so a bare date would be
// read in the database session's time zone and land hours off on any database not set to UTC.
const utc = (d) => Prisma.sql`(${d}::timestamptz AT TIME ZONE 'UTC')`;

// ── Branch scoping ───────────────────────────────────────────────────────────────────────────
const branchOfLoan = (b) => (b ? { customer: { branchId: b } } : {});
const branchOfPayment = (b) => (b ? { emi: { loan: { customer: { branchId: b } } } } : {});
const sqlBranch = (b) => (b ? Prisma.sql`AND c."branchId" = ${b}` : Prisma.empty);

// Loan stages the dashboard shows, by status
const PIPELINE = {
  pending:   ['DRAFT', 'NEW', 'PENDING_APPROVAL'],
  approved:  ['APPROVED', 'DISBURSEMENT_PENDING'],
  disbursed: ['DISBURSED', 'ACTIVE', 'OVERDUE'],
};
// Every status a loan reaches only after it was approved
const APPROVED_EVER = ['APPROVED', 'DISBURSEMENT_PENDING', 'DISBURSED', 'ACTIVE', 'OVERDUE', 'COMPLETED', 'CLOSED', 'DEFAULTED', 'WRITTEN_OFF'];

/** The last n calendar months in Indian time, oldest first, as 'YYYY-MM'. */
export const lastMonthsIST = (n, now = Date.now()) => {
  const [y, m] = todayIST(now).split('-').map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - n + i, 1)).toISOString().slice(0, 7));
};

// What an EMI asks for in total: instalment plus late and penalty fees
const DUE = Prisma.sql`(e.amount + e."lateFee" + e."penaltyFee")`;
const PAID_CTE = Prisma.sql`paid AS (SELECT "emiId", SUM(amount) AS paid FROM payments WHERE "isReversed" = false GROUP BY "emiId")`;
const num = (v) => Number(v ?? 0);
const remaining = (e) => Math.max(0, e.amount + (e.lateFee || 0) + (e.penaltyFee || 0) - (e.paidAmount || 0));

class ReportService {

  // Per disbursed, still-running loan: principal left, overdue money, oldest unpaid due date.
  // Source of truth for the dashboard and portfolio at risk.
  async loanRisk(branchId) {
    const now = new Date();
    const today = startOfToday();
    const rows = await prisma.$queryRaw`
      WITH ${PAID_CTE}
      SELECT l.id AS "loanId", l."loanNo", l."createdBy", l.status, c.id AS "customerId", c.name, c.phone, c."branchId",
        SUM(CASE WHEN e.status <> 'WAIVED'
              THEN e.principal - LEAST(e.principal, COALESCE(pd.paid, 0) * e.principal / NULLIF(${DUE}, 0)) ELSE 0 END) AS "principalOutstanding",
        SUM(CASE WHEN e.status NOT IN ('PAID', 'WAIVED') AND e."dueDate" < ${utc(today)}
              THEN GREATEST(0, ${DUE} - COALESCE(pd.paid, 0)) ELSE 0 END) AS "overdueAmount",
        MIN(CASE WHEN e.status NOT IN ('PAID', 'WAIVED') AND e."dueDate" < ${utc(today)} AND ${DUE} - COALESCE(pd.paid, 0) > 0.5
              THEN e."dueDate" END) AS "oldestDue"
      FROM emi_schedules e
      JOIN loans l ON l.id = e."loanId"
      JOIN customers c ON c.id = l."customerId"
      LEFT JOIN paid pd ON pd."emiId" = e.id
      WHERE l."deletedAt" IS NULL AND l."disbursedAt" IS NOT NULL
        AND l.status NOT IN ('CLOSED', 'COMPLETED', 'WRITTEN_OFF', 'CANCELLED', 'REJECTED') ${sqlBranch(branchId)}
      GROUP BY l.id, c.id`;
    return rows.map((r) => ({
      ...r,
      principalOutstanding: num(r.principalOutstanding),
      overdueAmount: num(r.overdueAmount),
      dpd: r.oldestDue ? Math.max(0, Math.floor((now - new Date(r.oldestDue)) / DAY)) : 0,
    }));
  }

  /**
   * Collections split into principal / interest / fees, grouped by day or month (IST).
   * Uses the split saved on each payment. Payments from before that was saved are estimated
   * in proportion to the EMI they paid.
   */
  async incomeByPeriod({ from, to, branchId, trunc = 'month' }) {
    const unit = Prisma.raw(trunc === 'day' ? "'day'" : "'month'");
    const rows = await prisma.$queryRaw`
      SELECT date_trunc(${unit}, ${ist('p."paidAt"')}) AS period,
        SUM(p.amount) AS collected,
        SUM(COALESCE(p."interestPaid", p.amount * e.interest / NULLIF(${DUE}, 0))) AS interest,
        SUM(COALESCE(p."principalPaid", p.amount * e.principal / NULLIF(${DUE}, 0))) AS principal,
        SUM(COALESCE(p."feesPaid", p.amount * (e."lateFee" + e."penaltyFee") / NULLIF(${DUE}, 0))) AS fees
      FROM payments p
      JOIN emi_schedules e ON e.id = p."emiId"
      JOIN loans l ON l.id = e."loanId"
      JOIN customers c ON c.id = l."customerId"
      WHERE p."isReversed" = false AND l."deletedAt" IS NULL ${sqlBranch(branchId)}
        ${from ? Prisma.sql`AND p."paidAt" >= ${utc(dayStart(from))}` : Prisma.empty}
        ${to ? Prisma.sql`AND p."paidAt" <= ${utc(dayEnd(to))}` : Prisma.empty}
      GROUP BY 1 ORDER BY 1`;
    const cut = trunc === 'day' ? 10 : 7;
    return rows.map((r) => ({
      period: new Date(r.period).toISOString().slice(0, cut),
      collected: num(r.collected), interest: num(r.interest), principal: num(r.principal), fees: num(r.fees),
    }));
  }

  // ── Dashboard ──────────────────────────────────────────────────────────────
  async getDashboard({ branchId } = {}) {
    const today = startOfToday();
    const lb = branchOfLoan(branchId);
    const cb = branchId ? { branchId } : {};
    const runningLoan = { deletedAt: null, status: { in: RUNNING_LOAN }, ...lb };
    const months = lastMonthsIST(6);
    const since = utc(dayStart(`${months[0]}-01`));
    const perMonth = (col) => prisma.$queryRaw`
      SELECT to_char(${ist(col)}, 'YYYY-MM') AS month, COUNT(*)::int AS loans, SUM(l.amount) AS amount
      FROM loans l JOIN customers c ON c.id = l."customerId"
      WHERE l."deletedAt" IS NULL AND ${Prisma.raw(col)} >= ${since} ${sqlBranch(branchId)}
      GROUP BY 1`;
    const [
      totalCustomers, activeCustomers, totalLoans, pendingLoans, approvedLoans, activeLoans, closedLoans,
      disbursedAgg, collectedAgg, overdueEMIs, upcomingEMIs, risk, income,
      byStatus, created, disbursed, recentLoans, staff,
    ] = await Promise.all([
      prisma.customer.count({ where: { deletedAt: null, ...cb } }),
      prisma.customer.count({ where: { isActive: true, deletedAt: null, ...cb } }),
      prisma.loan.count({ where: { deletedAt: null, ...lb } }),
      prisma.loan.count({ where: { status: 'PENDING_APPROVAL', deletedAt: null, ...lb } }),
      prisma.loan.count({ where: { status: 'APPROVED', deletedAt: null, ...lb } }),
      prisma.loan.count({ where: { status: { in: ['ACTIVE', 'DISBURSED', 'OVERDUE'] }, deletedAt: null, ...lb } }),
      prisma.loan.count({ where: { status: { in: ['CLOSED', 'COMPLETED'] }, deletedAt: null, ...lb } }),
      prisma.loan.aggregate({ _sum: { amount: true }, where: { disbursedAt: { not: null }, deletedAt: null, ...lb } }),
      prisma.payment.aggregate({ _sum: { amount: true }, where: { isReversed: false, emi: { loan: { deletedAt: null, ...lb } } } }),
      prisma.eMISchedule.count({ where: { status: { in: OPEN_EMI }, dueDate: { lt: today }, loan: runningLoan } }),
      prisma.eMISchedule.count({ where: { status: { in: OPEN_EMI }, dueDate: { gte: today, lte: new Date(Date.now() + 7 * DAY) }, loan: runningLoan } }),
      this.loanRisk(branchId),
      this.incomeByPeriod({ branchId }),
      prisma.loan.groupBy({ by: ['status'], where: { deletedAt: null, ...lb }, _count: { _all: true }, _sum: { amount: true } }),
      perMonth('l."createdAt"'),
      perMonth('l."disbursedAt"'),
      prisma.loan.findMany({
        where: { deletedAt: null, ...lb }, orderBy: { createdAt: 'desc' }, take: 6,
        select: { id: true, loanNo: true, amount: true, tenure: true, status: true, createdAt: true, customer: { select: { name: true } } },
      }),
      prisma.user.count({ where: { deletedAt: null, ...cb } }),
    ]);
    const sum = (k) => income.reduce((s, r) => s + r[k], 0);
    const stage = (statuses) => byStatus
      .filter((g) => !statuses || statuses.includes(g.status))
      .reduce((t, g) => ({ count: t.count + g._count._all, amount: money2(t.amount + (g._sum.amount || 0)) }), { count: 0, amount: 0 });
    const monthOf = (rows, m) => rows.find((r) => r.month === m);
    return {
      staff,
      pipeline: { pending: stage(PIPELINE.pending), approved: stage(PIPELINE.approved), disbursed: stage(PIPELINE.disbursed) },
      portfolio: stage(), // every loan, any status
      approval: { approved: stage(APPROVED_EVER).count, decided: stage([...APPROVED_EVER, 'REJECTED']).count },
      months: months.map((m) => ({
        month: m,
        loans: monthOf(created, m)?.loans ?? 0,
        amount: num(monthOf(created, m)?.amount),
        disbursed: num(monthOf(disbursed, m)?.amount),
      })),
      recentLoans,
      customers: { total: totalCustomers, active: activeCustomers },
      loans: { total: totalLoans, pending: pendingLoans, approved: approvedLoans, active: activeLoans, closed: closedLoans },
      financials: {
        totalDisbursed: disbursedAgg._sum.amount || 0,
        totalCollected: collectedAgg._sum.amount || 0,
        outstanding: risk.reduce((s, r) => s + r.principalOutstanding, 0), // principal still to recover
        overdueAmount: risk.reduce((s, r) => s + r.overdueAmount, 0),
        interestEarned: sum('interest'),
        feesCollected: sum('fees'),
      },
      emis: { overdue: overdueEMIs, upcoming: upcomingEMIs },
    };
  }


  async userNames(ids) {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return {};
    const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
    return Object.fromEntries(users.map((u) => [u.id, u]));
  }

  // ── Outstanding Dues ───────────────────────────────────────────────────────
  async getOutstanding({ branchId } = {}) {
    const now = new Date();
    const emis = await prisma.eMISchedule.findMany({
      // Running loans only: a written-off loan is no longer counted as collectible
      where: { status: { in: OPEN_EMI }, dueDate: { lt: startOfToday() }, loan: { deletedAt: null, status: { in: RUNNING_LOAN }, ...branchOfLoan(branchId) } },
      orderBy: { dueDate: 'asc' },
      select: {
        id: true, emiNumber: true, dueDate: true, amount: true, paidAmount: true, status: true, lateFee: true, penaltyFee: true,
        loan: { select: { id: true, loanNo: true, customer: { select: { id: true, name: true, phone: true } } } },
      },
    });

    const loanMap = new Map();
    let overdueEmis = 0;
    for (const emi of emis) {
      const left = remaining(emi);
      if (!emi.loan || left < 0.5) continue;
      overdueEmis += 1;
      const days = Math.floor((now - new Date(emi.dueDate)) / DAY);
      if (!loanMap.has(emi.loan.id)) {
        loanMap.set(emi.loan.id, { loanId: emi.loan.id, loan: emi.loan, customer: emi.loan.customer, emis: [], totalOverdue: 0, emisCount: 0, daysOverdue: 0 });
      }
      const entry = loanMap.get(emi.loan.id);
      entry.emis.push({ ...emi, remaining: left });
      entry.totalOverdue += left;
      entry.emisCount += 1;
      entry.daysOverdue = Math.max(entry.daysOverdue, days);
    }
    const accounts = [...loanMap.values()]
      .sort((a, b) => b.daysOverdue - a.daysOverdue)
      .map((a) => ({ ...a, class: riskClass(a.daysOverdue) }));
    return { accounts, totalOverdueEmis: overdueEmis, totalOverdueAmount: accounts.reduce((s, a) => s + a.totalOverdue, 0) };
  }


  // ── Transaction History ────────────────────────────────────────────────────
  async getTransactionHistory(query = {}) {
    assertMode(query.paymentMode);
    const { skip, take, page, limit } = paginate({ ...query, limit: query.limit || 50 });
    const reversed = query.reversed === 'true';
    const where = { isReversed: reversed, ...branchOfPayment(query.branchId) };
    const range = dateFilter(dayRange(query));
    // Reversals are looked up by the day they happened, which is when they change the books
    if (range) where[reversed ? 'reversedAt' : 'paidAt'] = range;
    if (query.paymentMode) where.paymentMode = query.paymentMode;
    if (query.collectedBy) where.collectedBy = query.collectedBy;
    if (query.search) {
      const text = { contains: query.search, mode: 'insensitive' };
      where.OR = [
        { receiptNo: text },
        { transactionId: text },
        { emi: { loan: { loanNo: text } } },
        { emi: { loan: { customer: { name: text } } } },
        { emi: { loan: { customer: { phone: { contains: query.search } } } } },
      ];
    }

    const [payments, groups, uniqueLoans] = await Promise.all([
      prisma.payment.findMany({
        where, skip, take, orderBy: reversed ? { reversedAt: 'desc' } : { paidAt: 'desc' },
        select: {
          id: true, amount: true, paymentMode: true, receiptNo: true, transactionId: true, paidAt: true, remarks: true,
          collectedBy: true, reversedAt: true, reversedBy: true, reversalReason: true,
          emi: { select: { emiNumber: true, dueDate: true, status: true, loan: { select: { id: true, loanNo: true, customer: { select: { name: true, phone: true } } } } } },
        },
      }),
      prisma.payment.groupBy({ by: ['paymentMode'], where, _sum: { amount: true }, _count: { _all: true } }),
      prisma.loan.count({ where: { emiSchedules: { some: { payments: { some: where } } } } }),
    ]);
    const userMap = await this.userNames(payments.flatMap((p) => [p.collectedBy, p.reversedBy]));
    const totalCount = groups.reduce((s, g) => s + g._count._all, 0);
    return {
      transactions: payments.map((p) => ({
        id: p.id, paidDate: p.paidAt, paidAmount: p.amount, paymentMode: p.paymentMode, receiptNo: p.receiptNo,
        transactionId: p.transactionId, remarks: p.remarks,
        collectedBy: p.collectedBy ? (userMap[p.collectedBy] ?? { id: p.collectedBy, name: p.collectedBy }) : null,
        emiNumber: p.emi?.emiNumber, dueDate: p.emi?.dueDate, status: p.emi?.status, loan: p.emi?.loan ?? null, loanId: p.emi?.loan?.id ?? null,
        reversedAt: p.reversedAt, reversalReason: p.reversalReason, reversedByName: p.reversedBy ? (userMap[p.reversedBy]?.name ?? null) : null,
      })),
      pagination: paginationMeta(totalCount, page, limit),
      // For the whole filter, not one page
      totalAmount: money2(groups.reduce((s, g) => s + (g._sum.amount || 0), 0)),
      cashAmount: money2(groups.find((g) => g.paymentMode === 'CASH')?._sum.amount || 0),
      totalCount,
      uniqueLoans,
    };
  }


  // ── Cash reconciliation (one day, by payment mode and by collector) ────────
  async getCashReconciliation(query = {}) {
    const day = cleanDay(query.date) || todayIST();
    const dayRangeFilter = { gte: dayStart(day), lte: dayEnd(day) };
    const [payments, reversed] = await Promise.all([
      prisma.payment.findMany({
        where: { isReversed: false, paidAt: dayRangeFilter, ...branchOfPayment(query.branchId) },
        select: { amount: true, paymentMode: true, collectedBy: true, collectedByName: true },
      }),
      prisma.payment.aggregate({
        where: { isReversed: true, reversedAt: dayRangeFilter, ...branchOfPayment(query.branchId) },
        _sum: { amount: true }, _count: { _all: true },
      }),
    ]);
    const byCollector = {};
    for (const p of payments) {
      const key = p.collectedBy || 'unknown';
      const c = (byCollector[key] = byCollector[key] || { id: key, name: p.collectedByName || null, cash: 0, cheque: 0, digital: 0, total: 0, count: 0 });
      // Cheques and DDs apart: they may not have cleared yet
      const column = p.paymentMode === 'CASH' ? 'cash' : p.paymentMode === 'CHEQUE' || p.paymentMode === 'DD' ? 'cheque' : 'digital';
      c[column] += p.amount; c.total += p.amount; c.count += 1;
    }
    const userMap = await this.userNames(Object.keys(byCollector));
    const collectors = Object.values(byCollector).map((c) => ({ ...c, name: userMap[c.id]?.name || c.name || 'Unknown' }));
    return {
      date: day,
      collectors: collectors.sort((a, b) => b.total - a.total),
      total: payments.reduce((s, p) => s + p.amount, 0),
      cashInHand: collectors.reduce((s, c) => s + c.cash, 0),
      chequeTotal: collectors.reduce((s, c) => s + c.cheque, 0),
      reversed: { count: reversed._count._all, amount: reversed._sum.amount ?? 0 },
    };
  }


  // ── Income: interest, fees and processing fees actually earned ─────────────
  async getIncomeReport(query = {}) {
    const branchId = query.branchId;
    const range = dayRange(query);
    const { to } = range;
    let { from } = range;
    if (!from) { const [y, m] = todayIST().split('-').map(Number); from = new Date(Date.UTC(y, m - 6, 1)).toISOString().slice(0, 10); }
    const trunc = query.groupBy === 'day' ? 'day' : 'month';
    const [income, fees] = await Promise.all([
      this.incomeByPeriod({ from, to, branchId, trunc }),
      prisma.$queryRaw`
        SELECT date_trunc(${Prisma.raw(trunc === 'day' ? "'day'" : "'month'")}, ${ist('l."disbursedAt"')}) AS period,
          SUM(l."processingFee") AS fee, SUM(l."extraCharges") AS extra
        FROM loans l JOIN customers c ON c.id = l."customerId"
        WHERE l."deletedAt" IS NULL AND l."disbursedAt" >= ${utc(dayStart(from))} ${to ? Prisma.sql`AND l."disbursedAt" <= ${utc(dayEnd(to))}` : Prisma.empty} ${sqlBranch(branchId)}
        GROUP BY 1`,
    ]);
    const cut = trunc === 'day' ? 10 : 7;
    const fee = Object.fromEntries(fees.map((r) => [new Date(r.period).toISOString().slice(0, cut), r]));
    const periods = [...new Set([...income.map((r) => r.period), ...Object.keys(fee)])].sort();
    const rows = periods.map((period) => {
      const i = income.find((r) => r.period === period);
      const f = fee[period];
      const row = {
        period, interest: i?.interest ?? 0, lateFees: i?.fees ?? 0, processingFee: num(f?.fee),
        // Shown on its own and left out of total income, until the owner decides whether it counts as income
        extraCharges: num(f?.extra), principalRecovered: i?.principal ?? 0,
      };
      return { ...row, totalIncome: row.interest + row.lateFees + row.processingFee };
    });
    const total = (k) => rows.reduce((s, r) => s + r[k], 0);
    return { from, to: to || null, rows, totals: Object.fromEntries(['interest', 'lateFees', 'processingFee', 'extraCharges', 'principalRecovered', 'totalIncome'].map((k) => [k, total(k)])) };
  }

  // ── Disbursements: every loan paid out, how and to whom ────────────────────
  async getDisbursementReport(query = {}) {
    assertMode(query.mode);
    const loans = await prisma.loan.findMany({
      where: {
        deletedAt: null,
        disbursedAt: dateFilter(dayRange(query)) ?? { not: null },
        ...(query.mode && { disbursementMode: query.mode }),
        ...branchOfLoan(query.branchId),
      },
      orderBy: { disbursedAt: 'desc' },
      take: DISBURSEMENT_CAP, // shortcut: stops at 5,000 loans in one date range, add paging if a range ever has more
      select: {
        id: true, loanNo: true, loanCategory: true, status: true, amount: true, processingFee: true, extraCharges: true, netDisbursement: true,
        disbursedAt: true, disbursementMode: true, disbursementRef: true, receiverName: true, receiverBank: true, receiverAccount: true, receiverIfsc: true,
        customer: { select: { name: true, phone: true } },
        statusHistory: { where: { toStatus: 'DISBURSED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { user: { select: { name: true } } } },
      },
    });

    const rows = loans.map((l) => {
      const fees = l.processingFee + l.extraCharges;
      return {
        loanId: l.id, disbursedAt: l.disbursedAt, loanNo: l.loanNo, customer: l.customer?.name ?? null, phone: l.customer?.phone ?? null,
        category: l.loanCategory, status: l.status, amount: l.amount, fees,
        // Fees come off when the loan is paid out (agreement clause 2.2)
        netPaid: l.netDisbursement ?? money2(l.amount - fees),
        mode: l.disbursementMode, reference: l.disbursementRef, receiver: l.receiverName || l.customer?.name || null,
        bank: l.receiverBank, account: l.receiverAccount ? `XXXX${l.receiverAccount.slice(-4)}` : null, ifsc: l.receiverIfsc,
        disbursedBy: l.statusHistory[0]?.user?.name ?? null,
      };
    });

    const sum = (list, key) => money2(list.reduce((s, r) => s + r[key], 0));
    const modes = [...new Set(rows.map((r) => r.mode))];
    return {
      rows,
      byMode: modes.map((mode) => {
        const mine = rows.filter((r) => r.mode === mode);
        return { mode, loans: mine.length, netPaid: sum(mine, 'netPaid') };
      }),
      totals: { loans: rows.length, amount: sum(rows, 'amount'), fees: sum(rows, 'fees'), netPaid: sum(rows, 'netPaid') },
    };
  }

  // ── Portfolio at risk / NPA ────────────────────────────────────────────────
  async getPortfolioAtRisk({ branchId } = {}) {
    const [risk, writtenOff] = await Promise.all([
      this.loanRisk(branchId),
      prisma.loan.aggregate({
        where: { status: 'WRITTEN_OFF', deletedAt: null, ...branchOfLoan(branchId) },
        _count: { _all: true }, _sum: { writeOffAmount: true },
      }),
    ]);
    const defs = [
      { bucket: 'Current (0 days)', test: (d) => d === 0 },
      { bucket: '1-30 days', test: (d) => d >= 1 && d <= 30 },
      { bucket: '31-60 days', test: (d) => d >= 31 && d <= 60 },
      { bucket: '61-90 days', test: (d) => d >= 61 && d <= 90 },
      { bucket: '90+ days (NPA)', test: (d) => d > 90 },
    ];
    const totalPrincipal = risk.reduce((s, r) => s + r.principalOutstanding, 0);
    const buckets = defs.map(({ bucket, test }) => {
      const mine = risk.filter((r) => test(r.dpd));
      return {
        bucket, loans: mine.length,
        principalOutstanding: mine.reduce((s, r) => s + r.principalOutstanding, 0),
        overdueAmount: mine.reduce((s, r) => s + r.overdueAmount, 0),
      };
    });
    const par = (min) => (totalPrincipal > 0 ? Math.round((risk.filter((r) => r.dpd > min).reduce((s, r) => s + r.principalOutstanding, 0) / totalPrincipal) * 1000) / 10 : 0);
    return {
      buckets, totalPrincipal, totalLoans: risk.length, par30: par(30), par90: par(90),
      writtenOff: { loans: writtenOff._count._all, amount: writtenOff._sum.writeOffAmount ?? 0 },
      loans: risk.filter((r) => r.dpd > 0).sort((a, b) => b.dpd - a.dpd).map((r) => ({
        loanId: r.loanId, loanNo: r.loanNo, customer: r.name, phone: r.phone, daysPastDue: r.dpd,
        overdueAmount: r.overdueAmount, principalOutstanding: r.principalOutstanding, status: r.status,
        class: riskClass(r.dpd),
      })),
    };
  }

}

export default new ReportService();
