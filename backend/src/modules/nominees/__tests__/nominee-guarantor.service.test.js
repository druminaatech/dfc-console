/**
 * Nominees and guarantors: bank account numbers are encrypted at rest and returned decrypted; both must be adults.
 * Database and encryption are mocked.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const table = () => ({ findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() });
const prismaMock = { nominee: table(), guarantor: table() };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../utils/encryption.js', () => ({
  encrypt: (s) => `enc:${s}`,
  decrypt: (s) => s.replace(/^enc:/, ''),
}));

const { default: nominees } = await import('../nominee.service.js');
const { default: guarantors } = await import('../../guarantors/guarantor.service.js');

describe.each([
  ['nominee', nominees, prismaMock.nominee],
  ['guarantor', guarantors, prismaMock.guarantor],
])('%s service', (_name, service, db) => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.create.mockImplementation(async ({ data }) => ({ id: 'x1', ...data }));
    db.update.mockImplementation(async ({ data }) => ({ id: 'x1', ...data }));
  });

  it('needs a loan or a customer', async () => {
    await expect(service.create({ name: 'Asha' }, 'u1')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses a minor', async () => {
    const dob = `${new Date().getFullYear() - 10}-01-01`;
    await expect(service.create({ customerId: 'c1', name: 'Kid', dob }, 'u1')).rejects.toMatchObject({ statusCode: 400 });
    expect(db.create).not.toHaveBeenCalled();
  });

  it('encrypts the bank account in the database and returns it decrypted', async () => {
    const out = await service.create({ customerId: 'c1', name: 'Asha', dob: '1990-01-01', bankAccountNo: ' 1234567890 ' }, 'u1');
    expect(db.create.mock.calls[0][0].data).toMatchObject({ bankAccountNo: 'enc:1234567890', createdBy: 'u1' });
    expect(out.bankAccountNo).toBe('1234567890');
  });

  it('decrypts bank accounts when listing', async () => {
    db.findMany.mockResolvedValue([{ id: 'x1', bankAccountNo: 'enc:999' }, { id: 'x2', bankAccountNo: null }]);
    expect((await service.listByCustomer('c1')).map((r) => r.bankAccountNo)).toEqual(['999', null]);
  });

  it('clears the bank account when an empty one is sent on update', async () => {
    db.findUnique.mockResolvedValue({ id: 'x1', deletedAt: null });
    await service.update('x1', { bankAccountNo: '' });
    expect(db.update.mock.calls[0][0].data.bankAccountNo).toBeNull();
  });

  it('treats a removed record as missing', async () => {
    db.findUnique.mockResolvedValue({ id: 'x1', deletedAt: new Date() });
    await expect(service.remove('x1')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.update).not.toHaveBeenCalled();
  });
});
