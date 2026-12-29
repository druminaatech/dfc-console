import { z } from 'zod';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { branchOf } from '../../utils/branchScope.js';
import { generateDraftNo, retryOnLoanNoClash } from '../../utils/idGenerator.js';
import loanService from '../loans/loan.service.js';
import { SAFE_DOC_SELECT, KINDS } from './loan-files.js';

// The values of an unfinished loan form. Saving a draft accepts anything incomplete; submitting enforces everything.
export const DRAFT_KEYS = [
  'assignedEmployeeId', 'loanDate', 'loanCategory', 'amount', 'interestRate', 'interestType', 'tenure',
  'repaymentInterval', 'processingFee', 'extraCharges', 'emiStartDate', 'purpose', 'notes',
  'securityType', 'securityDesc', 'securityValue', 'securityData', 'receiverName', 'receiverMobile',
];

const FIELD_LABEL = {
  assignedEmployeeId: 'Assigned Employee', loanDate: 'Loan Date', loanCategory: 'Loan type', amount: 'Loan amount',
  interestRate: 'Interest rate', interestType: 'Interest type', tenure: 'Tenure', repaymentInterval: 'Repayment interval',
  processingFee: 'File Charges', extraCharges: 'Extra Charges', receiverName: 'Receiver Name', receiverMobile: 'Receiver Mobile Number',
  securityDepositDoc: 'Security Deposit Document', receiverDoc: 'Receiver Document',
};

const blank = (v) => v === '' || v == null;
const text = (inner) => z.preprocess((v) => (blank(v) ? undefined : v), inner);
const num = (inner) => z.preprocess((v) => (blank(v) ? undefined : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v), inner);
const req = { error: (iss) => (iss.input === undefined ? 'Required' : undefined) };
const dateStr = z.string(req).regex(/^\d{4}-\d{2}-\d{2}/, 'Enter a valid date');

