import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { canActOn } from '../../config/permissions.js';
import { dayStart, todayIST } from '../../utils/ist.js';
import { OPEN_EMI, RUNNING_LOAN } from '../loans/loan-settlement.js';
import { assertCurrentPassword } from '../auth/password.js';
import settingsService from './settings.service.js';
import { validateChanges, LOAN_CATEGORIES, hasOwnLateFee } from './settings.schema.js';

const DAY = 86_400_000;
const userSelect = { select: { id: true, name: true, role: true } };

const withPeople = async (rows) => {
  const ids = [...new Set(rows.flatMap((r) => [r.proposedBy, r.reviewedBy]).filter(Boolean))];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, ...userSelect });
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows.map((r) => ({ ...r, proposer: byId.get(r.proposedBy) ?? null, reviewer: byId.get(r.reviewedBy) ?? null }));
};

const loadPending = async (id) => {
  const r = await prisma.settingsChangeRequest.findUnique({ where: { id } });
  if (!r || r.status !== 'PENDING') throw new AppError('Request not found or already decided', 404);
  return r;
};

const audit = (userId, action, id, ip, extra = {}) =>
  prisma.auditLog.create({ data: { userId, action, entity: 'SettingsChangeRequest', entityId: id, ipAddress: ip, ...extra } }).catch(() => {});

/** Moves the request out of PENDING only if it is still pending, so a double click can't decide it twice. */
const decide = async (tx, id, data) => {
  const { count } = await tx.settingsChangeRequest.updateMany({ where: { id, status: 'PENDING' }, data });
  if (count !== 1) throw new AppError('Request not found or already decided', 404);
};

class SettingsChangeService {
  /** One open proposal at a time keeps approvers from approving rules built on stale values. */
  async propose(input, user, ip) {
    const changes = validateChanges(input, await settingsService.getAll());
    if (!changes.length) throw new AppError('Nothing changed', 400);
    if (await prisma.settingsChangeRequest.findFirst({ where: { status: 'PENDING' } })) {
      throw new AppError('Another Loan Rules change is waiting for approval. Approve, reject or cancel it first.', 409);
    }
    const created = await prisma.settingsChangeRequest.create({ data: { changes, proposedBy: user.id } });
    await audit(user.id, 'SETTINGS_CHANGE_PROPOSED', created.id, ip, { newValues: { changes } });
    return (await withPeople([created]))[0];
  }

  async list({ status } = {}) {
    const rows = await prisma.settingsChangeRequest.findMany({
      where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 50,
    });
    return withPeople(rows);
  }

  async approve(id, reviewer, password, ip) {
    const r = await loadPending(id);
    if (r.proposedBy === reviewer.id) throw new AppError('A different administrator must approve your change', 403);
    const proposer = await prisma.user.findUnique({ where: { id: r.proposedBy }, select: { role: true } });
    if (proposer && !canActOn(reviewer.role, proposer.role)) throw new AppError('Request not found or already decided', 404);
    await assertCurrentPassword(reviewer.id, password);

    // Settings may have changed since the proposal; never apply on top of values the proposer didn't see
    const current = await settingsService.getAll();
    if (r.changes.some((c) => (current[c.key] ?? null) !== c.oldValue)) {
      throw new AppError('The settings changed after this was proposed. Reject it and propose again.', 409);
    }
    const changes = validateChanges(r.changes.map((c) => ({ key: c.key, value: c.newValue })), current);

    await prisma.$transaction(async (tx) => {
      await decide(tx, id, { status: 'APPROVED', reviewedBy: reviewer.id, reviewedAt: new Date() });
      await settingsService.applyChanges(tx, changes, { userId: reviewer.id, ip, requestId: id });
    });
    await settingsService.clearCache();
    await audit(reviewer.id, 'SETTINGS_CHANGE_APPROVED', id, ip);
  }

  async reject(id, reviewer, reason, ip) {
    const r = await loadPending(id);
    if (r.proposedBy === reviewer.id) throw new AppError('Cancel your own change instead of rejecting it', 400);
    await decide(prisma, id, { status: 'REJECTED', reviewedBy: reviewer.id, reviewedAt: new Date(), rejectReason: reason || null });
    await audit(reviewer.id, 'SETTINGS_CHANGE_REJECTED', id, ip, { newValues: { reason: reason || null } });
  }

  async cancel(id, user, ip) {
    const r = await loadPending(id);
    if (r.proposedBy !== user.id) throw new AppError('Only the person who proposed it can cancel it', 403);
    await decide(prisma, id, { status: 'CANCELLED', reviewedBy: user.id, reviewedAt: new Date() });
    await audit(user.id, 'SETTINGS_CHANGE_CANCELLED', id, ip);
  }

  /**
   * How many unpaid, not-yet-charged EMIs on running loans would start getting a late fee if
   * fees started from `startDate` instead of the current start date.
   */
  async previewStartDate(startDate, graceDays, now = new Date()) {
    const current = await settingsService.getAll();
    const oldStart = current['lateFee.startDate'] || null;
    const from = dayStart(startDate);
    // Loan types with their own late fee use their own (saved) grace period; the rest use the one being proposed
    const own = LOAN_CATEGORIES.filter((c) => hasOwnLateFee(current, c));
    const groups = [
      { grace: graceDays, loans: own.length ? { loanCategory: { notIn: own } } : {} },
      ...own.map((c) => ({ grace: Number(current[`lateFee.${c}.graceDays`] || 0), loans: { loanCategory: c } })),
    ];
    let affected = 0;
    for (const g of groups) {
      const graceCutoff = new Date(dayStart(todayIST(now)).getTime() - g.grace * DAY);
      const before = oldStart ? new Date(Math.min(dayStart(oldStart).getTime(), graceCutoff.getTime())) : graceCutoff;
      if (from >= before) continue;
      affected += await prisma.eMISchedule.count({
        where: {
          status: { in: OPEN_EMI },
          lateFeeAppliedAt: null,
          dueDate: { gte: from, lt: before },
          loan: { deletedAt: null, status: { in: RUNNING_LOAN }, ...g.loans },
        },
      });
    }
    return { affected, oldStartDate: oldStart, newStartDate: startDate };
  }
}

export default new SettingsChangeService();
