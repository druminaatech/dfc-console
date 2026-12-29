import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import config from '../config/env.js';

// The API only returns JSON and images, so nothing it serves should load or run anything.
// Off outside production because Swagger UI (dev only) needs scripts.
export const helmetOptions = {
  contentSecurityPolicy: config.isProduction
    ? { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } }
    : false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  crossOriginOpenerPolicy: false,
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  noSniff: true,
  referrerPolicy: { policy: 'no-referrer' },
};

// CORS only controls which browser origins may READ responses. It is not an access
// control: untrusted origins simply get no CORS headers. Forged writes are rejected
// with 403 by verifyOrigin / requireCsrfToken (middlewares/csrf.js).
export const corsOptions = {
  origin: (origin, callback) => {
    // No Origin → not a cross-origin browser request (webhooks, health checks, server-to-server)
    if (!origin) return callback(null, true);
    return callback(null, config.cors.origins.includes(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Idempotency-Key', 'X-CSRF-Token'],
  exposedHeaders: ['X-Request-Id'],
  credentials: true,
  maxAge: 86400,
};

export const authLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.authMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts. Try again in 15 minutes.' },
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.body?.email || ''}`,
});

// Login: same budget per IP + email, but only failed attempts count, so the 2FA second step
// and normal sign-ins never use it up. Account lockout and loginIpLimiter still apply.
export const loginLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.authMax,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many sign-in attempts. Try again in 15 minutes.' },
  keyGenerator: (req) => `login:${ipKeyGenerator(req.ip)}:${req.body?.email || ''}`,
});

// Per IP across all emails, on top of the per-account lockout (stops spraying many accounts from one IP)
export const loginIpLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: parseInt(process.env.LOGIN_IP_RATE_LIMIT_MAX, 10) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many sign-in attempts from this network. Try again in 15 minutes.' },
  keyGenerator: (req) => `login-ip:${ipKeyGenerator(req.ip)}`,
});

// Anything that checks the signed-in user's password or a 2FA code: 5 per 15 minutes per user
export const passwordCheckLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Try again in 15 minutes.' },
  keyGenerator: (req) => `pw-check:${req.user?.id || ipKeyGenerator(req.ip)}`,
});

// Relaxed limiter for high-frequency polling endpoints (e.g. notifications)
export const pollingLimiter = rateLimit({
  windowMs: 60_000,          // 1-minute window
  max: config.isProduction ? 30 : 300,  // generous in dev
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
  skip: () => !config.isProduction && process.env.NODE_ENV === 'development',
});
