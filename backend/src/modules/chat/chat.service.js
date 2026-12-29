import prisma from '../../config/database.js';
import { PERMISSIONS as P } from '../../config/permissions.js';
import { branchOf, loanInBranch, paymentInBranch } from '../../utils/branchScope.js';
import { todayIST, dayStart, dayEnd } from '../../utils/ist.js';
import { RUNNING_LOAN, OPEN_EMI } from '../loans/loan-settlement.js';

const HISTORY_LIMIT = 100;

const inr = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);
const num = (n) => Number(n) || 0;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const maskPhone = (p) => (p ? `••••••${String(p).slice(-4)}` : '—');
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Whole-word match, so "ok" does not fire inside "look" or "token". */
const has = (t, ...phrases) => phrases.some((p) => new RegExp(`\\b${p}\\b`).test(t));

const can = (user, perm) => user.role === 'SUPER_ADMIN' || user.permissions?.includes(perm);
const noAccess = (what) => ({ text: `You don't have access to ${what}. Ask an admin if you need it.` });

// Pages the assistant can point to, each with the permission that opens it
const PAGES = {
  addLoan: { label: 'Add loan', href: '/loans/add', perm: P.LOAN_CREATE },
  loans: { label: 'Loans list', href: '/loans/list', perm: P.LOAN_VIEW },
  approvals: { label: 'Pending approval', href: '/loans/approval', perm: P.LOAN_APPROVE },
  approved: { label: 'Approved loans', href: '/loans/approved', perm: P.LOAN_APPROVE },
  disbursed: { label: 'Disbursed loans', href: '/loans/disbursed', perm: P.LOAN_DISBURSE },
  collect: { label: 'Collect EMI', href: '/emi/collection', perm: P.EMI_COLLECT },
  calendar: { label: 'EMI calendar', href: '/emi/calendar', perm: P.EMI_VIEW },
  outstanding: { label: 'Outstanding dues', href: '/reports/outstanding' },
  cash: { label: 'Cash reconciliation', href: '/reports/cash-reconciliation' },
  transactions: { label: 'Transaction history', href: '/reports/transaction-history' },
  par: { label: 'Portfolio at risk', href: '/reports/portfolio-at-risk' },
  income: { label: 'Income report', href: '/reports/income' },
  disbursementReport: { label: 'Disbursement report', href: '/reports/disbursements' },
  addCustomer: { label: 'Add customer', href: '/customers/add', perm: P.CUSTOMER_CREATE },
  customers: { label: 'Customer list', href: '/customers/list', perm: P.CUSTOMER_VIEW },
  addEmployee: { label: 'Add employee', href: '/employees/add', perm: P.EMPLOYEE_CREATE },
  employees: { label: 'Employee list', href: '/employees/list', perm: P.EMPLOYEE_VIEW },
  branches: { label: 'Branches', href: '/master/branches', perm: P.BRANCH_VIEW },
  calculator: { label: 'EMI calculator', href: '/tools/emi-calculator' },
  civil: { label: 'Civil score', href: '/civil-score', perm: P.CREDIT_SCORE_VIEW },
  settings: { label: 'Settings', href: '/settings' },
  help: { label: 'Help & support', href: '/help' },
};
const links = (user, ...keys) => keys.map((k) => PAGES[k]).filter((p) => p && (!p.perm || can(user, p.perm))).map(({ label, href }) => ({ label, href }));

/** Branch-limited filters for one user; admins see every branch. */
function scopeFor(user) {
  const b = branchOf(user);
  return { b, loan: loanInBranch(b), customer: b ? { branchId: b } : {}, payment: paymentInBranch(b) };
}

const overdueWhere = (s, today) => ({ status: { in: OPEN_EMI }, dueDate: { lt: dayStart(today) }, loan: { deletedAt: null, status: { in: RUNNING_LOAN }, ...s.loan } });
const leftOf = (agg) => Math.max(0, num(agg._sum.amount) + num(agg._sum.lateFee) + num(agg._sum.penaltyFee) - num(agg._sum.paidAmount));
const EMI_SUM = { amount: true, paidAmount: true, lateFee: true, penaltyFee: true };

