/**
 * Duplicate customer detection must say WHICH detail clashed. Run: npm test -- --testPathPattern="duplicate-customer"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = { customer: { findFirst: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { isVerified: jest.fn() }, normalizePhone: (v) => v }));
jest.unstable_mockModule('../draft-files.js', () => ({ moveObject: jest.fn(), deleteObject: jest.fn() }));

const { findDuplicate, duplicateError } = await import('../customer-draft.service.js');

const existing = { id: 'c1', appNo: 'CUST-0001', name: 'Dipak Santosh Lonkar', phone: '8238326061', email: 'druminaa.dev@gmail.com', pan: 'BORPL8176G' };

beforeEach(() => jest.clearAllMocks());

describe('findDuplicate', () => {
  it('no match -> null', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(null);
    expect(await findDuplicate({ mobile: '9999999999', email: 'new@x.com', pan: 'ABCDE1234F' })).toBeNull();
  });

  it('names the email as the clash when only the email matches', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(existing);
    const dup = await findDuplicate({ mobile: '8849969236', email: 'druminaa.dev@gmail.com', pan: 'PORPL8176H' });
    expect(dup.fields.map((f) => f.field)).toEqual(['email']);
    const err = duplicateError(dup);
    expect(err.statusCode).toBe(409);
    expect(err.message).toBe('This email address already belongs to Dipak Santosh Lonkar (CUST-0001). Use different details or open that customer.');
  });

  it('email comparison ignores case and spaces', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(existing);
    const dup = await findDuplicate({ mobile: '8849969236', email: '  DRUMINAA.dev@Gmail.com ', pan: '' });
    expect(dup.fields.map((f) => f.field)).toEqual(['email']);
  });

  it('lists every detail that clashes', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(existing);
    const dup = await findDuplicate({ mobile: '8238326061', email: 'druminaa.dev@gmail.com', pan: 'borpl8176g' });
    expect(duplicateError(dup).message).toContain('mobile number and email address and PAN');
  });

  it('does not echo the PAN or email back in the message', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(existing);
    const msg = duplicateError(await findDuplicate({ mobile: '1', email: 'druminaa.dev@gmail.com', pan: 'BORPL8176G' })).message;
    expect(msg).not.toContain('BORPL8176G');
    expect(msg).not.toContain('druminaa');
  });

  it('only looks at customers that are not deleted, and skips blank email/PAN', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(null);
    await findDuplicate({ mobile: '8849969236', email: '', pan: undefined });
    const where = prismaMock.customer.findFirst.mock.calls[0][0].where;
    expect(where.deletedAt).toBeNull();
    expect(where.OR).toEqual([{ phone: '8849969236' }]);
  });
});
