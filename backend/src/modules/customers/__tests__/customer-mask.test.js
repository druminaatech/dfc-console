/**
 * Customer list/update must never expose full IDs; bank account stays encrypted at rest.
 * Run: npm test -- --testPathPattern="customer-mask"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);

const prismaMock = {
  customer: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn(async (arg) => (typeof arg === 'function' ? arg(prismaMock) : Promise.all(arg))),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendAccountDeactivatedEmail: jest.fn() }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));

const { default: svc } = await import('../customer.service.js');
const { encrypt, decrypt } = await import('../../../utils/encryption.js');
const { ageFromDob } = await import('../../../utils/age.js');

const row = (over = {}) => ({
  id: 'c1', name: 'Asha', aadhaar: 'XXXX-XXXX-1234', pan: 'ABCDE1234F', bankAccountNo: encrypt('50100123456789'), ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('customer list', () => {
  it('shows only the last four of Aadhaar, the tail of PAN and bank account', async () => {
    prismaMock.customer.findMany.mockResolvedValue([row()]);
    prismaMock.customer.count.mockResolvedValue(1);
    const { customers } = await svc.getAll({});
    expect(customers[0].aadhaar).toBe('XXXX-XXXX-1234');
    expect(customers[0].pan).toBe('•••••1234F');
    expect(customers[0].bankAccountNo.endsWith('6789')).toBe(true);
    expect(customers[0].bankAccountNo).not.toContain('5010');
  });

  it('never leaks a full 12-digit Aadhaar even if one was stored by older code', async () => {
    prismaMock.customer.findMany.mockResolvedValue([row({ aadhaar: '123456781234' })]);
    prismaMock.customer.count.mockResolvedValue(1);
    const { customers } = await svc.getAll({});
    expect(customers[0].aadhaar).toBe('XXXX-XXXX-1234');
  });

  it('tolerates customers with no Aadhaar/PAN/bank account', async () => {
    prismaMock.customer.findMany.mockResolvedValue([row({ aadhaar: null, pan: null, bankAccountNo: null })]);
    prismaMock.customer.count.mockResolvedValue(1);
    const { customers } = await svc.getAll({});
    expect(customers[0]).toMatchObject({ aadhaar: null, pan: null, bankAccountNo: null });
  });
});

describe('customer update', () => {
  beforeEach(() => prismaMock.customer.findFirst.mockResolvedValue(row()));

  it('encrypts a new bank account number before saving and returns it masked', async () => {
    prismaMock.customer.update.mockImplementation(async ({ data }) => row({ bankAccountNo: data.bankAccountNo }));
    const out = await svc.update('c1', { bankAccountNo: '99887766554433' }, 'u1');
    const saved = prismaMock.customer.update.mock.calls[0][0].data.bankAccountNo;
    expect(saved).not.toBe('99887766554433');
    expect(decrypt(saved)).toBe('99887766554433');
    expect(out.bankAccountNo.endsWith('4433')).toBe(true);
  });

  it('leaves the stored bank account alone when none is sent', async () => {
    prismaMock.customer.update.mockResolvedValue(row());
    await svc.update('c1', { name: 'Asha K' }, 'u1');
    expect(prismaMock.customer.update.mock.calls[0][0].data).not.toHaveProperty('bankAccountNo');
  });

  it('recalculates age when the date of birth changes', async () => {
    prismaMock.customer.update.mockResolvedValue(row());
    await svc.update('c1', { dob: '1990-06-15' }, 'u1');
    expect(prismaMock.customer.update.mock.calls[0][0].data.age).toBe(ageFromDob('1990-06-15'));
    expect(ageFromDob('1990-06-15', new Date(2026, 5, 14))).toBe(35); // day before the birthday
    expect(ageFromDob('1990-06-15', new Date(2026, 5, 15))).toBe(36); // on the birthday
  });

  it('turns a unique-constraint clash into a 409', async () => {
    prismaMock.customer.update.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(svc.update('c1', { pan: 'ABCDE1234F' }, 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('audits what changed, with old and new values, but never the values of ID and bank fields', async () => {
    prismaMock.customer.update.mockResolvedValue(row());
    await svc.update('c1', { name: 'Asha K', pan: 'ABCDE1234F', bankAccountNo: '99887766554433' }, 'u1', '1.2.3.4');
    const { data } = prismaMock.auditLog.create.mock.calls[0][0];
    expect(data).toMatchObject({ userId: 'u1', customerId: 'c1', action: 'CUSTOMER_UPDATED', ipAddress: '1.2.3.4' });
    expect(data.oldValues).toEqual({ name: 'Asha' });
    expect(data.newValues).toEqual({ name: 'Asha K', secretFieldsChanged: ['pan', 'bankAccountNo'] });
    expect(JSON.stringify(data)).not.toContain('99887766554433');
  });
});

describe('customer deactivate', () => {
  it('writes an audit row with the deactivation', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(row());
    prismaMock.loan = { count: jest.fn().mockResolvedValue(0) };
    prismaMock.customer.update.mockResolvedValue(row());
    await svc.deactivate('c1', 'u1', '1.2.3.4');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', customerId: 'c1', action: 'CUSTOMER_DEACTIVATED', ipAddress: '1.2.3.4' });
  });
});
