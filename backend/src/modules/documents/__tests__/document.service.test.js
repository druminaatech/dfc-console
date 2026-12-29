/**
 * Customer documents: uploads must belong to a record in the uploader's branch, and nobody verifies their own upload.
 * Database and storage are mocked.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  document: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
  customer: { findFirst: jest.fn() },
  loan: { findFirst: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../config/env.js', () => ({ default: { s3: { presignExpiry: 900 } } }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({
  uploadFile: jest.fn(async () => ({ key: 'documents/customer/c1/file.pdf' })),
  getPresignedUrl: jest.fn(async () => 'https://signed.example/file'),
}));

const { default: documents } = await import('../document.service.js');
const file = { buffer: Buffer.from('pdf'), originalname: 'a.pdf', mimetype: 'application/pdf', size: 3 };

describe('documents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.document.create.mockImplementation(async ({ data }) => ({ id: 'd1', ...data }));
    prismaMock.document.update.mockImplementation(async ({ data }) => ({ id: 'd1', ...data }));
    prismaMock.auditLog.create.mockResolvedValue({});
  });

  it('refuses an upload for a customer outside the branch', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(null);
    await expect(documents.upload(file, { entityType: 'CUSTOMER', entityId: 'c1', documentType: 'PAN' }, 'u1', 'b1'))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.customer.findFirst.mock.calls[0][0].where.branchId).toBe('b1');
    expect(prismaMock.document.create).not.toHaveBeenCalled();
  });

  it('stores an upload with checksum and uploader', async () => {
    prismaMock.customer.findFirst.mockResolvedValue({ id: 'c1' });
    const doc = await documents.upload(file, { entityType: 'CUSTOMER', entityId: 'c1', documentType: 'PAN' }, 'u1', 'b1');
    expect(doc).toMatchObject({ uploadedBy: 'u1', filePath: 'documents/customer/c1/file.pdf', fileSize: 3 });
    expect(doc.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it('audits the upload', async () => {
    prismaMock.customer.findFirst.mockResolvedValue({ id: 'c1' });
    await documents.upload(file, { entityType: 'CUSTOMER', entityId: 'c1', customerId: 'c1', documentType: 'PAN' }, 'u1', 'b1', '1.2.3.4');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u1', customerId: 'c1', action: 'DOCUMENT_UPLOADED', entityId: 'd1', ipAddress: '1.2.3.4' });
  });

  it('requires a file', async () => {
    await expect(documents.upload(undefined, {}, 'u1', null)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks the uploader from verifying their own document', async () => {
    prismaMock.document.findUnique.mockResolvedValue({ id: 'd1', uploadedBy: 'u1', deletedAt: null });
    await expect(documents.verify('d1', 'u1')).rejects.toMatchObject({ statusCode: 403 });
    expect(prismaMock.document.update).not.toHaveBeenCalled();
  });

  it('lets someone else verify it', async () => {
    prismaMock.document.findUnique.mockResolvedValue({ id: 'd1', uploadedBy: 'u1', deletedAt: null });
    expect(await documents.verify('d1', 'u2')).toMatchObject({ isVerified: true, verifiedBy: 'u2' });
  });

  it('logs who opened a download link', async () => {
    prismaMock.document.findUnique.mockResolvedValue({ id: 'd1', filePath: 'k', customerId: 'c1', loanId: null, deletedAt: null });
    expect(await documents.getDownloadUrl('d1', 'u2', '1.2.3.4')).toEqual({ url: 'https://signed.example/file', expiresIn: 900 });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u2', action: 'DOCUMENT_VIEWED', ipAddress: '1.2.3.4' });
  });

  it('treats a deleted document as missing', async () => {
    prismaMock.document.findUnique.mockResolvedValue({ id: 'd1', deletedAt: new Date() });
    await expect(documents.remove('d1', 'u1')).rejects.toMatchObject({ statusCode: 404 });
  });
});
