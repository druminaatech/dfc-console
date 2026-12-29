import { Redis } from 'ioredis';
import config from './env.js';
import { logger } from '../utils/logger.js';

const CONNECT_TIMEOUT_MS = 3000;

/**
 * A real Redis connection for a BullMQ queue, or null when Redis is unreachable (callers then send inline).
 * The shared config/redis proxy can't be used: it may be an in-memory stub, and BullMQ then waits forever.
 */
export async function connectQueueRedis(name) {
  const c = new Redis(config.redis.url, {
    password: config.redis.password,
    family: 0, // IPv4 + IPv6: Railway's private network (*.railway.internal) can be IPv6-only
    maxRetriesPerRequest: null, // required by BullMQ workers
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    retryStrategy: (times) => Math.min(times * 1000, 10000), // reconnect after a later Redis restart
  });
  c.on('error', (err) => logger.warn({ err: err.message }, `${name} queue Redis error`));
  try {
    await Promise.race([
      c.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Redis connect timed out')), CONNECT_TIMEOUT_MS)),
    ]);
    return c;
  } catch (err) {
    c.disconnect();
    logger.warn({ err: err.message }, `Redis unavailable — ${name} will be sent inline, not queued`);
    return null;
  }
}
