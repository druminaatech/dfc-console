import { Redis } from 'ioredis';
import config from './env.js';

// ── In-memory fallback (dev only) ─────────────────────────────────────────────
// Mimics the Redis commands used by this app so KYC/sessions work without Redis.
function createMemoryStore() {
  const store = new Map(); // key → { value, expiresAt }

  const alive = (k) => {
    const e = store.get(k);
    if (!e) return null;
    if (e.expiresAt && Date.now() > e.expiresAt) { store.delete(k); return null; }
    return e;
  };

  return {
    status: 'memory',
    ping:   () => Promise.resolve('PONG'),
    // shortcut: only trailing-'*' prefix patterns, enough for test cleanup
    keys:   (p)       => Promise.resolve([...store.keys()].filter((k) => alive(k) && k.startsWith(p.replace(/\*$/, '')))),
    get:    (k)       => Promise.resolve(alive(k)?.value ?? null),
    // Supports the `set(k, v, 'EX', s, 'NX')` form idempotency uses
    set:    (k, v, ...opts) => {
      const up = opts.map((o) => String(o).toUpperCase());
      if (up.includes('NX') && alive(k)) return Promise.resolve(null);
      const ex = up.indexOf('EX');
      store.set(k, { value: String(v), expiresAt: ex >= 0 ? Date.now() + Number(opts[ex + 1]) * 1000 : null });
      return Promise.resolve('OK');
    },
    setex:  (k, s, v) => { store.set(k, { value: String(v), expiresAt: Date.now() + s * 1000 }); return Promise.resolve('OK'); },
    del:    (k)       => { const had = store.has(k); store.delete(k); return Promise.resolve(had ? 1 : 0); },
    incr:   (k)       => { const cur = parseInt(alive(k)?.value || '0', 10) + 1; store.set(k, { value: String(cur), expiresAt: alive(k)?.expiresAt ?? null }); return Promise.resolve(cur); },
    expire: (k, s)    => { const e = store.get(k); if (e) { e.expiresAt = Date.now() + s * 1000; } return Promise.resolve(e ? 1 : 0); },
    ttl:    (k)       => { const e = alive(k); if (!e) return Promise.resolve(-2); if (!e.expiresAt) return Promise.resolve(-1); return Promise.resolve(Math.ceil((e.expiresAt - Date.now()) / 1000)); },
  };
}

let redis = createMemoryStore();

// Only attempt connection if a real REDIS_URL is configured or Redis is expected
const redisUrl = config.redis.url || 'redis://localhost:6379';

try {
  const client = new Redis(redisUrl, {
    // Must be passed here: ioredis reads only options.password (setting client.password afterwards did nothing,
    // so production connected without it and every command got NOAUTH)
    password:             config.redis.password,
    family:               0, // IPv4 + IPv6: Railway's private network (*.railway.internal) can be IPv6-only
    lazyConnect:          true,
    maxRetriesPerRequest: 1,
    enableReadyCheck:     false,
    connectTimeout:       3000,
    // Keep retrying: the in-memory stub serves while Redis is away, and 'connect' switches back when it returns.
    // Giving up after 3 tries left a server on the stub for good after a Redis restart.
    retryStrategy:        (times) => Math.min(times * 500, 5000),
  });

  client.on('connect', () => {
    redis = client;
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[Redis] Connected');
    }
  });

  client.on('error', (err) => {
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
      if (redis === client) {
        // Kept serving on purpose: refusing would take the whole app down on every Redis restart.
        // Logged as an error in production so it shows in alerts; /health/ready also answers 503.
        (config.isProduction ? console.error : console.warn)(
          '[Redis] Unavailable — falling back to in-memory store (sessions cache, idempotency and KYC sessions are not kept)');
        redis = createMemoryStore();
      }
    } else {
      console.error('[Redis] Error:', err.message);
    }
  });

  // Attempt initial connection (non-blocking)
  client.connect().then(() => {
    redis = client;
  }).catch(() => {
    // Redis not available — memory store already in place, no crash
  });

} catch {
  console.warn('[Redis] Could not initialise — running without cache/idempotency');
}

// Export a proxy so callers always get the current live/stub instance
export default new Proxy({}, {
  get: (_, prop) => {
    const target = redis;
    const val = target[prop];
    if (typeof val === 'function') return val.bind(target);
    return val;
  },
});
