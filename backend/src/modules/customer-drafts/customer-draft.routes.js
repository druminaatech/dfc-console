import { Router } from 'express';
import { z } from 'zod';
import path from 'path';
import { rateLimit } from 'express-rate-limit';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { upload } from '../../middlewares/upload.js';
import { idempotency } from '../../middlewares/idempotency.js';
import { sha256 } from '../../utils/encryption.js';
import AppError from '../../utils/appError.js';
import ApiResponse from '../../utils/apiResponse.js';
import asyncHandler from '../../utils/asyncHandler.js';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import * as ctrl from './customer-draft.controller.js';
import draftService, { safeDraft, findDuplicate } from './customer-draft.service.js';
import { customerFileKey, uploadToS3, getPresignedUrl } from './draft-files.js';

const router = Router();
router.use(authenticateUser);
router.use(requirePermission(PERMISSIONS.CUSTOMER_CREATE));

// Rate limiter for upload endpoints (stricter)
const uploadLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => !config.isProduction,
  message: { success: false, message: 'Too many upload requests. Please slow down.' },
});

// Before the OTP is sent: is this mobile already a customer's? Says the same as the duplicate check on save.
// Limited, so it cannot be used to look up who owns a list of numbers.
const mobileCheckLimiter = rateLimit({
  windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false, skip: () => !config.isProduction,
  message: { success: false, message: 'Too many mobile checks. Please wait a minute.' },
});
router.get('/check-mobile', mobileCheckLimiter, asyncHandler(async (req, res) => {
  const mobile = String(req.query.mobile ?? '');
  if (!/^[6-9]\d{9}$/.test(mobile)) throw new AppError('Enter a valid 10-digit Indian mobile number', 400);
  const dup = await findDuplicate({ mobile });
  ApiResponse.success(res, {
    taken: !!dup,
    message: dup ? `This mobile number already belongs to ${dup.match.name} (${dup.match.appNo}). Enter a different mobile number.` : null,
  });
}));

// ── Draft CRUD ────────────────────────────────────────────────────────────────
router.post('/', ctrl.createDraft);
router.get('/', ctrl.listDrafts);
router.get('/:draftId', ctrl.getDraft);
router.get('/:draftId/aadhaar', ctrl.revealAadhaar);
router.delete('/:draftId', ctrl.deleteDraft);

// ── Photo upload ──────────────────────────────────────────────────────────────
router.post(
  '/:draftId/photo',
  uploadLimiter,
  upload.single('photo'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError('Photo file is required', 400);

    // Validate file signature (magic bytes)
    const buf = req.file.buffer;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (!isJpeg && !isPng) throw new AppError('Only JPEG and PNG images are allowed', 400);

    const current = await draftService.getById(req.params.draftId, req.user.id);
    const name = path.extname(req.file.originalname) ? req.file.originalname : `${req.file.originalname}${isJpeg ? '.jpg' : '.png'}`;
    const key = customerFileKey(current.draftNo, 'photo', name);
    await uploadToS3(req.file.buffer, key, req.file.mimetype);

    const draft = await draftService.savePhoto(req.params.draftId, req.user.id, key);
    const url = await getPresignedUrl(key);
    ApiResponse.success(res, { photoKey: key, photoUrl: url, draft: safeDraft(draft) }, 'Photo uploaded');
  })
);

// ── Document upload ───────────────────────────────────────────────────────────
const ALLOWED_DOC_TYPES = [
  'AADHAAR', 'PAN', 'PHOTO', 'SIGNATURE', 'INCOME_PROOF', 'ADDRESS_PROOF',
  'BANK_STATEMENT', 'BANK_PROOF', 'SALARY_SLIP', 'ITR', 'FORM_16', 'AGREEMENT', 'OTHER',
];

const ALLOWED_OWNERS = ['CUSTOMER', 'NOMINEE_1', 'NOMINEE_2', 'GUARANTOR_1', 'GUARANTOR_2', 'OTHER'];

const docUploadSchema = z.object({
  documentType: z.enum(ALLOWED_DOC_TYPES),
  entityOwner: z.enum(ALLOWED_OWNERS).default('CUSTOMER'),
});

router.post(
  '/:draftId/documents',
  uploadLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError('File is required', 400);

    const parsed = docUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('Validation failed', 400, parsed.error.issues);
    }

    // Validate file signature
    const buf = req.file.buffer;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isPdf = buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
    if (!isJpeg && !isPng && !isPdf) {
      throw new AppError('Only JPEG, PNG, and PDF files are allowed', 400);
    }

    const { documentType, entityOwner } = parsed.data;
    const current = await draftService.getById(req.params.draftId, req.user.id);
    // Customer's own papers sit in docs/; nominee and guarantor papers get a subfolder (docs/nominee-1/)
    const sub = entityOwner === 'CUSTOMER' ? 'docs' : `docs/${entityOwner.toLowerCase().replace('_', '-')}`;
    const key = customerFileKey(current.draftNo, sub, req.file.originalname);
    const checksum = sha256(req.file.buffer);

    // Duplicate prevention: check same checksum for this draft
    const existing = await prisma.document.findFirst({
      where: {
        customerDraftId: req.params.draftId,
        checksum,
        deletedAt: null,
      },
    });
    if (existing) throw new AppError('This file has already been uploaded', 409);

    await uploadToS3(req.file.buffer, key, req.file.mimetype);

    const doc = await prisma.document.create({
      data: {
        entityType: 'DRAFT',
        entityId: req.params.draftId,
        customerDraftId: req.params.draftId,
        documentType,
        category: entityOwner,
        fileName: key,
        originalName: req.file.originalname,
        filePath: key,
        fileSize: req.file.size,
        mimeType: req.file.mimetype,
        checksum,
        uploadedBy: req.user.id,
      },
    });

    ApiResponse.success(res, doc, 'Document uploaded', 201);
  })
);

router.delete(
  '/:draftId/documents/:documentId',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({
      where: { id: req.params.documentId, customerDraftId: req.params.draftId, deletedAt: null },
    });
    if (!doc) throw new AppError('Document not found', 404);
    await prisma.document.update({
      where: { id: req.params.documentId },
      data: { deletedAt: new Date(), deletedBy: req.user.id },
    });
    ApiResponse.success(res, null, 'Document removed');
  })
);

// ── Presigned URL for document preview ───────────────────────────────────────
router.get(
  '/:draftId/documents/:documentId/url',
  asyncHandler(async (req, res) => {
    const doc = await prisma.document.findFirst({
      where: { id: req.params.documentId, customerDraftId: req.params.draftId, deletedAt: null },
    });
    if (!doc) throw new AppError('Document not found', 404);
    const url = await getPresignedUrl(doc.filePath);
    ApiResponse.success(res, { url }, 'Presigned URL generated');
  })
);

// ── Step saves ────────────────────────────────────────────────────────────────
router.put('/:draftId/step/:step', ctrl.updateStep);

// ── Preview & Submit ──────────────────────────────────────────────────────────
router.get('/:draftId/preview', ctrl.getPreview);
router.post('/:draftId/submit', idempotency('customer-submit'), ctrl.submitDraft);

export default router;
