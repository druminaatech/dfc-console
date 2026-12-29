import { Router } from 'express';
import { z } from 'zod';
import argon2 from 'argon2';
import prisma from '../../config/database.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { authenticateUser, requirePermission, requireRole } from '../../middlewares/auth.js';
import { PERMISSIONS, canActOn } from '../../config/permissions.js';
import { branchOf } from '../../utils/branchScope.js';
import { revokeSessions } from '../auth/session.service.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { sendEmployeeWelcomeEmail } from '../../services/email.service.js';
import sms from '../sms/sms.service.js';
import { generateEmployeeCode, generateTempPassword } from '../../utils/idGenerator.js';
import { upload } from '../../middlewares/upload.js';
import { encrypt, decrypt, maskAadhaar } from '../../utils/encryption.js';
import { logger } from '../../utils/logger.js';
import { uploadFile, getPresignedUrl } from '../../services/storage.service.js';
import { assertAdult } from '../../utils/age.js';
import { aadhaarTaken } from './aadhaar.js';

const router = Router();
router.use(authenticateUser);

// ── Validation schemas ────────────────────────────────────────────────────────
const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const panRegex  = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const baseSchema = z.object({
  branchId:       z.string().uuid('Invalid branch').optional().or(z.literal('')),
  name:           z.string().min(2, 'Name must be at least 2 characters').max(100),
  phone:          z.string().regex(/^\d{10}$/, 'Mobile must be exactly 10 digits').optional().or(z.literal('')),
  designation:    z.string().max(100).optional().or(z.literal('')),
  // Super Admin is never given here. MANAGER, EMPLOYEE and USER are older roles, still valid for existing staff.
  // The frontend offers the same list (frontend/lib/roles.ts).
  role:           z.enum([
    'ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'ACCOUNTANT', 'COLLECTION_AGENT', 'VIEWER',
    'MANAGER', 'EMPLOYEE', 'USER',
  ]).default('EMPLOYEE'),
  // Personal
  dob:            z.string().optional().or(z.literal('')),
  email:          z.string().email('Invalid email format').optional().or(z.literal('')),
  fatherName:     z.string().max(100).optional().or(z.literal('')),
  nationality:    z.string().max(60).optional().or(z.literal('')),
  // Joining
  joiningDate:    z.string().optional().or(z.literal('')),
  refPhone:       z.string().regex(/^\d{10}$/, 'Reference mobile must be 10 digits').optional().or(z.literal('')),
  stateId:        z.string().max(100).optional().or(z.literal('')),
  cityId:         z.string().max(100).optional().or(z.literal('')),
  areaId:         z.string().max(100).optional().or(z.literal('')),
  address:        z.string().max(500).optional().or(z.literal('')),
  pincode:        z.string().regex(/^[1-9]\d{5}$/, 'PIN code must be 6 digits').optional().or(z.literal('')),
  // Bank
  bankAccountNo:  z.string().max(30).optional().or(z.literal('')),
  confirmBankAccountNo: z.string().max(30).optional().or(z.literal('')),
  bankHolderName: z.string().max(100).optional().or(z.literal('')),
  bankName:       z.string().max(100).optional().or(z.literal('')),
  bankBranch:     z.string().max(100).optional().or(z.literal('')),
  bankIfsc:       z.string().regex(ifscRegex, 'Invalid IFSC code format').optional().or(z.literal('')),
  // KYC
  pan:            z.string().regex(panRegex, 'Invalid PAN format').optional().or(z.literal('')),
  aadhaar:        z.string().regex(/^\d{12}$/, 'Aadhaar must be exactly 12 digits').optional().or(z.literal('')),
  // Draft flag
  isDraft:        z.boolean().optional(),
});

const bankMatchRefine = (data) => {
  if (data.bankAccountNo && data.confirmBankAccountNo) {
    return data.bankAccountNo === data.confirmBankAccountNo;
  }
  return true;
};

const createSchema = baseSchema.refine(bankMatchRefine, {
  message: 'Bank account numbers do not match',
  path: ['confirmBankAccountNo'],
});

const updateSchema = baseSchema.partial().refine(bankMatchRefine, {
  message: 'Bank account numbers do not match',
  path: ['confirmBankAccountNo'],
});

// ── Role rules ────────────────────────────────────────────────────────────────
// employee.create / employee.update are held by managers, so the role they may hand out must be limited here.
const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN'];
/**
 * @param actor     req.user
 * @param newRole   role in the request (undefined when not being changed)
 * @param existing  the employee being edited (omit on create)
 */