async function collected(s, from, to) {
  const agg = await prisma.payment.aggregate({ where: { isReversed: false, paidAt: { gte: dayStart(from), lte: dayEnd(to) }, ...s.payment }, _sum: { amount: true }, _count: { _all: true } });
  return { amount: num(agg._sum.amount), count: agg._count._all };
}

// ── Answers ──────────────────────────────────────────────────────────────────

async function overdue(user, s) {
  if (!can(user, P.EMI_VIEW)) return noAccess('EMI figures');
  const today = todayIST();
  const where = overdueWhere(s, today);
  const [agg, oldest] = await Promise.all([
    prisma.eMISchedule.aggregate({ where, _sum: EMI_SUM, _count: { _all: true } }),
    prisma.eMISchedule.findMany({ where, orderBy: { dueDate: 'asc' }, take: 5, select: { dueDate: true, loan: { select: { loanNo: true, customer: { select: { name: true } } } } } }),
  ]);
  const n = agg._count._all;
  if (!n) return { text: 'Nothing is overdue. Every EMI due before today has been paid.', links: links(user, 'calendar'), followUps: ['Due this week', "Today's collection"] };
  const list = oldest.map((e) => `• ${e.loan.customer?.name ?? '—'} (${e.loan.loanNo}), due ${e.dueDate.toISOString().slice(0, 10)}`).join('\n');
  return {
    text: `**${plural(n, 'EMI')}** ${n === 1 ? 'is' : 'are'} past due. The oldest:\n${list}`,
    stats: [{ label: 'EMIs overdue', value: String(n), tone: 'red' }, { label: 'Left to collect', value: inr(leftOf(agg)), tone: 'red' }],
    links: links(user, 'outstanding', 'collect'),
    followUps: ['Due this week', 'Portfolio at risk'],
  };
}

async function dueSoon(user, s, days) {
  if (!can(user, P.EMI_VIEW)) return noAccess('EMI figures');
  const today = todayIST();
  const until = addDays(today, days - 1);
  const where = { status: { in: OPEN_EMI }, dueDate: { gte: dayStart(today), lte: dayEnd(until) }, loan: { deletedAt: null, status: { in: RUNNING_LOAN }, ...s.loan } };
  const agg = await prisma.eMISchedule.aggregate({ where, _sum: EMI_SUM, _count: { _all: true } });
  const when = days === 1 ? 'today' : `in the next ${days} days`;
  return {
    text: agg._count._all ? `**${plural(agg._count._all, 'EMI')}** fall${agg._count._all === 1 ? 's' : ''} due ${when}.` : `No EMIs fall due ${when}.`,
    stats: [{ label: `Due ${days === 1 ? 'today' : `next ${days} days`}`, value: String(agg._count._all), tone: 'amber' }, { label: 'To collect', value: inr(leftOf(agg)), tone: 'amber' }],
    links: links(user, 'calendar', 'collect'),
    followUps: days === 1 ? ['Due this week', 'Overdue EMIs'] : ['Due today', 'Overdue EMIs'],
  };
}

async function collections(user, s, period) {
  if (!can(user, P.PAYMENT_VIEW) && !can(user, P.REPORT_VIEW)) return noAccess('collection figures');
  const today = todayIST();
  const ranges = {
    today: [today, today, "Today's collection"],
    yesterday: [addDays(today, -1), addDays(today, -1), "Yesterday's collection"],
    week: [addDays(today, -6), today, 'Last 7 days'],
    month: [`${today.slice(0, 7)}-01`, today, 'This month so far'],
  };
  const [from, to, label] = ranges[period];
  const c = await collected(s, from, to);
  return {
    text: c.count ? `**${label}: ${inr(c.amount)}** from ${plural(c.count, 'payment')}.` : `${label}: no payments recorded.`,
    stats: [{ label, value: inr(c.amount), tone: 'green' }, { label: 'Payments', value: String(c.count) }],
    links: links(user, period === 'today' || period === 'yesterday' ? 'cash' : 'transactions', 'transactions').filter((l, i, a) => a.findIndex((x) => x.href === l.href) === i),
    followUps: period === 'today' ? ['Yesterday\'s collection', 'This month\'s collection'] : ["Today's collection", 'Overdue EMIs'],
  };
}

