// Upload / replace / remove / open the two documents a loan carries: the security deposit document and the
// receiver's document. Shared by the loan-draft routes (before the loan exists) and the loan routes (after).
import path from 'path';
import multer from 'multer';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { sha256 } from '../../utils/encryption.js';
import { sniffMime, EXT_FOR_MIME, MAX_LOAN_FILE_BYTES } from '../../utils/fileType.js';
import { uploadFile, getPresignedUrl, deleteFile } from '../../services/storage.service.js';
import { logger } from '../../utils/logger.js';

export const KINDS = {
  SECURITY_DEPOSIT: { documentType: 'SECURITY_DEPOSIT', label: 'Security deposit document' },
  RECEIVER_ID: { documentType: 'RECEIVER_ID', label: 'Receiver document' },
};

// multer rejects a file that is EXACTLY at its limit, so allow one byte more and let saveFile make the exact call (5 MB passes, 5 MB + 1 byte does not)
const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_LOAN_FILE_BYTES + 1, files: 1 } });

/** multer middleware: one file in field "file", a friendly error when it is over 5 MB */
export const receiveFile = (req, res, next) =>
  parser.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError('File must be 5 MB or smaller', 413));
    return next(new AppError(err.message || 'Upload failed', 400));
  });

export const SAFE_DOC_SELECT = {
  id: true, category: true, documentType: true, originalName: true, fileSize: true, mimeType: true, uploadedAt: true,
};

/**
 * Validate and store the file, replacing any earlier file of the same kind.
 * @param scope { draft?: {id, draftNo, customerId}, loan?: {id, loanNo, customerId} }
 */
export async function saveFile({ scope, kind, file, userId, ip }) {
  const def = KINDS[kind];
  if (!def) throw new AppError('Unknown document kind', 400);
  if (!file) throw new AppError('File is required', 400);
  if (file.size > MAX_LOAN_FILE_BYTES) throw new AppError('File must be 5 MB or smaller', 413);

  const real = sniffMime(file.buffer);
  if (!real) throw new AppError('Only JPEG, PNG and PDF files are allowed', 400);
  if (file.mimetype !== real) throw new AppError('The file does not match its type. Upload a genuine JPEG, PNG or PDF', 400);

  const owner = scope.draft
    ? { draftId: scope.draft.id, entityType: 'DRAFT', entityId: scope.draft.id, customerId: scope.draft.customerId ?? null, loanId: null }
    : { loanId: scope.loan.id, entityType: 'LOAN', entityId: scope.loan.id, customerId: scope.loan.customerId, draftId: null };
  const folder = scope.draft ? `loan-drafts/${scope.draft.draftNo}` : `loans/${scope.loan.loanNo}`;

  // The stored name always carries the real extension, whatever the user called the file
  const base = path.basename(file.originalname, path.extname(file.originalname)) || 'file';
  const { key } = await uploadFile(file.buffer, `${base}${EXT_FOR_MIME[real]}`, real, folder);

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.document.updateMany({
        where: { ...(scope.draft ? { draftId: owner.draftId } : { loanId: owner.loanId }), category: kind, deletedAt: null },
        data: { deletedAt: new Date(), deletedBy: userId },
      });
      const doc = await tx.document.create({
        data: {
          ...owner, documentType: def.documentType, category: kind,
          fileName: key, originalName: file.originalname, filePath: key,
          fileSize: file.size, mimeType: real, checksum: sha256(file.buffer), uploadedBy: userId,
        },
        select: SAFE_DOC_SELECT,
      });
      await tx.auditLog.create({
        data: {
          userId, customerId: owner.customerId, loanId: owner.loanId, action: 'DOCUMENT_UPLOADED', entity: 'Document', entityId: doc.id,
          ipAddress: ip, newValues: { documentType: def.documentType, category: kind },
        },
      });
      return doc;
    });
  } catch (err) {
    await deleteFile(key).catch(() => {});
    throw err;
  }
}

const scopeWhere = (scope) => (scope.draft ? { draftId: scope.draft.id } : { loanId: scope.loan.id });

export async function removeFile({ scope, docId, userId }) {
  const doc = await prisma.document.findFirst({ where: { id: docId, deletedAt: null, ...scopeWhere(scope) }, select: { id: true } });
  if (!doc) throw new AppError('Document not found', 404);
  await prisma.document.update({ where: { id: docId }, data: { deletedAt: new Date(), deletedBy: userId } });
}

export async function fileUrl({ scope, docId, userId, ip }) {
  const doc = await prisma.document.findFirst({
    where: { id: docId, deletedAt: null, ...scopeWhere(scope) },
    select: { id: true, filePath: true, originalName: true, mimeType: true },
  });
  if (!doc) throw new AppError('Document not found', 404);
  let url = null;
  try { url = await getPresignedUrl(doc.filePath); } catch (err) { logger.warn({ err: err.message }, 'Could not sign loan document link'); }
  if (!url) throw new AppError('File storage is not available right now', 503);
  await prisma.auditLog.create({
    data: {
      userId, customerId: scope.loan?.customerId ?? scope.draft?.customerId ?? null, loanId: scope.loan?.id ?? null,
      action: 'DOCUMENT_VIEWED', entity: 'Document', entityId: doc.id, ipAddress: ip,
    },
  }).catch(() => {});
  return { url, name: doc.originalName, mimeType: doc.mimeType };
}
