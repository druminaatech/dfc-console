/**
 * Sign-in, lockout, 2FA step, refresh rotation and change password. Database and session store are mocked.
 */
import { describe, it, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';

const REFRESH = 'refresh-secret-32-chars-minimum!!!!';
const prismaMock = {
  user: { findUnique: jest.fn(), update: jest.fn() },
  userSession: { findUnique: jest.fn(), updateMany: jest.fn() },
  userPermission: { findMany: jest.fn().mockResolvedValue([]) },
  auditLog: { create: jest.fn().mockResolvedValue({}) },
  $transaction: jest.fn(async (ops) => Promise.all(ops)),
};
const sessions = {
  createSession: jest.fn(async () => ({})),
  hashToken: jest.fn((t) => `h:${t}`),
  tokenMatches: jest.fn(),
  isNewDevice: jest.fn().mockResolvedValue(false),
  recordLoginEvent: jest.fn(),
  revokeSessions: jest.fn().mockResolvedValue(2),
  SESSION_TTL_MS: 1000,
};
const consumeSecondFactor = jest.fn();
const isPwnedPassword = jest.fn().mockResolvedValue(false);

jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../config/env.js', () => ({
  default: {
    jwt: { accessSecret: 'access-secret-32-chars-minimum!!!!', refreshSecret: REFRESH, accessExpiry: '15m', refreshExpiry: '7d' },
    cors: { origins: ['http://localhost:3000'] },
    lockout: { maxAttempts: 5, durationMs: 15 * 60_000 },
    isProduction: false,
  },
}));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  default: {}, sendPasswordChangedEmail: jest.fn(async () => {}), sendPasswordResetEmail: jest.fn(), sendNewDeviceEmail: jest.fn(async () => {}),
}));
jest.unstable_mockModule('../../../utils/logger.js', () => ({ logAuthEvent: jest.fn(), logger: { warn: jest.fn(), info: jest.fn() } }));
jest.unstable_mockModule('../session.service.js', () => sessions);
jest.unstable_mockModule('../twofa.service.js', () => ({ consumeSecondFactor }));
jest.unstable_mockModule('../hibp.js', () => ({ isPwnedPassword }));

const { default: authService } = await import('../auth.service.js');

const PASSWORD = 'Correct-horse-9';
let hash;
const user = (over = {}) => ({
  id: 'u1', email: 'a@b.com', name: 'A', role: 'LOAN_OFFICER', branchId: null, password: hash,
  isActive: true, deletedAt: null, loginAttempts: 0, lockedUntil: null, totp: null, ...over,
});
const login = (over = {}) => authService.login({ email: 'a@b.com', password: PASSWORD, ip: '10.0.0.1', userAgent: 'UA', ...over });

beforeAll(async () => { hash = await argon2.hash(PASSWORD); });
beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user.update.mockResolvedValue({});
});

