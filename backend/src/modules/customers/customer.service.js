import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { generateCustomerNo } from '../../utils/idGenerator.js';
import { sendAccountDeactivatedEmail } from '../../services/email.service.js';
import sms from '../sms/sms.service.js';
import { decrypt, encrypt, maskAadhaar, sha256 } from '../../utils/encryption.js';
import { customerFileKey, uploadToS3 } from '../customer-drafts/draft-files.js';
import { getPresignedUrl } from '../../services/storage.service.js';
import { ageFromDob, assertAdult } from '../../utils/age.js';
import { assertDifferentPhones } from '../../utils/customerPhones.js';

// A stored key is not renderable (private bucket): hand the browser a short-lived link, or null if storage is down.
const signed = async (key) => {
  if (!key) return null;
  try { return (await getPresignedUrl(key)) || null; } catch { return null; }
};

// List/update responses never carry full IDs: Aadhaar shows its last four, PAN and bank account their tail.
const tail = (v, keep) => (v ? '•'.repeat(Math.max(String(v).length - keep, 0)) + String(v).slice(-keep) : v);
export const maskCustomer = (c) => c && ({
  ...c,
  aadhaar: maskAadhaar(c.aadhaar),
  pan: tail(c.pan, 5),
  bankAccountNo: tail(c.bankAccountNo ? decrypt(c.bankAccountNo) : c.bankAccountNo, 4),
});

// The audit trail records that these changed, never their values
const SECRET_FIELDS = ['aadhaar', 'pan', 'bankAccountNo'];

const sanitizeParty = (p) => {
  if (!p) return p;
  return {
    ...p,
    bankAccountNo: p.bankAccountNo ? decrypt(p.bankAccountNo) : p.bankAccountNo,
  };
};

// Safely parse a date string (YYYY-MM-DD or full ISO) into a Date object.
// Returns undefined if the value is falsy or unparseable.
const parseDate = (v) => {
  if (!v) return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};

