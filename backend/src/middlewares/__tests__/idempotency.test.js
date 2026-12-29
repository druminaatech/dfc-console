import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const redisMock = { get: jest.fn(), setex: jest.fn(), set: jest.fn(), del: jest.fn() };
jest.unstable_mockModule('../../config/redis.js', () => ({ default: redisMock }));
const { idempotency } = await import('../idempotency.js');

const makeRes = (statusCode = 200) => ({ statusCode, status: jest.fn(), json: jest.fn(), on: jest.fn() });
const run = async (res) => {
  const next = jest.fn();
  await idempotency('t')({ headers: { 'x-idempotency-key': 'k' }, user: { id: 'u' } }, res, next);
  return next;
};
const respond = async (statusCode) => {
  const res = makeRes(statusCode);
  await run(res);
  res.json({ ok: true });
  await new Promise((r) => setTimeout(r, 0)); // let setex().finally() run
};

describe('idempotency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    redisMock.get.mockResolvedValue(null);
    redisMock.set.mockResolvedValue('OK');
    redisMock.setex.mockResolvedValue('OK');
    redisMock.del.mockResolvedValue(1);
  });

  it('remembers a success, so a retry cannot save the same thing twice', async () => {
    await respond(201);
    expect(redisMock.setex).toHaveBeenCalledTimes(1);
    expect(redisMock.del).toHaveBeenCalledWith('t:u:k:lock');
  });

  it.each([400, 409])('forgets a %i, so the person can fix the form and try again', async (status) => {
    await respond(status);
    expect(redisMock.setex).not.toHaveBeenCalled();
    expect(redisMock.del).toHaveBeenCalledWith('t:u:k:lock');
  });

  it('claims the key before the handler runs', async () => {
    await run(makeRes());
    expect(redisMock.set).toHaveBeenCalledWith('t:u:k:lock', '1', 'EX', 120, 'NX');
  });

  it('refuses a duplicate while the first is still running', async () => {
    redisMock.set.mockResolvedValue(null);
    const next = await run(makeRes());
    expect(next.mock.calls[0][0].statusCode).toBe(409);
  });

  it('replays a saved success without running again', async () => {
    redisMock.get.mockResolvedValue(JSON.stringify({ status: 201, body: { ok: 1 } }));
    const res = makeRes();
    res.status.mockReturnValue(res);
    const next = await run(res);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ ok: 1 });
    expect(redisMock.set).not.toHaveBeenCalled();
  });
});
