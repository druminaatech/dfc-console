/**
 * EMI reminders: who gets one and what fee it quotes. Database, SMS and email are mocked.
 * Run: npm test -- --testPathPattern="reminder"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = { eMISchedule: { findMany: jest.fn() } };
const notify = jest.fn();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify } }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  default: { sendEmiOverdueEmail: jest.fn().mockResolvedValue(), sendEmiReminderEmail: jest.fn().mockResolvedValue() },
}));

const { default: reminders } = await import('../reminder.service.js');

const RUNNING_ONLY = { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] } };
const overdueEmi = {
  id: 'e1', amount: 1000, lateFee: 100, penaltyFee: 50, dueDate: new Date(Date.now() - 3 * 86400000),
  loan: { loanNo: 'L1', customer: { id: 'c1', name: 'Asha', phone: '9876543210', email: 'a@example.com' } },
};

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.eMISchedule.findMany.mockResolvedValue([]);
  notify.mockResolvedValue({ message: {} });
});

describe('who gets a reminder', () => {
  it.each([
    ['upcoming', () => reminders.sendUpcomingEmiReminders(3)],
    ['due today', () => reminders.sendDueTodayReminders()],
    ['overdue', () => reminders.sendOverdueEmiAlerts()],
  ])('%s reminders skip written-off, closed and deleted loans', async (_name, run) => {
    await run();
    expect(prismaMock.eMISchedule.findMany.mock.calls[0][0].where.loan).toEqual(RUNNING_ONLY);
  });
});

describe('the fee a reminder quotes', () => {
  it('adds the late fee and the penalty fee', async () => {
    prismaMock.eMISchedule.findMany.mockResolvedValue([overdueEmi]);
    await reminders.sendOverdueEmiAlerts();
    expect(notify.mock.calls[0][1].variables.penalty).toBe(150);
  });

  it('uses the same total in the overdue email', async () => {
    const { default: email } = await import('../../../services/email.service.js');
    prismaMock.eMISchedule.findMany.mockResolvedValue([overdueEmi]);
    await reminders.sendOverdueEmiAlerts();
    expect(email.sendEmiOverdueEmail.mock.calls[0][0].penaltyAmount).toBe(150);
  });
});
