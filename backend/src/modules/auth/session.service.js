import { createHash, timingSafeEqual } from 'crypto';
import prisma from '../../config/database.js';
import redis from '../../config/redis.js';
import { logger } from '../../utils/logger.js';
import { describeDevice, ipPrefix, normalizeIp } from './device.js';

const CACHE_SECONDS = 30; // a revoked session is rejected everywhere within this time
const TOUCH_MS = 60_000; // lastSeenAt is written at most once a minute
const DAY = 86_400_000;
export const SESSION_TTL_MS = 7 * DAY;

const cacheKey = (sid) => `auth:sess:${sid}`;
const rGet = async (k) => { try { return await redis.get(k); } catch { return null; } };
const rSetex = async (k, s, v) => { try { await redis.setex(k, s, v); } catch { /* cache is optional */ } };
const rDel = async (k) => { try { await redis.del(k); } catch { /* cache is optional */ } };

// Refresh tokens are long random JWTs, so a fast hash is enough; lookup is by session id.
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const tokenMatches = (token, hash) => {
  const a = Buffer.from(hashToken(token));
  const b = Buffer.from(String(hash ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};

export const sha256Email = (email) => createHash('sha256').update(String(email ?? '').trim().toLowerCase()).digest('hex');

export const createSession = ({ id, userId, refreshToken, ip, userAgent, authMethod, isNewDevice }) =>
  prisma.userSession.create({
    data: {
      id,
      userId,
      refreshToken: hashToken(refreshToken),
      ipAddress: normalizeIp(ip),
      userAgent: userAgent?.slice(0, 512) || null,
      deviceLabel: describeDevice(userAgent).label,
      authMethod,
      isNewDevice,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });

/** True when the session exists, belongs to the user, and is neither revoked nor expired. */
export const isSessionActive = async (sid, userId, now = new Date()) => {
  if (!sid) return false;
  if ((await rGet(cacheKey(sid))) === userId) return true;

  const s = await prisma.userSession.findUnique({
    where: { id: sid },
    select: { userId: true, isRevoked: true, expiresAt: true, lastSeenAt: true },
  });
  if (!s || s.userId !== userId || s.isRevoked || s.expiresAt <= now) return false;

  if (!s.lastSeenAt || now - s.lastSeenAt > TOUCH_MS) {
    prisma.userSession.update({ where: { id: sid }, data: { lastSeenAt: now } })
      .catch((err) => logger.warn({ err: err.message }, 'Session last-seen update failed'));
  }
  await rSetex(cacheKey(sid), CACHE_SECONDS, userId);
  return true;
};

/** Revokes matching active sessions and drops them from the cache. Returns how many were revoked. */
export const revokeSessions = async (where, { by = null, reason }) => {
  const rows = await prisma.userSession.findMany({ where: { ...where, isRevoked: false }, select: { id: true } });
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.id);
  await prisma.userSession.updateMany({
    where: { id: { in: ids }, isRevoked: false },
    data: { isRevoked: true, revokedAt: new Date(), revokedBy: by, revokeReason: reason },
  });
  await Promise.all(ids.map((id) => rDel(cacheKey(id))));
  return ids.length;
};

/**
 * New device = this user agent + IP /24 not seen in a successful sign-in in the last 90 days.
 * A user with no successful sign-in on record yet has no baseline, so nothing is flagged.
 */
export const isNewDevice = async (userId, userAgent, ip, now = new Date()) => {
  const seen = await prisma.loginEvent.findMany({
    where: { userId, success: true, createdAt: { gte: new Date(now - 90 * DAY) } },
    select: { ip: true, userAgent: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  if (!seen.length && !(await prisma.loginEvent.count({ where: { userId, success: true } }))) return false;
  const prefix = ipPrefix(ip);
  return !seen.some((e) => e.userAgent === (userAgent?.slice(0, 512) || null) && ipPrefix(e.ip) === prefix);
};

/** Never throws: a logging failure must not block sign-in. Failures store only a hash of the email. */
export const recordLoginEvent = ({ userId = null, email, success, failureReason = null, ip, userAgent, isNewDevice: newDevice = false }) =>
  prisma.loginEvent.create({
    data: {
      userId,
      emailHash: success ? null : sha256Email(email),
      success,
      failureReason,
      ip: normalizeIp(ip),
      userAgent: userAgent?.slice(0, 512) || null,
      isNewDevice: newDevice,
    },
  }).catch((err) => logger.warn({ err: err.message }, 'Login event not recorded'));
