/**
 * CIBIL score through Surepass: who may check, exactly what is sent, what is saved and what is logged.
 * Surepass is never called: fetch is mocked. Everything else runs against a real, migrated test database.
 * Run: TEST_DATABASE_URL=postgresql://.../<name>_test npm test -- --testPathPatterns="cibil-check"
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, jest } from '@jest/globals';
import { randomUUID } from 'crypto';

process.env.SUREPASS_API_URL = 'https://sandbox.surepass.app';
process.env.SUREPASS_TOKEN = 'secret-token';

const TEST_DB = process.env.TEST_DATABASE_URL;
// Never against a real or development database
if (TEST_DB && !new URL(TEST_DB).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test');

let db = null;
let user;
const store = new Map();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: new Proxy({}, { get: (_t, k) => (typeof db[k] === 'function' ? db[k].bind(db) : db[k]) }) }));
jest.unstable_mockModule('../../../config/redis.js', () => ({ default: { get: async (k) => store.get(k) ?? null, setex: async (k, _t, v) => { store.set(k, v); } } }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = user; next(); },
  requirePermission: (p) => (req, res, next) => (req.user.permissions.includes(p) ? next() : res.status(403).json({ success: false })),
}));

const { default: express } = await import('express');
const { default: request } = await import('supertest');
const { default: routes } = await import('../credit-score.routes.js');
const { default: errorHandler } = await import('../../../middlewares/errorHandler.js');
const { default: config } = await import('../../../config/env.js');
const { logger } = await import('../../../utils/logger.js');

const app = express();
app.use(express.json());
app.use('/cs', routes);
app.use(errorHandler);

const URL_ = 'https://sandbox.surepass.app/api/v1/credit-report-cibil/score';
const BODY = { name: 'Rajiv Talwar', pan: 'ABCPD1234F', mobile: '9999000900', gender: 'male', consent: true, consentVersion: 'cibil-1.0' };
const DATA = { client_id: 'cibil_credit_score_lGzdvkNakDDseIbcCMkr', name: 'RAJIV TALWAR', mobile: '9999000900', pan: 'ABCPD1234F', gender: 'male', credit_score: '663' };
const answer = (data, status = 200, extra = {}) => ({ ok: status < 400, status, json: async () => ({ data, status_code: status, success: status < 400, ...extra }) });
const CHECKER = ['credit_score.view', 'credit_score.check'];
// Logged values that must never appear: token, PAN, mobile, name and the score
const SECRETS = /secret-token|ABCPD1234F|9999000900|Rajiv|RAJIV|\b663\b/;

let reply;
let fetchSpy;
let logs;
let prisma;
let staff;
let customer;
let loan;
let otherLoan;
let other;

(TEST_DB ? describe : describe.skip)('CIBIL check (real test database)', () => {
  beforeAll(async () => {
    const { PrismaClient } = await import('@prisma/client');
    const { PrismaPg } = await import('@prisma/adapter-pg');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DB }) });
    db = prisma;
    const tag = Date.now();
    staff = await prisma.user.create({ data: { email: `cibil-${tag}@example.test`, password: 'x', name: 'CIBIL test' } });
    // Aadhaar and DigiLocker details on the record that differ from what staff type: none of it may be sent
    customer = await prisma.customer.create({ data: {
      appNo: `CIBIL-${tag}`, name: 'Aadhaar Name From Record', phone: `8${String(tag).slice(-9)}`, pan: 'ZZZZZ9999Z',
      aadhaar: '234567890124', gender: 'OTHER', dob: new Date('1990-05-15'), createdBy: staff.id,
    } });
    other = await prisma.customer.create({ data: { appNo: `CIBIL-O-${tag}`, name: 'Other', phone: `7${String(tag).slice(-9)}`, createdBy: staff.id } });
    const L = { amount: 1000, interestRate: 10, tenure: 12, emiAmount: 100, totalAmount: 1200, createdBy: staff.id };
    loan = await prisma.loan.create({ data: { ...L, loanNo: `CIBIL-L-${tag}`, customerId: customer.id } });
    otherLoan = await prisma.loan.create({ data: { ...L, loanNo: `CIBIL-OL-${tag}`, customerId: other.id } });
  });

  beforeEach(() => {
    store.clear();
    user = { id: staff.id, role: 'EMPLOYEE', branchId: null, permissions: [...CHECKER] };
    reply = () => answer(DATA);
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => reply(...args));
    logs = [];
    for (const level of ['info', 'warn', 'error', 'debug']) jest.spyOn(logger, level).mockImplementation((...a) => { logs.push(a); });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    // Nothing anywhere in the logs may hold the token, PAN, mobile, name or score
    expect(JSON.stringify(logs, (_k, v) => (v instanceof Error ? { ...v, message: v.message } : v))).not.toMatch(SECRETS);
    await prisma.creditScoreRequest.deleteMany({ where: { customerId: { in: [customer.id, other.id] } } });
    await prisma.customer.update({ where: { id: customer.id }, data: { civilScore: null, civilScoreDate: null } });
  });

  afterAll(async () => {
    await prisma.loan.deleteMany({ where: { id: { in: [loan.id, otherLoan.id] } } });
    await prisma.customer.deleteMany({ where: { id: { in: [customer.id, other.id] } } });
    await prisma.user.delete({ where: { id: staff.id } });
    await prisma.$disconnect();
  });

  const check = (over = {}, key = randomUUID(), id = customer.id) => request(app).post(`/cs/customer/${id}/cibil`).set('X-Idempotency-Key', key).send({ ...BODY, ...over });
  const rows = () => prisma.creditScoreRequest.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: 'asc' } });
  const fresh = () => prisma.customer.findUnique({ where: { id: customer.id }, select: { civilScore: true, civilScoreDate: true, gender: true, name: true } });

  describe('valid input', () => {
    it('sends only the typed values to the sandbox once, and saves only the allowed fields', async () => {
      const res = await check({ loanId: loan.id });
      console.log('VALID →', res.status, JSON.stringify(res.body.data));
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ status: 'SUCCESS', score: 663, nameMismatch: false, returnedName: null });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0];
      console.log('SENT →', url, init.method, init.body);
      expect(url).toBe(URL_);
      expect(init.method).toBe('POST');
      expect(init.headers.Authorization).toBe('Bearer secret-token');
      expect(JSON.parse(init.body)).toEqual({ name: 'Rajiv Talwar', pan: 'ABCPD1234F', mobile: '9999000900', gender: 'male', consent: 'Y' });
      // Customer record has Aadhaar, another name, PAN, phone and gender OTHER: none of it is sent
      expect(init.body).not.toMatch(/Aadhaar Name|ZZZZZ9999Z|234567890124|other|1990/i);
      expect(init.body).not.toContain(customer.phone);

      const [row] = await rows();
      console.log('SAVED →', JSON.stringify(row));
      expect(row).toMatchObject({
        status: 'SUCCESS', score: 663, provider: 'surepass', bureau: 'CIBIL', clientId: DATA.client_id, requestedBy: staff.id,
        consentGiven: true, consentVersion: 'cibil-1.0', nameMismatch: false, loanId: loan.id, recheckReason: null, errorMessage: null, reportSummary: null,
      });
      expect(row.consentAt).toBeInstanceOf(Date);
      expect(JSON.stringify(row)).not.toMatch(/ABCPD1234F|9999000900|Rajiv|RAJIV|male/);
      const c = await fresh();
      expect(c.civilScore).toBe(663);
      expect(c.gender).toBe('OTHER'); // never changed by the check
      expect(c.name).toBe('Aadhaar Name From Record');
    });

    it('history shows who checked, when, the loan, and the score; the list masks the PAN', async () => {
      await check({ loanId: loan.id });
      const history = (await request(app).get(`/cs/customer/${customer.id}/history`)).body.data;
      expect(history[0]).toMatchObject({ score: 663, status: 'SUCCESS', requester: { name: 'CIBIL test' }, loan: { loanNo: loan.loanNo } });
      const list = (await request(app).get('/cs').query({ search: customer.appNo })).body.data.scores;
      console.log('LIST PAN →', list[0].pan);
      expect(list[0].pan).toBe('XXXXX9999X');
    });
  });

  describe('invalid input: refused before Surepass is called, nothing saved', () => {
    it.each([
      ['name empty', { name: '' }, 'name'],
      ['name only spaces', { name: '   ' }, 'name'],
      ['PAN wrong format', { pan: 'ABCDE12345' }, 'pan'],
      ['PAN lowercase', { pan: 'abcpd1234f' }, 'pan'],
      ['PAN missing', { pan: undefined }, 'pan'],
      ['mobile 9 digits', { mobile: '999900090' }, 'mobile'],
      ['mobile not Indian', { mobile: '5999000900' }, 'mobile'],
      ['mobile with +91', { mobile: '+919999000900' }, 'mobile'],
      ['gender other', { gender: 'other' }, 'gender'],
      ['gender missing', { gender: undefined }, 'gender'],
      ['no consent', { consent: false }, 'consent'],
      ['consent missing', { consent: undefined }, 'consent'],
      ['old consent wording', { consentVersion: 'cibil-0.9' }, 'consentVersion'],
      ['extra field (Aadhaar)', { aadhaar: '234567890124' }, ''],
      ['short re-check reason', { recheckReason: 'again' }, 'recheckReason'],
    ])('%s', async (_n, over, field) => {
      const res = await check(over);
      expect(res.status).toBe(400);
      expect(res.body.errors.map((e) => e.field)).toContain(field);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await rows()).toHaveLength(0);
    });

    it("a loan of another customer is refused", async () => {
      const res = await check({ loanId: otherLoan.id });
      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([{ field: 'loanId', message: 'This loan does not belong to this customer' }]);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('no idempotency key: refused', async () => {
      const res = await request(app).post(`/cs/customer/${customer.id}/cibil`).send(BODY);
      expect(res.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('permission and access', () => {
    it('view only: may see history, may not check', async () => {
      user.permissions = ['credit_score.view'];
      expect((await check()).status).toBe(403);
      expect((await request(app).get(`/cs/customer/${customer.id}/history`)).status).toBe(200);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('no credit score permission (customer.view only): nothing at all', async () => {
      user.permissions = ['customer.view', 'customer.update'];
      expect((await check()).status).toBe(403);
      expect((await request(app).get('/cs')).status).toBe(403);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    it("a customer outside the staff member's branch answers 404", async () => {
      user.branchId = randomUUID();
      expect((await check()).status).toBe(404);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('switched-off routes: no-customer lookup and the old auto-fetch', async () => {
      expect((await request(app).post('/cs/lookup').send({})).status).toBe(410);
      expect((await request(app).post(`/cs/customer/${customer.id}/request`).send({ consentGiven: true })).status).toBe(410);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('any Surepass URL but the sandbox: no call at all', async () => {
      const saved = config.surepass.apiUrl;
      config.surepass.apiUrl = 'https://kyc-api.surepass.app';
      try {
        expect((await check()).status).toBe(503);
      } finally {
        config.surepass.apiUrl = saved;
      }
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(await rows()).toHaveLength(0);
    });
  });

  describe('double click', () => {
    it.each([['same key', true], ['different keys', false]])('%s at the same moment: Surepass called once', async (_n, sameKey) => {
      reply = () => new Promise((r) => setTimeout(() => r(answer(DATA)), 300));
      const key = randomUUID();
      const both = await Promise.all([check({}, key), check({}, sameKey ? key : randomUUID())]);
      console.log(`DOUBLE CLICK (${_n}) →`, both.map((r) => `${r.status} ${r.body.errors?.code ?? r.body.data?.status}`).join(', '));
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(await rows()).toHaveLength(1);
    });
    it('a repeated key after success answers from the cache, without a second call', async () => {
      const key = randomUUID();
      await check({}, key);
      const again = await check({}, key);
      expect(again.status).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('recent score (30 days, server-enforced)', () => {
    it('warns with the score and date, then needs a reason, which is saved', async () => {
      await check();
      const warned = await check();
      console.log('RECENT →', warned.status, JSON.stringify(warned.body.errors));
      expect(warned.status).toBe(409);
      expect(warned.body.errors).toMatchObject({ code: 'RECENT_CHECK', recent: { status: 'SUCCESS', score: 663 } });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const res = await check({ recheckReason: 'Customer asked for a new loan amount' });
      expect(res.status).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect((await rows())[1].recheckReason).toBe('Customer asked for a new loan amount');
    });
    it('an older check (31 days) does not warn', async () => {
      await prisma.creditScoreRequest.create({ data: { customerId: customer.id, requestedBy: staff.id, status: 'SUCCESS', score: 700, createdAt: new Date(Date.now() - 31 * 86_400_000) } });
      expect((await check()).status).toBe(201);
    });
    it('an unknown (timed-out) check also counts as recent', async () => {
      reply = () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); };
      await check();
      reply = () => answer(DATA);
      const res = await check();
      expect(res.status).toBe(409);
      expect(res.body.errors.recent.status).toBe('UNKNOWN');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('score values', () => {
    it.each([['null', null], ['empty', ''], ['299', '299'], ['901', '901'], ['0', '0'], ['decimal', '663.5'], ['spaces', ' 663'], ['text', 'NA'], ['a number, not a string', 663], ['missing', undefined]])(
      '%s: "No score available", never 0, customer score unchanged', async (_n, value) => {
        reply = () => answer({ ...DATA, credit_score: value });
        const res = await check();
        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ status: 'NO_SCORE', score: null });
        expect(res.body.message).toBe('No score available');
        const [row] = await rows();
        expect(row).toMatchObject({ status: 'NO_SCORE', score: null });
        expect((await fresh()).civilScore).toBeNull();
      },
    );
    it.each([['300', 300], ['900', 900]])('%s is accepted', async (raw, n) => {
      reply = () => answer({ ...DATA, credit_score: raw });
      expect((await check()).body.data.score).toBe(n);
    });
  });

  describe('name check', () => {
    it('a different name on the CIBIL record: warned and recorded', async () => {
      reply = () => answer({ ...DATA, name: 'RAJIV KUMAR TALWAR' });
      const res = await check();
      console.log('MISMATCH →', JSON.stringify(res.body.data));
      expect(res.body.data).toMatchObject({ status: 'SUCCESS', nameMismatch: true, returnedName: 'RAJIV KUMAR TALWAR' });
      expect((await rows())[0].nameMismatch).toBe(true);
    });
    it('only case and spacing differ: no warning', async () => {
      const res = await check({ name: '  rajiv   talwar ' });
      expect(res.body.data.nameMismatch).toBe(false);
    });
  });

  describe('Surepass errors: one attempt, no score saved, simple message', () => {
    it.each([
      ['401 (doc example)', () => answer(null, 401, { message: 'Invalid or expired Bearer token', message_code: 'unauthorized' }), 503, 'UNAUTHORIZED'],
      ['401 inside a 200', () => ({ ok: true, status: 200, json: async () => ({ data: null, status_code: 401, success: false }) }), 503, 'UNAUTHORIZED'],
      ['400', () => answer(null, 400), 422, 'REJECTED'],
      ['422', () => answer(null, 422), 422, 'REJECTED'],
      ['429', () => answer(null, 429), 422, 'REJECTED'],
      ['success false in a 200', () => ({ ok: true, status: 200, json: async () => ({ data: DATA, status_code: 200, success: false }) }), 422, 'REJECTED'],
      ['500', () => answer(null, 500), 502, 'UNAVAILABLE'],
      ['503 HTML page', () => ({ ok: false, status: 503, json: async () => { throw new SyntaxError('html'); } }), 502, 'UNAVAILABLE'],
      ['no connection', () => { throw new TypeError('fetch failed'); }, 502, 'UNAVAILABLE'],
    ])('%s', async (_n, r, status, code) => {
      reply = r;
      const res = await check();
      console.log(`ERROR ${_n} →`, res.status, res.body.message);
      expect(res.status).toBe(status);
      // ApiResponse sends `errors` on 4xx only; the saved row carries the code either way
      if (status < 500) expect(res.body.errors.code).toBe(code);
      expect(JSON.stringify(res.body)).not.toMatch(/secret-token|Invalid or expired/);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [row] = await rows();
      expect(row).toMatchObject({ status: 'FAILED', score: null, errorMessage: code });
      expect((await fresh()).civilScore).toBeNull();
    });

    it('timeout: result unknown, recorded as UNKNOWN, not retried', async () => {
      reply = () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); };
      const res = await check();
      console.log('TIMEOUT →', res.status, res.body.message);
      expect(res.status).toBe(504);
      expect(res.body.message).toMatch(/result is unknown/);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect((await rows())[0]).toMatchObject({ status: 'UNKNOWN', score: null, errorMessage: 'TIMEOUT' });
    });
  });
});
