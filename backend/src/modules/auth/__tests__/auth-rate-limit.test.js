/**
 * Rate limits apply to credential routes only: signed-in calls (profile, refresh, logout) never get 429,
 * and on login only failed attempts count.
 */
import { describe, it, expect, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const ok = (_req, res) => res.json({ ok: true });
jest.unstable_mockModule('../auth.controller.js', () => ({
  default: {
    register: ok, refreshToken: ok, logout: ok, logoutAll: ok, getProfile: ok, changePassword: ok,
    forgotPassword: ok, resetPassword: ok, assignRole: ok,
    login: (req, res) => (req.body.password === 'right' ? res.json({ ok: true }) : res.status(401).json({ message: 'Invalid email or password' })),
  },
}));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = { id: 'u1' }; next(); },
  requireRole: () => (_req, _res, next) => next(),
}));
jest.unstable_mockModule('../../../middlewares/csrf.js', () => ({ requireCsrfToken: (_req, _res, next) => next() }));

const { default: config } = await import('../../../config/env.js');
const { default: routes } = await import('../auth.routes.js');
const app = express();
app.use(express.json());
app.use('/auth', routes);
const max = config.rateLimit.authMax;

const login = (email, password) => request(app).post('/auth/login').set('content-type', 'application/json').send({ email, password });

describe('auth rate limits', () => {
  it('never limits signed-in calls such as profile and refresh', async () => {
    for (let i = 0; i < max * 3; i++) {
      expect((await request(app).get('/auth/profile')).status).toBe(200);
      expect((await request(app).post('/auth/refresh').set('content-type', 'application/json').send({})).status).toBe(200);
    }
  });

  it('does not count successful sign-ins', async () => {
    for (let i = 0; i < max * 2; i++) expect((await login('ok@test.com', 'right')).status).toBe(200);
  });

  it('blocks an email after too many failed sign-ins', async () => {
    for (let i = 0; i < max; i++) expect((await login('bad@test.com', 'wrong')).status).toBe(401);
    expect((await login('bad@test.com', 'wrong')).status).toBe(429);
  });
});
