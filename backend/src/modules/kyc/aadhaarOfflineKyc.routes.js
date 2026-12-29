import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { parseAadhaarXml } from './aadhaarXmlParser.service.js';
import offlineKycService from './aadhaarOfflineKyc.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import config from '../../config/env.js';

const router = Router();

// ── Multer — memory storage only, XML files, max 2 MB ────────────────────────
const xmlUpload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['text/xml', 'application/xml', 'application/octet-stream'];
    // Both the extension and a plausible MIME type are required
    const isXmlExt = file.originalname?.toLowerCase().endsWith('.xml');
    if (allowed.includes(file.mimetype) && isXmlExt) {
      cb(null, true);
    } else {
      cb(new AppError(`Only XML files are accepted (received ${file.mimetype})`, 400));
    }
  },
});

// ── Rate limiter — tighter than global (KYC uploads are sensitive) ────────────
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.isProduction ? 5 : 50,
  // Per user only: adding req.ip let one user dodge the limit by rotating IPs
  keyGenerator: (req) => `kyc:offline:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { success: false, message: 'Too many KYC upload attempts. Please try again in 15 minutes.' },
  skip: () => !config.isProduction,
});

// Map multer failures (e.g. file too large) to 4xx instead of a generic 500
const uploadSingle = (req, res, next) =>
  xmlUpload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return next(new AppError(err.message, err.code === 'LIMIT_FILE_SIZE' ? 413 : 400));
    }
    next(err);
  });

const idParamSchema = z.object({ id: z.string().uuid('id must be a valid UUID') });
const checkId = (req, _res, next) => {
  if (!idParamSchema.safeParse(req.params).success) return next(new AppError('id must be a valid UUID', 400));
  next();
};

// ── Validation schema for upload body ─────────────────────────────────────────
const uploadBodySchema = z.object({
  customerId:   z.string().uuid('customerId must be a valid UUID'),
  // multipart form fields are always strings
  consentGiven: z.literal('true', {
    error: 'consentGiven must be true — explicit consent is required',
  }),
});

// ── All routes require authentication + customer-update permission ─────────────
router.use(authenticateUser, requirePermission(PERMISSIONS.CUSTOMER_UPDATE));

// ── POST /api/v1/kyc/offline/upload ──────────────────────────────────────────
router.post(
  '/offline/upload',
  uploadLimiter,
  uploadSingle,
  validate(uploadBodySchema),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError('No file uploaded. Use field name "file".', 400);

    // Parse XML entirely in memory — buffer is discarded after this call
    const parsed = parseAadhaarXml(req.file.buffer);

    const record = await offlineKycService.save({
      customerId:  req.body.customerId,
      parsed,
      consentGiven: true,
      uploadedBy:  req.user.id,
    });

    // Never include photo in upload response
    ApiResponse.success(res, record, 'Aadhaar offline KYC uploaded and verified', 201);
  }),
);

// ── GET /api/v1/kyc/offline/:id ───────────────────────────────────────────────
router.get(
  '/offline/:id',
  checkId,
  asyncHandler(async (req, res) => {
    const record = await offlineKycService.getById(req.params.id, req.user.id);
    ApiResponse.success(res, record, 'KYC record fetched');
  }),
);

// ── GET /api/v1/kyc/offline/:id/photo ────────────────────────────────────────
router.get(
  '/offline/:id/photo',
  checkId,
  asyncHandler(async (req, res) => {
    const photoBuffer = await offlineKycService.getPhoto(req.params.id, req.user.id);
    res.set({
      'Content-Type':        'image/jpeg',
      'Content-Length':      photoBuffer.length,
      'Cache-Control':       'no-store',
      'Content-Disposition': 'inline',
    });
    res.send(photoBuffer);
  }),
);

export default router;
