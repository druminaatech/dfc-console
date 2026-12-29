import prisma from '../../config/database.js';
import settingsService from '../settings/settings.service.js';
import { calcLateFee } from '../../utils/emiCalculator.js';
import { todayIST, dayStart } from '../../utils/ist.js';
import { logger } from '../../utils/logger.js';
import { OPEN_EMI, RUNNING_LOAN } from './loan-settlement.js';
import { raiseConfigAlert } from '../settings/config-alert.js';
import { LOAN_CATEGORIES, hasOwnLateFee } from '../settings/settings.schema.js';

// Any constant shared by every server: only one of them runs the sweep at a time
const SWEEP_LOCK_KEY = 7_202_612_030;

const DAY = 86400000;
const NOTE = 'Automatic overdue sweep';
const LOAN_RUNNING = { deletedAt: null, status: { in: RUNNING_LOAN } };

/** The settings with a loan type's own late fee in place of the default one, when it has its own. */
const rulesFor = (settings, category) => (category && hasOwnLateFee(settings, category) ? {
  ...settings,
  'lateFee.type': settings[`lateFee.${category}.type`],
  'lateFee.value': settings[`lateFee.${category}.value`],
  'lateFee.graceDays': settings[`lateFee.${category}.graceDays`] || '0',
} : settings);

/**
 * Fees stay off until the admin has set a complete, sensible rule. Returns null otherwise.
 * With a loan type, that type's own rule if it has one, else the default. The start date is shared.
 */
export const readLateFeePolicy = (allSettings, category) => {
  const settings = rulesFor(allSettings, category);
  const type = settings['lateFee.type'];
  const value = Number(settings['lateFee.value']);
  const graceDays = Number(settings['lateFee.graceDays'] ?? 0);
  const startDate = settings['lateFee.startDate'];
  const valid = ['FIXED', 'PERCENTAGE'].includes(type)
    && value > 0 && (type === 'FIXED' || value <= 100)
    && Number.isInteger(graceDays) && graceDays >= 0
    && /^\d{4}-\d{2}-\d{2}$/.test(startDate ?? '') && !Number.isNaN(dayStart(startDate).getTime());
  return valid ? { type, value, graceDays, startDate } : null;
};

/** 'OFF' when no fee is set (value missing or 0), 'INVALID' when a fee is set but the rule is broken. */
export const lateFeeConfigState = (allSettings, category) => {
  if (readLateFeePolicy(allSettings, category)) return 'VALID';
  const raw = rulesFor(allSettings, category)['lateFee.value'];
  return raw === undefined || raw === '' || Number(raw) === 0 ? 'OFF' : 'INVALID';
};

const applyFee = (emi, policy, now) => prisma.$transaction(async (tx) => {
  const lateFee = Number(calcLateFee(emi.amount, 1, policy));
  const res = await tx.eMISchedule.updateMany({
    where: { id: emi.id, lateFeeAppliedAt: null, status: { in: OPEN_EMI } },
    data: { lateFee, lateFeeAppliedAt: now },
  });
  if (res.count !== 1) return false;
  await tx.auditLog.create({
    data: {
      loanId: emi.loanId, action: 'LATE_FEE_APPLIED', entity: 'EMISchedule', entityId: emi.id,
      newValues: { lateFee, emiNumber: emi.emiNumber, type: policy.type, value: policy.value },
    },
  });
  return true;
});

const moveLoan = (loan, toStatus) => prisma.$transaction(async (tx) => {
  const res = await tx.loan.updateMany({ where: { id: loan.id, status: loan.status }, data: { status: toStatus } });
  if (res.count !== 1) return false;
  await tx.loanStatusHistory.create({
    data: { loanId: loan.id, fromStatus: loan.status, toStatus, changedBy: loan.createdBy, note: NOTE },
  });
  return true;
});

// One bad record must not stop the sweep for everyone else
const countSuccesses = async (items, work, label) => {
  let done = 0;
  for (const item of items) {
    try {
      if (await work(item)) done += 1;
    } catch (err) {
      logger.error({ err, id: item.id }, `Overdue sweep: ${label} failed`);
    }
  }
  return done;
};

/**
 * Runs the sweep under a Postgres advisory lock so two servers never sweep at the same time.
 * The lock lives in a transaction held open for the sweep and is released when it ends.
 * Every write inside is still guarded by the state it expects, so a crash halfway is safe to re-run.
 */
export const runOverdueSweep = (now = new Date()) =>
  prisma.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(${SWEEP_LOCK_KEY}::bigint) AS locked`;
    if (!locked) return { skipped: 'another server is running the sweep' };
    return sweep(now);
  }, { timeout: 30 * 60_000, maxWait: 10_000 });

const sweep = async (now) => {
  const todayStart = dayStart(todayIST(now));

  const { count: emisMarked } = await prisma.eMISchedule.updateMany({
    where: { status: 'PENDING', dueDate: { lt: todayStart }, loan: LOAN_RUNNING },
    data: { status: 'OVERDUE' },
  });

  let feesApplied = 0;
  const settings = await settingsService.getAll();
  // Loan types with their own late fee are charged by it; every other loan by the default
  const own = LOAN_CATEGORIES.filter((c) => hasOwnLateFee(settings, c));
  const groups = [
    { category: undefined, loans: own.length ? { loanCategory: { notIn: own } } : {} },
    ...own.map((c) => ({ category: c, loans: { loanCategory: c } })),
  ];
  const invalid = groups.filter((g) => lateFeeConfigState(settings, g.category) === 'INVALID').map((g) => g.category ?? 'default');
  if (invalid.length) {
    await raiseConfigAlert('LATE_FEE_INVALID', `A late fee is set but the rule is incomplete or invalid (${invalid.join(', ')}), so those loans are not being charged late fees. Open Settings → Loan Rules, fix the rule and have it approved.`);
  }
  let anyPolicy = false;
  for (const g of groups) {
    const policy = readLateFeePolicy(settings, g.category);
    if (!policy) continue;
    anyPolicy = true;
    const emis = await prisma.eMISchedule.findMany({
      where: {
        status: { in: OPEN_EMI },
        lateFeeAppliedAt: null,
        dueDate: { lt: new Date(todayStart.getTime() - policy.graceDays * DAY), gte: dayStart(policy.startDate) },
        loan: { ...LOAN_RUNNING, ...g.loans },
      },
      select: { id: true, loanId: true, emiNumber: true, amount: true },
    });
    feesApplied += await countSuccesses(emis, (emi) => applyFee(emi, policy, now), 'late fee');
  }
  if (!anyPolicy) logger.warn('Overdue sweep: late fee rule is not set, so no fees were charged');

  const late = { status: { in: OPEN_EMI }, dueDate: { lt: todayStart } };
  const select = { id: true, status: true, createdBy: true };
  const newlyLate = await prisma.loan.findMany({
    where: { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE'] }, emiSchedules: { some: late } }, select,
  });
  const nowClear = await prisma.loan.findMany({
    where: { deletedAt: null, status: 'OVERDUE', emiSchedules: { none: late } }, select,
  });
  const loansOverdue = await countSuccesses(newlyLate, (loan) => moveLoan(loan, 'OVERDUE'), 'marking loan overdue');
  const loansCleared = await countSuccesses(nowClear, (loan) => moveLoan(loan, 'ACTIVE'), 'clearing overdue loan');

  return { emisMarked, feesApplied, loansOverdue, loansCleared };
};
