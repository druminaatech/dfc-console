import { Router } from 'express';
import { randomUUID } from 'crypto';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import sharp from 'sharp';
import { z } from 'zod';
import prisma from '../../config/database.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { authenticateUser, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { canActOn } from '../../config/permissions.js';
import { uploadFile, deleteFile, getFileBuffer } from '../../services/storage.service.js';
import { sendProfileChangeApprovedEmail } from '../../services/email.service.js';
import smsService from '../sms/sms.service.js';

const router = Router();
router.use(authenticateUser);

const REVIEWERS = ['SUPER_ADMIN', 'ADMIN'];
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Photos only, 2 MB, memory storage (never touches disk)
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    PHOTO_TYPES[file.mimetype] ? cb(null, true) : cb(new AppError('Photo must be a JPEG, PNG or WebP image', 400)),
});

// Magic bytes: the client-supplied mimetype alone can be spoofed
const looksLikeImage = (b) =>
  (b[0] === 0xff && b[1] === 0xd8) ||
  (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') ||
  (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP');

/** Decodes and re-encodes: drops EXIF (GPS, camera) and anything smuggled after the image data. */
const reencodePhoto = async (buffer) => {
  try {
    return await sharp(buffer, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AppError('Invalid image file', 400);
  }
};

const otpLimiter = rateLimit({
  windowMs: 15 * 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `profile-otp:${req.user.id}`,
  message: { success: false, message: 'Too many OTP requests. Try again in 15 minutes.' },
});

// Each send is a paid SMS to any number the user types, so cap sends per user per day too
const otpDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60_000, max: 5, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `profile-otp-day:${req.user.id}`,
  message: { success: false, message: 'Too many OTP requests today. Try again tomorrow.' },
});

const bodySchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\d{10}$/, 'Phone must be 10 digits').or(z.literal('')),
  department: z.string().trim().max(100),
});
const phoneSchema = z.object({ phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number') });
const verifySchema = phoneSchema.extend({ otp: z.string().regex(/^\d{4,8}$/, 'Enter the OTP') });

const photoPathFor = (r) => (r.photoPath ? `/profile-requests/${r.id}/photo` : null);
const shape = (r, current) => ({
  id: r.id, status: r.status, name: r.name, phone: r.phone, department: r.designation,
  photoUrl: photoPathFor(r), rejectReason: r.rejectReason, createdAt: r.createdAt,
  ...(r.user ? { user: { id: r.user.id, name: r.user.name, email: r.user.email, role: r.user.role } } : {}),
  // Current values, so a reviewer sees old and new side by side
  ...(current ? { current: { name: current.name, phone: current.phone, department: current.designation, hasPhoto: !!current.photoPath } } : {}),
});

// OTP to the NEW number before a phone change can be submitted
router.post('/phone-otp', otpLimiter, otpDailyLimiter, validate(phoneSchema), asyncHandler(async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { phone: true } });
  if (me?.phone === req.body.phone) throw new AppError('This is already your phone number', 400);
  ApiResponse.success(res, await smsService.sendOtp(req.body.phone, req.user.id), 'OTP sent to the new number');
}));

router.post('/phone-otp/verify', otpLimiter, validate(verifySchema), asyncHandler(async (req, res) => {
  const { phone, otp } = req.body;
  const { verified } = await smsService.verifyOtp(phone, otp, req.user.id);
  if (!verified) throw new AppError('That OTP is not valid or has expired', 400);
  ApiResponse.success(res, { verified: true }, 'Number verified');
}));

// Submit a change request. Nothing on the user record changes until it is approved.
router.post('/', photoUpload.single('photo'), asyncHandler(async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) throw new AppError('Validation failed', 400, parsed.error.issues.map((e) => ({ field: e.path.join('.'), message: e.message })));
  const data = parsed.data;
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { name: true, phone: true, designation: true } });
  const photo = req.file;
  if (photo && !looksLikeImage(photo.buffer)) throw new AppError('Invalid image file', 400);

  const phoneChanged = (data.phone || null) !== me.phone;
  const changed = data.name !== me.name || phoneChanged ||
    (data.department || null) !== (me.designation || null) || !!photo;
  if (!changed) throw new AppError('No changes to submit', 400);
  if (phoneChanged && data.phone && !(await smsService.isVerified(req.user.id, data.phone))) {
    throw new AppError('Verify the new phone number with the OTP before submitting', 400);
  }

  if (await prisma.profileChangeRequest.findFirst({ where: { userId: req.user.id, status: 'PENDING' } })) {
    throw new AppError('You already have a request awaiting approval', 409);
  }

  const id = randomUUID();
  let photoPath = null;
  if (photo) {
    // Key is built from the request id + a fixed name; the client filename is never used.
    ({ key: photoPath } = await uploadFile(await reencodePhoto(photo.buffer), 'photo.webp', 'image/webp', `profiles/pending/${id}`));
  }
  const created = await prisma.profileChangeRequest.create({
    data: { id, userId: req.user.id, name: data.name, phone: data.phone || null, designation: data.department || null, photoPath },
  });
  ApiResponse.success(res, shape(created), 'Request submitted for approval', 201);
}));

