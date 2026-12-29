/**
 * Production cookie + CORS behaviour (separate file → separate module registry with isProduction=true).
 */
import request from 'supertest';
import {
  registerMocks, prepareUser, buildApp, refreshCookieFrom, sessions, testUser,
  TRUSTED_ORIGIN, EVIL_ORIGIN, PASSWORD,
} from './csrf.helpers.js';

registerMocks({ isProduction: true });
const app = await buildApp();

beforeAll(prepareUser);
beforeEach(() => { sessions.length = 0; });

describe('production settings', () => {
  test('refresh cookie is Secure + HttpOnly + SameSite=Strict + path-scoped', async () => {
    const res = await request(app).post('/api/v1/auth/login')
      .set('Origin', TRUSTED_ORIGIN).send({ email: testUser.email, password: PASSWORD });
    expect(res.status).toBe(200);
    const { header } = refreshCookieFrom(res);
    expect(header).toMatch(/;\s*Secure/i);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Strict/i);
    expect(header).toMatch(/Path=\/api\/v1\/auth\/refresh/);
  });

  test('untrusted origin → 403 (not 500)', async () => {
    const res = await request(app).post('/api/v1/auth/login')
      .set('Origin', EVIL_ORIGIN).send({ email: testUser.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('CSRF validation failed');
  });

  test('server-to-server POST without Origin is accepted (webhooks)', async () => {
    const res = await request(app).post('/api/v1/webhooks/test').send({});
    expect(res.status).toBe(200);
  });
});