async function loanSummary(user, s) {
  if (!can(user, P.LOAN_VIEW)) return noAccess('loan figures');
  const groups = await prisma.loan.groupBy({ by: ['status'], where: { deletedAt: null, ...s.loan }, _count: { _all: true }, _sum: { amount: true } });
  const by = Object.fromEntries(groups.map((g) => [g.status, { n: g._count._all, amt: num(g._sum.amount) }]));
  const n = (...st) => st.reduce((x, k) => x + (by[k]?.n ?? 0), 0);
  const amt = (...st) => st.reduce((x, k) => x + (by[k]?.amt ?? 0), 0);
  const total = groups.reduce((x, g) => x + g._count._all, 0);
  return {
    text: `**${plural(total, 'loan')}** in ${s.b ? 'your branch' : 'all branches'}.`,
    stats: [
      { label: 'Running', value: String(n(...RUNNING_LOAN)), tone: 'green' },
      { label: 'Running amount', value: inr(amt(...RUNNING_LOAN)) },
      { label: 'Waiting for approval', value: String(n('PENDING_APPROVAL')), tone: 'violet' },
      { label: 'Approved, not paid out', value: String(n('APPROVED', 'DISBURSEMENT_PENDING')), tone: 'sky' },
      { label: 'Closed', value: String(n('COMPLETED', 'CLOSED')) },
      { label: 'Drafts', value: String(n('DRAFT')) },
    ],
    links: links(user, 'loans', 'approvals'),
    followUps: ['Pending approvals', 'Loans this month', 'Overdue EMIs'],
  };
}

