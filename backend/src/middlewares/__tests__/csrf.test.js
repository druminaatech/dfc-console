/**
 * CSRF protection tests — Origin verification, session-bound refresh token, cross-site
 * form posts, cookie flags, and confirmation that legitimate traffic still works.
 */
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
  registerMocks, prepareUser, buildApp, refreshCookieFrom, sessions, prismaMock, testUser,
  TRUSTED_ORIGIN, EVIL_ORIGIN, PASSWORD, REFRESH_SECRET,
} from './csrf.helpers.js';

registerMocks();
const { csrfTokenFor } = await import('../csrf.js');
const app = await buildApp();

const login = (origin = TRUSTED_ORIGIN) =>
  request(app)
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .send({ email: testUser.email, password: PASSWORD });

/** Log in and return { accessToken, csrfToken, refreshToken }. */
const session = async () => {
  const res = await login();
  expect(res.status).toBe(200);
  return {
    accessToken: res.body.data.accessToken,
    csrfToken: res.body.data.csrfToken,
    refreshToken: refreshCookieFrom(res).value,
  };
};

const refresh = ({ refreshToken, csrfToken, origin = TRUSTED_ORIGIN }) => {
  const req = request(app).post('/api/v1/auth/refresh').set('Content-Type', 'application/json');
  if (origin) req.set('Origin', origin);
  if (refreshToken) req.set('Cookie', `refreshToken=${encodeURIComponent(refreshToken)}`);
  if (csrfToken) req.set('X-CSRF-Token', csrfToken);
  return req.send('{}');
};

beforeAll(prepareUser);
beforeEach(() => { sessions.length = 0; });

// ── Token properties ──────────────────────────────────────────────────────────

describe('csrfTokenFor', () => {
  test('deterministic per refresh token, distinct across tokens, 256-bit base64url', () => {
    expect(csrfTokenFor('a')).toBe(csrfTokenFor('a'));
    expect(csrfTokenFor('a')).not.toBe(csrfTokenFor('b'));
    expect(csrfTokenFor('a')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

// ── Login ─────────────────────────────────────────────────────────────────────

describe('POST /auth/login', () => {
  test('trusted origin → 200 with accessToken + csrfToken bound to the refresh cookie', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    const cookie = refreshCookieFrom(res);
    expect(res.body.data.csrfToken).toBe(csrfTokenFor(cookie.value));
    // Refresh token itself is never exposed in the body
    expect(JSON.stringify(res.body)).not.toContain(cookie.value);
    expect(res.headers['access-control-allow-origin']).toBe(TRUSTED_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  test('refresh cookie is HttpOnly, SameSite=Strict, path-scoped, not Secure outside production', async () => {
    const { header } = refreshCookieFrom(await login());
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Strict/i);
    expect(header).toMatch(/Path=\/api\/v1\/auth\/refresh/);
    expect(header).not.toMatch(/Secure/i);
  });

  test('untrusted origin → 403, no session created, no cookie, no CORS headers', async () => {
    const res = await login(EVIL_ORIGIN);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, message: 'CSRF validation failed', requestId: 'test' });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(sessions).toHaveLength(0);
  });

  test('Origin: null (sandboxed iframe / data: URL) → 403', async () => {
    expect((await login('null')).status).toBe(403);
  });

  test('cross-site HTML form submission (urlencoded, foreign Origin) → 403', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', EVIL_ORIGIN)
      .type('form')
      .send({ email: testUser.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(sessions).toHaveLength(0);
  });

  test('form-encoded body is rejected even from a trusted origin (415)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', TRUSTED_ORIGIN)
      .type('form')
      .send({ email: testUser.email, password: PASSWORD });
    expect(res.status).toBe(415);
    expect(sessions).toHaveLength(0);
  });

  test('Referer fallback: trusted Referer passes, foreign Referer → 403', async () => {
    const ok = await request(app).post('/api/v1/auth/login')
      .set('Referer', `${TRUSTED_ORIGIN}/login`).send({ email: testUser.email, password: PASSWORD });
    expect(ok.status).toBe(200);
    const bad = await request(app).post('/api/v1/auth/login')
      .set('Referer', `${EVIL_ORIGIN}/attack.html`).send({ email: testUser.email, password: PASSWORD });
    expect(bad.status).toBe(403);
  });

  test('non-browser client (no Origin/Referer/cookies) still works', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: testUser.email, password: PASSWORD });
    expect(res.status).toBe(200);
  });
});

// ── Refresh (the only cookie-authenticated endpoint) ──────────────────────────