describe('login', () => {
  it('uses the same message for an unknown email and a wrong password', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await expect(login()).rejects.toMatchObject({ statusCode: 401, message: 'Invalid email or password' });
    prismaMock.user.findUnique.mockResolvedValue(user());
    await expect(login({ password: 'wrong' })).rejects.toMatchObject({ statusCode: 401, message: 'Invalid email or password' });
  });

  it('logs a failure with only a hash of the email', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await expect(login()).rejects.toThrow();
    expect(sessions.recordLoginEvent).toHaveBeenCalledWith(expect.objectContaining({ success: false, failureReason: 'UNKNOWN_EMAIL', email: 'a@b.com' }));
  });

  it('locks the account for 15 minutes on the 5th failure', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ loginAttempts: 4 }));
    await expect(login({ password: 'wrong' })).rejects.toMatchObject({ statusCode: 401 });
    const { data } = prismaMock.user.update.mock.calls[0][0];
    expect(data.loginAttempts).toBe(0);
    expect(data.lockedUntil.getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
  });

  it('refuses even the right password while locked, without revealing the lock', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ lockedUntil: new Date(Date.now() + 60_000) }));
    await expect(login()).rejects.toMatchObject({ statusCode: 401, message: 'Invalid email or password' });
    expect(sessions.createSession).not.toHaveBeenCalled();
    expect(sessions.recordLoginEvent).toHaveBeenCalledWith(expect.objectContaining({ failureReason: 'LOCKED' }));
  });

  it('asks for a code when 2FA is on, without creating a session', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ totp: { enabledAt: new Date() } }));
    await expect(login()).resolves.toEqual({ twoFactorRequired: true });
    expect(sessions.createSession).not.toHaveBeenCalled();
  });

  it('rejects a wrong 2FA code and counts it as a failed attempt', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ totp: { enabledAt: new Date() } }));
    consumeSecondFactor.mockResolvedValue(false);
    await expect(login({ totpCode: '123456' })).rejects.toMatchObject({ statusCode: 401, message: 'Invalid verification code' });
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { loginAttempts: 1 } }));
  });

  it('puts the session id in both tokens and records password+totp', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ totp: { enabledAt: new Date() } }));
    consumeSecondFactor.mockResolvedValue(true);
    const res = await login({ totpCode: '123456' });
    const { id: sid, authMethod } = sessions.createSession.mock.calls[0][0];
    expect(sid).toEqual(expect.any(String));
    expect(authMethod).toBe('password+totp');
    expect(jwt.decode(res.accessToken).sid).toBe(sid);
    expect(jwt.decode(res.refreshToken).sid).toBe(sid);
  });

  it('flags admins who still need to set up 2FA', async () => {
    prismaMock.user.findUnique.mockResolvedValue(user({ role: 'ADMIN' }));
    expect((await login()).user.twoFactorSetupRequired).toBe(true);
  });
});

describe('refresh', () => {
  const token = (sid = 's1') => jwt.sign({ userId: 'u1', sid, jti: 'j' }, REFRESH, { algorithm: 'HS256' });
  const session = (over = {}) => ({ id: 's1', userId: 'u1', isRevoked: false, expiresAt: new Date(Date.now() + 60_000), refreshToken: 'h', ...over });

  it('rejects a revoked session', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(session({ isRevoked: true }));
    await expect(authService.refreshToken(token(), 'ip')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('treats an old token of a live session as reuse and ends all sessions', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(session());
    sessions.tokenMatches.mockReturnValue(false);
    await expect(authService.refreshToken(token(), 'ip')).rejects.toMatchObject({ statusCode: 401 });
    expect(sessions.revokeSessions).toHaveBeenCalledWith({ userId: 'u1' }, { reason: 'REFRESH_TOKEN_REUSE' });
  });

  it('rotates in place, keeping the session id', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(session());
    prismaMock.user.findUnique.mockResolvedValue(user());
    prismaMock.userSession.updateMany.mockResolvedValue({ count: 1 });
    sessions.tokenMatches.mockReturnValue(true);
    const res = await authService.refreshToken(token(), 'ip');
    expect(jwt.decode(res.accessToken).sid).toBe('s1');
    expect(prismaMock.userSession.updateMany.mock.calls[0][0].where).toMatchObject({ id: 's1', refreshToken: 'h' });
  });
});

describe('changePassword', () => {
  beforeEach(() => prismaMock.user.findUnique.mockResolvedValue(user()));

  it('signs out every other session and keeps the current one', async () => {
    await authService.changePassword('u1', 'current-sid', PASSWORD, 'Brand-new-pass-1', 'ip');
    expect(sessions.revokeSessions).toHaveBeenCalledWith(
      { userId: 'u1', id: { not: 'current-sid' } },
      { by: 'u1', reason: 'PASSWORD_CHANGED' },
    );
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'PASSWORD_CHANGED' }) }));
  });

  it('rejects the same password, a wrong current password and a breached password', async () => {
    await expect(authService.changePassword('u1', 's', PASSWORD, PASSWORD, 'ip')).rejects.toMatchObject({ statusCode: 400 });
    await expect(authService.changePassword('u1', 's', 'nope', 'Brand-new-pass-1', 'ip')).rejects.toMatchObject({ message: 'Current password is incorrect' });
    isPwnedPassword.mockResolvedValueOnce(true);
    await expect(authService.changePassword('u1', 's', PASSWORD, 'password123', 'ip')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});
