/**
 * Phone-change OTP: no SMS to the user's own number, and at most 5 sends per user per day.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = { user: { findUnique: jest.fn() } };
const sendOtp = jest.fn(async () => ({ expiresIn: 120 }));

jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { sendOtp, verifyOtp: jest.fn() } }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ uploadFile: jest.fn(), deleteFile: jest.fn(), getFileBuffer: jest.fn() }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendProfileChangeApprovedEmail: jest.fn() }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = { id: req.get('x-user') || 'u1', role: 'AGENT', permissions: [] }; next(); },
  requireRole: () => (_req, _res, next) => next(),
}));

const { default: routes } = await import('../profile-request.routes.js');
const app = express();
app.use(express.json());
app.use('/profile-requests', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const send = (phone, user = 'u1') => request(app).post('/profile-requests/phone-otp').set('x-user', user).send({ phone });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue({ phone: '9876543210' });
});

describe('POST /profile-requests/phone-otp', () => {
  it('refuses the number the user already has, without sending an SMS', async () => {
    const res = await send('9876543210', 'own');
    expect(res.status).toBe(400);
    expect(sendOtp).not.toHaveBeenCalled();
  });

  it('allows 5 sends per user per day, then 429', async () => {
    for (let i = 0; i < 5; i++) expect((await send(`912345678${i}`, 'daily')).status).toBe(200);
    expect((await send('9123456789', 'daily')).status).toBe(429);
    expect(sendOtp).toHaveBeenCalledTimes(5);
    // Another user is not affected
    expect((await send('9123456789', 'other')).status).toBe(200);
  });
});
