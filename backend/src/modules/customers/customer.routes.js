import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import { upload } from '../../middlewares/upload.js';
import * as ctrl from './customer.controller.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import { requireInBranch } from '../../utils/branchScope.js';
import { deleteObject } from '../customer-drafts/draft-files.js';

// Loan statuses that never reached money and can be removed together with a customer
const DELETABLE_LOAN = ['DRAFT', 'REJECTED', 'CANCELLED'];

const router = Router();
router.use(authenticateUser);
router.param('id', requireInBranch((id, branchId) => prisma.customer.findFirst({ where: { id, branchId }, select: { id: true } })));

const createSchema = z.object({
  name: z.string().min(2).max(100),
  phone: z.string().regex(/^[6-9]\d{9}$/),
  email: z.string().email().optional(),
  altPhone: z.string().regex(/^[6-9]\d{9}$/).optional(),
  altPhone2: z.string().regex(/^[6-9]\d{9}$/).optional(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.Z+-]*)?$/, 'Invalid date format').optional(),
  age: z.number().int().min(0).max(150).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  maritalStatus: z.enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED']).optional(),
  bloodGroup: z.string().max(5).optional(),
  fatherName: z.string().max(100).optional(),
  motherName: z.string().max(100).optional(),
  spouseName: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
  landmark: z.string().max(200).optional(),
  pincode: z.string().regex(/^\d{6}$/).optional(),
  stateId: z.string().uuid().optional(),
  // Typed as plain text on the customer form; older records may hold a master-list id, which also fits
  cityId: z.string().max(100).optional(),
  areaId: z.string().max(100).optional(),
  occupation: z.string().max(100).optional(),
  income: z.number().positive().optional(),
  jobAddress: z.string().max(500).optional(),
  branchId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional(),
  aadhaar: z.string().regex(/^X{8}\d{4}$|^\d{4}$/).optional(),
  voterId: z.string().max(20).optional(),
  drivingLicense: z.string().max(20).optional(),
  passportNo: z.string().max(20).optional(),
  bankAccountNo: z.string().max(20).optional(),
  bankHolderName: z.string().max(100).optional(),
  bankName: z.string().max(100).optional(),
  bankBranch: z.string().max(100).optional(),
  bankIfsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional(),
  bankAccountType: z.string().max(20).optional(),
  photoPath: z.string().optional(),
  religion: z.string().max(50).optional(),
  caste: z.string().max(50).optional(),
  nationality: z.string().max(50).optional(),
  whatsapp: z.string().regex(/^[6-9]\d{9}$/).optional(),
  permAddress: z.string().max(500).optional(),
  permPincode: z.string().regex(/^\d{6}$/).optional(),
  employerName: z.string().max(100).optional(),
  street: z.string().max(300).optional(),
});

// The document slots the customer form asks for (lib/customerDocs.ts); each one holds a single current file
const documentSchema = z.object({
  documentType: z.enum(['AADHAAR', 'PAN', 'BANK_PROOF', 'INCOME_PROOF']),
  owner: z.enum(['CUSTOMER', 'NOMINEE_1', 'GUARANTOR_1', 'GUARANTOR_2']),
});
const uploadLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => !config.isProduction,
  message: { success: false, message: 'Too many upload requests. Please slow down.' },
});

router.post('/', requirePermission(PERMISSIONS.CUSTOMER_CREATE), validate(createSchema), ctrl.create);
router.post('/find-or-create', requirePermission(PERMISSIONS.CUSTOMER_CREATE), validate(createSchema), ctrl.findOrCreate);
router.get('/', requirePermission(PERMISSIONS.CUSTOMER_VIEW), ctrl.getAll);
router.get('/:id', requirePermission(PERMISSIONS.CUSTOMER_VIEW), ctrl.getById);
router.put('/:id', requirePermission(PERMISSIONS.CUSTOMER_UPDATE), validate(createSchema.partial()), ctrl.update);
router.patch('/:id/deactivate', requirePermission(PERMISSIONS.CUSTOMER_DELETE), ctrl.deactivate);
router.post('/:id/documents', requirePermission(PERMISSIONS.CUSTOMER_UPDATE), requirePermission(PERMISSIONS.DOCUMENT_UPLOAD),
  uploadLimiter, upload.single('file'), validate(documentSchema), ctrl.replaceDocument);
router.get('/:id/documents/:docId/url', requirePermission(PERMISSIONS.CUSTOMER_VIEW), requirePermission(PERMISSIONS.DOCUMENT_DOWNLOAD), ctrl.documentUrl);
router.get('/:id/loans', requirePermission(PERMISSIONS.CUSTOMER_VIEW), ctrl.getLoanHistory);

