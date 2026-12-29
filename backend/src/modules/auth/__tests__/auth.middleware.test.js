/**
 * Auth middleware tests — 401, 403, branch isolation, privilege escalation
 * ESM-compatible: uses manual mocks via module factory pattern
 */
import { jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const SECRET = 'test-secret-32-chars-minimum-here!!';

// ── Manual mock for prisma ────────────────────────────────────────────────────
const mockFindUnique = jest.fn();

jest.unstable_mockModule('../../../config/database.js', () => ({
  default: { user: { findUnique: mockFindUnique } },
}));

jest.unstable_mockModule('../../../config/env.js', () => ({
  default: {
    jwt: { accessSecret: SECRET, refreshSecret: 'refresh-secret-32-chars-minimum!!', accessExpiry: '15m', refreshExpiry: '7d' },
    isProduction: false,
    lockout: { maxAttempts: 5, durationMs: 900000 },
    rateLimit: { windowMs: 900000, max: 1000, authMax: 20 },
    cors: { origins: ['http://localhost:3000'] },
  },
}));

const mockSessionActive = jest.fn();
jest.unstable_mockModule('../session.service.js', () => ({ isSessionActive: mockSessionActive }));

// Import AFTER mocks are registered
const { authenticateUser, requireRole, requirePermission, requireBranchAccess } =
  await import('../../../middlewares/auth.js');

// ── Fixtures ──────────────────────────────────────────────────────────────────

const baseUser = {
  id: 'user-1',
  email: 'test@dadafinance.com',
  name: 'Test User',
  role: 'LOAN_OFFICER',
  branchId: 'branch-1',
  isActive: true,
  deletedAt: null,
  userPermissions: [
    { permission: { name: 'loan.view' } },
    { permission: { name: 'loan.create' } },
    { permission: { name: 'customer.view' } },
    { permission: { name: 'customer.create' } },
    { permission: { name: 'dashboard.view' } },
  ],
};

const makeToken = (payload, secret = SECRET, opts = {}) =>
  jwt.sign(payload, secret, { expiresIn: '15m', algorithm: 'HS256', ...opts });

const makeReq = (overrides = {}) => ({
  headers: {}, body: {}, params: {}, query: {}, user: null, branchFilter: undefined,
  ...overrides,
});

const runMiddleware = (mw, req) =>
  new Promise((resolve) => mw(req, {}, (err) => resolve(err)));

// ── authenticateUser ──────────────────────────────────────────────────────────

describe('authenticateUser', () => {
  beforeEach(() => {
    mockFindUnique.mockResolvedValue(baseUser);
    mockSessionActive.mockResolvedValue(true);
  });
  afterEach(() => jest.clearAllMocks());

  const bearer = (payload) => makeReq({ headers: { authorization: `Bearer ${makeToken(payload)}` }, originalUrl: '/api/v1/loans' });

  test('401 — session revoked or missing', async () => {
    mockSessionActive.mockResolvedValue(false);
    const err = await runMiddleware(authenticateUser, bearer({ userId: 'user-1', sid: 's-1' }));
    expect(err?.statusCode).toBe(401);
    expect(mockSessionActive).toHaveBeenCalledWith('s-1', 'user-1');
  });

  test('403 — admin without 2FA is blocked outside the setup endpoints', async () => {
    mockFindUnique.mockResolvedValue({ ...baseUser, role: 'ADMIN', totp: null });
    const err = await runMiddleware(authenticateUser, bearer({ userId: 'user-1', sid: 's-1' }));
    expect(err?.statusCode).toBe(403);
    expect(err?.errors).toEqual({ code: 'TWO_FACTOR_SETUP_REQUIRED' });
  });

  test('passes — admin without 2FA can reach the 2FA setup endpoint', async () => {
    mockFindUnique.mockResolvedValue({ ...baseUser, role: 'ADMIN', totp: null });
    const req = { ...bearer({ userId: 'user-1', sid: 's-1' }), originalUrl: '/api/v1/auth/2fa/setup' };
    const err = await runMiddleware(authenticateUser, req);
    expect(err).toBeUndefined();
    expect(req.user.twoFactorSetupRequired).toBe(true);
  });

  test('passes — admin with 2FA on', async () => {
    mockFindUnique.mockResolvedValue({ ...baseUser, role: 'ADMIN', totp: { enabledAt: new Date() } });
    const err = await runMiddleware(authenticateUser, bearer({ userId: 'user-1', sid: 's-1' }));
    expect(err).toBeUndefined();
  });

  test('401 — no Authorization header', async () => {
    const err = await runMiddleware(authenticateUser, makeReq());
    expect(err?.statusCode).toBe(401);
  });

  test('401 — missing Bearer prefix', async () => {
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: 'Basic abc' } }));
    expect(err?.statusCode).toBe(401);
  });

  test('401 — expired token', async () => {
    const token = makeToken({ userId: 'user-1' }, SECRET, { expiresIn: '-1s' });
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: `Bearer ${token}` } }));
    expect(err?.statusCode).toBe(401);
    expect(err?.message).toMatch(/expired/i);
  });

  test('401 — wrong signature', async () => {
    const token = makeToken({ userId: 'user-1' }, 'completely-wrong-secret-32-chars!!');
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: `Bearer ${token}` } }));
    expect(err?.statusCode).toBe(401);
  });

  test('401 — user not found in DB', async () => {
    mockFindUnique.mockResolvedValue(null);
    const token = makeToken({ userId: 'ghost' });
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: `Bearer ${token}` } }));
    expect(err?.statusCode).toBe(401);
  });

  test('401 — user deactivated', async () => {
    mockFindUnique.mockResolvedValue({ ...baseUser, isActive: false });
    const token = makeToken({ userId: 'user-1' });
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: `Bearer ${token}` } }));
    expect(err?.statusCode).toBe(401);
  });

  test('401 — user soft-deleted', async () => {
    mockFindUnique.mockResolvedValue({ ...baseUser, deletedAt: new Date() });
    const token = makeToken({ userId: 'user-1' });
    const err = await runMiddleware(authenticateUser, makeReq({ headers: { authorization: `Bearer ${token}` } }));
    expect(err?.statusCode).toBe(401);
  });

  test('passes — valid token attaches user + permissions', async () => {
    const token = makeToken({ userId: 'user-1' });
    const req = makeReq({ headers: { authorization: `Bearer ${token}` } });
    const err = await runMiddleware(authenticateUser, req);
    expect(err).toBeUndefined();
    expect(req.user.id).toBe('user-1');
    expect(req.user.role).toBe('LOAN_OFFICER');
    expect(req.user.permissions).toContain('loan.view');
  });
});

