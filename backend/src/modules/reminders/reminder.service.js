import prisma from '../../config/database.js';
import config from '../../config/env.js';
import sms from '../sms/sms.service.js';
import emailService from '../../services/email.service.js';
import { logger } from '../../utils/logger.js';
import { RUNNING_LOAN } from '../loans/loan-settlement.js';

const formatDate = (date) =>
  new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);

const dayStart = (offsetDays = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d;
};

// Overdue notices go out once per bucket (days past due), never daily.
const OVERDUE_BUCKETS = [1, 7, 15, 30];

// Written-off, closed and deleted loans get no more reminders
const LOAN_RUNNING = { deletedAt: null, status: { in: RUNNING_LOAN } };
const totalFees = (emi) => (emi.lateFee || 0) + (emi.penaltyFee || 0);

const INCLUDE = { loan: { include: { customer: { select: { id: true, name: true, phone: true, email: true } } } } };

/**
 * Queue one SMS per (EMI, kind). The idempotency key makes every job safe to re-run hourly;
 * the SMS worker re-checks the EMI status right before sending, so a payment made after
 * scheduling suppresses the message. Returns null when this reminder was already created.
 */
async function queueReminder(templateKey, emi, keySuffix) {
  const customer = emi.loan.customer;
  const res = await sms.notify(templateKey, {
    phone: customer.phone,
    customerId: customer.id,
    refType: 'EMI',
    refId: emi.id,
    idempotencyKey: `emi:${emi.id}:${templateKey}:${keySuffix}`,
    variables: {
      name: customer.name,
      emiAmount: Math.round(emi.amount),
      penalty: Math.round(totalFees(emi)),
      loanNo: emi.loan.loanNo,
      dueDate: formatDate(emi.dueDate),
    },
  });
  return res && !res.duplicate ? res.message : null;
}

class ReminderService {
  async sendUpcomingEmiReminders(days = config.sms.reminderDaysBefore) {
    const daysAhead = parseInt(days, 10) || config.sms.reminderDaysBefore;
    const emis = await prisma.eMISchedule.findMany({
      where: { status: 'PENDING', dueDate: { gte: dayStart(daysAhead), lt: dayStart(daysAhead + 1) }, loan: LOAN_RUNNING },
      include: INCLUDE,
      orderBy: { dueDate: 'asc' },
    });

    const results = [];
    for (const emi of emis) {
      const queued = await queueReminder('EMI_REMINDER', emi, `${daysAhead}d`);
      results.push({ emiId: emi.id, status: queued ? 'QUEUED' : 'ALREADY_SENT' });
      if (queued && emi.loan.customer.email) {
        emailService.sendEmiReminderEmail({
          to: emi.loan.customer.email,
          name: emi.loan.customer.name,
          loanNumber: emi.loan.loanNo,
          emiAmount: emi.amount,
          dueDate: formatDate(emi.dueDate),
          daysLeft: daysAhead,
        }).catch((err) => logger.warn({ err, emiId: emi.id }, 'Email EMI reminder failed'));
      }
    }
    return { window: { daysAhead }, total: results.length, results };
  }

  async sendDueTodayReminders() {
    const emis = await prisma.eMISchedule.findMany({
      where: { status: { in: ['PENDING', 'PARTIAL'] }, dueDate: { gte: dayStart(0), lt: dayStart(1) }, loan: LOAN_RUNNING },
      include: INCLUDE,
    });
    const results = [];
    for (const emi of emis) {
      const queued = await queueReminder('EMI_DUE_TODAY', emi, 'due');
      results.push({ emiId: emi.id, status: queued ? 'QUEUED' : 'ALREADY_SENT' });
    }
    return { total: results.length, results };
  }

  async sendOverdueEmiAlerts() {
    const today = dayStart(0);
    const emis = await prisma.eMISchedule.findMany({
      where: { status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: today }, loan: LOAN_RUNNING },
      include: INCLUDE,
      orderBy: { dueDate: 'asc' },
    });

    const results = [];
    for (const emi of emis) {
      const daysOverdue = Math.floor((today - new Date(emi.dueDate)) / 86400000);
      const bucket = [...OVERDUE_BUCKETS].reverse().find((b) => daysOverdue >= b);
      if (!bucket) continue;
      const queued = await queueReminder('EMI_OVERDUE', emi, `d${bucket}`);
      results.push({ emiId: emi.id, status: queued ? 'QUEUED' : 'ALREADY_SENT' });
      if (queued && emi.loan.customer.email) {
        emailService.sendEmiOverdueEmail({
          to: emi.loan.customer.email,
          name: emi.loan.customer.name,
          loanNumber: emi.loan.loanNo,
          emiAmount: emi.amount,
          dueDate: formatDate(emi.dueDate),
          penaltyAmount: totalFees(emi) || null,
        }).catch((err) => logger.warn({ err, emiId: emi.id }, 'Overdue email alert failed'));
      }
    }
    return { total: results.length, results };
  }
}

export default new ReminderService();
