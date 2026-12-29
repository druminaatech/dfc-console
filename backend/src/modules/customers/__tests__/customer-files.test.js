/**
 * Customer details: photos arrive as signed links, documents as metadata only, and files open only through
 * a customer-scoped link. Run: npm test -- --testPathPattern="customer-files"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);

const prismaMock = {
  customer: { findFirst: jest.fn() },
  document: { findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
  user: { findMany: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn(async (fn) => fn(prismaMock)),
};
const presign = jest.fn();
const uploadToS3 = jest.fn();
jest.unstable_mockModule('../../customer-drafts/draft-files.js', () => ({
  customerFileKey: (no, sub, name) => `customers/${no}/${sub}/${name}`,
  uploadToS3,
}));
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ getPresignedUrl: presign }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ sendAccountDeactivatedEmail: jest.fn() }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));

const { default: svc } = await import('../customer.service.js');

const customer = () => ({
  id: 'c1', name: 'Asha', aadhaar: 'XXXX-XXXX-1234', bankAccountNo: null, photoPath: 'customers/CUST-1/photo/a.jpg',
  loans: [],
  nominees: [{ id: 'n1', name: 'Ravi', photoPath: 'photos/nom.jpg' }],
  guarantors: [{ id: 'g1', name: 'Mina', photoPath: 'photos/g1.jpg' }, { id: 'g2', name: 'Sam', photoPath: null }],
  documents: [{ id: 'd1', documentType: 'PAN', category: 'CUSTOMER', originalName: 'pan.pdf', fileSize: 10, mimeType: 'application/pdf', isVerified: false, uploadedAt: new Date(), uploadedBy: 'u1' }],
});

beforeEach(() => {
  jest.clearAllMocks();
  presign.mockImplementation(async (key) => `https://files.test/${key}?sig=1`);
  prismaMock.user.findMany.mockResolvedValue([{ id: 'u1', name: 'Staff One' }]);
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe('getById', () => {
  it('signs the customer, nominee and guarantor photos and leaves a missing photo null', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(customer());
    const c = await svc.getById('c1');
    expect(c.photoUrl).toContain('customers/CUST-1/photo/a.jpg');
    expect(c.nominees[0].photoUrl).toContain('photos/nom.jpg');
    expect(c.guarantors[0].photoUrl).toContain('photos/g1.jpg');
    expect(c.guarantors[1].photoUrl).toBeNull();
  });

  it('returns document metadata and the uploader name, never a storage path', async () => {
    prismaMock.customer.findFirst.mockResolvedValue(customer());
    const c = await svc.getById('c1');
    expect(c.documents[0]).toMatchObject({ id: 'd1', category: 'CUSTOMER', documentType: 'PAN', uploadedByName: 'Staff One' });
    expect(JSON.stringify(c.documents)).not.toMatch(/filePath|fileName|checksum|uploadedBy"/);
  });

  it('still loads the customer when storage is unreachable (photos just come back null)', async () => {
    presign.mockRejectedValue(new Error('S3 down'));
    prismaMock.customer.findFirst.mockResolvedValue(customer());
    const c = await svc.getById('c1');
    expect(c.photoUrl).toBeNull();
    expect(c.nominees[0].photoUrl).toBeNull();
  });
});

describe('replaceDocument', () => {
  const pdf = (over = {}) => ({ buffer: Buffer.from('%PDF-1.7'), originalname: 'id.pdf', mimetype: 'application/pdf', size: 8, ...over });
  const meta = { documentType: 'AADHAAR', owner: 'GUARANTOR_1' };

  beforeEach(() => {
    prismaMock.customer.findFirst.mockResolvedValue({ id: 'c1', appNo: 'CUST-0001' });
    prismaMock.document.findFirst.mockResolvedValue(null);
    prismaMock.document.create.mockResolvedValue({ id: 'd2' });
  });

  it("retires only that person's old file for that slot, and audits the swap", async () => {
    const out = await svc.replaceDocument('c1', pdf(), meta, 'u1', '1.1.1.1');
    expect(out).toEqual({ id: 'd2' });
    expect(uploadToS3.mock.calls[0][1]).toBe('customers/CUST-0001/docs/guarantor-1/id.pdf');
    expect(prismaMock.document.updateMany.mock.calls[0][0].where).toMatchObject({ customerId: 'c1', documentType: 'AADHAAR', category: 'GUARANTOR_1' });
    expect(prismaMock.document.create.mock.calls[0][0].data).toMatchObject({ customerId: 'c1', category: 'GUARANTOR_1' });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.action).toBe('DOCUMENT_REPLACED');
  });

  it("also retires a customer's older files, which carry no owner", async () => {
    await svc.replaceDocument('c1', pdf(), { documentType: 'PAN', owner: 'CUSTOMER' }, 'u1');
    expect(prismaMock.document.updateMany.mock.calls[0][0].where.OR).toEqual([{ category: 'CUSTOMER' }, { category: null }]);
  });

  it('rejects a file whose bytes are not JPEG, PNG or PDF, whatever it claims to be', async () => {
    await expect(svc.replaceDocument('c1', pdf({ buffer: Buffer.from('MZ-not-a-pdf') }), meta, 'u1')).rejects.toMatchObject({ statusCode: 400 });
    expect(uploadToS3).not.toHaveBeenCalled();
  });

  it('rejects a file already on this customer, and an unknown customer', async () => {
    prismaMock.document.findFirst.mockResolvedValueOnce({ id: 'd1' });
    await expect(svc.replaceDocument('c1', pdf(), meta, 'u1')).rejects.toMatchObject({ statusCode: 409 });
    prismaMock.customer.findFirst.mockResolvedValueOnce(null);
    await expect(svc.replaceDocument('nope', pdf(), meta, 'u1')).rejects.toMatchObject({ statusCode: 404 });
    expect(uploadToS3).not.toHaveBeenCalled();
  });
});

describe('getDocumentUrl', () => {
  it('only looks up a live document that belongs to THIS customer', async () => {
    prismaMock.document.findFirst.mockResolvedValue({ id: 'd1', filePath: 'customers/CUST-1/docs/pan.pdf', originalName: 'pan.pdf', mimeType: 'application/pdf' });
    const out = await svc.getDocumentUrl('c1', 'd1', 'u9', '1.2.3.4');
    expect(prismaMock.document.findFirst.mock.calls[0][0].where).toEqual({ id: 'd1', customerId: 'c1', deletedAt: null });
    expect(out.url).toContain('customers/CUST-1/docs/pan.pdf');
    expect(out).not.toHaveProperty('filePath');
  });

  it("a document id from another customer (or a deleted one) is a 404", async () => {
    prismaMock.document.findFirst.mockResolvedValue(null);
    await expect(svc.getDocumentUrl('c1', 'someone-elses', 'u9')).rejects.toMatchObject({ statusCode: 404 });
    expect(presign).not.toHaveBeenCalled();
  });

  it('records who opened the file', async () => {
    prismaMock.document.findFirst.mockResolvedValue({ id: 'd1', filePath: 'k', originalName: 'a', mimeType: 'image/png' });
    await svc.getDocumentUrl('c1', 'd1', 'u9', '1.2.3.4');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u9', customerId: 'c1', action: 'DOCUMENT_VIEWED', entityId: 'd1' });
  });

  it('503 when storage cannot sign a link', async () => {
    prismaMock.document.findFirst.mockResolvedValue({ id: 'd1', filePath: 'k', originalName: 'a', mimeType: 'image/png' });
    presign.mockRejectedValue(new Error('S3 down'));
    await expect(svc.getDocumentUrl('c1', 'd1', 'u9')).rejects.toMatchObject({ statusCode: 503 });
  });
});
