import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { generateCustomerDraftNo, generateCustomerNo } from '../../utils/idGenerator.js';
import { encrypt, decrypt } from '../../utils/encryption.js';
import { verhoeffValidate } from '../../utils/verhoeff.js';
import { assertAdult } from '../../utils/age.js';
import { assertDifferentPhones } from '../../utils/customerPhones.js';
import { moveObject, deleteObject } from './draft-files.js';
import { requiredDocs, missingDocs } from './required-docs.js';
import smsService, { normalizePhone } from '../sms/sms.service.js';
import { logger } from '../../utils/logger.js';
export const DRAFT_EXPIRY_MS = 60 * 60 * 1000; // unfinished drafts live 1 hour from the last save

// ── Clearing Aadhaar data from closed forms ──────────────────────────────────
const AADHAAR_CLEAR_AFTER_MS = 15 * 60 * 1000;
// How KYC was done is kept; everything else in step1Data is Aadhaar data
const KYC_KEEP = ['verified', 'verifiedAt', 'source', 'sessionId', 'fromDigilocker'];
// Prefilled by DigiLocker. An edited value cannot be told from an untouched one, so all of them go.
const DIGILOCKER_DETAILS = ['name', 'dob', 'gender', 'address', 'house', 'street', 'landmark', 'areaId', 'cityId', 'stateId', 'pincode',
  '_aadhaarState', '_aadhaarDist', '_aadhaarVtc'];
// The KYC screen uploads the Aadhaar photo as aadhaar-<time>.jpg (KycStep.tsx); any other photo was taken by staff
const AADHAAR_PHOTO = /^photos\/\d{4}-\d{2}-\d{2}\/aadhaar-\d+-[0-9a-f]{8}\.jpg$/;

/** Forms closed over 15 minutes ago that never became a customer */
const clearableForms = () => {
  const cutoff = new Date(Date.now() - AADHAAR_CLEAR_AFTER_MS);
  return { customerId: null, OR: [{ status: 'EXPIRED', expiresAt: { lt: cutoff } }, { status: 'CANCELLED', deletedAt: { lt: cutoff } }] };
};

/** Names of the Aadhaar fields a form still holds */
const heldAadhaar = ({ step1Data, step2Data }) => {
  const kyc = step1Data || {};
  const personal = step2Data?.personal || {};
  const viaDigilocker = kyc.source === 'digilocker' || kyc.sessionId || kyc.fromDigilocker;
  return {
    kyc: Object.keys(kyc).filter((k) => kyc[k] && !KYC_KEEP.includes(k)),
    personal: [
      ...['maskedAadhaar', ...(viaDigilocker ? DIGILOCKER_DETAILS : [])].filter((k) => personal[k]),
      ...(AADHAAR_PHOTO.test(personal.photoKey || '') ? ['photoKey'] : []),
    ],
  };
};

