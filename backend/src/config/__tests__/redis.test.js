/**
 * The shared Redis client: it must authenticate, and keep trying to reconnect after Redis restarts.
 * ioredis is mocked. Run: npm test -- --testPathPatterns="config/__tests__/redis"
 */
import { describe, it, expect, jest } from '@jest/globals';

const made = [];
class FakeRedis {
  constructor(url, options) { this.url = url; this.options = options; this.handlers = {}; made.push(this); }
  on(event, fn) { this.handlers[event] = fn; return this; }
  connect() { return new Promise(() => {}); } // never connects: the stub stays in use
}
jest.unstable_mockModule('ioredis', () => ({ Redis: FakeRedis }));
jest.unstable_mockModule('../env.js', () => ({ default: { redis: { url: 'redis://redis:6379', password: 's3cret' } } }));

const { default: redis } = await import('../redis.js');

describe('shared Redis client', () => {
  it('sends the password when connecting (ioredis reads it only from the options)', () => {
    expect(made[0].url).toBe('redis://redis:6379');
    expect(made[0].options.password).toBe('s3cret');
  });

  it('never gives up reconnecting, so a server is not left on the in-memory stub after a Redis restart', () => {
    const retry = made[0].options.retryStrategy;
    expect(retry(3)).toBeGreaterThan(0);
    expect(retry(1000)).toBe(5000);
  });

  it('serves from the in-memory stub until Redis connects, then switches to it', async () => {
    await redis.setex('k', 60, 'v');
    expect(await redis.get('k')).toBe('v');
    made[0].handlers.connect();
    expect(redis.options.password).toBe('s3cret');
  });
});
