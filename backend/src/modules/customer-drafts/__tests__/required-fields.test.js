/**
 * Every customer form field is required, and the mobile and two alternates must all differ.
 * Run: npm test -- --testPathPattern="required-fields"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  customer: { findFirst: jest.fn(), update: jest.fn() },
  customerDraft: { findFirst: jest.fn(), update: jest.fn() },
  document: { findMany: jest.fn() },
  auditLog: { create: jest.fn() },
};
// customers.update saves the row and its audit entry in one transaction
prismaMock.$transaction = (fn) => fn(prismaMock);
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({
  default: { notify: jest.fn(), isVerified: jest.fn().mockResolvedValue(true) },
  normalizePhone: (p) => p,
}));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: {}, sendAccountDeactivatedEmail: jest.fn() }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ getPresignedUrl: jest.fn() }));
jest.unstable_mockModule('../draft-files.js', () => ({ moveObject: jest.fn(), deleteObject: jest.fn(), customerFileKey: jest.fn(), uploadToS3: jest.fn() }));
jest.unstable_mockModule('../../../utils/encryption.js', () => ({ encrypt: (v) => v, decrypt: (v) => v, maskAadhaar: (v) => v, sha256: (v) => v }));

const { default: drafts } = await import('../customer-draft.service.js');
const { default: customers } = await import('../../customers/customer.service.js');

const personal = (over = {}) => ({
  branchId: 'b1', employeeId: 'e1', registrationDate: '2026-01-01', photoKey: 'photos/a.jpg',
  name: 'Asha', dob: '1990-01-01', gender: 'Female', maritalStatus: 'Single', fatherSpouseName: 'Ravi', motherName: 'Mina', bloodGroup: 'O+',
  mobile: '9876543210', altMobile: '9876543211', altMobile2: '9876543212', email: 'a@b.co',
  house: '12', street: 'MG Road', areaId: 'Kothrud', cityId: 'Pune', pincode: '411001', landmark: 'Temple', address: '12, MG Road, Pune',
  occupation: 'Business', income: '25000', jobAddress: 'Pune', pan: 'ABCDE1234F', maskedAadhaar: 'XXXX-XXXX-1234', ...over,
});
const bank = (over = {}) => ({ holderName: 'Asha', accountNo: '123456', bankName: 'SBI', branchName: 'Main', ifsc: 'SBIN0001234', ...over });
const save = (p, b = bank()) => drafts.updateStep('d1', 'u1', 2, { personal: p, bank: b });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.customerDraft.findFirst.mockResolvedValue({ id: 'd1', status: 'DRAFT', currentStep: 1, expiresAt: new Date(Date.now() + 60_000) });
  prismaMock.customer.findFirst.mockResolvedValue(null);
});

describe('customer step', () => {
  it('saves when every field is filled and the numbers differ', async () => {
    await save(personal());
    expect(prismaMock.customerDraft.update).toHaveBeenCalled();
  });

  it.each([
    ['altMobile', 'Alternate mobile 1'], ['altMobile2', 'Alternate mobile 2'], ['email', 'Email address'], ['landmark', 'Landmark'],
    ['photoKey', 'Customer photo'], ['jobAddress', 'Workplace address'], ['income', 'Monthly income'], ['maskedAadhaar', 'Aadhaar'],
  ])('refuses a blank %s', async (key, label) => {
    await expect(save(personal({ [key]: '  ' }))).rejects.toThrow(label);
    expect(prismaMock.customerDraft.update).not.toHaveBeenCalled();
  });

  it('refuses a blank IFSC', async () => {
    await expect(save(personal(), bank({ ifsc: '' }))).rejects.toThrow('IFSC code is required');
  });

  it.each([
    [{ altMobile: '9876543210' }, 'Alternate Mobile 1 must be different from the mobile number'],
    [{ altMobile2: '9876543210' }, 'Alternate Mobile 2 must be different from the mobile number'],
    [{ altMobile2: '9876543211' }, 'Alternate Mobile 1 and Alternate Mobile 2 must be different'],
  ])('refuses repeated numbers %j', async (over, message) => {
    await expect(save(personal(over))).rejects.toThrow(message);
  });
});

describe('editing a saved customer', () => {
  const stored = { id: 'c1', phone: '9876543210', altPhone: '9876543211', altPhone2: '9876543212' };
  beforeEach(() => {
    prismaMock.customer.findFirst.mockResolvedValue(stored);
    prismaMock.customer.update.mockResolvedValue(stored);
  });

  it('refuses an alternate that repeats a number already stored', async () => {
    await expect(customers.update('c1', { altPhone: '9876543210' }, 'u1')).rejects.toThrow('Alternate Mobile 1');
    expect(prismaMock.customer.update).not.toHaveBeenCalled();
  });
  it('still lets other details change on a customer saved before the rule', async () => {
    prismaMock.customer.findFirst.mockResolvedValue({ ...stored, altPhone: stored.phone });
    await customers.update('c1', { name: 'Asha K' }, 'u1');
    expect(prismaMock.customer.update).toHaveBeenCalled();
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'CUSTOMER_UPDATED' }) }));
  });
});
