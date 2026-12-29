import prisma from '../../config/database.js';
import redis from '../../config/redis.js';
import AppError from '../../utils/appError.js';

const CACHE_KEY = 'system:settings';
// Every write deletes the shared Redis key, so all instances see it at once; the TTL is only a safety net.
const CACHE_TTL = 60;

const rGet = async (key) => { try { return await redis.get(key); } catch { return null; } };
const rSet = async (key, ttl, val) => { try { await redis.setex(key, ttl, val); } catch { /* noop */ } };
const rDel = async (key) => { try { await redis.del(key); } catch { /* noop */ } };

class SettingsService {
  async getAll() {
    const cached = await rGet(CACHE_KEY);
    if (cached) return JSON.parse(cached);
    const settings = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
    const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    await rSet(CACHE_KEY, CACHE_TTL, JSON.stringify(map));
    return map;
  }

  async get(key) {
    const setting = await prisma.systemSetting.findUnique({ where: { key } });
    if (!setting) throw new AppError(`Setting '${key}' not found`, 404);
    return setting;
  }

  /**
   * Writes already-validated changes ([{ key, oldValue, newValue }]) inside the caller's transaction
   * and records one audit entry with every old and new value.
   */
  async applyChanges(tx, changes, { userId, ip, requestId = null }) {
    for (const { key, newValue } of changes) {
      await tx.systemSetting.upsert({
        where: { key },
        update: { value: newValue, updatedBy: userId },
        create: { key, value: newValue, updatedBy: userId },
      });
    }
    await tx.auditLog.create({
      data: {
        userId, action: 'SETTING_UPDATED', entity: 'SystemSetting', entityId: requestId ?? changes.map((c) => c.key).join(','), ipAddress: ip,
        oldValues: Object.fromEntries(changes.map((c) => [c.key, c.oldValue])),
        newValues: Object.fromEntries(changes.map((c) => [c.key, c.newValue])),
      },
    });
  }

  clearCache() {
    return rDel(CACHE_KEY);
  }
}

export default new SettingsService();