async function approvals(user, s) {
  if (!can(user, P.LOAN_VIEW)) return noAccess('loan figures');
  const [pending, toPay] = await Promise.all([
    prisma.loan.aggregate({ where: { deletedAt: null, status: 'PENDING_APPROVAL', ...s.loan }, _count: { _all: true }, _sum: { amount: true } }),
    prisma.loan.aggregate({ where: { deletedAt: null, status: { in: ['APPROVED', 'DISBURSEMENT_PENDING'] }, ...s.loan }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  return {
    text: `**${plural(pending._count._all, 'loan')}** waiting for approval, and **${toPay._count._all}** approved but not paid out yet.`,
    stats: [
      { label: 'Waiting for approval', value: String(pending._count._all), tone: 'violet' },
      { label: 'Amount asked', value: inr(pending._sum.amount) },
      { label: 'To pay out', value: String(toPay._count._all), tone: 'sky' },
      { label: 'Amount to pay out', value: inr(toPay._sum.amount) },
    ],
    links: links(user, 'approvals', 'approved'),
    followUps: ['Loan summary', 'Loans this month'],
  };
}

async function loansThisMonth(user, s) {
  if (!can(user, P.LOAN_VIEW)) return noAccess('loan figures');
  const today = todayIST();
  const from = dayStart(`${today.slice(0, 7)}-01`);
  const [created, paidOut] = await Promise.all([
    prisma.loan.count({ where: { deletedAt: null, createdAt: { gte: from }, ...s.loan } }),
    prisma.loan.aggregate({ where: { deletedAt: null, disbursedAt: { gte: from }, ...s.loan }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  return {
    text: `This month: **${plural(created, 'new loan')}** created and **${paidOut._count._all}** paid out.`,
    stats: [{ label: 'New this month', value: String(created) }, { label: 'Paid out', value: String(paidOut._count._all), tone: 'green' }, { label: 'Amount paid out', value: inr(paidOut._sum.amount), tone: 'green' }],
    links: links(user, 'disbursementReport', 'loans'),
    followUps: ['Loan summary', "This month's collection"],
  };
}

async function findLoan(user, s, loanNo) {
  if (!can(user, P.LOAN_VIEW)) return noAccess('loans');
  const loan = await prisma.loan.findFirst({
    where: { deletedAt: null, loanNo: { equals: loanNo, mode: 'insensitive' }, ...s.loan },
    select: { id: true, loanNo: true, status: true, amount: true, tenure: true, interestRate: true, customer: { select: { id: true, name: true } } },
  });
  if (!loan) return { text: `I couldn't find **${loanNo}**${s.b ? ' in your branch' : ''}. Check the number, like LOAN-0012.`, links: links(user, 'loans') };
  const today = todayIST();
  const due = await prisma.eMISchedule.aggregate({ where: { loanId: loan.id, status: { in: OPEN_EMI }, dueDate: { lt: dayStart(today) } }, _sum: EMI_SUM, _count: { _all: true } });
  const next = await prisma.eMISchedule.findFirst({ where: { loanId: loan.id, status: { in: OPEN_EMI }, dueDate: { gte: dayStart(today) } }, orderBy: { dueDate: 'asc' }, select: { dueDate: true, amount: true } });
  return {
    text: `**${loan.loanNo}** for **${loan.customer?.name ?? '—'}**: ${inr(loan.amount)} over ${loan.tenure} instalments at ${loan.interestRate}% a year. Status: **${loan.status.replace(/_/g, ' ').toLowerCase()}**.`,
    stats: [
      { label: 'Overdue EMIs', value: String(due._count._all), tone: due._count._all ? 'red' : undefined },
      { label: 'Overdue amount', value: inr(leftOf(due)), tone: due._count._all ? 'red' : undefined },
      ...(next ? [{ label: `Next due ${next.dueDate.toISOString().slice(0, 10)}`, value: inr(next.amount) }] : []),
    ],
    links: [
      ...(loan.customer && can(user, P.CUSTOMER_VIEW) ? [{ label: 'Customer details', href: `/customers/${loan.customer.id}/details` }] : []),
      ...links(user, 'collect'),
    ],
  };
}

async function findCustomer(user, s, q) {
  if (!can(user, P.CUSTOMER_VIEW)) return noAccess('customers');
  const digits = q.replace(/\D/g, '');
  const where = digits.length >= 10
    ? { phone: { endsWith: digits.slice(-10) } }
    : { OR: [{ name: { contains: q, mode: 'insensitive' } }, { appNo: { equals: q, mode: 'insensitive' } }] };
  const rows = await prisma.customer.findMany({ where: { deletedAt: null, ...s.customer, ...where }, take: 5, orderBy: { name: 'asc' }, select: { id: true, name: true, appNo: true, phone: true } });
  if (!rows.length) return { text: `No customer matches **${q}**${s.b ? ' in your branch' : ''}.`, links: links(user, 'customers', 'addCustomer') };
  return {
    text: rows.length === 1 ? `Found **${rows[0].name}** (${rows[0].appNo}, phone ${maskPhone(rows[0].phone)}).` : `Found ${rows.length} customers${rows.length === 5 ? ' (showing the first 5)' : ''}:\n${rows.map((c) => `• ${c.name} (${c.appNo}, ${maskPhone(c.phone)})`).join('\n')}`,
    links: rows.map((c) => ({ label: `Open ${c.name}`, href: `/customers/${c.id}/details` })),
  };
}

async function people(user, s, what) {
  if (what === 'customers') {
    if (!can(user, P.CUSTOMER_VIEW)) return noAccess('customers');
    const [total, active] = await Promise.all([
      prisma.customer.count({ where: { deletedAt: null, ...s.customer } }),
      prisma.customer.count({ where: { deletedAt: null, isActive: true, ...s.customer } }),
    ]);
    return { text: `**${plural(total, 'customer')}** registered${s.b ? ' in your branch' : ''}.`, stats: [{ label: 'Customers', value: String(total) }, { label: 'Active', value: String(active), tone: 'green' }], links: links(user, 'customers', 'addCustomer'), followUps: ['Find customer …'] };
  }
  if (!can(user, P.EMPLOYEE_VIEW)) return noAccess('employee details');
  const total = await prisma.user.count({ where: { isActive: true, deletedAt: null, ...s.customer } });
  return { text: `**${plural(total, 'active employee')}**${s.b ? ' in your branch' : ''}.`, stats: [{ label: 'Active employees', value: String(total) }], links: links(user, 'employees', 'addEmployee') };
}

async function branches(user) {
  if (!can(user, P.BRANCH_VIEW)) return noAccess('branch details');
  const rows = await prisma.branch.findMany({ where: { isActive: true }, select: { name: true, code: true }, orderBy: { name: 'asc' } });
  return { text: `**${plural(rows.length, 'active branch')}**${rows.length ? `:\n${rows.map((b) => `• ${b.name} (${b.code})`).join('\n')}` : '.'}`, links: links(user, 'branches') };
}

async function snapshot(user, s) {
  const lines = [];
  const stats = [];
  const today = todayIST();
  if (can(user, P.EMI_VIEW)) {
    const agg = await prisma.eMISchedule.aggregate({ where: overdueWhere(s, today), _count: { _all: true } });
    stats.push({ label: 'EMIs overdue', value: String(agg._count._all), tone: agg._count._all ? 'red' : 'green' });
  }
  if (can(user, P.LOAN_VIEW)) stats.push({ label: 'Waiting for approval', value: String(await prisma.loan.count({ where: { deletedAt: null, status: 'PENDING_APPROVAL', ...s.loan } })), tone: 'violet' });
  if (can(user, P.PAYMENT_VIEW) || can(user, P.REPORT_VIEW)) stats.push({ label: "Today's collection", value: inr((await collected(s, today, today)).amount), tone: 'green' });
  lines.push(`Hello${user.name ? `, ${user.name.split(' ')[0]}` : ''}! Here's ${s.b ? 'your branch' : 'the business'} right now.`);
  return { text: lines.join('\n'), stats, followUps: SUGGESTIONS };
}

// Where-is-it questions, matched on whole words
const HOW_TO = [
  [['add loan', 'new loan', 'create loan', 'apply loan'], 'addLoan', 'Start a new loan from **Loans → Add Loan**.'],
  [['add customer', 'new customer', 'create customer', 'register customer'], 'addCustomer', 'Register a customer from **Customers → Add Customer**. It covers KYC, bank details, a nominee and two guarantors.'],
  [['add employee', 'new employee', 'create employee'], 'addEmployee', 'Add staff from **Employees → Add Employee**.'],
  [['collect', 'collect emi', 'receive payment', 'take payment'], 'collect', 'Take an EMI payment from **EMI → EMI Collection**.'],
  [['emi calendar', 'calendar', 'schedule'], 'calendar', 'See what falls due each day in **EMI → EMI Calendar**.'],
  [['calculator', 'calculate emi', 'emi calculator'], 'calculator', 'Work out an EMI in **Tools → EMI Calculator**.'],
  [['civil score', 'cibil', 'credit score'], 'civil', 'Check a credit score in **Tools → Civil Score**.'],
  [['portfolio at risk', 'par'], 'par', 'Loans by days past due are in **Reports → Portfolio at Risk**.'],
  [['income', 'interest earned', 'profit'], 'income', 'Interest and fees earned are in **Reports → Income Report**.'],
  [['cash reconciliation', 'cash in hand', 'handover'], 'cash', 'Cash and digital to hand over for a day are in **Reports → Cash Reconciliation**.'],
  [['report', 'reports'], 'transactions', 'Reports: Transaction History, Cash Reconciliation, Outstanding Dues, Portfolio at Risk, Income and Disbursements, all in the **Reports** menu.'],
  [['password', 'two step', '2fa', 'profile', 'settings', 'notification'], 'settings', 'Your profile, password, two-step verification and email alerts are in **Settings**.'],
  [['ticket', 'support', 'complaint', 'bug'], 'help', 'Raise a ticket or read the FAQ in **Help & Support**.'],
];

export const SUGGESTIONS = ['Overdue EMIs', 'Due today', "Today's collection", 'Pending approvals', 'Loan summary', 'Find customer …'];

/** Pick an answer for one message. Exported for tests. */
export async function answer(user, raw) {
  const t = raw.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  const s = scopeFor(user);

  const loanNo = /\bloan-?\s?(\d{1,8})\b/i.exec(raw);
  if (loanNo) return findLoan(user, s, `LOAN-${loanNo[1].padStart(4, '0')}`);
  const phone = /(?:\+?91[\s-]?)?([6-9]\d{9})\b/.exec(raw.replace(/[\s-]/g, ''));
  if (phone) return findCustomer(user, s, phone[1]);
  const find = /^(?:find|search)\s+(?:customer\s+|for\s+)?(.{2,60})$/i.exec(raw.trim()) || /^customer\s+(.{2,60})$/i.exec(raw.trim());
  const who = find?.[1].replace(/[…]/g, '').trim();
  if (who && who.length >= 2 && !/^(count|list|stats?|summary)$/i.test(who)) return findCustomer(user, s, who);

  if (has(t, 'hi', 'hello', 'hey', 'namaste', 'good morning', 'good afternoon', 'good evening')) return snapshot(user, s);
  if (has(t, 'help', 'what can you do')) {
    return { text: 'Ask me about:\n• **EMIs**: overdue, due today, due this week\n• **Collections**: today, yesterday, this week, this month\n• **Loans**: summary, pending approvals, loans this month, or a loan number like LOAN-0012\n• **Customers**: "find customer Ravi" or a 10-digit mobile number\n• **Where is…**: add loan, collect EMI, reports, settings', followUps: SUGGESTIONS };
  }

  if (has(t, 'overdue', 'late', 'missed', 'outstanding', 'defaulter', 'defaulters')) return overdue(user, s);
  if (has(t, 'due', 'upcoming') || (has(t, 'pending') && has(t, 'emi', 'emis'))) {
    return has(t, 'today') && !has(t, 'week') ? dueSoon(user, s, 1) : has(t, 'week', '7 days', 'upcoming', 'pending') ? dueSoon(user, s, 7) : dueSoon(user, s, 1);
  }
  if (has(t, 'collection', 'collections', 'collected', 'received', 'payments')) {
    if (has(t, 'yesterday')) return collections(user, s, 'yesterday');
    if (has(t, 'week', '7 days')) return collections(user, s, 'week');
    if (has(t, 'month', 'monthly')) return collections(user, s, 'month');
    return collections(user, s, 'today');
  }
  // "Add loan", "where is the calculator"… before the counts, so "new loan" opens the form instead of counting loans
  for (const [phrases, page, text] of HOW_TO) if (has(t, ...phrases)) return { text, links: links(user, page) };

  if (has(t, 'approval', 'approvals', 'approve', 'pending', 'disburse', 'disbursement', 'pay out')) return approvals(user, s);
  if (has(t, 'loan', 'loans') && has(t, 'month', 'monthly')) return loansThisMonth(user, s);
  if (has(t, 'loan summary', 'loans', 'portfolio', 'loan')) return loanSummary(user, s);
  if (has(t, 'customer', 'customers')) return people(user, s, 'customers');
  if (has(t, 'employee', 'employees', 'staff')) return people(user, s, 'employees');
  if (has(t, 'branch', 'branches')) return branches(user);

  if (has(t, 'thanks', 'thank you', 'thank', 'ok', 'okay', 'great', 'got it')) return { text: "You're welcome. Anything else?", followUps: SUGGESTIONS.slice(0, 3) };
  if (has(t, 'bye', 'goodbye')) return { text: 'Goodbye! Open Ask AI any time.' };

  return { text: "I didn't catch that. Try one of these, or type **help** to see everything I can answer.", followUps: SUGGESTIONS };
}

/** A stored message as the client wants it. Bot replies are kept as JSON; older ones are plain text. */
export function toClient(m) {
  if (m.role !== 'bot' || !m.content.startsWith('{')) return { ...m, reply: m.role === 'bot' ? { text: m.content } : undefined };
  try {
    const reply = JSON.parse(m.content);
    return { ...m, content: reply.text, reply };
  } catch { return { ...m, reply: { text: m.content } }; }
}

class ChatService {
  async getHistory(userId) {
    // The newest messages, shown oldest first
    const rows = await prisma.chatMessage.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: HISTORY_LIMIT });
    return rows.reverse().map(toClient);
  }

  async sendMessage(user, content) {
    const reply = await answer(user, content);
    const [userMsg, botMsg] = await prisma.$transaction([
      prisma.chatMessage.create({ data: { userId: user.id, role: 'user', content } }),
      prisma.chatMessage.create({ data: { userId: user.id, role: 'bot', content: JSON.stringify(reply) } }),
    ]);
    return { userMsg: toClient(userMsg), botMsg: toClient(botMsg) };
  }

  async clearHistory(userId) {
    await prisma.chatMessage.deleteMany({ where: { userId } });
  }
}

export default new ChatService();
