import { z } from 'zod';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { decrypt, maskAadhaar } from '../../utils/encryption.js';
import { getPresignedUrl } from '../../services/storage.service.js';
import settingsService from '../settings/settings.service.js';
import { readLateFeePolicy } from '../loans/overdue.service.js';
import { LOAN_CATEGORIES } from '../settings/settings.schema.js';

/**
 * The late fee and foreclosure charge the app actually applies (Settings → Loan Rules), for Schedule A of the agreement.
 * lateFee is null when no fee is charged (none set, or a broken rule the sweep refuses to apply).
 * shortcut: these are today's settings, so a reprint after a Loan Rules change shows the new values; store them on the loan at signing if that matters.
 */
export const chargesFromSettings = (settings, category) => {
  // The loan type's own late fee when it has one, else the default
  const policy = readLateFeePolicy(settings, LOAN_CATEGORIES.includes(category) ? category : undefined);
  const pct = Number(settings['foreclosure.chargePercent'] ?? 0);
  return {
    lateFee: policy && { type: policy.type, value: policy.value, graceDays: policy.graceDays },
    foreclosurePercent: pct >= 0 && pct <= 100 ? pct : null,
  };
};

const signed = async (key) => {
  if (!key) return null;
  try { return (await getPresignedUrl(key)) || null; } catch { return null; }
};

export const logActionSchema = z.object({
  action: z.enum(['VIEW', 'PRINT', 'DOWNLOAD_PDF', 'EMAIL', 'WHATSAPP']).default('VIEW'),
  docType: z.string().trim().max(50).optional(),
  language: z.enum(['en', 'gu', 'both']).optional(),
});

const blankToNull = (v) => (v === '' ? null : v);
const optText = (max) => z.string().trim().max(max).optional().nullable().transform(blankToNull);

/** The staff visit to the customer's home. A rented home must name the landlord. */
export const verificationSchema = z.object({
  visitedAt: z.coerce.date().refine((d) => d <= new Date(Date.now() + 60_000), 'Visit date cannot be in the future'),
  residenceType: z.enum(['OWNED', 'RENTED']),
  landlordName: optText(100),
  landlordAddress: optText(300),
  neighbourFeedback: optText(1000),
  remarks: optText(1000),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  // Only a key the photo upload gave out, never a path into documents or receipts
  photoPath: z.string().regex(/^photos\/[\w./-]+$/).refine((k) => !k.includes('..')).optional().nullable().or(z.literal('').transform(() => null)),
}).superRefine((v, ctx) => {
  if (v.residenceType === 'RENTED' && !v.landlordName) ctx.addIssue({ code: 'custom', path: ['landlordName'], message: 'Landlord name is required for a rented home' });
  if ((v.latitude == null) !== (v.longitude == null)) ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'Give both latitude and longitude, or neither' });
});

const last4 = (value) => (value ? `XXXX${String(value).slice(-4)}` : value);
const looksLikeAadhaar = (value) => /^\d{12}$/.test(String(value ?? '').replace(/\D/g, ''));

/** Aadhaar is always masked. Full bank numbers go only to roles that may download documents. */
const sanitizeParty = (p, fullBankDetails) => {
  if (!p) return p;
  const bank = p.bankAccountNo ? decrypt(p.bankAccountNo) : p.bankAccountNo;
  return {
    ...p,
    ...('aadhaar' in p && { aadhaar: maskAadhaar(p.aadhaar) }),
    ...(looksLikeAadhaar(p.identificationNo) && { identificationNo: maskAadhaar(p.identificationNo) }),
    bankAccountNo: fullBankDetails ? bank : last4(bank),
  };
};

const findLoanCustomerId = async (loanId) => {
  const loan = await prisma.loan.findFirst({ where: { id: loanId, deletedAt: null }, select: { customerId: true } });
  if (!loan) throw new AppError('Loan not found', 404);
  return loan.customerId;
};

