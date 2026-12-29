/**
 * What the API accepts when a loan is paid out.
 * Run: npm test -- --testPathPattern="disburse"
 */
import { describe, it, expect, jest, afterEach } from '@jest/globals';
import { disburseSchema } from '../../../validators/loan.validator.js';

const NOW = new Date('2026-11-10T06:00:00Z'); // 10 Nov, 11:30 IST
const ON_THE_DAY = '2026-11-10T00:00:00.000Z';
const cash = { mode: 'CASH', disbursedAt: ON_THE_DAY, receiverName: 'Asha Patel' };
const bank = { ...cash, mode: 'NEFT', receiverBank: 'SBI', receiverAccount: '123456789012', receiverIfsc: 'SBIN0001234', disbursementRef: 'UTR123456' };

const issues = (body) => disburseSchema.safeParse(body).error?.issues.map((i) => i.path.join('.')) ?? [];

jest.useFakeTimers({ now: NOW });
afterEach(() => jest.setSystemTime(NOW));

describe('every disbursement', () => {
  it('accepts cash with a mode, date and receiver name', () => {
    expect(issues(cash)).toEqual([]);
  });

  it('refuses a missing receiver name', () => {
    expect(issues({ ...cash, receiverName: undefined })).toContain('receiverName');
    expect(issues({ ...cash, receiverName: ' ' })).toContain('receiverName');
  });

  it('refuses a missing date', () => {
    expect(issues({ ...cash, disbursedAt: undefined })).toContain('disbursedAt');
  });

  it('refuses a date in the future', () => {
    expect(issues({ ...cash, disbursedAt: '2026-11-11T00:00:00.000Z' })).toContain('disbursedAt');
  });

  it('allows today and an earlier date', () => {
    expect(issues(cash)).toEqual([]);
    expect(issues({ ...cash, disbursedAt: '2026-11-01T00:00:00.000Z' })).toEqual([]);
  });

  it('treats today in India as today, even when UTC is still yesterday', () => {
    jest.setSystemTime(new Date('2026-11-09T19:00:00Z')); // 10 Nov, 00:30 IST
    expect(issues(cash)).toEqual([]);
  });

  it('refuses an unknown mode', () => {
    expect(issues({ ...cash, mode: 'GOLD' })).toContain('mode');
  });
});

describe('disbursement that is not cash', () => {
  it.each(['BANK_TRANSFER', 'UPI', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS'])('%s accepts full bank details', (mode) => {
    expect(issues({ ...bank, mode })).toEqual([]);
  });

  it.each(['receiverBank', 'receiverAccount', 'receiverIfsc', 'disbursementRef'])('refuses a missing %s', (field) => {
    expect(issues({ ...bank, [field]: undefined })).toContain(field);
  });

  it('reports every missing field at once', () => {
    expect(issues({ ...cash, mode: 'NEFT' })).toEqual(['receiverBank', 'receiverAccount', 'receiverIfsc', 'disbursementRef']);
  });

  it('refuses a blank or too-short reference', () => {
    expect(issues({ ...bank, disbursementRef: '  ' })).toContain('disbursementRef');
    expect(issues({ ...bank, disbursementRef: '12' })).toContain('disbursementRef');
  });

  it('keeps leading zeros in a cheque number', () => {
    expect(disburseSchema.parse({ ...bank, mode: 'CHEQUE', disbursementRef: '000123' }).disbursementRef).toBe('000123');
  });

  it('refuses a malformed IFSC', () => {
    expect(issues({ ...bank, receiverIfsc: 'SBIN1234' })).toContain('receiverIfsc');
  });

  it('accepts a lower-case IFSC and stores it in capitals', () => {
    expect(disburseSchema.parse({ ...bank, receiverIfsc: 'sbin0001234' }).receiverIfsc).toBe('SBIN0001234');
  });

  it('refuses an account number with letters missing digits', () => {
    expect(issues({ ...bank, receiverAccount: '12' })).toContain('receiverAccount');
    expect(issues({ ...bank, receiverAccount: '12-34-56' })).toContain('receiverAccount');
  });
});

describe('cash disbursement', () => {
  it('needs no bank details', () => {
    expect(issues(cash)).toEqual([]);
  });

  it('drops bank details sent with cash, so a cash voucher never shows an account', () => {
    const parsed = disburseSchema.parse({ ...bank, mode: 'CASH' });
    expect(parsed.receiverBank).toBeUndefined();
    expect(parsed.receiverAccount).toBeUndefined();
    expect(parsed.receiverIfsc).toBeUndefined();
    expect(parsed.disbursementRef).toBeUndefined();
  });
});