export function assertCanSetRole(actor, newRole, existing) {
  const isAdmin = ADMIN_ROLES.includes(actor.role);
  if (newRole === 'ADMIN' && !isAdmin) throw new AppError('Only an admin can assign the ADMIN role', 403);
  if (existing) {
    if (ADMIN_ROLES.includes(existing.role) && !isAdmin) throw new AppError('Only an admin can edit an admin account', 403);
    if (existing.role === 'SUPER_ADMIN' && actor.role !== 'SUPER_ADMIN') throw new AppError('Only a super admin can edit a super admin account', 403);
    if (existing.id === actor.id && newRole && newRole !== actor.role) throw new AppError('You cannot change your own role', 403);
  }
}

/** Staff other than admins must belong to a branch (a user with no branch sees every branch), and branch staff can only use their own. */
export function assertCanSetBranch(actor, role, branchId) {
  if (!ADMIN_ROLES.includes(role) && !branchId) throw new AppError('Choose a branch for this employee', 422);
  const own = branchOf(actor);
  if (own && branchId !== own) throw new AppError('You can only add employees to your own branch', 403);
}

/** An employee the caller may see: outside the caller's branch answers 404, as if it did not exist. */
async function findEmployee(actor, id) {
  const branchId = branchOf(actor);
  const emp = await prisma.user.findFirst({ where: { id, deletedAt: null, ...(branchId && { branchId }) } });
  if (!emp) throw new AppError('Employee not found', 404);
  return emp;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const parseOptionalDate = (v) => (v && v.trim() ? new Date(v) : undefined);
const cleanOptional    = (v) => (v && v.trim() ? v.trim() : null);

const buildData = (body) => ({
  branchId:       cleanOptional(body.branchId),
  name:           body.name?.trim(),
  phone:          cleanOptional(body.phone),
  designation:    cleanOptional(body.designation),
  role:           body.role || 'EMPLOYEE',
  dob:            parseOptionalDate(body.dob),
  fatherName:     cleanOptional(body.fatherName),
  nationality:    cleanOptional(body.nationality) || 'Indian',
  joiningDate:    parseOptionalDate(body.joiningDate),
  refPhone:       cleanOptional(body.refPhone),
  stateId:        cleanOptional(body.stateId),
  cityId:         cleanOptional(body.cityId),
  areaId:         cleanOptional(body.areaId),
  address:        cleanOptional(body.address),
  pincode:        cleanOptional(body.pincode),
  bankAccountNo:  cleanOptional(body.bankAccountNo) ? encrypt(body.bankAccountNo.trim()) : null,
  bankHolderName: cleanOptional(body.bankHolderName),
  bankName:       cleanOptional(body.bankName),
  bankBranch:     cleanOptional(body.bankBranch),
  bankIfsc:       cleanOptional(body.bankIfsc),
  pan:            cleanOptional(body.pan),
  aadhaar:        cleanOptional(body.aadhaar) ? encrypt(body.aadhaar.trim()) : null,
});

// Strip sensitive fields before returning to client
const sanitizeEmployee = (emp) => {
  if (!emp) return emp;
  return {
    ...emp,
    bankAccountNo: emp.bankAccountNo ? `XXXX${decrypt(emp.bankAccountNo).slice(-4)}` : null,
    aadhaar:       emp.aadhaar ? maskAadhaar(decrypt(emp.aadhaar)) : null,
    // Never expose password or refreshToken
    password:      undefined,
    refreshToken:  undefined,
  };
};

// ── Select fields returned to client ─────────────────────────────────────────
const empSelect = {
  id: true, name: true, email: true, phone: true, role: true, designation: true,
  branchId: true, employeeCode: true, isActive: true, lastLoginAt: true, createdAt: true,
  photoPath: true,
  dob: true, fatherName: true, nationality: true,
  joiningDate: true, refPhone: true, stateId: true, cityId: true, areaId: true, address: true, pincode: true,
  bankAccountNo: true, bankHolderName: true, bankName: true, bankBranch: true, bankIfsc: true,
  pan: true, aadhaar: true,
  // Notification delivery status
  credentialEmailSent:    true,
  credentialSmsSent:      true,
  credentialWhatsappSent: true,
};

// ── Fire-and-forget credential notifications ──────────────────────────────────
const sendCredentials = async ({ emp, loginEmail, plainPassword, branchName, empId }) => {
  let emailSent    = false;
  let smsSent      = false;
  const whatsappSent = false;

  try {
    await sendEmployeeWelcomeEmail({
      to: loginEmail, name: emp.name, email: loginEmail,
      password: plainPassword, designation: emp.designation,
      employeeCode: emp.employeeCode, branchName,
    });
    emailSent = true;
  } catch (err) {
    logger.warn({ err, empId }, 'Employee welcome email failed');
  }

  if (emp.phone) {
    smsSent = !!(await sms.notify('EMPLOYEE_CREDENTIALS', {
      phone: emp.phone, variables: { loginId: loginEmail, password: plainPassword },
      idempotencyKey: `employee:${empId}:CREDENTIALS:${Date.now()}`, refType: 'EMPLOYEE', refId: empId,
    }));
  }

  // Update delivery status (non-blocking)
  await prisma.user.update({
    where: { id: empId },
    data: { credentialEmailSent: emailSent, credentialSmsSent: smsSent, credentialWhatsappSent: whatsappSent },
  }).catch(() => {});

  return { emailSent, smsSent, whatsappSent };
};

// ── List ──────────────────────────────────────────────────────────────────────
router.get('/', requirePermission(PERMISSIONS.EMPLOYEE_VIEW), asyncHandler(async (req, res) => {
  const { skip, take, page, limit } = paginate(req.query);
  const where = { deletedAt: null };
  const ownBranch = branchOf(req.user);
  if (ownBranch || req.query.branchId) where.branchId = ownBranch || req.query.branchId;
  if (req.query.role)     where.role = req.query.role;
  if (req.query.isActive !== undefined && req.query.isActive !== '') {
    where.isActive = req.query.isActive === 'true';
  }
  if (req.query.search) {
    where.OR = [
      { name:         { contains: req.query.search, mode: 'insensitive' } },
      { email:        { contains: req.query.search, mode: 'insensitive' } },
      { employeeCode: { contains: req.query.search, mode: 'insensitive' } },
      { phone:        { contains: req.query.search } },
    ];
  }
  const [employees, total] = await Promise.all([
    prisma.user.findMany({ where, skip, take, select: empSelect, orderBy: { createdAt: 'desc' } }),
    prisma.user.count({ where }),
  ]);
  const withPhoto = await Promise.all(employees.map(async (e) => ({
    ...sanitizeEmployee(e),
    photoUrl: e.photoPath ? await getPresignedUrl(e.photoPath).catch(() => null) : null,
  })));
  ApiResponse.paginated(
    res,
    withPhoto,
    paginationMeta(total, page, limit),
    'Employees fetched',
  );
}));

// ── Preview next employee code ───────────────────────────────────────────────
router.get('/next-code', requirePermission(PERMISSIONS.EMPLOYEE_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, { code: await generateEmployeeCode() }, 'Next employee code');
}));

