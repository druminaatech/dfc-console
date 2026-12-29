import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const SECRET = 'test-secret-32-chars-minimum-here!!';
const warn = jest.fn();

jest.unstable_mockModule('../../../config/env.js', () => ({ default: { jwt: { accessSecret: SECRET } } }));
jest.unstable_mockModule('../../../utils/logger.js', () => ({ logger: { warn } }));

const { default: router } = await import('../client-error.routes.js');
const app = express().use(express.json()).use('/client-errors', router);
const post = (body, token) => {
  const r = request(app).post('/client-errors/broken-link').send(body);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

beforeEach(() => warn.mockClear());

test('logged-out report is accepted and logged without a user', async () => {
  const res = await post({ path: '/loans/old-link?x=1' });
  expect(res.status).toBe(201);
  expect(warn.mock.calls[0][0]).toMatchObject({ event: 'BROKEN_LINK', path: '/loans/old-link?x=1', user: null });
});

test('signed-in report records the account; a bad token is anonymous, never 401', async () => {
  await post({ path: '/x' }, jwt.sign({ userId: 'u-1', role: 'ADMIN' }, SECRET));
  expect(warn.mock.calls[0][0].user).toEqual({ userId: 'u-1', role: 'ADMIN' });

  const res = await post({ path: '/x' }, 'not-a-token');
  expect(res.status).toBe(201);
  expect(warn.mock.calls[1][0].user).toBeNull();
});

test('rejects a path that is not a site path', async () => {
  expect((await post({ path: 'https://evil.example' })).status).toBe(400);
  expect((await post({ path: '/' + 'a'.repeat(600) })).status).toBe(400);
  expect(warn).not.toHaveBeenCalled();
});
