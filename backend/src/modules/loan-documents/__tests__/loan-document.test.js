/**
 * Loan documents API: what personal data leaves the server, and what the document history can record.
 * Database is mocked.
 * Run: npm test -- --testPathPattern="loan-document"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  loan: { findFirst: jest.fn() },
  branch: { findUnique: jest.fn() },
  auditLog: { create: jest.fn(), findMany: jest.fn() },
  fieldVerification: { findUnique: jest.fn(), upsert: jest.fn() },
};
prismaMock.$transaction = jest.fn((fn) => fn(prismaMock));
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
const getPresignedUrl = jest.fn(async (key) => `https://s3.test/${key}?sig=1`);
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ getPresignedUrl }));

const settings = { getAll: jest.fn(async () => ({})) };
jest.unstable_mockModule('../../settings/settings.service.js', () => ({ default: settings }));
jest.unstable_mockModule('../../settings/config-alert.js', () => ({ raiseConfigAlert: jest.fn() }));

const { default: service, logActionSchema, verificationSchema, chargesFromSettings } = await import('../loan-document.service.js');

const ACCOUNT = '123456789012';
const AADHAAR = '234567890123';
const person = (over = {}) => ({ id: 'p1', name: 'Asha', aadhaar: AADHAAR, bankAccountNo: ACCOUNT, ...over });
const loan = (over = {}) => ({
  id: 'L1', customerId: 'c1', receiverAccount: ACCOUNT,
  customer: { ...person(), nominees: [person()], guarantors: [person({ identificationNo: AADHAAR })] },
  nominees: [person()], guarantors: [person({ identificationNo: AADHAAR })],
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.loan.findFirst.mockResolvedValue(loan());
});

describe('personal data in the document data', () => {
  it('always masks Aadhaar for the customer, nominees and guarantors', async () => {
    const { loan: l } = await service.getLoanWithFullData('L1', { fullBankDetails: true });
    expect(l.customer.aadhaar).toBe('XXXX-XXXX-0123');
    expect(l.nominees[0].aadhaar).toBe('XXXX-XXXX-0123');
    expect(l.customer.nominees[0].aadhaar).toBe('XXXX-XXXX-0123');
    expect(JSON.stringify(l)).not.toContain(AADHAAR);
  });

  it('masks an Aadhaar number used as a guarantor identity proof', async () => {
    const { loan: l } = await service.getLoanWithFullData('L1', { fullBankDetails: true });
    expect(l.guarantors[0].identificationNo).toBe('XXXX-XXXX-0123');
  });

  it('keeps other identity numbers whole, since they are printed on the agreement', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({ guarantors: [person({ identificationNo: 'ABCDE1234F' })] }));
    const { loan: l } = await service.getLoanWithFullData('L1', { fullBankDetails: true });
    expect(l.guarantors[0].identificationNo).toBe('ABCDE1234F');
  });

  it('shows only the last 4 bank digits to roles that cannot download documents', async () => {
    const { loan: l } = await service.getLoanWithFullData('L1', { fullBankDetails: false });
    expect(l.customer.bankAccountNo).toBe('XXXX9012');
    expect(l.nominees[0].bankAccountNo).toBe('XXXX9012');
    expect(l.receiverAccount).toBe('XXXX9012');
    expect(JSON.stringify(l)).not.toContain(ACCOUNT);
  });

  it('shows full bank details to roles that can download documents', async () => {
    const { loan: l } = await service.getLoanWithFullData('L1', { fullBankDetails: true });
    expect(l.nominees[0].bankAccountNo).toBe(ACCOUNT);
    expect(l.receiverAccount).toBe(ACCOUNT);
  });

  it('is cautious when the caller says nothing about bank details', async () => {
    const { loan: l } = await service.getLoanWithFullData('L1');
    expect(l.customer.bankAccountNo).toBe('XXXX9012');
  });

  it('leaves empty values empty', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({ receiverAccount: null, nominees: [person({ aadhaar: null, bankAccountNo: null })] }));
    const { loan: l } = await service.getLoanWithFullData('L1');
    expect(l.nominees[0].aadhaar).toBeNull();
    expect(l.nominees[0].bankAccountNo).toBeNull();
    expect(l.receiverAccount).toBeNull();
  });
});

describe('photos for the documents', () => {
  it('gives the customer, nominees and guarantors a viewable photo link, and null when there is no photo', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({
      customer: { ...person({ photoPath: 'customers/c1/photo.jpg' }), nominees: [], guarantors: [] },
      nominees: [person({ photoPath: 'nominees/n1.jpg' })],
      guarantors: [person({ photoPath: null })],
    }));
    const { loan: l } = await service.getLoanWithFullData('L1');
    expect(l.customer.photoUrl).toBe('https://s3.test/customers/c1/photo.jpg?sig=1');
    expect(l.nominees[0].photoUrl).toBe('https://s3.test/nominees/n1.jpg?sig=1');
    expect(l.guarantors[0].photoUrl).toBeNull();
  });

  it('still returns the document data when the photo link cannot be made', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({ nominees: [person({ photoPath: 'n.jpg' })] }));
    getPresignedUrl.mockRejectedValueOnce(new Error('S3 down'));
    const { loan: l } = await service.getLoanWithFullData('L1');
    expect(l.nominees[0].photoUrl).toBeNull();
  });
});

describe('document history', () => {
  it('takes the customer from the loan, not from the browser', async () => {
    await service.logDocumentAction({ loanId: 'L1', userId: 'u1', action: 'PRINT', docType: 'sanction', language: 'en' });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ loanId: 'L1', customerId: 'c1', userId: 'u1', action: 'PRINT' });
  });

  it('returns 404 for an unknown loan and records nothing', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(service.logDocumentAction({ loanId: 'L9', userId: 'u1', action: 'PRINT' })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it.each(['VIEW', 'PRINT', 'DOWNLOAD_PDF', 'EMAIL', 'WHATSAPP'])('accepts the %s action', (action) => {
    expect(logActionSchema.safeParse({ action, docType: 'sanction', language: 'en' }).success).toBe(true);
  });

  it('refuses an invented action', () => {
    expect(logActionSchema.safeParse({ action: 'LOAN_APPROVED', docType: 'sanction' }).success).toBe(false);
  });
});

describe('home visit verification', () => {
  const visit = (over = {}) => ({ visitedAt: '2026-12-20', residenceType: 'OWNED', ...over });

  it('accepts an owned home with no landlord', () => {
    expect(verificationSchema.safeParse(visit()).success).toBe(true);
  });

  it('requires the landlord for a rented home', () => {
    expect(verificationSchema.safeParse(visit({ residenceType: 'RENTED' })).success).toBe(false);
    expect(verificationSchema.safeParse(visit({ residenceType: 'RENTED', landlordName: 'Ramesh' })).success).toBe(true);
  });

  it('refuses a visit dated in the future', () => {
    expect(verificationSchema.safeParse(visit({ visitedAt: '2999-01-01' })).success).toBe(false);
  });

  it('needs both map coordinates or neither', () => {
    expect(verificationSchema.safeParse(visit({ latitude: 23.02 })).success).toBe(false);
    expect(verificationSchema.safeParse(visit({ latitude: 23.02, longitude: 72.57 })).success).toBe(true);
  });

  it('only takes an uploaded photo key, never another stored file', () => {
    expect(verificationSchema.safeParse(visit({ photoPath: 'photos/abc.jpg' })).success).toBe(true);
    expect(verificationSchema.safeParse(visit({ photoPath: 'receipts/r1.pdf' })).success).toBe(false);
    expect(verificationSchema.safeParse(visit({ photoPath: 'photos/../receipts/r1.pdf' })).success).toBe(false);
  });

  it('records the staff member who saved it as the verifier, drops a landlord on an owned home, and audits the change', async () => {
    prismaMock.fieldVerification.findUnique.mockResolvedValue(null);
    prismaMock.fieldVerification.upsert.mockImplementation(async ({ create }) => ({ id: 'v1', ...create }));
    const data = verificationSchema.parse(visit({ landlordName: 'Left over', verifiedBy: 'someone-else' }));
    const saved = await service.saveVerification({ loanId: 'L1', userId: 'u1', data });
    expect(saved).toMatchObject({ verifiedBy: 'u1', landlordName: null, photoUrl: null });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data).toMatchObject({ entity: 'FIELD_VERIFICATION', action: 'CREATE', customerId: 'c1', userId: 'u1' });
  });

  it('cannot be changed once the loan is paid out', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan({ disbursedAt: new Date() }));
    await expect(service.saveVerification({ loanId: 'L1', userId: 'u1', data: verificationSchema.parse(visit()) })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.fieldVerification.upsert).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown loan and saves nothing', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    await expect(service.saveVerification({ loanId: 'L9', userId: 'u1', data: verificationSchema.parse(visit()) })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.fieldVerification.upsert).not.toHaveBeenCalled();
  });
});

describe('charges printed on the agreement', () => {
  const RULES = { 'lateFee.type': 'FIXED', 'lateFee.value': '100', 'lateFee.graceDays': '3', 'lateFee.startDate': '2026-11-01', 'foreclosure.chargePercent': '2' };

  it('are the late fee and foreclosure charge the app applies', () => {
    expect(chargesFromSettings(RULES)).toEqual({ lateFee: { type: 'FIXED', value: 100, graceDays: 3 }, foreclosurePercent: 2 });
  });

  it('show no late fee when none is set, or when the rule is broken and so not charged', () => {
    expect(chargesFromSettings({}).lateFee).toBeNull();
    expect(chargesFromSettings({ ...RULES, 'lateFee.startDate': '' }).lateFee).toBeNull();
    expect(chargesFromSettings({}).foreclosurePercent).toBe(0);
  });

  it('leave the foreclosure charge blank when the setting is not a valid percentage', () => {
    expect(chargesFromSettings({ 'foreclosure.chargePercent': 'abc' }).foreclosurePercent).toBeNull();
  });

  it('use the loan type\'s own late fee when it has one', () => {
    const s = { ...RULES, 'lateFee.GOLD.type': 'PERCENTAGE', 'lateFee.GOLD.value': '2', 'lateFee.GOLD.graceDays': '0' };
    expect(chargesFromSettings(s, 'GOLD').lateFee).toEqual({ type: 'PERCENTAGE', value: 2, graceDays: 0 });
    expect(chargesFromSettings(s, 'PERSONAL').lateFee).toEqual({ type: 'FIXED', value: 100, graceDays: 3 });
    expect(chargesFromSettings(s, 'NOT_A_TYPE').lateFee.value).toBe(100);
  });

  it('come with the document data', async () => {
    settings.getAll.mockResolvedValueOnce(RULES);
    const { charges } = await service.getLoanWithFullData('L1');
    expect(charges.foreclosurePercent).toBe(2);
  });
});