// ── Get one ───────────────────────────────────────────────────────────────────
router.get('/:id', requirePermission(PERMISSIONS.EMPLOYEE_VIEW), asyncHandler(async (req, res) => {
  await findEmployee(req.user, req.params.id);
  const emp = await prisma.user.findFirst({ where: { id: req.params.id, deletedAt: null }, select: empSelect });
  const photoUrl = emp.photoPath ? await getPresignedUrl(emp.photoPath).catch(() => null) : null;
  ApiResponse.success(res, { ...sanitizeEmployee(emp), photoUrl }, 'Employee fetched');
}));

// ── Reveal full Aadhaar (sensitive: update permission only, every reveal is logged) ──
router.get('/:id/aadhaar', requirePermission(PERMISSIONS.EMPLOYEE_UPDATE), asyncHandler(async (req, res) => {
  const emp = await findEmployee(req.user, req.params.id);
  assertCanSetRole(req.user, undefined, emp);
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'AADHAAR_REVEALED', entity: 'User', entityId: emp.id, ipAddress: req.ip } });
  ApiResponse.success(res, { aadhaar: emp.aadhaar ? decrypt(emp.aadhaar) : null }, 'Aadhaar fetched');
}));

// ── Create (multipart/form-data for photo + KYC docs) ────────────────────────
router.post(
  '/',
  requirePermission(PERMISSIONS.EMPLOYEE_CREATE),
  upload.fields([
    { name: 'photo',       maxCount: 1 },
    { name: 'panDoc',      maxCount: 1 },
    { name: 'aadhaarDoc',  maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const files = req.files || {};

    // Parse and validate body
    const parsed = createSchema.safeParse({
      ...req.body,
      isDraft: req.body.isDraft === 'true',
    });
    if (!parsed.success) {
      const messages = parsed.error.issues.map(e => `${e.path.join('.')}: ${e.message}`).join('; ');
      throw new AppError(messages, 422);
    }
    const body = parsed.data;
    assertCanSetRole(req.user, body.role);
    assertCanSetBranch(req.user, body.role, cleanOptional(body.branchId));
    assertAdult(body.dob, 'Employee');

    if (body.phone && body.phone.trim() && !(await sms.isVerified(req.user.id, body.phone))) {
      throw new AppError('Verify the mobile number with OTP', 400);
    }

    // ── Duplicate checks ──────────────────────────────────────────────────────
    if (body.phone && body.phone.trim()) {
      const dup = await prisma.user.findFirst({ where: { phone: body.phone.trim(), deletedAt: null } });
      if (dup) throw new AppError('Mobile number is already registered to another employee', 409);
    }
    if (body.email && body.email.trim()) {
      const dup = await prisma.user.findFirst({ where: { email: body.email.trim(), deletedAt: null } });
      if (dup) throw new AppError('Email address is already registered', 409);
    }
    if (body.pan && body.pan.trim()) {
      const dup = await prisma.user.findFirst({ where: { pan: body.pan.trim().toUpperCase(), deletedAt: null } });
      if (dup) throw new AppError('PAN number is already registered', 409);
    }
    if (body.aadhaar && body.aadhaar.trim()) {
      // Compare encrypted values — encrypt the incoming value and check
      if (await aadhaarTaken(body.aadhaar)) throw new AppError('Aadhaar number is already registered', 409);
    }

    // ── Auto-generate employee code ───────────────────────────────────────────
    const employeeCode = await generateEmployeeCode();

    // ── Resolve login email ───────────────────────────────────────────────────
    let loginEmail = body.email?.trim() || null;
    if (!loginEmail) {
      const domain = process.env.COMPANY_EMAIL_DOMAIN || 'dadafinance.com';
      const slug   = body.name.toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '');
      const base   = `${slug}@${domain}`;
      const exists = await prisma.user.findUnique({ where: { email: base } });
      loginEmail   = exists ? `${slug}.${employeeCode.toLowerCase()}@${domain}` : base;
    }

    // ── Handle photo: file upload OR pre-uploaded URL from PhotoCapture ─────
    let photoPath = null;
    const photoFile = files.photo?.[0];
    if (photoFile) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.mimetype)) {
        throw new AppError('Photo must be JPG, PNG, or WEBP', 422);
      }
      if (photoFile.size > 5 * 1024 * 1024) {
        throw new AppError('Photo must be under 5 MB', 422);
      }
      const { key } = await uploadFile(photoFile.buffer, photoFile.originalname, photoFile.mimetype, 'employees/photos');
      photoPath = key;
    } else if (req.body.photoUrl) {
      // photoUrl is already an S3 key from PhotoCapture
      photoPath = req.body.photoUrl;
    }

    // ── Handle KYC document uploads ───────────────────────────────────────────
    const saveDoc = async (file) => {
      if (!file) return null;
      const { key } = await uploadFile(file.buffer, file.originalname, file.mimetype, 'employees/kyc');
      return key;
    };
    const panDocPath     = await saveDoc(files.panDoc?.[0]);
    const aadhaarDocPath = await saveDoc(files.aadhaarDoc?.[0]);

    // ── Generate password ─────────────────────────────────────────────────────
    const plainPassword = generateTempPassword();
    const hashed        = await argon2.hash(plainPassword);

    // ── Database transaction ──────────────────────────────────────────────────
    const dataPayload = buildData(body);

    const emp = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          ...dataPayload,
          email:        loginEmail,
          employeeCode,
          password:     hashed,
          photoPath,
          pan:          body.pan ? body.pan.trim().toUpperCase() : null,
          mustChangePassword: true,
          credentialEmailSent: false,
          credentialSmsSent:   false,
          createdBy:    req.user.id,
        },
        select: empSelect,
      });

      // Store KYC document paths in Document table if paths exist
      const docInserts = [];
      if (panDocPath) {
        docInserts.push(tx.document.create({
          data: {
            entityType:   'EMPLOYEE',
            entityId:     created.id,
            documentType: 'PAN',
            fileName:     panDocPath.split('/').pop(),
            originalName: files.panDoc[0].originalname,
            filePath:     panDocPath,
            fileSize:     files.panDoc[0].size,
            mimeType:     files.panDoc[0].mimetype,
            uploadedBy:   req.user.id,
          },
        }));
      }
      if (aadhaarDocPath) {
        docInserts.push(tx.document.create({
          data: {
            entityType:   'EMPLOYEE',
            entityId:     created.id,
            documentType: 'AADHAAR',
            fileName:     aadhaarDocPath.split('/').pop(),
            originalName: files.aadhaarDoc[0].originalname,
            filePath:     aadhaarDocPath,
            fileSize:     files.aadhaarDoc[0].size,
            mimeType:     files.aadhaarDoc[0].mimetype,
            uploadedBy:   req.user.id,
          },
        }));
      }
      if (docInserts.length) await Promise.all(docInserts);

      return created;
    });

    // ── Resolve branch name for email ─────────────────────────────────────────
    const branchName = emp.branchId
      ? (await prisma.branch.findUnique({ where: { id: emp.branchId }, select: { name: true } }))?.name
      : undefined;

    // ── Send credentials (non-blocking, status tracked) ───────────────────────
    const { emailSent, smsSent, whatsappSent } = await sendCredentials({
      emp, loginEmail, plainPassword, branchName, empId: emp.id,
    });

    ApiResponse.success(res, {
      ...sanitizeEmployee(emp),
      generatedEmail:         loginEmail,
      credentialEmailSent:    emailSent,
      credentialSmsSent:      smsSent,
      credentialWhatsappSent: whatsappSent,
    }, 'Employee created successfully', 201);
  }),
);

