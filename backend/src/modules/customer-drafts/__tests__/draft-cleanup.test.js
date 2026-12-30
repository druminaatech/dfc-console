/**
 * Aadhaar data on unfinished forms: what responses may carry, who may open a form, the reveal record, and the cleanup.
 * Run: npm test -- --testPathPatterns="draft-cleanup"
 * The cleanup tests need real SQL: set TEST_DATABASE_URL to a migrated database whose name ends in _test, else they are skipped.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, jest } from '@jest/globals';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);

const prismaMock = {
  customerDraft: { findFirst: jest.fn(), update: jest.fn() },
  kycAuditLog: { create: jest.fn() },
  document: { findMany: jest.fn().mockResolvedValue([]) },
  customer: { findFirst: jest.fn() },
};
let user;
let db = prismaMock; // the cleanup tests point this at the test database
const deleteObject = jest.fn();
jest.unstable_mockModule('../../../config/database.js', () => ({ default: new Proxy({}, { get: (_t, k) => db[k] }) }));
jest.unstable_mockModule('../../../config/redis.js', () => ({ default: {} }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = user; next(); },
  requirePermission: (p) => (req, res, next) => (req.user.permissions.includes(p) ? next() : res.status(403).json({})),
}));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { isVerified: jest.fn() }, normalizePhone: (p) => p }));
jest.unstable_mockModule('../draft-files.js', () => ({
  moveObject: jest.fn(), deleteObject, customerFileKey: () => 'customers/D/photo/a.jpg',
  uploadToS3: jest.fn(), getPresignedUrl: jest.fn().mockResolvedValue('https://files.test/a.jpg'),
}));

const { default: express } = await import('express');
const { default: request } = await import('supertest');
const { encrypt } = await import('../../../utils/encryption.js');
const { default: draftRoutes } = await import('../customer-draft.routes.js');
const { default: errorHandler } = await import('../../../middlewares/errorHandler.js');
const { default: drafts } = await import('../customer-draft.service.js');
const { startDraftCleanup, stopDraftCleanup } = await import('../customer-draft.scheduler.js');
const { logger } = await import('../../../utils/logger.js');

const app = express();
app.use(express.json());
app.use('/drafts', draftRoutes);
app.use(errorHandler);

const UID = '234567890124';
const PHOTO = 'QUFESEFBUi1QSE9UTw==';
const SESSION = '3f0c1a52-9d2b-4c7e-8a61-5b7d2e9f0a11';
let stored;

beforeEach(() => {
  user = { id: 'owner', permissions: ['customer.create'] };
  stored = {
    id: 'd1', draftNo: 'CDFT-0001', createdBy: 'owner', status: 'DRAFT', currentStep: 1, deletedAt: null,
    expiresAt: new Date(Date.now() + 60_000), step2Data: {},
    step1Data: { source: 'digilocker', verified: true, maskedAadhaar: 'XXXX-XXXX-0124', aadhaarEnc: encrypt(UID), aadhaarPhoto: PHOTO },
  };
  prismaMock.customerDraft.findFirst.mockImplementation(async ({ where }) =>
    (where.id === stored.id && where.createdBy === stored.createdBy ? { ...stored } : null));
  prismaMock.customerDraft.update.mockImplementation(async ({ data }) => ({ ...stored, ...data }));
  prismaMock.kycAuditLog.create.mockReset().mockResolvedValue({});
});
afterEach(() => { jest.restoreAllMocks(); });

const expectNoSecrets = (res) => {
  const body = JSON.stringify(res.body);
  expect(body).not.toContain(UID);
  expect(body).not.toContain(PHOTO);
  expect(body).not.toContain('aadhaarEnc');
};

describe('form responses', () => {
  it.each([
    ['open', () => request(app).get('/drafts/d1')],
    ['save a step', () => request(app).put('/drafts/d1/step/5').send({})],
    ['save the KYC step', () => request(app).put('/drafts/d1/step/1').send({ verified: true, name: 'Asha' })],
    ['preview', () => request(app).get('/drafts/d1/preview')],
    ['upload a photo', () => request(app).post('/drafts/d1/photo').attach('photo', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), { filename: 'a.jpg', contentType: 'image/jpeg' })],
  ])('%s: no photo, no encrypted number', async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(200);
    const draft = res.body.data.draft ?? res.body.data;
    expect(draft.step1Data.canReveal).toBe(true);
    expectNoSecrets(res);
  });
});

describe('mobile check before the OTP', () => {
  it('a number of another customer is named, so staff can change it', async () => {
    prismaMock.customer.findFirst.mockResolvedValueOnce({ id: 'c1', appNo: 'CUST-0001', name: 'Asha', phone: '9876543210', email: null, pan: null });
    const res = await request(app).get('/drafts/check-mobile').query({ mobile: '9876543210' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ taken: true, message: 'This mobile number already belongs to Asha (CUST-0001). Enter a different mobile number.' });
    // Only the mobile is compared here: no email or PAN in the query
    expect(prismaMock.customer.findFirst.mock.calls.at(-1)[0].where.OR).toEqual([{ phone: '9876543210' }]);
  });
  it('a free number', async () => {
    prismaMock.customer.findFirst.mockResolvedValueOnce(null);
    expect((await request(app).get('/drafts/check-mobile').query({ mobile: '9876543210' })).body.data).toEqual({ taken: false, message: null });
  });
  it.each([['not a mobile', '12345'], ['missing', undefined]])('%s: refused without a lookup', async (_n, mobile) => {
    prismaMock.customer.findFirst.mockClear();
    expect((await request(app).get('/drafts/check-mobile').query(mobile ? { mobile } : {})).status).toBe(400);
    expect(prismaMock.customer.findFirst).not.toHaveBeenCalled();
  });
  it('needs the right to add customers', async () => {
    user = { id: 'owner', permissions: ['customer.view'] };
    expect((await request(app).get('/drafts/check-mobile').query({ mobile: '9876543210' })).status).toBe(403);
  });
});

describe("another person's form", () => {
  it.each([
    ['open', 'get', '/drafts/d1'], ['reveal', 'get', '/drafts/d1/aadhaar'], ['preview', 'get', '/drafts/d1/preview'],
    ['save', 'put', '/drafts/d1/step/5'], ['cancel', 'delete', '/drafts/d1'],
  ])('%s is refused', async (_name, method, url) => {
    user = { id: 'someone-else', permissions: ['customer.create'] };
    const res = await request(app)[method](url).send({});
    expect(res.status).toBe(404);
    expectNoSecrets(res);
    expect(prismaMock.customerDraft.update).not.toHaveBeenCalled();
  });
});

describe('reveal', () => {
  it('records the view without the number, then shows it', async () => {
    const res = await request(app).get('/drafts/d1/aadhaar');
    expect(res.status).toBe(200);
    expect(res.body.data.aadhaar).toBe(UID);
    expect(prismaMock.kycAuditLog.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(prismaMock.kycAuditLog.create.mock.calls)).not.toContain(UID);
  });

  it('does not show the number when the record cannot be saved', async () => {
    prismaMock.kycAuditLog.create.mockRejectedValue(new Error('db down'));
    const res = await request(app).get('/drafts/d1/aadhaar');
    expect(res.status).toBe(503);
    expectNoSecrets(res);
  });
});

describe('cleanup switch', () => {
  afterEach(() => { stopDraftCleanup(); delete process.env.AADHAAR_CLEANUP_ENABLED; });
  it.each([[undefined, 0], ['false', 0], ['true', 1]])('AADHAAR_CLEANUP_ENABLED=%s at server start: %i runs', async (value, runs) => {
    if (value) process.env.AADHAAR_CLEANUP_ENABLED = value;
    jest.spyOn(drafts, 'purgeExpired').mockResolvedValue(0);
    const clear = jest.spyOn(drafts, 'clearClosedAadhaar').mockResolvedValue();
    startDraftCleanup();
    await new Promise((r) => { setTimeout(r, 0); });
    expect(clear).toHaveBeenCalledTimes(runs);
  });
});

const TEST_DB = process.env.TEST_DATABASE_URL;
(TEST_DB ? describe : describe.skip)('cleanup of closed forms (real test database)', () => {
  const MIN = 60_000;
  const ago = (min) => new Date(Date.now() - min * MIN);
  const AADHAAR_JPG = 'photos/2026-01-01/aadhaar-1767225600000-ab12cd34.jpg';
  const bank = { holderName: 'Asha', accountNo: '123456' };
  let prisma; let staff; let n = 0;

  beforeAll(async () => {
    if (!new URL(TEST_DB).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test');
    const { PrismaClient } = await import('@prisma/client');
    const { PrismaPg } = await import('@prisma/adapter-pg');
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DB }) });
    staff = await prisma.user.create({ data: { email: `cleanup-${Date.now()}@example.test`, password: 'x', name: 'Cleanup test' } });
  });
  const wipe = async () => {
    await prisma.customerDraft.deleteMany({ where: { createdBy: staff.id } });
    await prisma.customer.deleteMany({ where: { createdBy: staff.id } });
  };
  beforeEach(() => { db = prisma; deleteObject.mockReset().mockResolvedValue(true); });
  afterEach(async () => { await wipe(); db = prismaMock; });
  afterAll(async () => { await prisma.user.delete({ where: { id: staff.id } }); await prisma.$disconnect(); });

  const form = (over = {}) => prisma.customerDraft.create({
    data: {
      draftNo: `T-${Date.now()}-${n++}`, createdBy: staff.id, status: 'EXPIRED', expiresAt: ago(16), deletedAt: ago(16),
      step1Data: { source: 'digilocker', verified: true, sessionId: SESSION, maskedAadhaar: 'XXXX-XXXX-0124', aadhaarEnc: 'enc', aadhaarPhoto: PHOTO, name: 'Asha' },
      step2Data: { personal: { name: 'Asha', dob: '1990-01-01', gender: 'Female', address: '12, MG Road', maskedAadhaar: 'XXXX-XXXX-0124', mobile: '9876543210', motherName: 'Mina', photoKey: AADHAAR_JPG }, bank },
      ...over,
    },
  });
  const customer = (photoPath) => prisma.customer.create({ data: { appNo: `T-${Date.now()}-${n++}`, name: 'Other', phone: `T${Date.now()}${n++}`, createdBy: staff.id, photoPath } });
  const read = (id) => prisma.customerDraft.findUnique({ where: { id } });
  const CLEARED = { step1Data: { source: 'digilocker', verified: true, sessionId: SESSION }, step2Data: { personal: { mobile: '9876543210', motherName: 'Mina' }, bank } };

  it.each([
    ['active', () => ({ status: 'DRAFT', deletedAt: null, expiresAt: new Date(Date.now() + 30 * MIN) })],
    ['past its hour but not closed yet', () => ({ status: 'DRAFT', deletedAt: null, expiresAt: ago(60) })],
    ['expired 14 minutes ago', () => ({ expiresAt: ago(14), deletedAt: ago(14) })],
    ['cancelled 14 minutes ago', () => ({ status: 'CANCELLED', expiresAt: ago(30), deletedAt: ago(14) })],
    ['submitted', async () => ({ status: 'SUBMITTED', deletedAt: null, expiresAt: ago(600), customerId: (await customer()).id })],
  ])('%s: never touched, even when asked for by id', async (_name, over) => {
    const before = await form(await over());
    expect(await drafts.findAadhaarToClear()).toEqual([]);
    expect(await drafts.clearAadhaar(before.id)).toBe('SKIPPED');
    expect(await read(before.id)).toEqual(before);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it.each([
    ['expired 16 minutes ago', {}],
    ['cancelled 16 minutes ago, before its hour ran out', { status: 'CANCELLED', expiresAt: new Date(Date.now() + 40 * MIN) }],
  ])('%s: Aadhaar data goes, typed and bank details stay, and a second run does nothing', async (_name, over) => {
    const { id } = await form(over);
    const info = jest.spyOn(logger, 'info');
    await drafts.clearClosedAadhaar();
    expect(await read(id)).toMatchObject(CLEARED);
    expect((await read(id)).step2Data).toEqual(CLEARED.step2Data);
    expect((await read(id)).step1Data).toEqual(CLEARED.step1Data);
    expect(deleteObject).toHaveBeenCalledWith(AADHAAR_JPG, id);
    expect(info.mock.calls.map(([o]) => o)).toEqual([{ draftId: id, result: 'CLEARED' }]);
    expect(await drafts.clearAadhaar(id)).toBe('SKIPPED');
    expect(await drafts.findAadhaarToClear()).toEqual([]);
    expect(deleteObject).toHaveBeenCalledTimes(1);
  });

  it('manual KYC: only the number goes', async () => {
    const personal = { name: 'Asha', dob: '1990-01-01', address: 'Pune', photoKey: 'photos/2026-01-01/me-ab12cd34.jpg' };
    const { id } = await form({ step1Data: { source: 'manual', verified: false, sessionId: null, maskedAadhaar: 'XXXX-XXXX-0124', aadhaarEnc: 'enc' }, step2Data: { personal: { ...personal, maskedAadhaar: 'XXXX-XXXX-0124' }, bank } });
    expect(await drafts.clearAadhaar(id)).toBe('CLEARED');
    expect((await read(id)).step1Data).toEqual({ source: 'manual', verified: false, sessionId: null });
    expect((await read(id)).step2Data).toEqual({ personal, bank });
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it.each([
    ['a customer', () => customer(AADHAAR_JPG)],
    ['another form', () => form({ status: 'DRAFT', deletedAt: null, expiresAt: new Date(Date.now() + 30 * MIN) })],
  ])('photo also used by %s: the file stays', async (_name, other) => {
    const { id } = await form();
    await other();
    expect(await drafts.clearAadhaar(id)).toBe('CLEARED');
    expect(deleteObject).not.toHaveBeenCalled();
    expect((await read(id)).step2Data).toEqual(CLEARED.step2Data);
  });

  it('storage failure: the rest is cleared, the photo is kept and retried', async () => {
    const { id } = await form();
    deleteObject.mockResolvedValueOnce(false);
    expect(await drafts.clearAadhaar(id)).toBe('PHOTO_PENDING');
    expect((await read(id)).step2Data.personal).toEqual({ ...CLEARED.step2Data.personal, photoKey: AADHAAR_JPG });
    expect((await read(id)).step1Data).toEqual(CLEARED.step1Data);
    expect(await drafts.clearAadhaar(id)).toBe('CLEARED');
    expect((await read(id)).step2Data).toEqual(CLEARED.step2Data);
  });

  it('the check lists field names, never values', async () => {
    const { id } = await form();
    const [row, ...rest] = await drafts.findAadhaarToClear();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ id, status: 'EXPIRED' });
    expect(row.fields).toEqual(expect.arrayContaining(['aadhaarEnc', 'aadhaarPhoto', 'personal.name', 'personal.photoKey']));
    expect(JSON.stringify(row)).not.toMatch(/Asha|0124|MG Road/);
  });
});