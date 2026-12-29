/**
 * Session revocation check (30 s cache), revoking, new-device detection and 2FA code consumption.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const store = new Map();
const redisMock = {
  get: jest.fn(async (k) => store.get(k) ?? null),
  setex: jest.fn(async (k, _s, v) => { store.set(k, v); }),
  del: jest.fn(async (k) => { store.delete(k); }),
};
const prismaMock = {
  userSession: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  loginEvent: { findMany: jest.fn(), count: jest.fn() },
  userTotp: { findUnique: jest.fn(), updateMany: jest.fn() },
  recoveryCode: { updateMany: jest.fn() },
};
jest.unstable_mockModule('../../../config/redis.js', () => ({ default: redisMock }));
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendTwoFactorChangedEmail: jest.fn() }));

const { isSessionActive, revokeSessions, isNewDevice } = await import('../session.service.js');
const { consumeSecondFactor } = await import('../twofa.service.js');
const { base32Encode, codeAt, currentStep, encryptSecret, hashRecoveryCode } = await import('../totp.js');

const live = (over = {}) => ({ userId: 'u1', isRevoked: false, expiresAt: new Date(Date.now() + 60_000), lastSeenAt: new Date(), ...over });

beforeEach(() => { jest.clearAllMocks(); store.clear(); process.env.TOTP_ENC_KEY = 'b'.repeat(64); });

describe('isSessionActive', () => {
  it('rejects a missing sid, a missing row, a revoked or expired session, and another user\'s session', async () => {
    expect(await isSessionActive(undefined, 'u1')).toBe(false);
    prismaMock.userSession.findUnique.mockResolvedValueOnce(null);
    expect(await isSessionActive('s1', 'u1')).toBe(false);
    prismaMock.userSession.findUnique.mockResolvedValueOnce(live({ isRevoked: true }));
    expect(await isSessionActive('s1', 'u1')).toBe(false);
    prismaMock.userSession.findUnique.mockResolvedValueOnce(live({ expiresAt: new Date(Date.now() - 1) }));
    expect(await isSessionActive('s1', 'u1')).toBe(false);
    prismaMock.userSession.findUnique.mockResolvedValueOnce(live({ userId: 'u2' }));
    expect(await isSessionActive('s1', 'u1')).toBe(false);
    expect(redisMock.setex).not.toHaveBeenCalled();
  });

  it('caches a live session for 30 seconds', async () => {
    prismaMock.userSession.findUnique.mockResolvedValue(live());
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    expect(redisMock.setex).toHaveBeenCalledWith('auth:sess:s1', 30, 'u1');
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    expect(prismaMock.userSession.findUnique).toHaveBeenCalledTimes(1);
  });

  it('updates last seen only when it is over a minute old', async () => {
    prismaMock.userSession.findUnique.mockResolvedValueOnce(live({ lastSeenAt: new Date(Date.now() - 10_000) }));
    await isSessionActive('s1', 'u1');
    expect(prismaMock.userSession.update).not.toHaveBeenCalled();
    store.clear();
    prismaMock.userSession.findUnique.mockResolvedValueOnce(live({ lastSeenAt: new Date(Date.now() - 120_000) }));
    await isSessionActive('s1', 'u1');
    expect(prismaMock.userSession.update).toHaveBeenCalledTimes(1);
  });
});

describe('revokeSessions', () => {
  it('revokes, records who and why, and drops the cache so the next request is checked again', async () => {
    store.set('auth:sess:s1', 'u1');
    prismaMock.userSession.findMany.mockResolvedValue([{ id: 's1' }]);
    expect(await revokeSessions({ userId: 'u1' }, { by: 'admin', reason: 'FORCE_LOGOUT' })).toBe(1);
    expect(prismaMock.userSession.updateMany.mock.calls[0][0].data).toMatchObject({ isRevoked: true, revokedBy: 'admin', revokeReason: 'FORCE_LOGOUT' });
    expect(store.has('auth:sess:s1')).toBe(false);
  });
});

describe('isNewDevice', () => {
  it('flags an unseen browser or network, but not the first sign-in ever', async () => {
    prismaMock.loginEvent.findMany.mockResolvedValue([{ userAgent: 'UA', ip: '10.0.0.5' }]);
    expect(await isNewDevice('u1', 'UA', '10.0.0.200')).toBe(false);
    expect(await isNewDevice('u1', 'UA', '10.0.9.1')).toBe(true);
    expect(await isNewDevice('u1', 'Other', '10.0.0.5')).toBe(true);
    prismaMock.loginEvent.findMany.mockResolvedValue([]);
    prismaMock.loginEvent.count.mockResolvedValue(0);
    expect(await isNewDevice('u1', 'UA', '1.2.3.4')).toBe(false);
  });
});

describe('consumeSecondFactor', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('rejects a TOTP code from a time step that was already used', async () => {
    const step = currentStep();
    prismaMock.userTotp.findUnique.mockResolvedValue({ enabledAt: new Date(), secretEncrypted: encryptSecret(secret), lastUsedStep: BigInt(step) });
    expect(await consumeSecondFactor('u1', { totpCode: codeAt(secret, step) })).toBe(false);
    expect(prismaMock.userTotp.updateMany).not.toHaveBeenCalled();
  });

  it('accepts a fresh code and records its step with a guarded write', async () => {
    const step = currentStep();
    prismaMock.userTotp.findUnique.mockResolvedValue({ enabledAt: new Date(), secretEncrypted: encryptSecret(secret), lastUsedStep: BigInt(step - 5) });
    prismaMock.userTotp.updateMany.mockResolvedValue({ count: 1 });
    expect(await consumeSecondFactor('u1', { totpCode: codeAt(secret, step) })).toBe(true);
    expect(prismaMock.userTotp.updateMany.mock.calls[0][0].where.OR[1]).toEqual({ lastUsedStep: { lt: BigInt(step) } });
  });

  it('uses a recovery code only once', async () => {
    prismaMock.recoveryCode.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await consumeSecondFactor('u1', { recoveryCode: 'abcde-fghij' })).toBe(true);
    expect(await consumeSecondFactor('u1', { recoveryCode: 'abcde-fghij' })).toBe(false);
    expect(prismaMock.recoveryCode.updateMany.mock.calls[0][0].where).toEqual({ userId: 'u1', codeHash: hashRecoveryCode('abcde-fghij'), usedAt: null });
  });
});
