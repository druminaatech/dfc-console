/**
 * Support forms are checked on the server: required fields, lengths, fixed lists, inline images only.
 * Run: npm test -- --testPathPattern="support-validation"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const svc = { createTicket: jest.fn().mockResolvedValue({ id: 't1' }), updateStatus: jest.fn().mockResolvedValue({ id: 't1' }) };
const sendTechTeamChatEmail = jest.fn();
jest.unstable_mockModule('../support.service.js', () => ({ default: svc }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendTechTeamChatEmail }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = { id: req.headers['x-test-user'] || 'u1', role: 'ADMIN' }; next(); },
  requirePermission: () => (_q, _s, next) => next(),
}));

const { default: routes } = await import('../support.routes.js');
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/s', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message, errors: err.errors }));

const ticket = { name: 'Asha', email: 'asha@example.com', subject: 'Cannot print', message: 'The receipt does not print', priority: 'high', category: 'General' };

beforeEach(() => jest.clearAllMocks());

describe('support ticket', () => {
  it('accepts a normal ticket and stores the priority in capitals', async () => {
    expect((await request(app).post('/s').send(ticket)).status).toBe(201);
    expect(svc.createTicket.mock.calls[0][0]).toMatchObject({ userId: 'u1', priority: 'HIGH' });
  });

  it('refuses missing fields, a bad email, an unknown priority and an oversized message', async () => {
    for (const bad of [{ ...ticket, subject: '' }, { ...ticket, email: 'nope' }, { ...ticket, priority: 'asap' }, { ...ticket, message: 'x'.repeat(5001) }, { ...ticket, userId: 'u2' }]) {
      expect((await request(app).post('/s').send(bad)).status).toBe(400);
    }
    expect(svc.createTicket).not.toHaveBeenCalled();
  });

  it('limits each account to 10 tickets an hour', async () => {
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await request(app).post('/s').set('x-test-user', 'limit-user').send(ticket)).status);
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('only allows known ticket statuses', async () => {
    expect((await request(app).patch('/s/t1/status').send({ status: 'DELETED' })).status).toBe(400);
    expect((await request(app).patch('/s/t1/status').send({ status: 'RESOLVED', resolution: 'Fixed' })).status).toBe(200);
  });
});

describe('tech team message', () => {
  const msg = { name: 'Asha', email: 'asha@example.com', issue: 'Login fails', messages: [{ from: 'user', text: 'hi' }] };

  it('accepts an inline image screenshot', async () => {
    expect((await request(app).post('/s/tech-team').send({ ...msg, screenshot: 'data:image/png;base64,iVBORw0KGgo=' })).status).toBe(200);
  });

  it('refuses a screenshot that is a link or markup, or too large', async () => {
    for (const screenshot of ['https://evil.example/x.png', 'data:image/png;base64,AAA" onerror="x', `data:image/png;base64,${'A'.repeat(2_800_001)}`]) {
      expect((await request(app).post('/s/tech-team').send({ ...msg, screenshot })).status).toBe(400);
    }
    expect(sendTechTeamChatEmail).not.toHaveBeenCalled();
  });
});
