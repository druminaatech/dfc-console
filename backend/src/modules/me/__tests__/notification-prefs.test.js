import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = { userNotificationPrefs: { findUnique: jest.fn(), upsert: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = { id: 'u1' }; next(); },
}));

const { default: routes } = await import('../notification-prefs.routes.js');
const app = express();
app.use(express.json());
app.use('/me', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const prefs = { emailLoanUpdates: false, emailEmiReminders: true, emailCollections: true, emailReports: false };

beforeEach(() => jest.clearAllMocks());

describe('notification preferences', () => {
  it('returns defaults when nothing is saved', async () => {
    prismaMock.userNotificationPrefs.findUnique.mockResolvedValue(null);
    const res = await request(app).get('/me/notification-prefs');
    expect(res.body.data).toEqual({ emailLoanUpdates: true, emailEmiReminders: true, emailCollections: false, emailReports: false });
  });

  it('saves only for the signed-in user', async () => {
    prismaMock.userNotificationPrefs.upsert.mockResolvedValue({ userId: 'u1', updatedAt: new Date(), ...prefs });
    const res = await request(app).put('/me/notification-prefs').send(prefs);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(prefs);
    expect(prismaMock.userNotificationPrefs.upsert.mock.calls[0][0].where).toEqual({ userId: 'u1' });
  });

  it('rejects unknown keys and non-boolean values', async () => {
    expect((await request(app).put('/me/notification-prefs').send({ ...prefs, userId: 'u2' })).status).toBe(400);
    expect((await request(app).put('/me/notification-prefs').send({ ...prefs, emailReports: 'yes' })).status).toBe(400);
    expect(prismaMock.userNotificationPrefs.upsert).not.toHaveBeenCalled();
  });
});
