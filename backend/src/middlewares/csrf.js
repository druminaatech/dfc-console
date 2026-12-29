import crypto from 'crypto';
import AppError from '../utils/appError.js';
import config from '../config/env.js';

/**
 * CSRF defences.
 *
 * Almost every API route authenticates with `Authorization: Bearer <jwt>`, which a
 * browser never attaches on its own, so those routes are not CSRF-exposed. The only
 * ambient credential is the httpOnly `refreshToken` cookie (path /api/v1/auth/refresh).
 *
 *  1. verifyOrigin     — every unsafe request carrying a browser Origin/Referer must come
 *                        from a trusted frontend origin (OWASP "verify origin with standard headers").
 *  2. requireCsrfToken — cookie-authenticated endpoints additionally require an
 *                        `X-CSRF-Token` header holding HMAC(CSRF_SECRET, refreshToken).
 *                        The token is bound to the refresh session and rotates with it
 *                        (OWASP signed, session-bound token; returned in the login/refresh body
 *                        because the frontend runs on a different origin and cannot read API cookies).
 */

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_HEADER = 'x-csrf-token';
const CSRF_ERROR_MESSAGE = 'CSRF validation failed';

const originOf = (value) => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

// Frontend origins + the API's own origin (Swagger UI "Try it out")
const trustedOrigins = new Set(
  [...config.cors.origins, originOf(config.appUrl)].filter(Boolean)
);

export const isTrustedOrigin = (origin) => trustedOrigins.has(origin);

export const verifyOrigin = (req, _res, next) => {
  if (!UNSAFE_METHODS.has(req.method)) return next();

  const { origin, referer } = req.headers;
  const source = origin ?? (referer ? originOf(referer) : undefined);

  if (source === undefined) {
    // Non-browser clients (webhooks, server-to-server, CLI) send neither header.
    // Without ambient cookies there is nothing a forged request could ride on.
    if (!req.headers.cookie) return next();
    return next(new AppError(CSRF_ERROR_MESSAGE, 403));
  }

  // Covers untrusted sites, `Origin: null` (sandboxed iframes, data: URLs) and malformed Referers
  if (!isTrustedOrigin(source)) return next(new AppError(CSRF_ERROR_MESSAGE, 403));
  next();
};

/** Derive the CSRF token bound to a refresh token. */
export const csrfTokenFor = (refreshToken) =>
  crypto
    .createHmac('sha256', config.csrf.secret)
    .update(`refresh-csrf:${refreshToken}`)
    .digest('base64url');

export const requireCsrfToken = (req, _res, next) => {
  const refreshToken = req.cookies?.refreshToken;
  // No ambient credential → nothing to forge; the handler replies 401
  if (!refreshToken) return next();

  const provided = req.get(CSRF_HEADER);
  if (typeof provided !== 'string' || provided.length === 0) {
    return next(new AppError(CSRF_ERROR_MESSAGE, 403));
  }

  const expected = Buffer.from(csrfTokenFor(refreshToken));
  const actual = Buffer.from(provided);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return next(new AppError(CSRF_ERROR_MESSAGE, 403));
  }
  next();
};
