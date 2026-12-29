import { jest } from '@jest/globals';

const user = { id: 'user-1', email: 'a@b.com', name: 'A', password: 'old-hash', isActive: true, deletedAt: null };

const mockUpdate = jest.fn(async ({ data }) => { user.password = data.password; });
const mockSendReset = jest.fn(async () => {});

jest.unstable_mockModule('../../../config/database.js', () => ({
  default: {
    user: { findUnique: jest.fn(async ({ where }) => (where.email === user.email || where.id === user.id ? user : null)), update: mockUpdate },
    userSession: { updateMany: jest.fn() },
    auditLog: { create: jest.fn(async () => ({})) },
    $transaction: async (ops) => Promise.all(ops),
  },
}));
jest.unstable_mockModule('../../../config/env.js', () => ({
  default: {
    jwt: { accessSecret: 'test-secret-32-chars-minimum-here!!', refreshSecret: 'r' },
    cors: { origins: ['http://localhost:3000'] },
    lockout: { maxAttempts: 5, durationMs: 1 },
  },
}));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  default: {},
  sendPasswordResetEmail: mockSendReset,
  sendPasswordChangedEmail: jest.fn(async () => {}),
  sendNewDeviceEmail: jest.fn(async () => {}),
}));
jest.unstable_mockModule('../../../utils/logger.js', () => ({ logAuthEvent: jest.fn(), logger: { warn: jest.fn(), info: jest.fn() } }));
jest.unstable_mockModule('../session.service.js', () => ({
  createSession: jest.fn(), hashToken: jest.fn(), isNewDevice: jest.fn(), recordLoginEvent: jest.fn(),
  revokeSessions: jest.fn(), SESSION_TTL_MS: 1, tokenMatches: jest.fn(),
}));
jest.unstable_mockModule('../twofa.service.js', () => ({ consumeSecondFactor: jest.fn() }));

const { default: authService } = await import('../auth.service.js');

const issueToken = async () => {
  mockSendReset.mockClear();
  await authService.forgotPassword(user.email, '1.1.1.1');
  return new URL(mockSendReset.mock.calls[0][0].resetLink).searchParams.get('token');
};

test('unknown email sends nothing and does not throw', async () => {
  mockSendReset.mockClear();
  await authService.forgotPassword('nobody@x.com', 'ip');
  expect(mockSendReset).not.toHaveBeenCalled();
});

test('valid token resets password once; reuse fails', async () => {
  const token = await issueToken();
  await authService.resetPassword(token, 'NewPass123', 'ip');
  expect(mockUpdate).toHaveBeenCalled();
  expect(user.password).not.toBe('old-hash');
  await expect(authService.resetPassword(token, 'Another123', 'ip')).rejects.toThrow('Invalid or expired');
});

test('tampered token fails', async () => {
  const token = await issueToken();
  await expect(authService.resetPassword(token.slice(0, -2) + 'xx', 'NewPass123', 'ip')).rejects.toThrow('Invalid or expired');
  await expect(authService.resetPassword('garbage', 'NewPass123', 'ip')).rejects.toThrow('Invalid or expired');
});
