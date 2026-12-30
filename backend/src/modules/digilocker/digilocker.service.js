import { randomUUID } from 'crypto';
import prisma from '../../config/database.js';
import redis from '../../config/redis.js';
import AppError from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { encrypt, decrypt } from '../../utils/encryption.js';
import { surepassRequest, SurepassError } from '../../services/surepass.client.js';
import draftService, { DRAFT_EXPIRY_MS } from '../customer-drafts/customer-draft.service.js';

const REVIEW_TTL = 5 * 60; // how long fetched details stay available for staff to check
const PROVIDER_TIMEOUT_MS = 15000;
export const SESSION_ID = /^digilocker_[A-Za-z0-9]{1,64}$/; // Surepass client_id

// KycStep.tsx shows this exact text. Change both together and raise the version: an old screen is then refused.
export const CONSENT_VERSION = 'digilocker-1.0';
const CONSENT_TEXT = 'I agree that DFC may get my name, date of birth, gender, address, photo and masked Aadhaar number '
  + 'from DigiLocker to verify my identity for my loan application.';

// ── Surepass ──────────────────────────────────────────────────────────────────

/** Surepass `data`, or null for 404. Logs only the step and status: never the token, a link or a response. */
async function surepass(step, path, data) {
  let res;
  let body;
  try {
    ({ res, body } = await surepassRequest(`/api/v1/digilocker/${path}`, { body: data && { data }, timeoutMs: PROVIDER_TIMEOUT_MS }));
  } catch (err) {
    if (!(err instanceof SurepassError)) throw err;
    if (err.kind === 'NOT_SET_UP') throw new AppError('DigiLocker is not set up. Contact your administrator, or use Manual KYC.', 503);
    if (err.kind === 'TIMEOUT') throw new AppError('DigiLocker took too long to answer. Please try again.', 504);
    throw new AppError('DigiLocker is unavailable. Please try again later.', 502);
  }
  // The body repeats the status code; an error in either place is an error
  const code = res.ok ? Number(body?.status_code ?? res.status) : res.status;
  if (code === 404) return null;
  if (code >= 200 && code < 300 && body?.success !== false && body?.data) return body.data;

  // Not `code`: the logger redacts that key (OTPs). message_code is Surepass's reason label, no personal data.
  logger.warn({ step, httpStatus: code, reason: text(body?.message_code), json: !!body }, '[DigiLocker] Surepass request failed');
  // Our token, not the staff member's login: passing on a 401 would sign them out. A 403 without JSON is their firewall.
  if (code === 401 || (code === 403 && body)) throw new AppError('DigiLocker is not set up correctly. Contact your administrator, or use Manual KYC.', 503);
  throw new AppError('DigiLocker is unavailable. Please try again later.', 502);
}

const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/** Only the fields staff check. xml_url, mobile number and everything else in the response is dropped here. */
const toAadhaar = (data) => {
  const x = data?.aadhaar_xml_data || {};
  const a = x.address || {};
  const last4 = /\d{4}$/.exec(text(x.masked_aadhaar))?.[0];
  const aadhaar = {
    name: text(x.full_name), dob: /^\d{4}-\d{2}-\d{2}$/.test(text(x.dob)) ? text(x.dob) : '', gender: text(x.gender).toUpperCase(),
    maskedUid: last4 ? `XXXX-XXXX-${last4}` : null,
    co: text(x.care_of), house: text(a.house), street: text(a.street), lm: text(a.landmark), loc: text(a.loc),
    vtc: text(a.vtc), dist: text(a.dist), state: text(a.state), pc: text(x.zip), photo: text(x.profile_image),
  };
  if (!aadhaar.name || !last4) throw new AppError('DigiLocker did not return usable Aadhaar details. Try again, or use Manual KYC.', 422);
  return aadhaar;
};

const GENDER = { M: 'MALE', F: 'FEMALE', O: 'OTHER', T: 'OTHER' };

/** The form's own KYC shape (KycData in customerDraftStore.ts). No photo and no full number. */
const toKyc = (a, sessionId) => ({
  verified: true, source: 'digilocker', sessionId, verifiedAt: new Date().toISOString(), maskedAadhaar: a.maskedUid,
  name: a.name, dob: a.dob || null, gender: GENDER[a.gender] || null,
  address: [a.house, a.street, a.lm, a.loc, a.vtc, a.dist, a.state, a.pc].filter(Boolean).join(', ') || null,
  house: a.house || null, street: a.street || null, landmark: a.lm || null, area: a.loc || null,
  city: a.vtc || a.dist || null, state: a.state || null, pincode: a.pc || null,
});