const submitSchema = z.object({
  assignedEmployeeId: text(z.string(req).uuid('Choose an employee')),
  loanDate: text(dateStr),
  loanCategory: text(z.enum(['GOLD', 'PERSONAL', 'VEHICLE', 'BUSINESS', 'EDUCATION', 'HOME', 'AGRICULTURE'], req)),
  amount: num(z.number(req).positive('Must be more than zero')),
  interestRate: num(z.number(req).positive('Must be more than zero').max(100, 'Cannot be more than 100%')),
  interestType: text(z.enum(['FLAT', 'REDUCING'], req)),
  tenure: num(z.number(req).int('Whole months only').positive('Must be more than zero').max(600, 'Too long')),
  repaymentInterval: text(z.enum(['DAYS_7', 'DAYS_15', 'MONTHLY'], req)),
  processingFee: num(z.number({ error: (iss) => (iss.input === undefined ? 'Required' : 'Enter an amount') }).min(0, 'Cannot be negative')),
  extraCharges: num(z.number({ error: (iss) => (iss.input === undefined ? 'Required' : 'Enter an amount') }).min(0, 'Cannot be negative')),
  emiStartDate: text(dateStr.optional()),
  purpose: text(z.string().max(500).optional()),
  notes: text(z.string().max(1000).optional()),
  securityType: text(z.string().max(100).optional()),
  securityDesc: text(z.string().max(1000).optional()),
  securityValue: num(z.number().min(0).optional()),
  securityData: z.record(z.string(), z.string().max(300)).optional(),
  receiverName: text(z.string(req).trim().min(2, 'Enter the receiver name').max(100)),
  receiverMobile: text(z.string(req).regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')),
});

const isAdmin = (user) => ['SUPER_ADMIN', 'ADMIN'].includes(user.role);

/** Keep only known keys with sane sizes; nothing here decides whether the draft is complete. */
export function cleanValues(input = {}) {
  const out = {};
  for (const k of DRAFT_KEYS) {
    const v = input[k];
    if (v === undefined || v === null || v === '') continue;
    if (k === 'securityData') {
      if (v && typeof v === 'object') out[k] = Object.fromEntries(Object.entries(v).slice(0, 40).map(([a, b]) => [String(a).slice(0, 60), String(b).slice(0, 300)]));
    } else if (typeof v === 'number') {
      if (Number.isFinite(v)) out[k] = v;
    } else if (typeof v === 'string') {
      out[k] = v.slice(0, 1000);
    }
  }
  return out;
}

class LoanDraftService {
  /** A draft the user may touch: theirs (or anyone's for an admin), still open. */
  async load(id, user) {
    const draft = await prisma.loanDraft.findFirst({ where: { id, deletedAt: null, status: 'DRAFT' } });
    if (!draft || (!isAdmin(user) && draft.createdBy !== user.id)) throw new AppError('Draft not found', 404);
    return draft;
  }

  async create(customerId, user) {
    const branchId = branchOf(user);
    const customer = await prisma.customer.findFirst({ where: { id: customerId, deletedAt: null, ...(branchId && { branchId }) }, select: { id: true } });
    if (!customer) throw new AppError('Customer not found', 404);
    for (let attempt = 0; ; attempt++) {
      try {
        return await prisma.loanDraft.create({
          data: { draftNo: await generateDraftNo(), customerId, createdBy: user.id, stage2Data: {} },
          select: { id: true, draftNo: true, customerId: true },
        });
      } catch (err) {
        if (err.code !== 'P2002' || attempt >= 2) throw err; // two people got the same number at once: take the next
      }
    }
  }

  async list(customerId, user) {
    const drafts = await prisma.loanDraft.findMany({
      where: { deletedAt: null, status: 'DRAFT', ...(customerId && { customerId }), ...(!isAdmin(user) && { createdBy: user.id }) },
      orderBy: { updatedAt: 'desc' }, take: 20,
      select: { id: true, draftNo: true, customerId: true, updatedAt: true, stage2Data: true, customer: { select: { name: true, appNo: true } } },
    });
    return drafts.map(({ stage2Data, ...d }) => ({ ...d, amount: stage2Data?.amount ?? null }));
  }

  async get(id, user) {
    const draft = await this.load(id, user);
    const documents = await prisma.document.findMany({ where: { draftId: id, deletedAt: null }, select: SAFE_DOC_SELECT, orderBy: { uploadedAt: 'asc' } });
    const customer = draft.customerId
      ? await prisma.customer.findFirst({ where: { id: draft.customerId }, select: { id: true, appNo: true, name: true, phone: true, fatherName: true, spouseName: true, gender: true, age: true, address: true, pan: true } })
      : null;
    return { id: draft.id, draftNo: draft.draftNo, customerId: draft.customerId, customer, values: draft.stage2Data ?? {}, documents, updatedAt: draft.updatedAt };
  }

  async save(id, values, user) {
    await this.load(id, user);
    const clean = cleanValues(values);
    await prisma.loanDraft.update({ where: { id }, data: { stage2Data: clean } });
    return clean;
  }

  async remove(id, user) {
    await this.load(id, user);
    await prisma.$transaction([
      prisma.loanDraft.update({ where: { id }, data: { status: 'CANCELLED', deletedAt: new Date() } }),
      prisma.document.updateMany({ where: { draftId: id, deletedAt: null }, data: { deletedAt: new Date(), deletedBy: user.id } }),
    ]);
  }

  /** Problems that stop submission: [{ field, label, message }] */
  async problems(values, documents, _loanDraftId) {
    const found = [];
    const parsed = submitSchema.safeParse(values);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const field = String(i.path[0]);
        if (!found.some((f) => f.field === field)) found.push({ field, label: FIELD_LABEL[field] ?? field, message: i.message });
      }
    }
    const has = (kind) => documents.some((d) => d.category === kind);
    if (!has('SECURITY_DEPOSIT')) found.push({ field: 'securityDepositDoc', label: FIELD_LABEL.securityDepositDoc, message: 'Required' });
    if (!has('RECEIVER_ID')) found.push({ field: 'receiverDoc', label: FIELD_LABEL.receiverDoc, message: 'Required' });
    // Checks against stored data, only worth doing once the shape is right
    if (!found.some((f) => f.field === 'assignedEmployeeId') && values.assignedEmployeeId) {
      const emp = await prisma.user.findFirst({ where: { id: values.assignedEmployeeId, deletedAt: null, isActive: true }, select: { id: true } });
      if (!emp) found.push({ field: 'assignedEmployeeId', label: FIELD_LABEL.assignedEmployeeId, message: 'Choose an active employee' });
    }
    return { found, data: parsed.success ? parsed.data : null };
  }

  /** Turn the draft into a real loan (status DRAFT, as before) and hand its files over to it, all or nothing. */
  async submit(id, terms, user) {
    const draft = await this.load(id, user);
    const documents = await prisma.document.findMany({ where: { draftId: id, deletedAt: null }, select: { category: true } });
    const { found, data } = await this.problems(draft.stage2Data ?? {}, documents, id);
    if (found.length) {
      throw new AppError(`Please complete: ${found.map((f) => `${f.label} (${f.message})`).join(', ')}`, 400, found);
    }

    const { assignedEmployeeId, ...rest } = data;
    // the loan number is picked inside the transaction; a clash with someone saving at the same moment just retries
    return retryOnLoanNoClash(() => prisma.$transaction(async (tx) => {
      const loan = await loanService.createWith(tx, {
        ...rest,
        customerId: draft.customerId,
        createdBy: assignedEmployeeId,
        loanDate: new Date(rest.loanDate),
        ...(rest.emiStartDate && { emiStartDate: new Date(rest.emiStartDate) }),
        termsAccepted: true, termsLanguage: terms.termsLanguage, termsVersion: terms.termsVersion,
      }, user.id);
      await tx.document.updateMany({
        where: { draftId: id, deletedAt: null },
        data: { loanId: loan.id, entityType: 'LOAN', entityId: loan.id, customerId: draft.customerId, draftId: null },
      });
      await tx.loanDraft.update({ where: { id }, data: { status: 'SUBMITTED', submittedAt: new Date(), loanId: loan.id } });
      return loan;
    }));
  }
}

export { KINDS };
export default new LoanDraftService();
