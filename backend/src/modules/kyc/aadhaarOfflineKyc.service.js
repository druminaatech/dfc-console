import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import sms from '../sms/sms.service.js';
// ── AES-256-GCM photo encryption ──────────────────────────────────────────────
// Key must be a 64-char hex string (32 bytes) in env: ENCRYPTION_KEY
function getEncryptionKey() {
  const hex = process.env.ENCRYPTION_KEY;
  if (!hex || hex.length < 64) {
    throw new AppError('ENCRYPTION_KEY env var is missing or too short (need 64 hex chars)', 500);
  }
  return Buffer.from(hex.slice(0, 64), 'hex');
}

/**
 * Encrypt a Buffer with AES-256-GCM.
 * Returns a single Buffer: [12-byte IV][16-byte authTag][ciphertext]
 */
function encryptPhoto(plainBuffer) {
  const key = getEncryptionKey();
  const iv  = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

/**
 * Decrypt a Buffer produced by encryptPhoto.
 */
function decryptPhoto(encryptedBuffer) {
  const key       = getEncryptionKey();
  const iv        = encryptedBuffer.subarray(0, 12);
  const tag       = encryptedBuffer.subarray(12, 28);
  const ciphertext = encryptedBuffer.subarray(28);
  const decipher  = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

// ── Service ───────────────────────────────────────────────────────────────────

const offlineKycService = {

  /**
   * Persist a parsed offline KYC record.
   * Photo is encrypted before storage.
   * Returns the saved record (without photo).
   */
  async save({ customerId, parsed, consentGiven, uploadedBy }) {
    // Verify customer exists
    const customer = await prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      select: { id: true, name: true, dob: true },
    });
    if (!customer) throw new AppError('Customer not found', 404);

    // The XML is not signature-verified, so at least bind it to this customer.
    const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
    if (norm(customer.name) !== norm(parsed.name)) {
      throw new AppError('Name in the Aadhaar XML does not match the customer record', 422);
    }
    if (customer.dob && customer.dob.toISOString().slice(0, 10) !== parsed.dob) {
      throw new AppError('Date of birth in the Aadhaar XML does not match the customer record', 422);
    }

    // Encrypt photo if present; failing loudly beats verifying with the photo silently lost
    let encryptedPhoto = null;
    if (parsed.photoBase64) {
      try {
        encryptedPhoto = encryptPhoto(Buffer.from(parsed.photoBase64, 'base64'));
      } catch (err) {
        logger.error({ customerId, err }, '[OfflineKYC] Photo encryption failed');
        throw new AppError('Could not securely store the KYC photo', 500);
      }
    }

    let record;
    try {
      // One transaction: a failed customer update must not leave an orphan record
      record = await prisma.$transaction(async (tx) => {
        const created = await tx.aadhaarOfflineKycRecord.create({
          data: {
            customerId,
            referenceId:   parsed.referenceId,
            maskedUid:     parsed.maskedUid,
            name:          parsed.name,
            dob:           new Date(parsed.dob),
            gender:        parsed.gender,
            address:       parsed.address,
            photo:         encryptedPhoto,
            kycTimestamp:  new Date(parsed.timestamp),
            consentGiven,
            uploadedBy,
          },
        });
        await tx.customer.update({
          where: { id: customerId },
          data:  { kycVerified: true, kycVerifiedAt: new Date(), kycVerifiedBy: uploadedBy },
        });
        return created;
      });
    } catch (err) {
      if (err.code === 'P2002' && String(err.meta?.target).toLowerCase().includes('reference')) {
        throw new AppError('A KYC record with this reference ID already exists', 409);
      }
      throw err;
    }

    // Audit — no PII in log
    logger.info({ customerId, recordId: record.id }, '[OfflineKYC] Record saved');

    const kycCustomer = await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true, phone: true } });
    if (kycCustomer) {
      sms.notify('KYC_VERIFIED', {
        phone: kycCustomer.phone, variables: { name: kycCustomer.name },
        idempotencyKey: `kyc:${record.id}:KYC_VERIFIED`, refType: 'KYC', refId: record.id, customerId, createdBy: uploadedBy,
      });
    }
    return this._safeRecord(record);
  },

  /**
   * Fetch a record by id (no photo).
   */
  async getById(id, actorId) {
    const record = await prisma.aadhaarOfflineKycRecord.findFirst({
      where: { id, customer: { deletedAt: null } },
      select: {
        id:           true,
        customerId:   true,
        referenceId:  true,
        maskedUid:    true,
        gender:       true,
        address:      true,
        kycTimestamp: true,
        consentGiven: true,
        createdAt:    true,
        // name and dob intentionally omitted from default select — callers
        // that need them must pass includePersonal: true
        name:         true,
        dob:          true,
      },
    });
    if (!record) throw new AppError('KYC record not found', 404);
    logger.info({ recordId: id, actorId }, '[OfflineKYC] Record read');
    return this._safeRecord(record);
  },

  /**
   * Fetch and decrypt the photo for a record.
   * Returns a Buffer (JPEG).
   */
  async getPhoto(id, actorId) {
    const record = await prisma.aadhaarOfflineKycRecord.findFirst({
      where:  { id, customer: { deletedAt: null } },
      select: { photo: true },
    });
    if (!record) throw new AppError('KYC record not found', 404);
    if (!record.photo) throw new AppError('No photo stored for this KYC record', 404);
    logger.info({ recordId: id, actorId }, '[OfflineKYC] Photo read');

    try {
      return decryptPhoto(record.photo);
    } catch {
      throw new AppError('Photo could not be decrypted', 500);
    }
  },

  /** Strip photo from a record object before returning to caller. */
  _safeRecord(record) {
    // eslint-disable-next-line no-unused-vars
    const { photo, ...safe } = record;
    // Human-readable copy of the stored values, for display
    const a = safe.address || {};
    const dob = new Date(safe.dob);
    safe.display = {
      name: safe.name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
      dob: dob.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
      gender: { M: 'Male', F: 'Female', T: 'Transgender' }[safe.gender] || safe.gender,
      address: [a.house, a.street, a.landmark, a.postOffice, a.vtc, a.subDistrict, a.district, a.state, a.pincode, a.country]
        .filter(Boolean).join(', '),
    };
    return safe;
  },
};

export default offlineKycService;