const plain = (v) => String(v || '').toLowerCase().replace(/[\s.]+/g, ' ').trim();

/** Details staff already typed that differ from Aadhaar. They are shown, never overwritten. */
const findMismatch = (draft, aadhaar) => {
  const typed = draft.step2Data?.personal || {};
  return [
    typed.name && plain(typed.name) !== plain(aadhaar.name) && { field: 'name', typed: typed.name },
    typed.dob && aadhaar.dob && String(typed.dob).slice(0, 10) !== aadhaar.dob && { field: 'dob', typed: String(typed.dob).slice(0, 10) },
  ].filter(Boolean);
};

// ── Sessions ──────────────────────────────────────────────────────────────────

async function audit(action, userId, meta) {
  try {
    await prisma.kycAuditLog.create({ data: { action, userId, status: 'SUCCESS', meta } });
  } catch (e) {
    logger.error({ code: e.code, action }, '[DigiLocker] Audit write failed');
  }
}

async function ownSession(sessionId, userId) {
  const session = await prisma.digilockerSession.findUnique({ where: { id: sessionId } });
  if (!session || session.userId !== userId) throw new AppError('Session not found', 404);
  return session;
}

async function ownOpenDraft(draftId, userId) {
  const draft = await draftService.getById(draftId, userId);
  if (draft.status !== 'DRAFT') throw new AppError('Draft already submitted or cancelled', 400);
  return draft;
}

const reviewKey = (sessionId) => `digilocker:review:${sessionId}`;

/** Aadhaar details of a completed session: one Surepass call, then 5 minutes from Redis (encrypted) */
async function loadAadhaar(session) {
  if (session.status !== 'SUCCEEDED') throw new AppError('The customer has not finished in DigiLocker yet.', 400);
  const cached = await redis.get(reviewKey(session.id));
  if (cached) {
    try { return JSON.parse(decrypt(cached)); } catch { /* unreadable (key changed): fetch again */ }
  }
  const data = await surepass('download-aadhaar', `download-aadhaar/${session.id}`);
  if (!data) throw new AppError('DigiLocker has no Aadhaar for this session. Please start again.', 404);
  const saved = { aadhaar: toAadhaar(data), reviewExpiresAt: new Date(Date.now() + REVIEW_TTL * 1000).toISOString() };
  await redis.setex(reviewKey(session.id), REVIEW_TTL, encrypt(JSON.stringify(saved)));
  return saved;
}

