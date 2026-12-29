import prisma from '../../config/database.js';
import { describeDevice, maskIp } from '../auth/device.js';

const DAY = 86_400_000;
export const ONLINE_WINDOW_MS = 5 * 60_000;
const BURST_WINDOW_MS = 10 * 60_000;
const BURST_MIN_FAILURES = 6; // "more than 5 failures in 10 minutes"

/** Admins don't see Super Admins; events with no known user stay visible. */
export const visibleUsersWhere = (actorRole) =>
  actorRole === 'SUPER_ADMIN' ? {} : { OR: [{ userId: null }, { user: { role: { not: 'SUPER_ADMIN' } } }] };

const userSelect = { select: { id: true, name: true, email: true, role: true } };

export const eventView = (e, { fullIp = false } = {}) => ({
  id: String(e.id),
  user: e.user ?? null,
  success: e.success,
  failureReason: e.failureReason,
  deviceLabel: describeDevice(e.userAgent).label,
  ...(fullIp ? { ip: e.ip, userAgent: e.userAgent } : { ip: maskIp(e.ip) }),
  city: e.city,
  isNewDevice: e.isNewDevice,
  createdAt: e.createdAt,
});

const istHour = (d) => Number(new Date(d).toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }));

/**
 * Flags events from the last `days`. Reasons: NEW_DEVICE, FAILURE_BURST (>5 failures from one IP
 * within 10 minutes), NIGHT_SIGN_IN (11 pm to 6 am IST).
 * shortcut: OUTSIDE_INDIA needs an IP-to-country database, which isn't installed; add it with GeoLite2.
 */
export const findSuspicious = async (actorRole, { days = 7, now = new Date(), limit = 200 } = {}) => {
  // Newest 5000, so a busy week drops the oldest events, never today's; then oldest-first for the burst scan
  const events = (await prisma.loginEvent.findMany({
    where: { createdAt: { gte: new Date(now - days * DAY) }, ...visibleUsersWhere(actorRole) },
    orderBy: { createdAt: 'desc' },
    take: 5000,
    include: { user: userSelect },
  })).reverse();

  const burstIds = new Set();
  const failuresByIp = new Map();
  for (const e of events) {
    if (e.success || !e.ip) continue;
    if (!failuresByIp.has(e.ip)) failuresByIp.set(e.ip, []);
    failuresByIp.get(e.ip).push(e);
  }
  for (const list of failuresByIp.values()) {
    let start = 0;
    for (let end = 0; end < list.length; end++) {
      while (list[end].createdAt - list[start].createdAt > BURST_WINDOW_MS) start++;
      if (end - start + 1 >= BURST_MIN_FAILURES) for (let i = start; i <= end; i++) burstIds.add(list[i].id);
    }
  }

  const flagged = [];
  for (const e of events) {
    const reasons = [];
    if (e.success && e.isNewDevice) reasons.push('NEW_DEVICE');
    if (burstIds.has(e.id)) reasons.push('FAILURE_BURST');
    const h = istHour(e.createdAt);
    if (e.success && (h >= 23 || h < 6)) reasons.push('NIGHT_SIGN_IN');
    if (reasons.length) flagged.push({ ...eventView(e), reasons });
  }
  return flagged.reverse().slice(0, limit);
};