// My latest request (so the UI can show pending / rejected state)
router.get('/mine', asyncHandler(async (req, res) => {
  const r = await prisma.profileChangeRequest.findFirst({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' } });
  ApiResponse.success(res, r ? shape(r) : null);
}));

// Reviewer queue: an Admin doesn't see Super Admins' requests
router.get('/', requireRole(...REVIEWERS), asyncHandler(async (req, res) => {
  const rows = await prisma.profileChangeRequest.findMany({
    where: { status: 'PENDING', ...(req.user.role === 'SUPER_ADMIN' ? {} : { user: { role: { not: 'SUPER_ADMIN' } } }) },
    orderBy: { createdAt: 'asc' }, take: 100,
    include: { user: { select: { id: true, name: true, email: true, role: true, phone: true, designation: true, photoPath: true } } },
  });
  ApiResponse.success(res, rows.map((r) => shape(r, r.user)));
}));

// Photo of a request, only for its owner or a reviewer allowed to see it. Never a public URL.
router.get('/:id/photo', asyncHandler(async (req, res) => {
  const r = await prisma.profileChangeRequest.findUnique({ where: { id: req.params.id }, include: { user: { select: { role: true } } } });
  const allowed = r?.photoPath && (r.userId === req.user.id || (REVIEWERS.includes(req.user.role) && canActOn(req.user.role, r.user.role)));
  if (!allowed) throw new AppError('Photo not found', 404);
  const body = await getFileBuffer(r.photoPath);
  res.set({
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="photo.webp"',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  res.send(body);
}));

const loadPending = async (id, reviewer) => {
  const r = await prisma.profileChangeRequest.findUnique({ where: { id }, include: { user: { select: { role: true } } } });
  if (!r || r.status !== 'PENDING') throw new AppError('Request not found or already reviewed', 404);
  if (r.userId === reviewer.id) throw new AppError('You cannot review your own request', 403);
  // Same answer as "not found": an Admin doesn't learn a Super Admin's request exists
  if (!canActOn(reviewer.role, r.user.role)) throw new AppError('Request not found or already reviewed', 404);
  return r;
};

router.post('/:id/approve', requireRole(...REVIEWERS), asyncHandler(async (req, res) => {
  const r = await loadPending(req.params.id, req.user);
  const before = await prisma.user.findUnique({ where: { id: r.userId }, select: { name: true, email: true, phone: true, designation: true, photoPath: true } });
  try {
    await prisma.$transaction([
      prisma.user.update({
        where: { id: r.userId },
        data: { name: r.name, phone: r.phone, designation: r.designation, ...(r.photoPath ? { photoPath: r.photoPath } : {}) },
      }),
      // updateMany + status guard makes a double-click / race a no-op instead of a double apply
      prisma.profileChangeRequest.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'APPROVED', reviewedBy: req.user.id, reviewedAt: new Date() } }),
      prisma.auditLog.create({ data: { userId: req.user.id, action: 'PROFILE_CHANGE_APPROVED', entity: 'User', entityId: r.userId, oldValues: { name: before.name, phone: before.phone, designation: before.designation, photoPath: before.photoPath }, newValues: { name: r.name, phone: r.phone, designation: r.designation, photoPath: r.photoPath }, ipAddress: req.ip } }),
    ]);
  } catch (e) {
    if (e.code === 'P2002') throw new AppError('That phone number is already used by another account', 409);
    throw e;
  }
  if (r.photoPath && before.photoPath) deleteFile(before.photoPath).catch(() => {});
  // To the address on file, so the owner hears about it even if someone else used their account
  const fields = [
    before.name !== r.name && 'name',
    (before.phone || null) !== (r.phone || null) && 'phone number',
    (before.designation || null) !== (r.designation || null) && 'department',
    r.photoPath && 'photo',
  ].filter(Boolean);
  sendProfileChangeApprovedEmail({ to: before.email, name: r.name, fields }).catch(() => {});
  ApiResponse.success(res, null, 'Request approved');
}));

router.post('/:id/reject', requireRole(...REVIEWERS), validate(z.object({ reason: z.string().trim().max(300).optional() })), asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const r = await loadPending(req.params.id, req.user);
  await prisma.profileChangeRequest.updateMany({
    where: { id: r.id, status: 'PENDING' },
    data: { status: 'REJECTED', reviewedBy: req.user.id, reviewedAt: new Date(), rejectReason: reason || null },
  });
  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'PROFILE_CHANGE_REJECTED', entity: 'User', entityId: r.userId, ipAddress: req.ip, newValues: { requestId: r.id, reason: reason || null } },
  }).catch(() => {});
  if (r.photoPath) deleteFile(r.photoPath).catch(() => {});
  ApiResponse.success(res, null, 'Request rejected');
}));

export default router;