const photoUsedElsewhere = async (tx, draftId, key) => {
  const [{ used }] = await tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM customers WHERE "photoPath" = ${key})
        OR EXISTS (SELECT 1 FROM nominees WHERE "photoPath" = ${key})
        OR EXISTS (SELECT 1 FROM guarantors WHERE "photoPath" = ${key})
        OR EXISTS (SELECT 1 FROM users WHERE "photoPath" = ${key})
        OR EXISTS (SELECT 1 FROM customer_drafts WHERE id <> ${draftId}
             AND ("photoKey" = ${key} OR position(${key} in concat("step2Data"::text, "step3Data"::text, "step4Data"::text)) > 0)) AS used`;
  return used;
};

const parseDate = (v) => {
  if (!v) return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};

const calcAge = (dob) => {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age > 0 ? age : null;
};

const validateMobile = (v) => !v || /^[6-9]\d{9}$/.test(v);
const validateIfsc = (v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(v);
const validatePincode = (v) => !v || /^\d{6}$/.test(v);
const GUARANTOR_FIELDS = ['name', 'dob', 'mobile', 'photoKey', 'idProofType', 'identificationNo', 'address', 'pan', 'holderName', 'accountNo', 'ifsc', 'bankName', 'branchName'];

// Every field on the customer form is required. Same lists as the form's steps (customers/add/steps).
const PERSONAL_REQUIRED = {
  branchId: 'Branch', employeeId: 'Assigned employee', registrationDate: 'Registration date', photoKey: 'Customer photo',
  name: 'Customer name', gender: 'Gender', maritalStatus: 'Marital status', fatherSpouseName: "Father's name", motherName: "Mother's name", bloodGroup: 'Blood group',
  altMobile: 'Alternate mobile 1', altMobile2: 'Alternate mobile 2', email: 'Email address',
  house: 'House / flat no.', street: 'Street', areaId: 'Area / village', cityId: 'City / town', pincode: 'PIN code', landmark: 'Landmark', address: 'Full address',
  occupation: 'Occupation', income: 'Monthly income', jobAddress: 'Workplace address', pan: 'PAN number', maskedAadhaar: 'Aadhaar (complete KYC first)',
};
const BANK_REQUIRED = { holderName: 'Account holder name', accountNo: 'Account number', bankName: 'Bank name', branchName: 'Bank branch name', ifsc: 'IFSC code' };
const NOMINEE_REQUIRED = {
  photoKey: 'photo', name: 'full name', relationship: 'relationship', gender: 'gender', mobile: 'mobile number',
  idProofType: 'identity proof', identificationNo: 'identity ID number',
  holderName: 'account holder name', accountNo: 'account number', ifsc: 'IFSC code', bankName: 'bank name', branchName: 'branch name',
};
const GUARANTOR_REQUIRED = Object.fromEntries(Object.entries(NOMINEE_REQUIRED).filter(([k]) => k !== 'relationship' && k !== 'gender'));

const requireFields = (values, fields, prefix = '') => {
  for (const [key, label] of Object.entries(fields)) {
    if (!String(values?.[key] ?? '').trim()) throw new AppError(`${prefix}${label} is required`, 400);
  }
};
/** Also run at submit: a draft may have been saved before these rules, or written by the DigiLocker prefill */
const assertCustomerComplete = (personal, bank, draft) => {
  requireFields({ ...personal, photoKey: personal.photoKey || draft.photoKey }, PERSONAL_REQUIRED);
  requireFields(bank, BANK_REQUIRED);
  assertDifferentPhones(personal.mobile, personal.altMobile, personal.altMobile2);
};

/**
 * An existing (not deleted) customer that already has this mobile, email or PAN, or null.
 * The error names WHICH detail clashed, so staff know what to change.
 */
export async function findDuplicate({ mobile, email, pan }) {
  const mail = email?.trim().toLowerCase() || null;
  const panNo = pan?.trim().toUpperCase() || null;
  const match = await prisma.customer.findFirst({
    where: {
      deletedAt: null,
      OR: [{ phone: mobile }, ...(mail ? [{ email: mail }] : []), ...(panNo ? [{ pan: panNo }] : [])],
    },
    select: { id: true, appNo: true, name: true, phone: true, email: true, pan: true },
  });
  if (!match) return null;
  const fields = [
    mobile && match.phone === mobile && { field: 'mobile', label: 'mobile number' },
    mail && match.email === mail && { field: 'email', label: 'email address' },
    panNo && match.pan === panNo && { field: 'pan', label: 'PAN' },
  ].filter(Boolean);
  return { match, fields };
}

export const duplicateError = ({ match, fields }) => new AppError(
  `This ${fields.map((f) => f.label).join(' and ')} already belongs to ${match.name} (${match.appNo}). Use different details or open that customer.`,
  409,
  fields.map((f) => ({ field: f.field, message: `Already used by ${match.appNo}`, existingId: match.id })),
);

/** A form as the browser may see it: the encrypted number and Aadhaar photo stay server-side (the number only via revealAadhaar) */
export const safeDraft = (draft) => {
  if (!draft?.step1Data) return draft;
  const { aadhaarEnc, aadhaarPhoto: _p, ...safe } = draft.step1Data;
  return { ...draft, step1Data: { ...safe, canReveal: !!aadhaarEnc } };
};

class CustomerDraftService {
  async create(userId) {
    const expiresAt = new Date(Date.now() + DRAFT_EXPIRY_MS);
    // Two simultaneous creates can pick the same free number; the unique index rejects one, so retry
    for (let attempt = 0; ; attempt++) {
      try {
        return await prisma.customerDraft.create({
          data: { draftNo: await generateCustomerDraftNo(), createdBy: userId, expiresAt },
        });
      } catch (err) {
        if (err.code !== 'P2002' || attempt >= 4) throw err;
      }
    }
  }

  /** Close a draft and free its number (CDFT-0003 -> CDFT-0003~<id>) so the next new draft can reuse it. */
  async releaseDraft(draft, status) {
    const no = draft.draftNo.split('~')[0];
    await this.deleteDraftFiles(draft.id).catch(() => {});
    const updated = await prisma.customerDraft.update({
      where: { id: draft.id },
      data: { status, deletedAt: new Date(), draftNo: `${no}~${draft.id.slice(0, 8)}` },
    });
    // In-app notification so the user sees why the profile disappeared (best effort)
    const label = draft.step2Data?.personal?.name ? `${draft.step2Data.personal.name} (${no})` : no;
    const body = status === 'EXPIRED'
      ? `Your unfinished customer profile ${label} was deleted automatically because 1 hour passed without it being completed.`
      : `Your unfinished customer profile ${label} has been deleted.`;
    await prisma.notification.create({
      data: {
        userId: draft.createdBy, channel: 'IN_APP', templateKey: 'DRAFT_DELETED', recipient: draft.createdBy,
        subject: 'Unfinished profile deleted', body, status: 'SENT', sentAt: new Date(),
      },
    }).catch(() => {});
    return updated;
  }

  /** The user's live drafts that have at least one saved step (empty ones are not worth resuming). */
  async listUnfinished(userId) {
    const drafts = await prisma.customerDraft.findMany({
      where: {
        createdBy: userId, status: 'DRAFT', deletedAt: null, expiresAt: { gt: new Date() },
        OR: [{ step1Done: true }, { step2Done: true }, { step3Done: true }, { step4Done: true }, { step5Done: true }],
      },
      select: { id: true, draftNo: true, currentStep: true, expiresAt: true, createdAt: true, step1Data: true, step2Data: true },
      orderBy: { expiresAt: 'desc' },
    });
    return drafts.map(({ step1Data, step2Data, ...d }) => ({ ...d, name: step2Data?.personal?.name || step1Data?.name || null }));
  }

  /** Auto-delete drafts whose hour ran out (called by the scheduler). */
  async purgeExpired() {
    const stale = await prisma.customerDraft.findMany({
      where: { status: 'DRAFT', deletedAt: null, expiresAt: { lt: new Date() } },
      select: { id: true, draftNo: true, createdBy: true, step2Data: true },
    });
    for (const d of stale) await this.releaseDraft(d, 'EXPIRED');
    return stale.length;
  }

  /**
   * Read-only: closed forms that still hold Aadhaar data, with field names only, never values.
   * shortcut: reads every closed form each run, add a cleared-at column once there are tens of thousands.
   */
  async findAadhaarToClear() {
    const forms = await prisma.customerDraft.findMany({
      where: clearableForms(),
      select: { id: true, status: true, expiresAt: true, deletedAt: true, step1Data: true, step2Data: true },
      orderBy: { createdAt: 'asc' },
    });
    return forms.map((f) => {
      const held = heldAadhaar(f);
      return { id: f.id, status: f.status, closedAt: f.status === 'EXPIRED' ? f.expiresAt : f.deletedAt, fields: [...held.kyc, ...held.personal.map((k) => `personal.${k}`)] };
    }).filter((f) => f.fields.length);
  }

  /** Clears one closed form. Status and time are checked again under a row lock, so running it twice or late is safe. */
  async clearAadhaar(draftId) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_drafts WHERE id = ${draftId} FOR UPDATE`;
      const draft = await tx.customerDraft.findFirst({ where: { id: draftId, ...clearableForms() }, select: { step1Data: true, step2Data: true } });
      const held = draft && heldAadhaar(draft);
      if (!held || !(held.kyc.length + held.personal.length)) return 'SKIPPED';

      const { step1Data, step2Data } = draft;
      const key = held.personal.includes('photoKey') && step2Data.personal.photoKey;
      // Storage down: the reference stays, so the next run finds this form again and retries the file
      const photoKept = key && !(await photoUsedElsewhere(tx, draftId, key)) && !(await deleteObject(key, draftId));
      const without = (obj, drop) => Object.fromEntries(Object.entries(obj).filter(([k]) => !drop(k)));
      await tx.customerDraft.update({
        where: { id: draftId },
        data: {
          ...(step1Data && { step1Data: without(step1Data, (k) => !KYC_KEEP.includes(k)) }),
          ...(step2Data?.personal && {
            step2Data: { ...step2Data, personal: without(step2Data.personal, (k) => held.personal.includes(k) && !(k === 'photoKey' && photoKept)) },
          }),
        },
      });
      return photoKept ? 'PHOTO_PENDING' : 'CLEARED';
    }, { timeout: 30_000 });
  }

  async clearClosedAadhaar() {
    for (const { id } of await this.findAadhaarToClear()) {
      try {
        logger.info({ draftId: id, result: await this.clearAadhaar(id) }, 'Aadhaar data of a closed form');
      } catch (err) {
        logger.error({ draftId: id, result: 'FAILED', code: err.code }, 'Aadhaar data of a closed form');
      }
    }
  }

  async getById(draftId, userId) {
    const draft = await prisma.customerDraft.findFirst({
      where: { id: draftId, createdBy: userId, deletedAt: null },
    });
    if (!draft) throw new AppError('Draft not found', 404);
    if (draft.expiresAt && new Date() > draft.expiresAt) {
      if (draft.status === 'DRAFT') await this.releaseDraft(draft, 'EXPIRED');
      throw new AppError('Draft has expired. Please start a new application.', 400);
    }
    return draft;
  }

  async updateStep(draftId, userId, step, data) {
    const draft = await this.getById(draftId, userId);
    if (draft.status !== 'DRAFT') throw new AppError('Draft already submitted or cancelled', 400);
    if (step < 1 || step > 5) throw new AppError('Invalid step number', 400);

    // Server-side validation per step
    if (step === 2) {
      const p = data.personal || {};
      const b = data.bank || {};
      if (!p.name?.trim()) throw new AppError('Customer name is required', 400);
      assertAdult(p.dob, 'Customer');
      const mobile = p.mobile?.replace(/\D/g, '');
      if (!mobile || !validateMobile(mobile)) throw new AppError('Valid 10-digit Indian mobile number is required', 400);
      assertCustomerComplete(p, b, draft);
      if (!(parseFloat(p.income) > 0)) throw new AppError('Monthly income must be more than zero', 400);
      if (p.altMobile && !validateMobile(p.altMobile.replace(/\D/g, ''))) throw new AppError('Invalid alternative mobile number', 400);
      if (p.altMobile2 && !validateMobile(p.altMobile2.replace(/\D/g, ''))) throw new AppError('Invalid second alternative mobile number', 400);
      if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new AppError('Invalid email address', 400);
      if (p.pincode && !validatePincode(p.pincode)) throw new AppError('Invalid 6-digit PIN code', 400);
      if (p.pan?.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(p.pan.trim())) throw new AppError('Invalid PAN number format', 400);
      if (b.ifsc && !validateIfsc(b.ifsc)) throw new AppError('Invalid IFSC code format', 400);
      if (b.accountNo && b.confirmAccountNo && b.accountNo !== b.confirmAccountNo) {
        throw new AppError('Bank account numbers do not match', 400);
      }
      const dup = await findDuplicate({ mobile, email: p.email, pan: p.pan });
      if (dup) throw duplicateError(dup);
      // The browser cannot claim a verified number: stamp it only from our own OTP record, or an earlier stamp for the same number
      const mobileNo = normalizePhone(mobile);
      delete p.verifiedMobile;
      if (await smsService.isVerified(userId, mobileNo) || draft.step2Data?.personal?.verifiedMobile === mobileNo) {
        p.verifiedMobile = mobileNo;
      }
      // Strip confirmAccountNo — never persist it
      if (data.bank) delete data.bank.confirmAccountNo;
    }

    if (step === 3) {
      const nominees = (data.nominees || []).filter((n) => n?.name?.trim());
      if (nominees.length < 1) throw new AppError('A nominee is required', 400);
      for (const [i, n] of nominees.entries()) {
        assertAdult(n.dob, `Nominee ${i + 1}`);
        requireFields(n, NOMINEE_REQUIRED, `Nominee ${i + 1}: `);
        const mob = n.mobile?.replace(/\D/g, '');
        if (mob && !validateMobile(mob)) throw new AppError(`Nominee ${i + 1}: invalid mobile number`, 400);
        if (n.ifsc && !validateIfsc(n.ifsc)) throw new AppError(`Nominee ${i + 1}: invalid IFSC`, 400);
        if (n.pan?.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(n.pan.trim())) throw new AppError(`Nominee ${i + 1}: invalid PAN format`, 400);
      }
    }

    if (step === 4) {
      // A guarantor keeps only these fields; anything else the client sends is dropped
      data.guarantors = (data.guarantors || []).map((g) =>
        Object.fromEntries(GUARANTOR_FIELDS.filter((k) => g?.[k] !== undefined).map((k) => [k, g[k]])));
      const guarantors = data.guarantors.filter((g) => g.name?.trim());
      if (guarantors.length < 2) throw new AppError('Exactly 2 guarantors are required', 400);
      for (const [i, g] of guarantors.entries()) {
        const mob = g.mobile?.replace(/\D/g, '');
        if (!mob || !validateMobile(mob)) throw new AppError(`Guarantor ${i + 1}: valid mobile number is required`, 400);
        assertAdult(g.dob, `Guarantor ${i + 1}`);
        if (!/^photos\//.test(g.photoKey || '')) throw new AppError(`Guarantor ${i + 1}: photo is required`, 400);
        if (!g.idProofType || !g.identificationNo?.trim()) throw new AppError(`Guarantor ${i + 1}: identity proof and ID number are required`, 400);
        if (!g.holderName?.trim() || !g.accountNo?.trim() || !g.bankName?.trim()) throw new AppError(`Guarantor ${i + 1}: bank account holder, account number and bank name are required`, 400);
        if (!g.ifsc || !validateIfsc(g.ifsc)) throw new AppError(`Guarantor ${i + 1}: valid IFSC is required`, 400);
        if (g.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(g.pan)) throw new AppError(`Guarantor ${i + 1}: PAN must look like ABCDE1234F`, 400);
        if (g.address && String(g.address).length > 300) throw new AppError(`Guarantor ${i + 1}: address is too long`, 400);
        requireFields(g, GUARANTOR_REQUIRED, `Guarantor ${i + 1}: `);
      }
    }

    if (step === 1) {
      const prev = draft.step1Data || {};
      if (data.manual) {
        const uid = String(data.aadhaar || '').replace(/\D/g, '');
        if (!/^[2-9]\d{11}$/.test(uid) || !verhoeffValidate(uid)) throw new AppError('Invalid Aadhaar number', 400);
        // Manual entry is not verified against UIDAI/DigiLocker
        data = {
          verified: false, source: 'manual', sessionId: null, maskedAadhaar: `XXXX-XXXX-${uid.slice(-4)}`, aadhaarEnc: encrypt(uid),
          // DigiLocker details may still be in step 2 after a switch to manual, so the cleanup must know
          ...((prev.source === 'digilocker' || prev.fromDigilocker) && { fromDigilocker: true }),
        };
      } else {
        // KYC is written only by manual entry above or digilocker.service confirm(); the browser's copy is never trusted
        data = prev.source ? prev : { verified: false };
      }
    }

    return prisma.customerDraft.update({
      where: { id: draftId },
      data: {
        [`step${step}Data`]: data,
        [`step${step}Done`]: true,
        currentStep: Math.max(draft.currentStep, step),
        expiresAt: new Date(Date.now() + DRAFT_EXPIRY_MS),
      },
    });
  }

  /** Full Aadhaar number for the on-screen reveal. Audited; only available when we hold it (manual entry or an unmasked DigiLocker UID). */
  async revealAadhaar(draftId, userId) {
    const draft = await this.getById(draftId, userId);
    const enc = draft.step1Data?.aadhaarEnc;
    if (!enc) throw new AppError('Full Aadhaar number is not available for this draft', 404);
    await prisma.kycAuditLog.create({
      data: { action: 'AADHAAR_REVEALED', userId, status: 'SUCCESS', meta: { draftId } },
    }).catch(() => { throw new AppError('The Aadhaar number cannot be shown right now because this view could not be recorded. Please try again.', 503); });
    return { aadhaar: decrypt(enc) };
  }

  async savePhoto(draftId, userId, photoKey) {
    await this.getById(draftId, userId);
    return prisma.customerDraft.update({ where: { id: draftId }, data: { photoKey } });
  }

  async getPreview(draftId, userId) {
    const draft = await this.getById(draftId, userId);
    const documents = await prisma.document.findMany({
      where: { customerDraftId: draftId, deletedAt: null },
      select: {
        id: true, documentType: true, category: true,
        originalName: true, fileSize: true, mimeType: true, filePath: true, uploadedAt: true,
      },
      orderBy: { uploadedAt: 'asc' },
    });

    // Calculate ages server-side — never trust frontend
    const s2 = draft.step2Data || {};
    const personal = s2.personal || {};
    const nominees = (draft.step3Data?.nominees || []).map((n) => ({
      ...n,
      age: calcAge(n?.dob),
    }));
    const guarantors = (draft.step4Data?.guarantors || []).map((g) => ({
      ...g,
      age: calcAge(g?.dob),
    }));

    // Mask sensitive fields for preview
    const safePersonal = {
      ...personal,
      age: calcAge(personal.dob),
      // Never expose raw bank account in preview
      bankAccountNo: personal.bankAccountNo ? '****' + String(personal.bankAccountNo).slice(-4) : undefined,
    };

    return {
      draft: {
        ...safeDraft(draft),
        step2Data: { ...s2, personal: safePersonal },
        step3Data: { nominees },
        step4Data: { guarantors },
      },
      documents,
    };
  }

  async submit(draftId, userId) {
    const draft = await this.getById(draftId, userId);
    if (draft.status !== 'DRAFT') throw new AppError('Draft already submitted', 409);
    if (!draft.step2Done) throw new AppError('Personal information is required', 400);
    if (!draft.step3Done) throw new AppError('Nominee details are required', 400);
    if (!draft.step4Done) throw new AppError('Guarantor details are required', 400);

    const s2 = draft.step2Data || {};
    const personal = s2.personal || {};
    const bank = s2.bank || {};
    const nominees = (draft.step3Data?.nominees || []).filter((n) => n?.name?.trim());
    const guarantors = (draft.step4Data?.guarantors || []).filter((g) => g?.name?.trim());

    if (nominees.length < 1) throw new AppError('A nominee is required', 400);
    if (guarantors.length < 2) throw new AppError('Exactly 2 guarantors are required', 400);
    // Again here: a draft's steps may have been saved before this rule, or written by the DigiLocker prefill
    assertAdult(personal.dob, 'Customer');
    nominees.forEach((n, i) => assertAdult(n.dob, `Nominee ${i + 1}`));
    guarantors.forEach((g, i) => assertAdult(g.dob, `Guarantor ${i + 1}`));
    if (normalizePhone(personal.mobile) !== personal.verifiedMobile) throw new AppError('Verify the customer mobile number with OTP', 400);
    assertCustomerComplete(personal, bank, draft);
    nominees.forEach((n, i) => requireFields(n, NOMINEE_REQUIRED, `Nominee ${i + 1}: `));
    guarantors.forEach((g, i) => requireFields(g, GUARANTOR_REQUIRED, `Guarantor ${i + 1}: `));

    // The form enforces this too, but a request that skips the form must not create a customer without papers
    const uploaded = await prisma.document.findMany({
      where: { customerDraftId: draftId, deletedAt: null },
      select: { category: true, documentType: true },
    });
    const missing = missingDocs(requiredDocs({ occupation: personal.occupation, nominees, guarantors }), uploaded);
    if (missing.length) {
      throw new AppError(`Required documents missing: ${missing.map((m) => m.label).join(', ')}`, 400, missing);
    }

    // Last line of defence; the same check already ran when the personal details were saved
    const dup = await findDuplicate({ mobile: personal.mobile, email: personal.email, pan: personal.pan });
    if (dup) throw duplicateError(dup);

    const appNo = await generateCustomerNo();
    const age = calcAge(personal.dob);

    // Validate new fields
    if (personal.pan?.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(personal.pan.trim())) {
      throw new AppError('Invalid PAN number format', 400);
    }
    if (personal.altMobile && !validateMobile(personal.altMobile.replace(/\D/g, ''))) {
      throw new AppError('Invalid alternative mobile number', 400);
    }
    if (personal.altMobile2 && !validateMobile(personal.altMobile2.replace(/\D/g, ''))) {
      throw new AppError('Invalid second alternative mobile number', 400);
    }

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          appNo,
          name: personal.name.trim(),
          fatherName: personal.fatherSpouseName?.trim() || null,
          motherName: personal.motherName?.trim() || null,
          dob: parseDate(personal.dob),
          age,
          gender: personal.gender ? personal.gender.toUpperCase() : undefined,
          maritalStatus: personal.maritalStatus ? personal.maritalStatus.toUpperCase() : undefined,
          bloodGroup: personal.bloodGroup || null,
          occupation: personal.occupation?.trim() || null,
          jobAddress: personal.jobAddress?.trim() || null,
          income: personal.income ? parseFloat(personal.income) : null,
          phone: personal.mobile,
          altPhone: personal.altMobile || null,
          altPhone2: personal.altMobile2 || null,
          email: personal.email ? personal.email.toLowerCase().trim() : null,
          address: personal.address?.trim() || null,
          // No separate house column: the customer record keeps house and street together
          street: [personal.house, personal.street].map((s) => s?.trim()).filter(Boolean).join(', ') || null,
          landmark: personal.landmark?.trim() || null,
          pincode: personal.pincode || null,
          stateId: personal.stateId || null,
          cityId: personal.cityId?.trim() || null,
          areaId: personal.areaId?.trim() || null,
          pan: personal.pan ? personal.pan.toUpperCase() : null,
          aadhaar: personal.maskedAadhaar || null,
          photoPath: draft.photoKey || personal.photoKey || null,
          bankAccountNo: bank.accountNo ? encrypt(bank.accountNo) : null,
          bankHolderName: bank.holderName?.trim() || null,
          bankName: bank.bankName?.trim() || null,
          bankBranch: bank.branchName?.trim() || null,
          bankIfsc: bank.ifsc ? bank.ifsc.toUpperCase() : null,
          branchId: personal.branchId || null,
          employeeId: personal.employeeId || null,
          kycVerified: !!(draft.step1Data?.verified),
          kycVerifiedAt: draft.step1Data?.verified ? new Date() : null,
          createdAt: personal.registrationDate ? parseDate(personal.registrationDate) : undefined,
          createdBy: userId,
        },
      });

      for (const [i, nom] of nominees.entries()) {
        await tx.nominee.create({
          data: {
            customerId: customer.id,
            slot: i + 1,
            name: nom.name,
            phone: nom.mobile || null,
            relationship: nom.relationship || null,
            dob: parseDate(nom.dob),
            age: calcAge(nom.dob),
            aadhaar: nom.aadhaar || null,
            pan: nom.pan ? nom.pan.toUpperCase() : null,
            idProofType: nom.idProofType || null,
            identificationNo: nom.identificationNo || null,
            bankAccountNo: nom.accountNo ? encrypt(nom.accountNo) : null,
            bankHolderName: nom.holderName || null,
            bankName: nom.bankName || null,
            bankBranch: nom.branchName || null,
            bankIfsc: nom.ifsc ? nom.ifsc.toUpperCase() : null,
            photoPath: nom.photoKey || null,
            createdBy: userId,
          },
        });
      }

      for (const [i, gua] of guarantors.entries()) {
        await tx.guarantor.create({
          data: {
            customerId: customer.id,
            slot: i + 1,
            name: gua.name,
            phone: gua.mobile,
            dob: parseDate(gua.dob),
            age: calcAge(gua.dob),
            idProofType: gua.idProofType || null,
            identificationNo: gua.identificationNo || null,
            address: gua.address?.trim() || null,
            pan: gua.pan ? gua.pan.toUpperCase() : null,
            bankAccountNo: gua.accountNo ? encrypt(gua.accountNo) : null,
            bankHolderName: gua.holderName || null,
            bankName: gua.bankName || null,
            bankBranch: gua.branchName || null,
            bankIfsc: gua.ifsc ? gua.ifsc.toUpperCase() : null,
            photoPath: gua.photoKey || null,
            createdBy: userId,
          },
        });
      }

      await tx.document.updateMany({
        where: { customerDraftId: draftId, deletedAt: null },
        data: { customerId: customer.id },
      });

      await tx.customerDraft.update({
        where: { id: draftId },
        data: { status: 'SUBMITTED', customerId: customer.id, submittedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          userId,
          customerId: customer.id,
          action: 'CREATE',
          entity: 'Customer',
          entityId: customer.id,
          newValues: { appNo, name: customer.name, phone: customer.phone },
        },
      });

      return customer;
    });

    await this.moveFilesToCustomerFolder(draft, created);
    return created;
  }

  /** customers/CDFT-0006/... -> customers/CUST-0006/... (after the commit; a failed move keeps the old, still valid key) */
  async moveFilesToCustomerFolder(draft, customer) {
    const from = `customers/${draft.draftNo}/`;
    const to = `customers/${customer.appNo}/`;
    const docs = await prisma.document.findMany({
      where: { customerDraftId: draft.id, deletedAt: null, filePath: { startsWith: from } },
      select: { id: true, filePath: true },
    });
    for (const d of docs) {
      const key = to + d.filePath.slice(from.length);
      if (await moveObject(d.filePath, key)) {
        await prisma.document.update({ where: { id: d.id }, data: { filePath: key, fileName: key } });
      }
    }
    if (customer.photoPath?.startsWith(from)) {
      const key = to + customer.photoPath.slice(from.length);
      if (await moveObject(customer.photoPath, key)) {
        await prisma.customer.update({ where: { id: customer.id }, data: { photoPath: key } });
      }
    }
  }

  /** A closed draft's uploads are useless, so remove them from storage. */
  async deleteDraftFiles(draftId) {
    const docs = await prisma.document.findMany({ where: { customerDraftId: draftId }, select: { filePath: true } });
    const draft = await prisma.customerDraft.findUnique({ where: { id: draftId }, select: { photoKey: true } });
    const keys = [...docs.map((d) => d.filePath), draft?.photoKey].filter((k) => k?.startsWith('customers/'));
    for (const k of keys) await deleteObject(k);
    await prisma.document.updateMany({ where: { customerDraftId: draftId, deletedAt: null }, data: { deletedAt: new Date() } });
  }

  async deleteDraft(draftId, userId) {
    const draft = await this.getById(draftId, userId);
    if (draft.status === 'SUBMITTED') throw new AppError('Cannot delete a submitted draft', 400);
    return this.releaseDraft(draft, 'CANCELLED');
  }
}

export default new CustomerDraftService();
