/**
 * SMS (Fast2SMS) tests — all provider traffic is mocked; nothing here can send a real SMS.
 * Run: npm test -- --testPathPattern="sms.test"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  smsMessage: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn(), count: jest.fn().mockResolvedValue(0) },
  eMISchedule: { findUnique: jest.fn() },
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
const redisMock = { incr: jest.fn(), expire: jest.fn(), ttl: jest.fn(), setex: jest.fn(), del: jest.fn() };
jest.unstable_mockModule('../../../config/redis.js', () => ({ default: redisMock }));
jest.unstable_mockModule('../sms.queue.js', () => ({ getSmsQueue: () => null }));

const { default: config } = await import('../../../config/env.js');
const { normalizePhone, default: smsService } = await import('../sms.service.js');
const { buildVariablesValues, TEMPLATES } = await import('../sms.templates.js');
const client = await import('../fast2sms.client.js');

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const setCfg = (patch) => Object.assign(config.fast2sms, { apiKey: 'test-key', senderId: 'DADAFN', baseUrl: 'https://f2s.test/dev', ...patch });

describe('phone normalization', () => {
  it.each([['9876543210', '9876543210'], ['+91 98765-43210', '9876543210'], ['09876543210', '9876543210']])('%s', (i, o) =>
    expect(normalizePhone(i)).toBe(o));
  it.each(['12345', '5876543210', '', null, 'abc'])('rejects %p', (i) => expect(normalizePhone(i)).toBeNull());
});

describe('DLT variables', () => {
  it('keeps the registered slot order regardless of object key order', () => {
    expect(buildVariablesValues('LOAN_APPROVED', { amount: 5000, loanNo: 'L1', name: 'Asha' })).toBe('L1|5000');
  });
  it('strips pipes/newlines so values cannot shift slots', () => {
    expect(buildVariablesValues('LOAN_SUBMITTED', { loanNo: 'A|B\nC' })).toBe('A B C');
  });
  it('rejects missing variables', () => {
    expect(() => buildVariablesValues('LOAN_SUBMITTED', { name: 'A' })).toThrow(/Missing SMS variables/);
  });
  it.each(Object.values(TEMPLATES))('$key has one variable per {#VAR#} slot', ({ text, vars }) => {
    expect(text.match(/\{#VAR#\}/g)?.length ?? 0).toBe(vars.length);
  });
  it('a template with no slots sends empty variables', () => {
    expect(buildVariablesValues('ACCOUNT_DEACTIVATED', { name: 'A' })).toBe('');
  });
});

describe('Fast2SMS client', () => {
  beforeEach(() => setCfg({ timeoutMs: 50 }));

  it('posts the documented DLT payload with the raw API key header', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true, request_id: 'req1', message: ['Message sent successfully'] }));
    const res = await client.sendDlt({ number: '9876543210', messageId: '111', variablesValues: 'Asha|L1' });
    expect(res.request_id).toBe('req1');
    const [url, opts] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('https://f2s.test/dev/bulkV2');
    expect(opts.headers.authorization).toBe('test-key');
    expect(JSON.parse(opts.body)).toEqual({ route: 'dlt', sender_id: 'DADAFN', message: 111, variables_values: 'Asha|L1', numbers: '9876543210' });
  });

  it.each([
    [412, 401, 'AUTH_ERROR', false],
    [416, 400, 'INSUFFICIENT_BALANCE', false],
    [411, 400, 'INVALID_NUMBER', false],
    [425, 400, 'TEMPLATE_ERROR', false],
    [995, 400, 'SPAM_BLOCKED', false],
  ])('provider status_code %i -> %s', async (status_code, http, code, retryable) => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(http, { return: false, status_code, message: 'x' }));
    await expect(client.sendDlt({ number: '9876543210', messageId: '1', variablesValues: 'a' })).rejects.toMatchObject({ code, retryable });
  });

  it('treats HTTP 429 and 5xx as retryable', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce(reply(429, {})).mockResolvedValueOnce(reply(503, null));
    await expect(client.sendOtp('9876543210')).rejects.toMatchObject({ code: 'RATE_LIMIT', retryable: true });
    await expect(client.sendOtp('9876543210')).rejects.toMatchObject({ code: 'PROVIDER_ERROR', retryable: true });
  });

  it('times out as a retryable TIMEOUT', async () => {
    globalThis.fetch = jest.fn((_u, { signal }) => new Promise((_r, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))));
    await expect(client.resendOtp('9876543210')).rejects.toMatchObject({ code: 'TIMEOUT', retryable: true });
  });

  it('verify posts mobile+otp and maps 400 "Invalid OTP" to PROVIDER_REJECTED', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(400, { return: false, status_code: 400, message: 'Invalid OTP' }));
    await expect(client.verifyOtp('9876543210', '123456')).rejects.toMatchObject({ code: 'PROVIDER_REJECTED' });
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toEqual({ mobile: '9876543210', otp: '123456' });
  });
});

describe('SmsService.process', () => {
  const msg = (over = {}) => ({ id: 'm1', templateKey: 'LOAN_APPROVED', recipient: '9876543210', status: 'QUEUED', attempts: 0, variables: { name: 'Asha', loanNo: 'L1', amount: '5000' }, ...over });
  const lastUpdate = () => prismaMock.smsMessage.update.mock.calls.at(-1)[0].data;

  beforeEach(() => {
    setCfg({ enabled: true, dryRun: false });
    process.env.FAST2SMS_MSG_LOAN_APPROVED = '111';
    prismaMock.smsMessage.update.mockResolvedValue({});
  });

  it('records ACCEPTED with the provider request id (accepted, not delivered)', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true, request_id: 'req9', message: ['ok'] }));
    await smsService.process('m1');
    expect(lastUpdate()).toMatchObject({ status: 'ACCEPTED', providerRequestId: 'req9' });
  });

  it('dry-run never calls the provider', async () => {
    setCfg({ dryRun: true });
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    globalThis.fetch = jest.fn();
    await smsService.process('m1');
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(lastUpdate().status).toBe('DRY_RUN');
  });

  it('is skipped when SMS is disabled', async () => {
    setCfg({ enabled: false });
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    await smsService.process('m1');
    expect(lastUpdate()).toMatchObject({ status: 'SKIPPED', errorCode: 'SMS_DISABLED' });
  });

  it('does nothing for a message that is no longer QUEUED (queue redelivery)', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg({ status: 'ACCEPTED' }));
    await smsService.process('m1');
    expect(prismaMock.smsMessage.update).not.toHaveBeenCalled();
  });

  it('suppresses an EMI reminder once the EMI is paid', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg({ refType: 'EMI', refId: 'e1' }));
    prismaMock.eMISchedule.findUnique.mockResolvedValue({ status: 'PAID' });
    globalThis.fetch = jest.fn();
    await smsService.process('m1');
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'SKIPPED', errorCode: 'EMI_ALREADY_SETTLED' });
  });

  it('retryable failure rethrows while attempts remain, then FAILs on the last one', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    globalThis.fetch = jest.fn().mockResolvedValue(reply(503, null));
    await expect(smsService.process('m1', { isLastAttempt: false })).rejects.toMatchObject({ retryable: true });
    expect(lastUpdate().status).toBeUndefined(); // stays QUEUED
    await expect(smsService.process('m1', { isLastAttempt: true })).resolves.toBeUndefined();
    expect(lastUpdate()).toMatchObject({ status: 'FAILED', errorCode: 'PROVIDER_ERROR' });
  });

  it('non-retryable failure (no balance) FAILs immediately without rethrowing', async () => {
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    globalThis.fetch = jest.fn().mockResolvedValue(reply(400, { return: false, status_code: 416, message: "You don't have sufficient wallet balance" }));
    await expect(smsService.process('m1', { isLastAttempt: false })).resolves.toBeUndefined();
    expect(lastUpdate()).toMatchObject({ status: 'FAILED', errorCode: 'INSUFFICIENT_BALANCE' });
  });

  it('fails cleanly when the template has no Message ID configured', async () => {
    delete process.env.FAST2SMS_MSG_LOAN_APPROVED;
    prismaMock.smsMessage.findUnique.mockResolvedValue(msg());
    await smsService.process('m1');
    expect(lastUpdate()).toMatchObject({ status: 'FAILED', errorCode: 'TEMPLATE_NOT_CONFIGURED' });
  });
});

describe('SmsService OTP validity', () => {
  beforeEach(() => {
    setCfg({ enabled: true, dryRun: false, otpId: 'otp1' });
    Object.values(redisMock).forEach((f) => f.mockReset());
    redisMock.incr.mockResolvedValue(1);
    prismaMock.smsMessage.create.mockResolvedValue({});
  });

  it('sends a 2-minute OTP and remembers it', async () => {
    redisMock.ttl.mockResolvedValue(-2);
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true, request_id: 'r1' }));
    const r = await smsService.sendOtp('9876543210', 'u1');
    expect(r).toEqual({ requestId: 'r1', expiresIn: 120 });
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toMatchObject({ otp_expiry: 2 });
    expect(redisMock.setex).toHaveBeenCalledWith('sms:otp:pending:9876543210', 120, '1');
  });

  it('does not send another SMS while the OTP is still valid', async () => {
    redisMock.ttl.mockResolvedValue(75);
    globalThis.fetch = jest.fn();
    expect(await smsService.sendOtp('9876543210', 'u1')).toEqual({ alreadySent: true, expiresIn: 75 });
    expect(await smsService.resendOtp('9876543210', 'u1')).toEqual({ alreadySent: true, expiresIn: 75 });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('sends a fresh OTP once the old one has expired', async () => {
    redisMock.ttl.mockResolvedValue(-2);
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true, request_id: 'r2' }));
    expect(await smsService.sendOtp('9876543210', 'u1')).toMatchObject({ requestId: 'r2' });
  });

  it('remembers a verified number for that staff user for 1 hour', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true }));
    await smsService.verifyOtp('9876543210', '123456', 'u1');
    expect(redisMock.setex).toHaveBeenCalledWith('sms:otp:verified:u1:9876543210', 3600, '1');
  });

  it('does not remember a number when the OTP is wrong', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(400, { return: false, status_code: 400, message: 'Invalid OTP' }));
    expect(await smsService.verifyOtp('9876543210', '000111', 'u1')).toEqual({ verified: false });
    expect(redisMock.setex).not.toHaveBeenCalled();
  });

  it('isVerified is true only while the record lives, and only for that user and number', async () => {
    redisMock.ttl.mockResolvedValueOnce(1800);
    expect(await smsService.isVerified('u1', '+91 98765 43210')).toBe(true);
    expect(redisMock.ttl).toHaveBeenCalledWith('sms:otp:verified:u1:9876543210');
    redisMock.ttl.mockResolvedValueOnce(-2);
    expect(await smsService.isVerified('u1', '9876543210')).toBe(false);
    expect(await smsService.isVerified(undefined, '9876543210')).toBe(false);
    expect(await smsService.isVerified('u1', '123')).toBe(false);
  });

  it('clears the pending OTP after a successful verify', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(reply(200, { return: true }));
    expect(await smsService.verifyOtp('9876543210', '123456')).toEqual({ verified: true });
    expect(redisMock.del).toHaveBeenCalledWith('sms:otp:pending:9876543210');
  });
});

describe('SmsService.enqueue idempotency', () => {
  it('returns the existing message for a repeated key without creating another', async () => {
    setCfg({ enabled: true, dryRun: true });
    prismaMock.smsMessage.findUnique.mockResolvedValue({ id: 'old' });
    prismaMock.smsMessage.create.mockClear();
    const r = await smsService.enqueue({ templateKey: 'KYC_VERIFIED', phone: '9876543210', variables: { name: 'A' }, idempotencyKey: 'k1' });
    expect(r).toEqual({ message: { id: 'old' }, duplicate: true });
    expect(prismaMock.smsMessage.create).not.toHaveBeenCalled();
  });

  it('rejects invalid phone numbers with 400', async () => {
    await expect(smsService.enqueue({ templateKey: 'KYC_VERIFIED', phone: '123', variables: { name: 'A' } })).rejects.toMatchObject({ statusCode: 400 });
  });
});