// ── Update ────────────────────────────────────────────────────────────────────
router.put(
  '/:id',
  requirePermission(PERMISSIONS.EMPLOYEE_UPDATE),
  upload.fields([
    { name: 'photo',      maxCount: 1 },
    { name: 'panDoc',     maxCount: 1 },
    { name: 'aadhaarDoc', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const existing = await findEmployee(req.user, req.params.id);

    const files  = req.files || {};
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.issues.map(e => e.message).join(', '), 422);
    }
    const body = parsed.data;
    assertCanSetRole(req.user, body.role, existing);
    assertCanSetBranch(
      req.user,
      body.role ?? existing.role,
      body.branchId !== undefined ? cleanOptional(body.branchId) : existing.branchId,
    );
    if (body.dob) assertAdult(body.dob, 'Employee');

    // Duplicate checks (exclude self)
    if (body.phone && body.phone.trim() && body.phone !== existing.phone) {
      if (!(await sms.isVerified(req.user.id, body.phone))) throw new AppError('Verify the new mobile number with OTP', 400);
      const dup = await prisma.user.findFirst({
        where: { phone: body.phone.trim(), deletedAt: null, NOT: { id: req.params.id } },
      });
      if (dup) throw new AppError('Mobile number is already registered', 409);
    }
    if (body.pan && body.pan.trim() && body.pan.toUpperCase() !== existing.pan) {
      const dup = await prisma.user.findFirst({
        where: { pan: body.pan.trim().toUpperCase(), deletedAt: null, NOT: { id: req.params.id } },
      });
      if (dup) throw new AppError('PAN number is already registered', 409);
    }
    if (body.aadhaar && body.aadhaar.trim() && (await aadhaarTaken(body.aadhaar, req.params.id))) {
      throw new AppError('Aadhaar number is already registered', 409);
    }

    // Handle new photo
    let photoPath = existing.photoPath;
    const photoFile = files.photo?.[0];
    if (photoFile) {
      const { key } = await uploadFile(photoFile.buffer, photoFile.originalname, photoFile.mimetype, 'employees/photos');
      photoPath = key;
    } else if (req.body.photoUrl) {
      // photoUrl is already an S3 key from PhotoCapture
      photoPath = req.body.photoUrl;
    }

    const dataPayload = buildData(body);
    // Remove undefined keys so we don't overwrite with null unintentionally
    const updatePayload = {};
    Object.entries(dataPayload).forEach(([k, v]) => {
      if (v !== undefined && body[k] !== undefined) updatePayload[k] = v;
    });
    if (body.pan) updatePayload.pan = body.pan.trim().toUpperCase();

    const emp = await prisma.user.update({
      where: { id: req.params.id },
      data:  { ...updatePayload, photoPath },
      select: empSelect,
    });

    ApiResponse.success(res, sanitizeEmployee(emp), 'Employee updated successfully');
  }),
);