// Hard-delete: remove customer and associated non-loan data completely from database
router.delete('/:id', requirePermission(PERMISSIONS.CUSTOMER_DELETE), asyncHandler(async (req, res) => {
  const customer = await prisma.customer.findFirst({ where: { id: req.params.id, deletedAt: null } });
  if (!customer) throw new AppError('Customer not found', 404);

  // Only loans that never moved money may go with the customer. A disbursed loan (even closed, defaulted or
  // written off) and any loan still in progress keep the customer in the books.
  const blockingLoans = await prisma.loan.count({
    where: { customerId: req.params.id, OR: [{ disbursedAt: { not: null } }, { deletedAt: null, status: { notIn: DELETABLE_LOAN } }] },
  });
  if (blockingLoans > 0) {
    throw new AppError('This customer has loans that are open or were disbursed, so the record must be kept. Deactivate the customer instead.', 400);
  }

  // Every stored file of the customer and their loans, replaced ones included: removed from storage once the rows are gone
  const ofCustomer = { OR: [{ customerId: req.params.id }, { loan: { customerId: req.params.id } }] };
  const [docs, guarantors, nominees, cibilReports] = await Promise.all([
    prisma.document.findMany({ where: ofCustomer, select: { filePath: true } }),
    prisma.guarantor.findMany({ where: ofCustomer, select: { photoPath: true, documentPath: true } }),
    prisma.nominee.findMany({ where: ofCustomer, select: { photoPath: true, documentPath: true } }),
    prisma.cibilReport.findMany({ where: { customerId: req.params.id }, select: { pdfKey: true } }),
  ]);
  const fileKeys = [...new Set([
    customer.photoPath, ...docs.map((d) => d.filePath), ...[...guarantors, ...nominees].flatMap((p) => [p.photoPath, p.documentPath]),
    ...cibilReports.map((r) => r.pdfKey),
  ].filter(Boolean))];

  await prisma.$transaction(async (tx) => {
    // Unlink or delete customer-related records. Audit rows are unlinked by their foreign key (ON DELETE SET NULL),
    // and KYC consent rows (no foreign key) are kept as the record of what the customer agreed to.
    await tx.customerDraft.updateMany({ where: { customerId: req.params.id }, data: { customerId: null } });
    await tx.loanDraft.deleteMany({ where: { customerId: req.params.id } });
    await tx.cibilReport.deleteMany({ where: { customerId: req.params.id } });
    await tx.kycAuditLog.deleteMany({ where: { customerId: req.params.id } });
    await tx.aadhaarKycSession.deleteMany({ where: { customerId: req.params.id } });
    await tx.nominee.deleteMany({ where: { customerId: req.params.id } });
    await tx.guarantor.deleteMany({ where: { customerId: req.params.id } });
    await tx.document.deleteMany({ where: { customerId: req.params.id } });

    // Only draft, rejected or cancelled loans are left here (checked above)
    const pastLoans = await tx.loan.findMany({ where: { customerId: req.params.id } });
    for (const loan of pastLoans) {
      await tx.payment.deleteMany({ where: { emi: { loanId: loan.id } } });
      await tx.smsReminder.deleteMany({ where: { emi: { loanId: loan.id } } });
      await tx.eMISchedule.deleteMany({ where: { loanId: loan.id } });
      await tx.loanStatusHistory.deleteMany({ where: { loanId: loan.id } });
      await tx.nominee.deleteMany({ where: { loanId: loan.id } });
      await tx.guarantor.deleteMany({ where: { loanId: loan.id } });
      await tx.document.deleteMany({ where: { loanId: loan.id } });
      await tx.loanDraft.deleteMany({ where: { loanId: loan.id } });
      await tx.loan.delete({ where: { id: loan.id } });
    }

    // Permanently remove customer from database
    await tx.customer.delete({ where: { id: req.params.id } });
    await tx.auditLog.create({
      data: { userId: req.user.id, action: 'CUSTOMER_DELETED', entity: 'Customer', entityId: req.params.id, ipAddress: req.ip, oldValues: { appNo: customer.appNo, name: customer.name }, newValues: { filesDeleted: fileKeys.length } },
    });
  });

  // After commit, so a rolled-back delete never loses files. A failed delete is logged by deleteObject.
  await Promise.all(fileKeys.map((key) => deleteObject(key)));

  ApiResponse.success(res, null, 'Customer deleted from database');
}));

export default router;
