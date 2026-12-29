import redis from '../config/redis.js';
import AppError from '../utils/appError.js';

const TTL_SECONDS = 86400; // 24 hours
const LOCK_SECONDS = 120;  // longest a request may hold the key; a crashed request frees it after this

/**
 * Idempotency middleware for payment/collection endpoints.
 * Requires X-Idempotency-Key header.
 * A success is replayed for 24 hours. While the first request runs, a duplicate gets 409.
 */
export const idempotency = (prefix = 'idem') => async (req, res, next) => {
  const key = req.headers['x-idempotency-key'];
  if (!key) return next(new AppError('X-Idempotency-Key header required', 400));

  const redisKey = `${prefix}:${req.user?.id}:${key}`;
  const lockKey = `${redisKey}:lock`;

  try {
    const cached = await redis.get(redisKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      return res.status(parsed.status).json(parsed.body);
    }

    // Claim the key before running, so two identical requests at once cannot both go through
    if ((await redis.set(lockKey, '1', 'EX', LOCK_SECONDS, 'NX')) !== 'OK') {
      return next(new AppError('This request is already being processed. Wait a moment and refresh.', 409));
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      redis.del(lockKey).catch(() => {});
    };
    res.on('close', release);

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      // Successes only: a refused request must be free to try again once the form is fixed
      if (res.statusCode < 300) {
        redis
          .setex(redisKey, TTL_SECONDS, JSON.stringify({ status: res.statusCode, body }))
          .catch(() => {})
          .finally(release); // the saved reply now answers retries, so the lock can go
      } else {
        release();
      }
      return originalJson(body);
    };

    next();
  } catch {
    // Redis failure — allow request through (degrade gracefully)
    next();
  }
};