// ── Resend credentials ────────────────────────────────────────────────────────
router.post('/:id/resend-credentials', requirePermission(PERMISSIONS.EMPLOYEE_UPDATE), asyncHandler(async (req, res) => {
  const emp = await findEmployee(req.user, req.params.id);
  assertCanSetRole(req.user, undefined, emp); // a manager must not reset an admin's password

  const channel = req.body.channel; // 'email' | 'whatsapp' | 'sms' | undefined (all)

  // Generate a new temp password
  const plainPassword = generateTempPassword();
  const hashed        = await argon2.hash(plainPassword);

  await prisma.user.update({
    where: { id: req.params.id },
    data:  { password: hashed, mustChangePassword: true },
  });

  const branchName = emp.branchId
    ? (await prisma.branch.findUnique({ where: { id: emp.branchId }, select: { name: true } }))?.name
    : undefined;

  let emailSent = false, smsSent = false;
  const whatsappSent = false;

  if (!channel || channel === 'email') {
    try {
      await sendEmployeeWelcomeEmail({
        to: emp.email, name: emp.name, email: emp.email,
        password: plainPassword, designation: emp.designation,
        employeeCode: emp.employeeCode, branchName,
      });
      emailSent = true;
    } catch (err) { logger.warn({ err, empId: emp.id }, 'Resend email failed'); }
  }

  if (emp.phone && (!channel || channel === 'sms')) {
    smsSent = !!(await sms.notify('EMPLOYEE_CREDENTIALS', {
      phone: emp.phone, variables: { loginId: emp.email, password: plainPassword },
      idempotencyKey: `employee:${emp.id}:CREDENTIALS:${Date.now()}`, refType: 'EMPLOYEE', refId: emp.id,
    }));
  }

  await prisma.user.update({
    where: { id: emp.id },
    data: { credentialEmailSent: emailSent, credentialSmsSent: smsSent, credentialWhatsappSent: whatsappSent },
  }).catch(() => {});

  ApiResponse.success(res, { emailSent, smsSent, whatsappSent }, 'Credentials resent successfully');
}));

