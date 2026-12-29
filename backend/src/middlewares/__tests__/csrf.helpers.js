/**
 * Shared harness for CSRF tests.
 * Registers ESM mocks (env, prisma, email) and builds an Express app that mirrors the
 * security-relevant part of src/app.js: CORS → cookies → body parsers → verifyOrigin → routes → errorHandler.
 * The REAL auth routes, auth service, JWT signing, argon2 hashing and refresh rotation are used.
 */
import { jest } from '@jest/globals';
import argon2 from 'argon2';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TRUSTED_ORIGIN = 'http://localhost:3000';
export const EVIL_ORIGIN = 'https://evil.example';
export const ACCESS_SECRET = 'test-access-secret-32-chars-minimum!!';
export const REFRESH_SECRET = 'test-refresh-secret-32-chars-minimum!';
export const PASSWORD = 'Officer@123456!';

export const testUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'officer@test.com',
  name: 'Test Officer',
  role: 'LOAN_OFFICER',
  branchId: null,
  isActive: true,
  deletedAt: null,
  loginAttempts: 0,
  lockedUntil: null,
  userPermissions: [],
  password: null, // set in prepareUser()
};

// In-memory stand-in for the user_sessions table
export const sessions = [];

const findUserMock = jest.fn(async ({ where }) =>
  where.id === testUser.id || where.email === testUser.email ? { ...testUser } : null
);

export const prismaMock = {
  user: {
    findUnique: findUserMock,
    update: jest.fn(async () => ({})),
    count: jest.fn(async () => 1),
  },
  userPermission: { findMany: jest.fn(async () => []) },
  userSession: {
    create: jest.fn(async ({ data }) => {
      const row = { id: `s${sessions.length + 1}`, isRevoked: false, ...data };
      sessions.push(row);
      return row;
    }),
    findMany: jest.fn(async ({ where }) =>
      sessions.filter((s) => s.userId === where.userId && !s.isRevoked)
    ),
    findUnique: jest.fn(async ({ where }) => sessions.find((s) => Object.entries(where).every(([k, v]) => s[k] === v)) ?? null),
    update: jest.fn(async ({ where, data }) => Object.assign(sessions.find((s) => s.id === where.id), data)),
    updateMany: jest.fn(async ({ where, data }) => {
      sessions.filter((s) => s.userId === where.userId).forEach((s) => Object.assign(s, data));
      return { count: sessions.length };
    }),
  },
  auditLog: { create: jest.fn(async () => ({})) },
  // Added with sign-in history and two-factor; the test user has no 2FA set up
  loginEvent: { create: jest.fn(async () => ({})), findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
  userTotp: { findUnique: jest.fn(async () => null) },
  recoveryCode: { count: jest.fn(async () => 0) },
  $transaction: jest.fn(async (ops) => Promise.all(ops)),
};

export const registerMocks = ({ isProduction = false } = {}) => {
  // Sections these tests don't care about (s3, sms, email...) read as empty, so importing the auth routes doesn't crash
  const withEmptySections = (cfg) => new Proxy(cfg, { get: (t, p) => (p in t || typeof p !== 'string' || p === 'then' ? t[p] : {}) });
  jest.unstable_mockModule('../../config/env.js', () => ({
    default: withEmptySections({
      isProduction,
      nodeEnv: isProduction ? 'production' : 'test',
      appUrl: 'http://localhost:5000',
      jwt: { accessSecret: ACCESS_SECRET, refreshSecret: REFRESH_SECRET, accessExpiry: '15m', refreshExpiry: '7d' },
      csrf: { secret: 'test-csrf-secret-must-be-at-least-32-characters' },
      cors: { origins: [TRUSTED_ORIGIN, 'http://localhost:3001'] },
      rateLimit: { windowMs: 900000, max: 10000, authMax: 10000 },
      lockout: { maxAttempts: 5, durationMs: 900000 },
    }),
  }));
  jest.unstable_mockModule('../../config/database.js', () => ({ default: prismaMock }));
  // No internet calls from tests: the breached-password lookup always says "not breached"
  jest.unstable_mockModule('../../modules/auth/hibp.js', () => ({ isPwnedPassword: jest.fn(async () => false) }));
  // In-memory Redis: a few real commands, and any other command answers null
  const store = new Map();
  const redisFake = {
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => { store.set(k, String(v)); return 'OK'; },
    setex: async (k, _ttl, v) => { store.set(k, String(v)); return 'OK'; },
    del: async (...keys) => keys.flat().filter((k) => store.delete(k)).length,
    incr: async (k) => { const n = Number(store.get(k) ?? 0) + 1; store.set(k, String(n)); return n; },
    exists: async (k) => (store.has(k) ? 1 : 0),
  };
  jest.unstable_mockModule('../../config/redis.js', () => ({
    default: new Proxy(redisFake, { get: (t, p) => (p in t ? t[p] : p === 'then' ? undefined : async () => null) }),
  }));
  // Every export of the real email service, as a no-op: the auth routes pull in several, and new ones keep being added
  const source = readFileSync(fileURLToPath(new URL('../../services/email.service.js', import.meta.url)), 'utf8');
  const fakes = Object.fromEntries([...source.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map(([, name]) => [name, jest.fn(async () => {})]));
  jest.unstable_mockModule('../../services/email.service.js', () => ({ ...fakes, default: fakes }));
};

export const prepareUser = async () => {
  testUser.password = await argon2.hash(PASSWORD);
};

/** Import AFTER registerMocks(). */
export const buildApp = async () => {
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const { default: cors } = await import('cors');
  const { corsOptions } = await import('../security.js');
  const { verifyOrigin } = await import('../csrf.js');
  const { default: authRoutes } = await import('../../modules/auth/auth.routes.js');
  const { default: errorHandler } = await import('../errorHandler.js');

  const app = express();
  app.use((_req, res, next) => { res.locals.requestId = 'test'; next(); });
  app.use(cors(corsOptions));
  app.use(cookieParser());
  app.use(express.json({ limit: '10kb' }));
  app.use(express.urlencoded({ extended: true, limit: '10kb' }));
  app.use('/api', verifyOrigin);
  app.use('/api/v1/auth', authRoutes);
  // Stand-in for a server-to-server webhook (no Origin, no cookies, signature-authenticated)
  app.post('/api/v1/webhooks/test', (_req, res) => res.status(200).json({ ok: true }));
  app.use(errorHandler);
  return app;
};

/** Pull the raw refreshToken value out of a Set-Cookie header. */
export const refreshCookieFrom = (res) => {
  const header = (res.headers['set-cookie'] || []).find((c) => c.startsWith('refreshToken='));
  return header ? { header, value: decodeURIComponent(header.split(';')[0].split('=')[1]) } : null;
};
