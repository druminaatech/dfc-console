import prisma from '../../config/database.js';
import config from '../../config/env.js';
import AppError from '../../utils/appError.js';
import { sha256 } from '../../utils/encryption.js';
import { uploadFile, getPresignedUrl } from '../../services/storage.service.js';
import { loanInBranch } from '../../utils/branchScope.js';

// A file is in a branch through its customer or its loan; one tied to neither (a draft's) has its own draft routes
const docInBranch = (branchId) => ({ OR: [{ customer: { branchId } }, { loan: loanInBranch(branchId) }] });

const findActive = async (id) => {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc || doc.deletedAt) throw new AppError('Document not found', 404);
  return doc;
};

class DocumentService {
  /** Used by the routes' branch guard: is this document inside the branch? */
  findInBranch(id, branchId) {
    return prisma.document.findFirst({ where: { id, ...docInBranch(branchId) }, select: { id: true } });
  }

  async upload(file, meta, userId, branchId, ip) {
    if (!file) throw new AppError('File is required', 400);
    // The file must hang off a real customer/loan the uploader may work on, never someone else's record
    const { entityType, entityId } = meta;
    const customerId = meta.customerId || (entityType === 'CUSTOMER' ? entityId : null);
    const loanId = meta.loanId || (entityType === 'LOAN' ? entityId : null);
    if (customerId && !(await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null, ...(branchId && { branchId }) }, select: { id: true } }))) {
      throw new AppError('Customer not found', 404);
    }
    if (loanId && !(await prisma.loan.findFirst({ where: { id: loanId, deletedAt: null, ...loanInBranch(branchId) }, select: { id: true } }))) {
      throw new AppError('Loan not found', 404);
    }
    const folder = `documents/${meta.entityType.toLowerCase()}/${meta.entityId}`;
    const checksum = sha256(file.buffer);
    const { key } = await uploadFile(file.buffer, file.originalname, file.mimetype, folder);
    return prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          entityType: meta.entityType,
          entityId: meta.entityId,
          documentType: meta.documentType,
          loanId: meta.loanId || null,
          customerId: meta.customerId || null,
          draftId: meta.draftId || null,
          fileName: key,
          originalName: file.originalname,
          filePath: key,
          fileSize: file.size,
          mimeType: file.mimetype,
          checksum,
          uploadedBy: userId,
        },
      });
      await tx.auditLog.create({
        data: {
          userId, customerId: doc.customerId, loanId: doc.loanId, action: 'DOCUMENT_UPLOADED', entity: 'Document', entityId: doc.id,
          ipAddress: ip, newValues: { documentType: doc.documentType },
        },
      });
      return doc;
    });
  }

  async getDownloadUrl(id, userId, ip) {
    const doc = await findActive(id);
    const url = await getPresignedUrl(doc.filePath);
    if (!url) throw new AppError('Storage not configured', 503);
    // Same trail as opening a file from the customer page
    await prisma.auditLog.create({
      data: { userId, customerId: doc.customerId, loanId: doc.loanId, action: 'DOCUMENT_VIEWED', entity: 'Document', entityId: doc.id, ipAddress: ip },
    }).catch(() => {});
    return { url, expiresIn: config.s3.presignExpiry };
  }

  listByEntity(entityType, entityId, branchId) {
    return prisma.document.findMany({
      where: {
        entityType, entityId, deletedAt: null,
        ...(branchId && docInBranch(branchId)),
      },
      orderBy: { uploadedAt: 'desc' },
    });
  }

  async verify(id, userId) {
    const doc = await findActive(id);
    // Checking a file is a second pair of eyes: the person who uploaded it cannot verify it
    if (doc.uploadedBy === userId) throw new AppError('You cannot verify a document you uploaded', 403);
    return prisma.document.update({
      where: { id },
      data: { isVerified: true, verifiedAt: new Date(), verifiedBy: userId },
    });
  }

  async remove(id, userId) {
    await findActive(id);
    await prisma.document.update({
      where: { id },
      data: { deletedAt: new Date(), deletedBy: userId },
    });
  }
}

export default new DocumentService();