// ── requireRole ───────────────────────────────────────────────────────────────

describe('requireRole', () => {
  test('401 — no user', async () => {
    const err = await runMiddleware(requireRole('ADMIN'), makeReq({ user: null }));
    expect(err?.statusCode).toBe(401);
  });

  test('403 — wrong role', async () => {
    const err = await runMiddleware(requireRole('ADMIN', 'SUPER_ADMIN'), makeReq({ user: { ...baseUser, role: 'VIEWER' } }));
    expect(err?.statusCode).toBe(403);
  });

  test('passes — matching role', async () => {
    const err = await runMiddleware(requireRole('ADMIN', 'LOAN_OFFICER'), makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER' } }));
    expect(err).toBeUndefined();
  });
});

// ── requirePermission ─────────────────────────────────────────────────────────

describe('requirePermission', () => {
  test('403 — missing permission', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'VIEWER', permissions: ['dashboard.view'] } });
    const err = await runMiddleware(requirePermission('loan.approve'), req);
    expect(err?.statusCode).toBe(403);
  });

  test('passes — has permission', async () => {
    const req = makeReq({ user: { ...baseUser, permissions: ['loan.view', 'loan.create'] } });
    const err = await runMiddleware(requirePermission('loan.view'), req);
    expect(err).toBeUndefined();
  });

  test('SUPER_ADMIN bypasses all permission checks', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'SUPER_ADMIN', permissions: [] } });
    const err = await runMiddleware(requirePermission('loan.approve'), req);
    expect(err).toBeUndefined();
  });
});

// ── requireBranchAccess ───────────────────────────────────────────────────────

describe('requireBranchAccess', () => {
  test('403 — cross-branch access via query', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER', branchId: 'branch-1' }, query: { branchId: 'branch-2' } });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err?.statusCode).toBe(403);
  });

  test('403 — cross-branch access via params', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER', branchId: 'branch-1' }, params: { branchId: 'branch-99' } });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err?.statusCode).toBe(403);
  });

  test('passes — same branch', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER', branchId: 'branch-1' }, query: { branchId: 'branch-1' } });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err).toBeUndefined();
  });

  test('ADMIN bypasses branch restriction', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'ADMIN', branchId: 'branch-1' }, query: { branchId: 'branch-99' } });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err).toBeUndefined();
  });

  test('SUPER_ADMIN bypasses branch restriction', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'SUPER_ADMIN', branchId: null }, query: { branchId: 'branch-99' } });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err).toBeUndefined();
  });

  test('no branchId in request — sets branchFilter from user', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER', branchId: 'branch-1' }, query: {} });
    const err = await runMiddleware(requireBranchAccess, req);
    expect(err).toBeUndefined();
    expect(req.branchFilter).toBe('branch-1');
  });
});

// ── Privilege escalation ──────────────────────────────────────────────────────

describe('Privilege escalation prevention', () => {
  test('LOAN_OFFICER cannot approve loans', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'LOAN_OFFICER', permissions: ['loan.view', 'loan.create'] } });
    const err = await runMiddleware(requirePermission('loan.approve'), req);
    expect(err?.statusCode).toBe(403);
  });

  test('COLLECTION_AGENT cannot create employees', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'COLLECTION_AGENT', permissions: ['emi.collect', 'emi.view'] } });
    const err = await runMiddleware(requirePermission('employee.create'), req);
    expect(err?.statusCode).toBe(403);
  });

  test('VIEWER cannot perform any write action', async () => {
    const viewerPerms = ['dashboard.view', 'customer.view', 'loan.view', 'emi.view', 'payment.view', 'report.view', 'document.view', 'branch.view'];
    const writePerms = ['loan.create', 'loan.approve', 'loan.disburse', 'employee.create', 'settings.update'];
    for (const perm of writePerms) {
      const req = makeReq({ user: { ...baseUser, role: 'VIEWER', permissions: viewerPerms } });
      const err = await runMiddleware(requirePermission(perm), req);
      expect(err?.statusCode).toBe(403);
    }
  });

  test('non-SUPER_ADMIN cannot assign SUPER_ADMIN role via requireRole guard', async () => {
    const req = makeReq({ user: { ...baseUser, role: 'ADMIN' } });
    const err = await runMiddleware(requireRole('SUPER_ADMIN'), req);
    expect(err?.statusCode).toBe(403);
  });
});
