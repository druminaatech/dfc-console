/**
 * DigiLocker through Surepass: who may start, what proves completion, and what is saved. Surepass itself is never called.
 * Run: npm test -- --testPathPatterns="digilocker"
 * Confirm needs real SQL: set TEST_DATABASE_URL to a migrated database whose name ends in _test, else those tests are skipped.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, jest } from '@jest/globals';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);
process.env.SUREPASS_API_URL = 'https://surepass.test';
process.env.SUREPASS_TOKEN = 'secret-token';
process.env.CORS_ORIGINS = 'http://localhost:3000,https://app.test';

const prismaMock = {
  customerDraft: { findFirst: jest.fn(), update: jest.fn() },
  digilockerSession: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  kycConsent: { create: jest.fn(), update: jest.fn() },
  kycAuditLog: { create: jest.fn() },
  $transaction: jest.fn(async (ops) => Promise.all(ops)),
};
let db = prismaMock;
let user;
const store = new Map();
const redisMock = { get: async (k) => store.get(k) ?? null, setex: async (k, _t, v) => { store.set(k, v); }, del: async (k) => store.delete(k) };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: new Proxy({}, { get: (_t, k) => (typeof db[k] === 'function' ? db[k].bind(db) : db[k]) }) }));
jest.unstable_mockModule('../../../config/redis.js', () => ({ default: redisMock }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = user; next(); },
  requirePermission: (p) => (req, res, next) => (req.user.permissions.includes(p) ? next() : res.status(403).json({})),
}));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { isVerified: jest.fn() }, normalizePhone: (p) => p }));

const { default: express } = await import('express');
const { default: request } = await import('supertest');
const { default: routes } = await import('../digilocker.routes.js');
const { default: draftRoutes } = await import('../../customer-drafts/customer-draft.routes.js');
const { default: errorHandler } = await import('../../../middlewares/errorHandler.js');
const { logger } = await import('../../../utils/logger.js');

const app = express();
app.use(express.json());
app.use('/digilocker', routes);
app.use('/drafts', draftRoutes);
app.use(errorHandler);

const SID = 'digilocker_cntWpMxWHbcvgghtyvxw';
const DRAFT = '3f0c1a52-9d2b-4c7e-8a61-5b7d2e9f0a11';
const LINK = 'https://digilocker-sdk.test/?token=link-token';
const START = { draftId: DRAFT, consentVersion: 'digilocker-1.0', newUser: false, redirectUrl: 'https://app.test/kyc/digilocker' };
const AADHAAR = {
  client_id: SID, digilocker_metadata: { name: 'Asha Rao', mobile_number: '9876543210' }, xml_url: 'https://files.test/secret.xml',
  aadhaar_xml_data: {
    full_name: 'Asha Rao', care_of: null, dob: '1990-05-15', zip: '411001', profile_image: 'UEhPVE8=', gender: 'F',
    masked_aadhaar: 'XXXXXXXX0124', father_name: null, address: { house: '12', street: 'MG Road', landmark: null, loc: '', vtc: 'Pune', dist: 'Pune', state: 'Maharashtra' },
  },
};
const answer = (data, status = 200) => ({ ok: status < 400, status, json: async () => ({ data, status_code: status, success: status < 400 }) });
let replies;
let session;
let draft;
let fetchSpy;

beforeEach(() => {
  store.clear();
  user = { id: 'owner', permissions: ['customer.create'] };
  draft = { id: DRAFT, createdBy: 'owner', status: 'DRAFT', currentStep: 0, expiresAt: new Date(Date.now() + 60_000), step1Data: null, step2Data: null };
  session = { id: SID, userId: 'owner', draftId: DRAFT, status: 'CREATED', appliedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  replies = {
    initialize: () => answer({ client_id: SID, token: 'sdk-token', url: LINK, expiry_seconds: 600.0 }),
    status: () => answer({ status: 'completed', completed: true, failed: false, aadhaar_linked: true }),
    'download-aadhaar': () => answer(AADHAAR),
  };
  for (const model of Object.values(prismaMock)) for (const fn of Object.values(model)) fn.mockReset?.();
  prismaMock.customerDraft.findFirst.mockImplementation(async ({ where }) => (where.id === draft.id && where.createdBy === draft.createdBy ? draft : null));
  prismaMock.digilockerSession.findUnique.mockImplementation(async ({ where }) => (where.id === SID ? session : null));
  prismaMock.digilockerSession.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.kycConsent.create.mockResolvedValue({ id: 'consent-1' });
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => replies[new URL(url).pathname.split('/')[4]]());
});
afterEach(() => { jest.restoreAllMocks(); });

const start = (over) => request(app).post('/digilocker/sessions').send({ ...START, ...over });
const status = () => request(app).get(`/digilocker/sessions/${SID}/status`);
const review = () => request(app).get(`/digilocker/sessions/${SID}/review`);
const confirm = (body = {}) => request(app).post(`/digilocker/sessions/${SID}/confirm`).send(body);

describe('access', () => {
  it.each([['start', () => start()], ['status', status], ['review', review], ['confirm', confirm]])('%s needs customer.create', async (_n, call) => {
    user.permissions = ['customer.view'];
    expect((await call()).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it.each([['start', () => start()], ['status', status], ['review', review], ['confirm', confirm]])("%s on another person's form is refused", async (_n, call) => {
    user.id = 'someone-else';
    session.status = 'SUCCEEDED';
    expect((await call()).status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('start', () => {
  it('records consent first, then sends the documented body and returns only the link', async () => {
    draft.step2Data = { personal: { name: 'Asha Rao', mobile: '9876543210', email: '' } };
    const res = await start();
    expect(res.status).toBe(201);
    expect(Object.keys(res.body.data).sort()).toEqual(['authorizationUrl', 'expiresAt', 'sessionId']);
    expect(res.headers['cache-control']).toBe('no-store');
    const left = new Date(res.body.data.expiresAt) - Date.now();
    expect(left).toBeGreaterThan(590_000);
    expect(left).toBeLessThanOrEqual(600_000);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://surepass.test/api/v1/digilocker/initialize');
    expect(JSON.parse(init.body)).toEqual({ data: {
      signup_flow: false, aadhaar_xml: true, skip_main_screen: false, redirect_url: START.redirectUrl,
      state: expect.stringMatching(/^[0-9a-f-]{36}$/), prefill_options: { full_name: 'Asha Rao', mobile_number: '9876543210' },
    } });
    expect(prismaMock.kycConsent.create.mock.calls[0][0].data).toMatchObject({ consentGiven: true, userId: 'owner' });
    expect(prismaMock.kycConsent.create.mock.invocationCallOrder[0]).toBeLessThan(fetchSpy.mock.invocationCallOrder[0]);
    const saved = JSON.stringify([prismaMock.digilockerSession.create.mock.calls, prismaMock.kycAuditLog.create.mock.calls]);
    expect(saved).not.toMatch(/link-token|sdk-token/);
  });
  it('leaves a localhost return address out, because the Surepass firewall blocks it', async () => {
    expect((await start({ redirectUrl: 'http://localhost:3000/kyc/digilocker' })).status).toBe(201);
    expect(fetchSpy.mock.calls[0][1].body).not.toMatch(/localhost|redirect_url/);
  });
  it.each([['no consent', { consentVersion: undefined }], ['an old consent text', { consentVersion: 'old' }], ['a foreign redirect', { redirectUrl: 'https://evil.test/' }]])('%s: refused before Surepass is called', async (_n, over) => {
    expect((await start(over)).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Surepass errors', () => {
  it.each([[401, 503], [404, 502], [429, 502], [500, 502]])('%i on start becomes %i and leaks nothing', async (from, to) => {
    const warn = jest.spyOn(logger, 'warn');
    replies.initialize = () => answer({ token: 'sdk-token', url: LINK }, from);
    const res = await start();
    expect(res.status).toBe(to);
    expect(JSON.stringify([res.body, warn.mock.calls])).not.toMatch(/secret-token|sdk-token|link-token/);
    expect(prismaMock.digilockerSession.create).not.toHaveBeenCalled();
  });
  it('a firewall page (403, not JSON) is not reported as a setup problem', async () => {
    replies.initialize = () => ({ ok: false, status: 403, json: async () => { throw new SyntaxError('html'); } });
    expect((await start()).status).toBe(502);
  });
  it('an error code in a 200 answer is an error', async () => {
    replies.initialize = () => ({ ok: true, status: 200, json: async () => ({ data: null, status_code: 401, success: false }) });
    expect((await start()).status).toBe(503);
  });
  it.each([['timeout', Object.assign(new Error('t'), { name: 'TimeoutError' }), 504], ['no connection', new TypeError('x'), 502]])('%s keeps the session open to retry', async (_n, err, code) => {
    replies.status = () => { throw err; };
    expect((await status()).status).toBe(code);
    expect(prismaMock.digilockerSession.updateMany).not.toHaveBeenCalled();
  });
});

describe('status', () => {
  it.each([
    ['completed and linked', { completed: true, failed: false, aadhaar_linked: true }, 'succeeded'],
    ['completed, Aadhaar not linked', { completed: true, failed: false, aadhaar_linked: false }, 'aadhaar_not_linked'],
    ['failed', { completed: false, failed: true }, 'failed'],
    ['only the word "completed"', { status: 'completed', completed: false, failed: false }, 'created'],
    ['pending', { status: 'pending', completed: false, failed: false }, 'created'],
  ])('%s', async (_n, data, expected) => {
    replies.status = () => answer(data);
    expect((await status()).body.data.status).toBe(expected);
    expect(prismaMock.digilockerSession.updateMany).toHaveBeenCalledTimes(expected === 'created' ? 0 : 1);
  });
  it('404 ends the session as failed', async () => {
    replies.status = () => answer(null, 404);
    expect((await status()).body.data.status).toBe('failed');
  });
  it('past its expiry: expired, without calling Surepass', async () => {
    session.expiresAt = new Date(Date.now() - 1);
    expect((await status()).body.data.status).toBe('expired');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('review', () => {
  it('is refused until Surepass said completed', async () => {
    expect((await review()).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('shows the needed fields, handles nulls, saves nothing, and is cached encrypted', async () => {
    session.status = 'SUCCEEDED';
    draft.step2Data = { personal: { name: 'asha  RAO', dob: '1991-05-15' } };
    const res = await review();
    expect(res.body.data.aadhaar).toEqual({
      name: 'Asha Rao', dob: '1990-05-15', gender: 'F', maskedUid: 'XXXX-XXXX-0124', co: '', house: '12', street: 'MG Road',
      lm: '', loc: '', vtc: 'Pune', dist: 'Pune', state: 'Maharashtra', pc: '411001', photo: 'UEhPVE8=',
    });
    expect(res.body.data.mismatch).toEqual([{ field: 'dob', typed: '1991-05-15' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/files\.test|9876543210/);
    expect([...store.values()].join()).not.toMatch(/Asha|UEhPVE8|0124"/);
    expect(prismaMock.customerDraft.update).not.toHaveBeenCalled();
    await review();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
  it('a full number from Surepass is still shown masked', async () => {
    session.status = 'SUCCEEDED';
    replies['download-aadhaar'] = () => answer({ aadhaar_xml_data: { ...AADHAAR.aadhaar_xml_data, masked_aadhaar: '234567890124' } });
    const res = await review();
    expect(res.body.data.aadhaar.maskedUid).toBe('XXXX-XXXX-0124');
    expect(JSON.stringify(res.body)).not.toContain('234567890124');
  });
  it('no usable details: a clear error', async () => {
    session.status = 'SUCCEEDED';
    replies['download-aadhaar'] = () => answer({ aadhaar_xml_data: null });
    expect((await review()).status).toBe(422);
  });
});

describe('the browser cannot verify KYC by itself', () => {
  it.each([['nothing stored', null, { verified: false }], ['manual KYC stored', { source: 'manual', verified: false, maskedAadhaar: 'XXXX-XXXX-0124' }, { source: 'manual', verified: false, maskedAadhaar: 'XXXX-XXXX-0124' }]])('%s', async (_n, stored, kept) => {
    draft.step1Data = stored;
    prismaMock.customerDraft.update.mockImplementation(async ({ data }) => ({ ...draft, ...data }));
    await request(app).put(`/drafts/${DRAFT}/step/1`).send({ verified: true, source: 'digilocker', sessionId: SID, name: 'Fake' });
    expect(prismaMock.customerDraft.update.mock.calls[0][0].data.step1Data).toEqual(kept);
  });
});

const TEST_DB = process.env.TEST_DATABASE_URL;
(TEST_DB ? describe : describe.skip)('confirm (real test database)', () => {
  let prisma; let staff; let row;
  beforeAll(async () => {
    if (!new URL(TEST_DB).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test');
    const { PrismaClient } = await import('@prisma/client');
    const { PrismaPg } = await import('@prisma/adapter-pg');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DB }) });
    staff = await prisma.user.create({ data: { email: `digilocker-${Date.now()}@example.test`, password: 'x', name: 'DigiLocker test' } });
  });
  const wipe = async () => {
    await prisma.digilockerSession.deleteMany({ where: { userId: staff.id } });
    await prisma.kycAuditLog.deleteMany({ where: { userId: staff.id } });
    await prisma.customerDraft.deleteMany({ where: { createdBy: staff.id } });
  };
  const make = async ({ draft: d = {}, session: s = {} } = {}) => {
    row = await prisma.customerDraft.create({ data: { draftNo: `D-${Date.now()}`, createdBy: staff.id, expiresAt: new Date(Date.now() + 600_000), ...d } });
    await prisma.digilockerSession.create({ data: { id: SID, userId: staff.id, draftId: row.id, status: 'SUCCEEDED', docTypes: ['aadhaar'], redirectUrl: 'x', expiresAt: new Date(), ...s } });
  };
  const read = () => prisma.customerDraft.findUnique({ where: { id: row.id } });
  const audits = () => prisma.kycAuditLog.findMany({ where: { userId: staff.id, action: 'DIGILOCKER_CONFIRMED' } });
  beforeEach(() => { db = prisma; user.id = staff.id; });
  afterEach(async () => { await wipe(); db = prismaMock; });
  afterAll(async () => { await prisma.user.delete({ where: { id: staff.id } }); await prisma.$disconnect(); });

  it('saves the needed fields once, even when clicked twice at the same moment', async () => {
    await make();
    const both = await Promise.all([confirm(), confirm()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0].body.data).toEqual(both[1].body.data);
    const saved = await read();
    expect(saved.step1Done).toBe(true);
    expect(saved.step1Data).toMatchObject({ verified: true, source: 'digilocker', sessionId: SID, maskedAadhaar: 'XXXX-XXXX-0124', name: 'Asha Rao', dob: '1990-05-15', gender: 'FEMALE', address: '12, MG Road, Pune, Pune, Maharashtra, 411001' });
    expect(JSON.stringify(saved)).not.toMatch(/UEhPVE8|files\.test/);
    expect(await audits()).toHaveLength(1);
    expect(JSON.stringify(await audits())).not.toMatch(/Asha|0124/);
    expect(store.size).toBe(0);
    expect((await confirm()).status).toBe(200);
    expect(await audits()).toHaveLength(1);
  });

  it('a mismatch needs the tick, is recorded, and never overwrites what staff typed', async () => {
    await make({ draft: { step2Data: { personal: { name: 'Asha Rau', dob: '1990-05-15', occupation: 'Teacher', maskedAadhaar: 'XXXX-XXXX-9999' }, bank: { accountNo: '1' } } } });
    expect((await confirm()).status).toBe(409);
    expect((await read()).step1Data).toBeNull();
    expect((await confirm({ mismatchChecked: true })).status).toBe(200);
    expect((await read()).step2Data).toEqual({ personal: { name: 'Asha Rau', dob: '1990-05-15', occupation: 'Teacher', maskedAadhaar: 'XXXX-XXXX-0124' }, bank: { accountNo: '1' } });
    expect((await audits())[0].meta.mismatch).toEqual(['name']);
  });

  it.each([
    ['not completed', { session: { status: 'CREATED' } }, 400],
    ['used before, then replaced by manual KYC', { session: { appliedAt: new Date() }, draft: { step1Data: { source: 'manual', verified: false } } }, 409],
    ['expired form', { draft: { expiresAt: new Date(Date.now() - 1000) } }, 404],
    ['cancelled form', { draft: { status: 'CANCELLED', deletedAt: new Date() } }, 404],
    ['old session without a form', { session: { draftId: null } }, 404],
  ])('%s: nothing is saved', async (_n, over, code) => {
    await make(over);
    const before = await read();
    expect((await confirm()).status).toBe(code);
    expect(await read()).toEqual(before);
    expect(await audits()).toHaveLength(0);
  });
});
