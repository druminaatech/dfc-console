/**
 * Two employees can't share an Aadhaar, even though each stored copy is encrypted differently.
 * Run: npm test -- --testPathPattern="aadhaar-duplicate"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);

const prismaMock = { user: { findMany: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { aadhaarTaken } = await import('../aadhaar.js');
const { encrypt } = await import('../../../utils/encryption.js');

beforeEach(() => jest.clearAllMocks());

describe('employee Aadhaar duplicate check', () => {
  it('finds a match although the same number encrypts differently each time', async () => {
    expect(encrypt('123412341234')).not.toBe(encrypt('123412341234'));
    prismaMock.user.findMany.mockResolvedValue([{ aadhaar: encrypt('999988887777') }, { aadhaar: encrypt('123412341234') }]);
    expect(await aadhaarTaken(' 123412341234 ')).toBe(true);
    expect(await aadhaarTaken('111122223333')).toBe(false);
  });

  it('leaves the employee being edited out, and skips deleted employees', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    await aadhaarTaken('123412341234', 'emp-1');
    expect(prismaMock.user.findMany.mock.calls[0][0].where).toEqual({ aadhaar: { not: null }, deletedAt: null, NOT: { id: 'emp-1' } });
  });

  it('does not query for an empty Aadhaar', async () => {
    expect(await aadhaarTaken('')).toBe(false);
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });
});