class LoanDocumentService {
  async getLoanWithFullData(loanId, { fullBankDetails = false } = {}) {
    const loan = await prisma.loan.findFirst({
      where: { id: loanId, deletedAt: null },
      include: {
        customer: {
          include: {
            nominees: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
            guarantors: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
          },
        },
        creator: { select: { id: true, name: true, designation: true, branchId: true } },
        approver: { select: { id: true, name: true, designation: true } },
        emiSchedules: { orderBy: { emiNumber: 'asc' } },
        guarantors: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
        nominees: { where: { deletedAt: null }, orderBy: { slot: 'asc' } },
        documents: { where: { deletedAt: null } },
        fieldVerification: { include: { verifier: { select: { id: true, name: true, designation: true } } } },
        statusHistory: {
          orderBy: { createdAt: 'asc' },
          include: { user: { select: { id: true, name: true } } },
        },
      },
    });
    if (!loan) throw new AppError('Loan not found', 404);

    // Fallback to customer's nominees/guarantors if loan-level records are empty
    if ((!loan.nominees || loan.nominees.length === 0) && loan.customer?.nominees) {
      loan.nominees = loan.customer.nominees;
    }
    if ((!loan.guarantors || loan.guarantors.length === 0) && loan.customer?.guarantors) {
      loan.guarantors = loan.customer.guarantors;
    }

    // photoUrl: a short-lived link for the photo printed on the documents; the storage key stays as it is
    const clean = async (p) => p && ({ ...sanitizeParty(p, fullBankDetails), photoUrl: await signed(p.photoPath) });
    const cleanAll = (list) => (list ? Promise.all(list.map(clean)) : list);
    if (loan.customer) {
      loan.customer = await clean(loan.customer);
      loan.customer.nominees = await cleanAll(loan.customer.nominees);
      loan.customer.guarantors = await cleanAll(loan.customer.guarantors);
    }
    loan.nominees = await cleanAll(loan.nominees);
    loan.guarantors = await cleanAll(loan.guarantors);
    if (!fullBankDetails) loan.receiverAccount = last4(loan.receiverAccount);
    if (loan.fieldVerification) loan.fieldVerification.photoUrl = await signed(loan.fieldVerification.photoPath);

    let branch = null;
    if (loan.creator?.branchId) {
      branch = await prisma.branch.findUnique({ where: { id: loan.creator.branchId } });
    }

    return { loan, branch, charges: await this.getCharges(loan.loanCategory) };
  }

  async getCharges(category) {
    return chargesFromSettings(await settingsService.getAll(), category);
  }

  async logDocumentAction({ loanId, userId, action, docType, language }) {
    const customerId = await findLoanCustomerId(loanId);
    return prisma.auditLog.create({
      data: {
        userId,
        loanId,
        customerId,
        action,
        entity: 'LOAN_DOCUMENT',
        entityId: `${loanId}_${docType}`,
        newValues: { docType, language, action },
      },
    });
  }

  async getDocumentHistory(loanId) {
    return prisma.auditLog.findMany({
      where: { loanId, entity: 'LOAN_DOCUMENT' },
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** Saves the home visit; the staff member who saves it is the verifier. Every save is kept in the audit log. */
  async saveVerification({ loanId, userId, data }) {
    const loan = await prisma.loan.findFirst({ where: { id: loanId, deletedAt: null }, select: { customerId: true, disbursedAt: true } });
    if (!loan) throw new AppError('Loan not found', 404);
    // The visit is evidence for the payout decision, so it cannot be rewritten afterwards
    if (loan.disbursedAt) throw new AppError('This loan has been paid out, so its verification can no longer be changed', 400);
    const { customerId } = loan;
    const fields = {
      ...data,
      // A landlord only belongs to a rented home
      ...(data.residenceType === 'OWNED' && { landlordName: null, landlordAddress: null }),
      verifiedBy: userId,
    };
    const saved = await prisma.$transaction(async (tx) => {
      const old = await tx.fieldVerification.findUnique({ where: { loanId } });
      const row = await tx.fieldVerification.upsert({ where: { loanId }, create: { loanId, ...fields }, update: fields });
      await tx.auditLog.create({
        data: {
          userId, loanId, customerId,
          action: old ? 'UPDATE' : 'CREATE',
          entity: 'FIELD_VERIFICATION',
          entityId: row.id,
          // Through JSON so the dates are stored as text, as in every other audit entry
          oldValues: old ? JSON.parse(JSON.stringify(old)) : undefined,
          newValues: JSON.parse(JSON.stringify(fields)),
        },
      });
      return row;
    });
    return { ...saved, photoUrl: await signed(saved.photoPath) };
  }

  /** Records that a document was issued. No file is stored. */
  async saveToVault({ loanId, userId, docType, language, version, docNo }) {
    const customerId = await findLoanCustomerId(loanId);
    return prisma.auditLog.create({
      data: {
        userId,
        loanId,
        customerId,
        action: 'VAULT_SAVE',
        entity: 'LOAN_DOCUMENT',
        entityId: `${loanId}_${docType}`,
        newValues: { docType, language, version, docNo, savedAt: new Date().toISOString() },
      },
    });
  }
}

export default new LoanDocumentService();