const digilockerService = {

  /** Starts a session for one form. The link goes only to the staff member who asked, and is not stored or logged. */
  async initiateSession({ userId, draftId, newUser, redirectUrl }) {
    const draft = await ownOpenDraft(draftId, userId);
    const consent = await prisma.kycConsent.create({
      data: { userId, consentVersion: CONSENT_VERSION, consentText: CONSENT_TEXT, purpose: 'Aadhaar verification through DigiLocker', consentGiven: true },
    });

    const typed = draft.step2Data?.personal || {};
    const prefill = {
      ...(typed.name?.trim() && { full_name: typed.name.trim().slice(0, 250) }),
      ...(/^[6-9]\d{9}$/.test(typed.mobile || '') && { mobile_number: typed.mobile }),
      ...(typed.email?.trim() && { user_email: typed.email.trim() }),
    };
    const data = await surepass('initialize', 'initialize', {
      signup_flow: newUser, // docs: true for new DigiLocker users, false for existing ones
      aadhaar_xml: true,
      skip_main_screen: false,
      // Surepass's firewall answers 403 to any body with a localhost address; the form still polls for the result
      ...(new URL(redirectUrl).hostname !== 'localhost' && { redirect_url: redirectUrl }),
      state: randomUUID(),
      ...(Object.keys(prefill).length && { prefill_options: prefill }),
    });
    const seconds = Number(data?.expiry_seconds);
    if (!SESSION_ID.test(data?.client_id || '') || !/^https:\/\//.test(data?.url || '') || !(seconds > 0)) {
      throw new AppError('DigiLocker returned an unexpected answer. Please try again later.', 502);
    }

    const expiresAt = new Date(Date.now() + seconds * 1000);
    await prisma.$transaction([
      prisma.digilockerSession.create({
        data: { id: data.client_id, userId, draftId, consentId: consent.id, docTypes: ['aadhaar'], redirectUrl, expiresAt },
      }),
      prisma.kycConsent.update({ where: { id: consent.id }, data: { sessionId: data.client_id } }),
    ]);
    await audit('DIGILOCKER_SESSION_INITIATED', userId, { sessionId: data.client_id, draftId, consentId: consent.id });
    return { sessionId: data.client_id, authorizationUrl: data.url, expiresAt: expiresAt.toISOString() };
  },

  /** Only Surepass's status answer completes a session; the browser coming back proves nothing. */
  async getSessionStatus({ sessionId, userId }) {
    const session = await ownSession(sessionId, userId);
    if (session.status !== 'CREATED') return { status: session.status.toLowerCase() };

    let status;
    if (session.expiresAt < new Date()) status = 'EXPIRED';
    else {
      const data = await surepass('status', `status/${sessionId}`);
      if (!data || data.failed === true) status = 'FAILED';
      else if (data.completed !== true) return { status: 'created' };
      else status = data.aadhaar_linked === true ? 'SUCCEEDED' : 'AADHAAR_NOT_LINKED';
    }
    const { count } = await prisma.digilockerSession.updateMany({
      where: { id: sessionId, status: 'CREATED' },
      data: { status, ...(status === 'SUCCEEDED' && { documentsConsented: ['aadhaar'] }) },
    });
    if (count && status === 'SUCCEEDED') await audit('DIGILOCKER_CONSENT_RECEIVED', userId, { sessionId });
    return { status: status.toLowerCase() };
  },

  /** For the review screen only. Saves nothing on the form. */
  async getReview({ sessionId, userId }) {
    const session = await ownSession(sessionId, userId);
    if (session.appliedAt) throw new AppError('This DigiLocker verification was already used. Please start again.', 409);
    const draft = await ownOpenDraft(session.draftId, userId);
    const { aadhaar, reviewExpiresAt } = await loadAadhaar(session);
    return { draftId: session.draftId, aadhaar, mismatch: findMismatch(draft, aadhaar), reviewExpiresAt };
  },

  /** Staff confirmed the details: the only place that marks KYC verified. Safe to repeat. */
  async confirm({ sessionId, userId, mismatchChecked }) {
    const session = await ownSession(sessionId, userId);
    if (!session.draftId) throw new AppError('Session not found', 404);
    const aadhaar = session.appliedAt ? null : (await loadAadhaar(session)).aadhaar;

    const kyc = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_drafts WHERE id = ${session.draftId} FOR UPDATE`;
      const draft = await tx.customerDraft.findFirst({
        where: { id: session.draftId, createdBy: userId, status: 'DRAFT', deletedAt: null, expiresAt: { gt: new Date() } },
      });
      if (!draft) throw new AppError('Draft not found', 404);
      if (draft.step1Data?.verified && draft.step1Data.sessionId === sessionId) return draft.step1Data;

      const mismatch = aadhaar ? findMismatch(draft, aadhaar) : [];
      if (mismatch.length && !mismatchChecked) throw new AppError('The name or date of birth differs from what was typed. Check it and tick the box.', 409);
      const { count } = await tx.digilockerSession.updateMany({
        where: { id: sessionId, status: 'SUCCEEDED', appliedAt: null }, data: { appliedAt: new Date() },
      });
      if (!count) throw new AppError('This DigiLocker verification was already used. Please start again.', 409);

      const step1Data = toKyc(aadhaar, sessionId);
      const personal = draft.step2Data?.personal;
      await tx.customerDraft.update({
        where: { id: draft.id },
        data: {
          step1Data, step1Done: true, currentStep: Math.max(draft.currentStep, 1), expiresAt: new Date(Date.now() + DRAFT_EXPIRY_MS),
          ...(personal && { step2Data: { ...draft.step2Data, personal: { ...personal, maskedAadhaar: aadhaar.maskedUid } } }),
        },
      });
      await tx.kycAuditLog.create({
        data: { action: 'DIGILOCKER_CONFIRMED', userId, status: 'SUCCESS', meta: { sessionId, draftId: draft.id, mismatch: mismatch.map((m) => m.field) } },
      });
      return step1Data;
    });
    await redis.del(reviewKey(sessionId)).catch(() => {}); // it expires by itself anyway
    return { kyc };
  },
};

export default digilockerService;