describe('POST /auth/refresh', () => {
  test('valid cookie + valid X-CSRF-Token → 200, tokens rotate', async () => {
    const s = await session();
    const res = await refresh(s);
    expect(res.status).toBe(200);
    const rotated = refreshCookieFrom(res);
    expect(rotated.value).not.toBe(s.refreshToken);
    expect(res.body.data.csrfToken).toBe(csrfTokenFor(rotated.value));
    expect(res.body.data.csrfToken).not.toBe(s.csrfToken);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
  });

  test('missing X-CSRF-Token → 403 and the session is NOT rotated or revoked', async () => {
    const s = await session();
    prismaMock.userSession.update.mockClear();
    const res = await refresh({ ...s, csrfToken: null });
    expect(res.status).toBe(403);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(prismaMock.userSession.update).not.toHaveBeenCalled();
    expect(sessions.every((row) => !row.isRevoked)).toBe(true);
  });

  test('modified X-CSRF-Token → 403', async () => {
    const s = await session();
    const last = s.csrfToken.at(-1) === 'A' ? 'B' : 'A';
    expect((await refresh({ ...s, csrfToken: s.csrfToken.slice(0, -1) + last })).status).toBe(403);
    expect((await refresh({ ...s, csrfToken: `${s.csrfToken}x` })).status).toBe(403);
  });

  test('token forged without the server secret → 403', async () => {
    const s = await session();
    const crypto = await import('crypto');
    const forged = crypto.createHmac('sha256', 'attacker-guess').update(`refresh-csrf:${s.refreshToken}`).digest('base64url');
    expect((await refresh({ ...s, csrfToken: forged })).status).toBe(403);
  });

  test('token from another session → 403', async () => {
    const a = await session();
    const b = await session();
    expect((await refresh({ refreshToken: a.refreshToken, csrfToken: b.csrfToken })).status).toBe(403);
  });

  test('stale CSRF token after rotation → 403', async () => {
    const s = await session();
    const res = await refresh(s);
    const rotated = refreshCookieFrom(res).value;
    expect((await refresh({ refreshToken: rotated, csrfToken: s.csrfToken })).status).toBe(403);
  });

  test('cross-site request with the victim cookie but foreign Origin → 403', async () => {
    const s = await session();
    expect((await refresh({ ...s, origin: EVIL_ORIGIN })).status).toBe(403);
  });

  test('cookie present but no Origin/Referer → 403', async () => {
    const s = await session();
    expect((await refresh({ ...s, origin: null })).status).toBe(403);
  });

  test('text/plain "simple request" (no CORS preflight) → 415', async () => {
    const s = await session();
    const res = await request(app).post('/api/v1/auth/refresh')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', `refreshToken=${encodeURIComponent(s.refreshToken)}`)
      .set('X-CSRF-Token', s.csrfToken)
      .set('Content-Type', 'text/plain')
      .send('{}');
    expect(res.status).toBe(415);
  });

  test('no refresh cookie (logged out) → 401', async () => {
    expect((await refresh({ refreshToken: null, csrfToken: null })).status).toBe(401);
  });

  test('expired refresh session → 401 even with a matching CSRF token', async () => {
    const expired = jwt.sign({ userId: testUser.id, jti: 'x' }, REFRESH_SECRET, { expiresIn: '-1s', algorithm: 'HS256' });
    const res = await refresh({ refreshToken: expired, csrfToken: csrfTokenFor(expired) });
    expect(res.status).toBe(401);
  });
});

// ── Bearer-authenticated state-changing endpoints ─────────────────────────────

describe('Bearer-authenticated endpoints', () => {
  test('logout from trusted origin → 200 and clears the refresh cookie', async () => {
    const s = await session();
    const res = await request(app).post('/api/v1/auth/logout')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Authorization', `Bearer ${s.accessToken}`)
      .set('Cookie', `refreshToken=${encodeURIComponent(s.refreshToken)}`)
      .send({});
    expect(res.status).toBe(200);
    expect(refreshCookieFrom(res).header).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  test('password change from trusted origin → 200', async () => {
    const s = await session();
    const res = await request(app).post('/api/v1/auth/change-password')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Authorization', `Bearer ${s.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: 'NewPassw0rd!!' });
    expect(res.status).toBe(200);
  });

  test('password change from foreign origin → 403 even with a valid Bearer token', async () => {
    const s = await session();
    const res = await request(app).post('/api/v1/auth/change-password')
      .set('Origin', EVIL_ORIGIN)
      .set('Authorization', `Bearer ${s.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: 'NewPassw0rd!!' });
    expect(res.status).toBe(403);
  });

  test('cookie alone does not authenticate state-changing routes (401)', async () => {
    const s = await session();
    const res = await request(app).post('/api/v1/auth/logout')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', `refreshToken=${encodeURIComponent(s.refreshToken)}`)
      .send({});
    expect(res.status).toBe(401);
  });

  test('expired access token → 401', async () => {
    const { ACCESS_SECRET } = await import('./csrf.helpers.js');
    const expired = jwt.sign({ userId: testUser.id }, ACCESS_SECRET, { expiresIn: '-1s', algorithm: 'HS256' });
    const res = await request(app).post('/api/v1/auth/logout')
      .set('Origin', TRUSTED_ORIGIN).set('Authorization', `Bearer ${expired}`).send({});
    expect(res.status).toBe(401);
  });
});

// ── CORS & non-browser traffic ────────────────────────────────────────────────

describe('CORS and server-to-server traffic', () => {
  test('preflight from trusted origin allows X-CSRF-Token with credentials', async () => {
    const res = await request(app).options('/api/v1/auth/refresh')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-csrf-token');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(TRUSTED_ORIGIN);
    expect(res.headers['access-control-allow-headers']).toMatch(/X-CSRF-Token/i);
  });

  test('preflight from untrusted origin gets no CORS grant (browser blocks the request)', async () => {
    const res = await request(app).options('/api/v1/auth/refresh')
      .set('Origin', EVIL_ORIGIN)
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('cross-origin GET is not readable by untrusted origins (no ACAO header)', async () => {
    const s = await session();
    const res = await request(app).get('/api/v1/auth/profile')
      .set('Origin', EVIL_ORIGIN).set('Authorization', `Bearer ${s.accessToken}`);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('webhook POST without Origin or cookies → 200 (no longer a 500 from CORS)', async () => {
    const res = await request(app).post('/api/v1/webhooks/test').send({ event: 'x' });
    expect(res.status).toBe(200);
  });
});
