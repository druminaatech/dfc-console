/**
 * /health/ready must not say Redis is fine while the app runs on the in-memory fallback.
 */
import { describe, it, expect, jest } from '@jest/globals';
import request from 'supertest';

const redisMock = { status: 'ready', ping: jest.fn().mockResolvedValue('PONG') };
const prismaMock = { $queryRaw: jest.fn().mockResolvedValue([1]) };
jest.unstable_mockModule('../config/redis.js', () => ({ default: redisMock }));
jest.unstable_mockModule('../config/database.js', () => ({ default: prismaMock }));

const { default: app } = await import('../app.js');

describe('request ID', () => {
  it('keeps a plain ID from the caller', async () => {
    const res = await request(app).get('/health/live').set('X-Request-Id', 'caddy-abc_123');
    expect(res.headers['x-request-id']).toBe('caddy-abc_123');
  });

  it('replaces an ID that is too long or not plain', async () => {
    for (const bad of ['x'.repeat(65), 'evil" injected=1', '../etc']) {
      const res = await request(app).get('/health/live').set('X-Request-Id', bad);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('makes one when none is sent', async () => {
    const res = await request(app).get('/health/live');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('/health/ready', () => {
  it('is ready when the database and real Redis answer', async () => {
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ database: 'ok', redis: 'ok' });
  });

  it('is not ready on the in-memory Redis fallback', async () => {
    redisMock.status = 'memory';
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.checks.redis).toBe('memory fallback');
    redisMock.status = 'ready';
  });

  it('is not ready when the database is down', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce(new Error('down'));
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe('error');
  });
});
