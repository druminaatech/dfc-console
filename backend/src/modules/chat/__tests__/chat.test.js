/**
 * Ask AI: answers stay inside the user's branch and permissions, use the reports' overdue rule, and match whole words.
 * Run: npm test -- --testPathPattern="chat.test"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const agg = (n = 0, sums = {}) => ({ _count: { _all: n }, _sum: { amount: 0, paidAmount: 0, lateFee: 0, penaltyFee: 0, ...sums } });
const prismaMock = {
  eMISchedule: { aggregate: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
  payment: { aggregate: jest.fn() },
  loan: { groupBy: jest.fn(), aggregate: jest.fn(), count: jest.fn(), findFirst: jest.fn() },
  customer: { count: jest.fn(), findMany: jest.fn() },
  user: { count: jest.fn() },
  branch: { findMany: jest.fn() },
  chatMessage: { findMany: jest.fn(), create: jest.fn() },
  $transaction: jest.fn((ops) => Promise.all(ops)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { answer, toClient, default: chat } = await import('../chat.service.js');
const { dayStart, todayIST } = await import('../../../utils/ist.js');

const ALL = ['emi.view', 'emi.collect', 'loan.view', 'loan.create', 'loan.approve', 'payment.view', 'customer.view', 'customer.create', 'employee.view', 'branch.view'];
const agent = { id: 'u1', name: 'Ravi Kumar', role: 'AGENT', branchId: 'b1', permissions: ALL };
const admin = { id: 'u2', name: 'Asha', role: 'ADMIN', branchId: 'b1', permissions: ALL };

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.eMISchedule.aggregate.mockResolvedValue(agg());
  prismaMock.eMISchedule.findMany.mockResolvedValue([]);
  prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 0 }, _count: { _all: 0 } });
  prismaMock.loan.aggregate.mockResolvedValue({ _sum: { amount: 0 }, _count: { _all: 0 } });
  prismaMock.loan.groupBy.mockResolvedValue([]);
  prismaMock.loan.count.mockResolvedValue(0);
  prismaMock.customer.findMany.mockResolvedValue([]);
});

describe('overdue EMIs', () => {
  it('uses the reports rule (unpaid, due before today, running loans) inside the agent\'s branch', async () => {
    prismaMock.eMISchedule.aggregate.mockResolvedValue(agg(2, { amount: 2000, paidAmount: 500, lateFee: 100 }));
    prismaMock.eMISchedule.findMany.mockResolvedValue([{ dueDate: new Date('2026-11-01'), loan: { loanNo: 'LOAN-0001', customer: { name: 'Asha' } } }]);
    const r = await answer(agent, 'overdue emis');
    const { where } = prismaMock.eMISchedule.aggregate.mock.calls[0][0];
    expect(where).toEqual({ status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: dayStart(todayIST()) }, loan: { deletedAt: null, status: { in: ['DISBURSED', 'ACTIVE', 'OVERDUE'] }, customer: { branchId: 'b1' } } });
    expect(r.stats).toEqual([{ label: 'EMIs overdue', value: '2', tone: 'red' }, { label: 'Left to collect', value: '₹1,600', tone: 'red' }]);
    expect(r.links.map((l) => l.href)).toEqual(['/reports/outstanding', '/emi/collection']);
  });

  it('admins see every branch', async () => {
    await answer(admin, 'overdue');
    expect(prismaMock.eMISchedule.aggregate.mock.calls[0][0].where.loan.customer).toBeUndefined();
  });

  it('says so without querying when the user cannot see EMIs', async () => {
    const r = await answer({ ...agent, permissions: [] }, 'overdue emis');
    expect(r.text).toMatch(/don't have access/);
    expect(prismaMock.eMISchedule.aggregate).not.toHaveBeenCalled();
  });
});

describe('collections', () => {
  it("counts today in Indian time, in the user's branch, without reversed payments", async () => {
    prismaMock.payment.aggregate.mockResolvedValue({ _sum: { amount: 4500 }, _count: { _all: 3 } });
    const r = await answer(agent, "today's collection");
    const { where } = prismaMock.payment.aggregate.mock.calls[0][0];
    expect(where.paidAt.gte).toEqual(dayStart(todayIST()));
    expect(where).toMatchObject({ isReversed: false, emi: { loan: { customer: { branchId: 'b1' } } } });
    expect(r.text).toContain('₹4,500');
  });
});

describe('understanding the question', () => {
  it('matches whole words: "look" and "token" are not "ok"', async () => {
    expect((await answer(agent, 'look at the token')).text).toMatch(/didn't catch that/);
  });

  it('"new loan" opens the form instead of counting loans', async () => {
    const r = await answer(agent, 'new loan');
    expect(r.links).toEqual([{ label: 'Add loan', href: '/loans/add' }]);
    expect(prismaMock.loan.groupBy).not.toHaveBeenCalled();
  });

  it('only links pages the user can open', async () => {
    const r = await answer({ ...agent, permissions: [] }, 'add customer');
    expect(r.links).toEqual([]);
  });

  it('looks up a loan number in any common spelling', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await answer(agent, 'status of loan 12');
    expect(prismaMock.loan.findFirst.mock.calls[0][0].where).toMatchObject({ loanNo: { equals: 'LOAN-0012', mode: 'insensitive' }, customer: { branchId: 'b1' } });
  });

  it('finds a customer by mobile number and never shows the full number', async () => {
    prismaMock.customer.findMany.mockResolvedValue([{ id: 'c1', name: 'Asha', appNo: 'APP-1', phone: '9876543210' }]);
    const r = await answer(agent, 'customer 98765 43210');
    expect(prismaMock.customer.findMany.mock.calls[0][0].where).toMatchObject({ branchId: 'b1', phone: { endsWith: '9876543210' } });
    expect(r.text).toContain('••••••3210');
    expect(r.text).not.toContain('9876543210');
    expect(r.links).toEqual([{ label: 'Open Asha', href: '/customers/c1/details' }]);
  });

  it('"show overdue emis" is about EMIs, not a customer search', async () => {
    await answer(agent, 'show overdue emis');
    expect(prismaMock.customer.findMany).not.toHaveBeenCalled();
    expect(prismaMock.eMISchedule.aggregate).toHaveBeenCalled();
  });
});

describe('history', () => {
  it('returns the newest 100 messages, oldest first', async () => {
    prismaMock.chatMessage.findMany.mockResolvedValue([{ id: '3', role: 'user', content: 'c' }, { id: '2', role: 'user', content: 'b' }]);
    const rows = await chat.getHistory('u1');
    expect(prismaMock.chatMessage.findMany.mock.calls[0][0]).toMatchObject({ orderBy: { createdAt: 'desc' }, take: 100 });
    expect(rows.map((r) => r.id)).toEqual(['2', '3']);
  });

  it('reads structured replies and older plain-text replies', () => {
    expect(toClient({ role: 'bot', content: JSON.stringify({ text: 'Hi', stats: [] }) })).toMatchObject({ content: 'Hi', reply: { text: 'Hi', stats: [] } });
    expect(toClient({ role: 'bot', content: 'Old **reply**' })).toMatchObject({ content: 'Old **reply**', reply: { text: 'Old **reply**' } });
  });
});