// ── Toggle active ─────────────────────────────────────────────────────────────
/** Rules shared by deactivate and delete. */
async function assertCanRemove(actor, emp) {
  if (emp.id === actor.id) throw new AppError('You cannot deactivate or delete your own account', 400);
  if (!canActOn(actor.role, emp.role)) throw new AppError('Only a super admin can change a super admin account', 403);
  if (emp.role === 'SUPER_ADMIN' && emp.isActive) {
    const count = await prisma.user.count({ where: { role: 'SUPER_ADMIN', isActive: true, deletedAt: null } });
    if (count <= 1) throw new AppError('Cannot remove the last active SUPER_ADMIN', 400);
  }
}

router.patch('/:id/toggle', requireRole('SUPER_ADMIN', 'ADMIN'), asyncHandler(async (req, res) => {
  const emp = await findEmployee(req.user, req.params.id);
  if (emp.isActive) await assertCanRemove(req.user, emp);
  else if (!canActOn(req.user.role, emp.role)) throw new AppError('Only a super admin can change a super admin account', 403);
  const updated = await prisma.user.update({
    where: { id: req.params.id },
    data:  { isActive: !emp.isActive },
    select: empSelect,
  });
  ApiResponse.success(res, sanitizeEmployee(updated), 'Employee status toggled');
}));

// ── Delete (soft: the account is closed but its audit trail and history stay) ──
router.delete('/:id', requirePermission(PERMISSIONS.EMPLOYEE_DELETE), asyncHandler(async (req, res) => {
  const emp = await findEmployee(req.user, req.params.id);
  assertCanSetRole(req.user, undefined, emp);
  await assertCanRemove(req.user, emp);

  await prisma.$transaction([
    prisma.user.update({ where: { id: emp.id }, data: { deletedAt: new Date(), isActive: false } }),
    prisma.userPermission.deleteMany({ where: { userId: emp.id } }),
    prisma.auditLog.create({ data: { userId: req.user.id, action: 'DELETE', entity: 'User', entityId: emp.id, ipAddress: req.ip } }),
  ]);
  await revokeSessions({ userId: emp.id }, { by: req.user.id, reason: 'EMPLOYEE_DELETED' });

  ApiResponse.success(res, null, 'Employee deleted');
}));

export default router;