class CustomerService {
  async create(data, userId) {
    assertAdult(data.dob, 'Customer');
    assertDifferentPhones(data.phone, data.altPhone, data.altPhone2);
    // Duplicate detection — only among non-deleted customers
    const existing = await prisma.customer.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { phone: data.phone },
          ...(data.email ? [{ email: data.email }] : []),
          ...(data.pan ? [{ pan: data.pan }] : []),
        ],
      },
      select: { id: true, appNo: true, name: true, phone: true },
    });
    if (existing) {
      throw new AppError(
        `Duplicate customer detected: ${existing.name} (${existing.appNo})`,
        409,
        [{ field: 'phone', message: 'Customer with this phone/email/PAN already exists', existingId: existing.id }]
      );
    }

    const appNo = await generateCustomerNo();
    const { dob, employeeId, ...rest } = data;
    return prisma.customer.create({
      data: { ...rest, dob: parseDate(dob), appNo, createdBy: userId, ...(employeeId ? { employeeId } : {}) },
      select: customerSelect,
    });
  }

  async findOrCreate(data, userId, branchId = null) {
    const existing = await prisma.customer.findFirst({
      where: {
        deletedAt: null,
        // Another branch's customer is not handed back; create() then reports the duplicate instead
        ...(branchId && { branchId }),
        OR: [{ phone: data.phone }, ...(data.email ? [{ email: data.email }] : [])],
      },
      select: customerSelect,
    });
    if (existing) return { customer: existing, created: false };
    const customer = await this.create(data, userId);
    return { customer, created: true };
  }

  async getAll(query) {
    const { skip, take, page, limit } = paginate(query);
    const where = buildWhere(query);
    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take,
        select: { ...customerSelect, _count: { select: { loans: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.customer.count({ where }),
    ]);
    return { customers: customers.map(maskCustomer), pagination: paginationMeta(total, page, limit) };
  }

  async getById(id) {
    const customer = await prisma.customer.findFirst({
      where: { id, deletedAt: null },
      include: {
        loans: { where: { deletedAt: null }, select: { id: true, loanNo: true, amount: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
        // By slot: Guarantor 1's details must line up with the GUARANTOR_1 documents
        nominees: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
        guarantors: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
        // Metadata only: storage paths and checksums never leave the server; files open via getDocumentUrl
        documents: {
          where: { deletedAt: null },
          orderBy: { uploadedAt: 'asc' },
          select: { id: true, documentType: true, category: true, originalName: true, fileSize: true, mimeType: true, isVerified: true, uploadedAt: true, uploadedBy: true },
        },
      },
    });
    if (!customer) throw new AppError('Customer not found', 404);
    if (customer.bankAccountNo) customer.bankAccountNo = decrypt(customer.bankAccountNo);
    customer.aadhaar = maskAadhaar(customer.aadhaar);
    const withPhoto = async (p) => ({ ...sanitizeParty(p), photoUrl: await signed(p.photoPath) });
    customer.photoUrl = await signed(customer.photoPath);
    customer.nominees = await Promise.all(customer.nominees.map(withPhoto));
    customer.guarantors = await Promise.all(customer.guarantors.map(withPhoto));

    const uploaderIds = [...new Set(customer.documents.map((d) => d.uploadedBy).filter(Boolean))];
    const uploaders = uploaderIds.length
      ? await prisma.user.findMany({ where: { id: { in: uploaderIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(uploaders.map((u) => [u.id, u.name]));
    customer.documents = customer.documents.map(({ uploadedBy, ...d }) => ({ ...d, uploadedByName: nameOf.get(uploadedBy) ?? null }));
    return customer;
  }

  /** Short-lived link to one of THIS customer's files. Scoped by customer, so a document id from elsewhere is a 404. */
  async getDocumentUrl(customerId, documentId, userId, ip) {
    const doc = await prisma.document.findFirst({
      where: { id: documentId, customerId, deletedAt: null },
      select: { id: true, filePath: true, originalName: true, mimeType: true },
    });
    if (!doc) throw new AppError('Document not found', 404);
    const url = await signed(doc.filePath);
    if (!url) throw new AppError('File storage is not available right now', 503);
    await prisma.auditLog.create({
      data: { userId, customerId, action: 'DOCUMENT_VIEWED', entity: 'Document', entityId: doc.id, ipAddress: ip },
    }).catch(() => {}); // the audit trail must not block viewing, but a failure is not silent in the DB logs
    return { url, name: doc.originalName, mimeType: doc.mimeType };
  }

  async update(id, data, userId, ip) {
    const customer = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
    if (!customer) throw new AppError('Customer not found', 404);
    const { dob, bankAccountNo, ...rest } = data;
    if (dob) assertAdult(dob, 'Customer');
    // Only when a number is being changed, so a customer saved before this rule can still have other details edited
    if (rest.phone || rest.altPhone || rest.altPhone2) {
      assertDifferentPhones(rest.phone ?? customer.phone, rest.altPhone ?? customer.altPhone, rest.altPhone2 ?? customer.altPhone2);
    }
    const show = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null);
    const changed = Object.keys(data).filter((k) => !SECRET_FIELDS.includes(k) && String(show(data[k])) !== String(show(customer[k])));
    const secretChanged = SECRET_FIELDS.filter((k) => data[k] !== undefined);
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.customer.update({
          where: { id },
          data: {
            ...rest,
            ...(dob !== undefined ? { dob: parseDate(dob), age: ageFromDob(dob) } : {}),
            ...(bankAccountNo ? { bankAccountNo: encrypt(bankAccountNo) } : {}), // stored encrypted, like at registration
            updatedBy: userId,
          },
          select: customerSelect,
        });
        await tx.auditLog.create({
          data: {
            userId, customerId: id, action: 'CUSTOMER_UPDATED', entity: 'Customer', entityId: id, ipAddress: ip,
            oldValues: Object.fromEntries(changed.map((k) => [k, show(customer[k])])),
            newValues: { ...Object.fromEntries(changed.map((k) => [k, show(data[k])])), ...(secretChanged.length && { secretFieldsChanged: secretChanged }) },
          },
        });
        return row;
      });
      return maskCustomer(updated);
    } catch (err) {
      if (err.code === 'P2002') throw new AppError('Another customer already uses this mobile, email or PAN', 409);
      throw err;
    }
  }

  /**
   * Upload a document for a registered customer. It takes over that person's slot (say, Guarantor 1's identity proof):
   * the old file is soft-deleted, not removed from storage, and the swap is audited.
   */
  async replaceDocument(customerId, file, { documentType, owner }, userId, ip) {
    const customer = await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, appNo: true } });
    if (!customer) throw new AppError('Customer not found', 404);

    // Check the actual bytes: the browser's file type can be anything
    const b = file.buffer;
    const isJpeg = b[0] === 0xff && b[1] === 0xd8;
    const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    const isPdf = b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
    if (!isJpeg && !isPng && !isPdf) throw new AppError('Only JPEG, PNG, and PDF files are allowed', 400);

    const checksum = sha256(file.buffer);
    const duplicate = await prisma.document.findFirst({ where: { customerId, checksum, deletedAt: null }, select: { id: true } });
    if (duplicate) throw new AppError('This file has already been uploaded', 409);

    const sub = owner === 'CUSTOMER' ? 'docs' : `docs/${owner.toLowerCase().replace('_', '-')}`;
    const key = customerFileKey(customer.appNo, sub, file.originalname);
    await uploadToS3(file.buffer, key, file.mimetype);

    return prisma.$transaction(async (tx) => {
      await tx.document.updateMany({
        where: {
          customerId, documentType, deletedAt: null,
          // Older uploads carry no owner: they were the customer's
          ...(owner === 'CUSTOMER' ? { OR: [{ category: 'CUSTOMER' }, { category: null }] } : { category: owner }),
        },
        data: { deletedAt: new Date(), deletedBy: userId },
      });
      const doc = await tx.document.create({
        data: {
          entityType: 'CUSTOMER', entityId: customerId, customerId, documentType, category: owner,
          fileName: key, originalName: file.originalname, filePath: key, fileSize: file.size, mimeType: file.mimetype,
          checksum, uploadedBy: userId,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { userId, customerId, action: 'DOCUMENT_REPLACED', entity: 'Document', entityId: doc.id, ipAddress: ip, newValues: { documentType, owner } },
      });
      return doc;
    });
  }

  async deactivate(id, userId, ip) {
    const customer = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
    if (!customer) throw new AppError('Customer not found', 404);
    // Open = anything not finished: pending review and DEFAULTED loans count too
    const activeLoans = await prisma.loan.count({ where: { customerId: id, deletedAt: null, status: { notIn: ['DRAFT', 'REJECTED', 'CANCELLED', 'COMPLETED', 'CLOSED', 'WRITTEN_OFF'] } } });
    if (activeLoans > 0) throw new AppError('Cannot deactivate customer with active loans', 400);
    const [updated] = await prisma.$transaction([
      prisma.customer.update({ where: { id }, data: { isActive: false, updatedBy: userId } }),
      prisma.auditLog.create({ data: { userId, customerId: id, action: 'CUSTOMER_DEACTIVATED', entity: 'Customer', entityId: id, ipAddress: ip } }),
    ]);
    if (customer.email) sendAccountDeactivatedEmail({ to: customer.email, name: customer.name }).catch(() => {});
    sms.notify('ACCOUNT_DEACTIVATED', {
      phone: customer.phone, variables: { name: customer.name },
      idempotencyKey: `customer:${id}:ACCOUNT_DEACTIVATED:${Date.now()}`, customerId: id, createdBy: userId,
    });
    return updated;
  }

  async getLoanHistory(customerId) {
    const customer = await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null } });
    if (!customer) throw new AppError('Customer not found', 404);
    return prisma.loan.findMany({
      where: { customerId, deletedAt: null },
      include: { _count: { select: { emiSchedules: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }
}

function buildWhere(query) {
  const where = { deletedAt: null };
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { phone: { contains: query.search } },
      { appNo: { contains: query.search, mode: 'insensitive' } },
      { email: { contains: query.search, mode: 'insensitive' } },
    ];
  }
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = query.isActive === 'true';
  }
  if (query.kycVerified !== undefined && query.kycVerified !== '') {
    where.kycVerified = query.kycVerified === 'true';
  }
  if (query.branchId) {
    where.branchId = query.branchId;
  }
  return where;
}

const customerSelect = {
  id: true, appNo: true, name: true, fatherName: true, motherName: true, spouseName: true,
  phone: true, altPhone: true, altPhone2: true, email: true, dob: true, age: true, gender: true,
  maritalStatus: true, bloodGroup: true, address: true, landmark: true, pincode: true,
  stateId: true, cityId: true, areaId: true, occupation: true, income: true, jobAddress: true,
  pan: true, aadhaar: true, voterId: true, drivingLicense: true, passportNo: true,
  religion: true, caste: true, nationality: true, whatsapp: true, permAddress: true, permPincode: true, employerName: true, street: true,
  bankAccountNo: true, bankHolderName: true, bankName: true, bankBranch: true, bankIfsc: true, bankAccountType: true,
  photoPath: true, branchId: true, employeeId: true,
  kycVerified: true, isActive: true, createdAt: true, updatedAt: true,
};

export default new CustomerService();
