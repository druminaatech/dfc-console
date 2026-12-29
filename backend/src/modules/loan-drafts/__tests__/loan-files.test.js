/**
 * Loan documents: 5 MB limit (exact boundary), real file type, replace-in-place, scoped access.
 * Run: npm test -- --testPathPattern="loan-files"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = {
  document: { updateMany: jest.fn(), create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn((fn) => fn(prismaMock)),
};
const storage = { uploadFile: jest.fn(), getPresignedUrl: jest.fn(), deleteFile: jest.fn() };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../services/storage.service.js', () => storage);

const { receiveFile, saveFile, fileUrl, removeFile } = await import('../loan-files.js');
const { MAX_LOAN_FILE_BYTES } = await import('../../../utils/fileType.js');

const PNG = [0x89, 0x50, 0x4e, 0x47];
const PDF = [0x25, 0x50, 0x44, 0x46];
const buf = (head, size) => { const b = Buffer.alloc(size); Buffer.from(head).copy(b); return b; };
const file = (over = {}) => ({ originalname: 'passbook.png', mimetype: 'image/png', size: 100, buffer: buf(PNG, 100), ...over });
const scope = { draft: { id: 'd1', draftNo: 'DRAFT-000001', customerId: 'c1' } };

beforeEach(() => {
  jest.clearAllMocks();
  storage.uploadFile.mockResolvedValue({ key: 'loan-drafts/DRAFT-000001/2026-11-03/passbook-ab12cd34.png' });
  storage.getPresignedUrl.mockResolvedValue('https://files.test/x?sig=1');
  storage.deleteFile.mockResolvedValue();
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.document.create.mockImplementation(async ({ data }) => ({ id: 'doc1', category: data.category, documentType: data.documentType, originalName: data.originalName, fileSize: data.fileSize, mimeType: data.mimeType, uploadedAt: new Date() }));
});

describe('size limit (the real upload middleware)', () => {
  const app = express();
  app.post('/up', receiveFile, async (req, res, next) => {
    // the same gate saveFile applies after the middleware
    try { await saveFile({ scope: { draft: { id: 'd1', draftNo: 'D', customerId: 'c' } }, kind: 'RECEIVER_ID', file: req.file, userId: 'u' }); res.json({ ok: true, size: req.file.size }); } catch (e) { next(e); }
  });
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

  it('exactly 5 MB is accepted', async () => {
    const r = await request(app).post('/up').attach('file', buf(PNG, MAX_LOAN_FILE_BYTES), { filename: 'a.png', contentType: 'image/png' });
    expect(r.status).toBe(200);
    expect(r.body.size).toBe(5 * 1024 * 1024);
  });

  it('5 MB plus one byte is refused with a clear message', async () => {
    const r = await request(app).post('/up').attach('file', buf(PNG, MAX_LOAN_FILE_BYTES + 1), { filename: 'a.png', contentType: 'image/png' });
    expect(r.status).toBe(413);
    expect(r.body.message).toBe('File must be 5 MB or smaller');
  });
});

describe('saveFile', () => {
  it('stores a genuine PNG and returns metadata without the storage path', async () => {
    const out = await saveFile({ scope, kind: 'SECURITY_DEPOSIT', file: file(), userId: 'u1' });
    expect(out).toMatchObject({ id: 'doc1', category: 'SECURITY_DEPOSIT', documentType: 'SECURITY_DEPOSIT' });
    expect(out).not.toHaveProperty('filePath');
    expect(prismaMock.document.create.mock.calls[0][0].data).toMatchObject({ draftId: 'd1', entityType: 'DRAFT', uploadedBy: 'u1' });
  });

  it('a file that is not JPEG/PNG/PDF is rejected, whatever it is called or declared as', async () => {
    const exe = file({ originalname: 'invoice.pdf', mimetype: 'application/pdf', buffer: Buffer.from('MZ\x90\x00 not a pdf at all') });
    await expect(saveFile({ scope, kind: 'RECEIVER_ID', file: exe, userId: 'u1' })).rejects.toMatchObject({ statusCode: 400 });
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it('a declared type that does not match the real bytes is rejected', async () => {
    const liar = file({ mimetype: 'application/pdf' }); // PNG bytes, claims PDF
    await expect(saveFile({ scope, kind: 'RECEIVER_ID', file: liar, userId: 'u1' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('PDFs are accepted and the stored name carries the real extension', async () => {
    await saveFile({ scope, kind: 'RECEIVER_ID', file: file({ originalname: 'id.exe', mimetype: 'application/pdf', buffer: buf(PDF, 50) }), userId: 'u1' });
    expect(storage.uploadFile.mock.calls[0][1]).toBe('id.pdf');
    expect(storage.uploadFile.mock.calls[0][2]).toBe('application/pdf');
  });

  it('refuses an unknown kind and a missing file', async () => {
    await expect(saveFile({ scope, kind: 'PASSPORT', file: file(), userId: 'u1' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(saveFile({ scope, kind: 'RECEIVER_ID', file: undefined, userId: 'u1' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('size is also checked here, not only in the middleware', async () => {
    await expect(saveFile({ scope, kind: 'RECEIVER_ID', file: file({ size: MAX_LOAN_FILE_BYTES + 1 }), userId: 'u1' })).rejects.toMatchObject({ statusCode: 413 });
  });

  it('uploading again replaces the earlier file of the same kind (soft delete, one live file)', async () => {
    await saveFile({ scope, kind: 'SECURITY_DEPOSIT', file: file(), userId: 'u1' });
    const w = prismaMock.document.updateMany.mock.calls[0][0];
    expect(w.where).toMatchObject({ draftId: 'd1', category: 'SECURITY_DEPOSIT', deletedAt: null });
    expect(w.data.deletedAt).toBeInstanceOf(Date);
  });

  it('if the database write fails, the stored object is cleaned up', async () => {
    prismaMock.document.create.mockRejectedValue(new Error('db down'));
    await expect(saveFile({ scope, kind: 'SECURITY_DEPOSIT', file: file(), userId: 'u1' })).rejects.toThrow('db down');
    expect(storage.deleteFile).toHaveBeenCalledWith('loan-drafts/DRAFT-000001/2026-11-03/passbook-ab12cd34.png');
  });

  it('a file on an existing loan is attached to that loan and its customer', async () => {
    await saveFile({ scope: { loan: { id: 'l1', loanNo: 'LOAN-1', customerId: 'c9' } }, kind: 'RECEIVER_ID', file: file(), userId: 'u1' });
    expect(prismaMock.document.create.mock.calls[0][0].data).toMatchObject({ loanId: 'l1', customerId: 'c9', entityType: 'LOAN', draftId: null });
  });

  it('audits the upload in the same transaction', async () => {
    await saveFile({ scope: { loan: { id: 'l1', loanNo: 'LOAN-1', customerId: 'c9' } }, kind: 'RECEIVER_ID', file: file(), userId: 'u1', ip: '1.2.3.4' });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1', customerId: 'c9', loanId: 'l1', action: 'DOCUMENT_UPLOADED', entityId: 'doc1', ipAddress: '1.2.3.4',
    });
  });
});

describe('opening and removing', () => {
  it('only a document of THIS draft/loan can be opened; anything else is a 404', async () => {
    prismaMock.document.findFirst.mockResolvedValue(null);
    await expect(fileUrl({ scope, docId: 'someone-elses', userId: 'u1' })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.document.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'someone-elses', draftId: 'd1', deletedAt: null });
  });

  it('opening records who looked, and never returns the storage path', async () => {
    prismaMock.document.findFirst.mockResolvedValue({ id: 'doc1', filePath: 'secret/key.png', originalName: 'a.png', mimeType: 'image/png' });
    const out = await fileUrl({ scope, docId: 'doc1', userId: 'u7', ip: '1.2.3.4' });
    expect(out.url).toContain('files.test');
    expect(JSON.stringify(out)).not.toContain('secret/key');
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: 'u7', action: 'DOCUMENT_VIEWED', entityId: 'doc1' });
  });

  it('503 when storage cannot sign a link', async () => {
    prismaMock.document.findFirst.mockResolvedValue({ id: 'doc1', filePath: 'k', originalName: 'a', mimeType: 'image/png' });
    storage.getPresignedUrl.mockRejectedValue(new Error('S3 down'));
    await expect(fileUrl({ scope, docId: 'doc1', userId: 'u1' })).rejects.toMatchObject({ statusCode: 503 });
  });

  it('removing a document of another loan is a 404', async () => {
    prismaMock.document.findFirst.mockResolvedValue(null);
    await expect(removeFile({ scope, docId: 'x', userId: 'u1' })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.document.update).not.toHaveBeenCalled();
  });
});
