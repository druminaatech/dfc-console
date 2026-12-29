/**
 * Proves the 18+ rule is wired into the services that create people and loans.
 * The database, SMS, email and storage are mocked: nothing here touches real data or sends anything.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  customer: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
  customerDraft: { findFirst: jest.fn(), update: jest.fn() },
  document: { findMany: jest.fn() },
  nominee: { findMany: jest.fn() }, guarantor: { findMany: jest.fn() },
};
jest.unstable_mockModule('../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../modules/sms/sms.service.js', () => ({
  default: { notify: jest.fn(), isVerified: jest.fn().mockResolvedValue(true) },
  normalizePhone: (p) => p,
}));
jest.unstable_mockModule('../../services/email.service.js', () => ({ default: {}, sendAccountDeactivatedEmail: jest.fn() }));
jest.unstable_mockModule('../../services/storage.service.js', () => ({ getPresignedUrl: jest.fn() }));
jest.unstable_mockModule('../../modules/customer-drafts/draft-files.js', () => ({ moveObject: jest.fn(), deleteObject: jest.fn(), customerFileKey: jest.fn(), uploadToS3: jest.fn() }));
jest.unstable_mockModule('../../modules/loan-drafts/loan-files.js', () => ({ SAFE_DOC_SELECT: {} }));
jest.unstable_mockModule('../idGenerator.js', () => ({
  generateCustomerNo: jest.fn().mockResolvedValue('C1'), generateCustomerDraftNo: jest.fn(),
  generateLoanNo: jest.fn().mockResolvedValue('L1'), retryOnLoanNoClash: (fn) => fn(),
}));

const { default: customers } = await import('../../modules/customers/customer.service.js');
const { default: drafts } = await import('../../modules/customer-drafts/customer-draft.service.js');
const { default: loans } = await import('../../modules/loans/loan.service.js');

const ADULT = '1990-01-01';
const MINOR = `${new Date().getFullYear() - 10}-01-01`;
const UNDER_AGE = /must be at least 18 years old/;
const NO_DOB = /date of birth is required/;

describe('customers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.customer.findFirst.mockResolvedValue(null);
    prismaMock.customer.create.mockResolvedValue({ id: 'c1' });
  });

  it('creates an adult', async () => {
    await customers.create({ name: 'A', phone: '9876543210', dob: ADULT }, 'u1');
    expect(prismaMock.customer.create).toHaveBeenCalled();
  });
  it('refuses a minor, and refuses no date of birth', async () => {
    await expect(customers.create({ name: 'A', phone: '9876543210', dob: MINOR }, 'u1')).rejects.toThrow(UNDER_AGE);
    await expect(customers.create({ name: 'A', phone: '9876543210' }, 'u1')).rejects.toThrow(NO_DOB);
    expect(prismaMock.customer.create).not.toHaveBeenCalled();
  });
  it('refuses changing a date of birth to a minor on edit', async () => {
    prismaMock.customer.findFirst.mockResolvedValue({ id: 'c1', phone: '9876543210' });
    prismaMock.customer.findUnique.mockResolvedValue({ id: 'c1', phone: '9876543210' });
    await expect(customers.update('c1', { dob: MINOR }, 'u1')).rejects.toThrow(UNDER_AGE);
    expect(prismaMock.customer.update).not.toHaveBeenCalled();
  });
});

describe('customer form', () => {
  const draft = (over = {}) => ({
    id: 'd1', status: 'DRAFT', createdBy: 'u1', currentStep: 1, expiresAt: new Date(Date.now() + 60_000), ...over,
  });
  const guarantor = (dob) => ({ name: 'G', mobile: '9876543210', dob });
  // Passes every guarantor check, so a failure can only come from the other guarantor
  const complete = {
    ...guarantor(ADULT), photoKey: 'photos/g.jpg', idProofType: 'PAN', identificationNo: 'ABCDE1234F',
    holderName: 'G', accountNo: '123456', bankName: 'SBI', branchName: 'Main', ifsc: 'SBIN0001234',
  };
  const completeNominee = { ...complete, relationship: 'Spouse', gender: 'Female', name: 'N', dob: ADULT };

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.customerDraft.findFirst.mockResolvedValue(draft());
  });

  it('customer step refuses a minor', async () => {
    await expect(drafts.updateStep('d1', 'u1', 2, { personal: { name: 'A', dob: MINOR } })).rejects.toThrow(`Customer must be at least 18`);
  });
  it('nominee step refuses a minor and a missing date, and names the nominee', async () => {
    await expect(drafts.updateStep('d1', 'u1', 3, { nominees: [{ name: 'N', dob: MINOR }] })).rejects.toThrow('Nominee 1 must be at least 18');
    await expect(drafts.updateStep('d1', 'u1', 3, { nominees: [{ name: 'N' }] })).rejects.toThrow('Nominee 1 date of birth is required');
  });
  it('nominee step saves an adult', async () => {
    await drafts.updateStep('d1', 'u1', 3, { nominees: [completeNominee] });
    expect(prismaMock.customerDraft.update).toHaveBeenCalled();
  });
  it('guarantor step names the guarantor who is under age', async () => {
    await expect(drafts.updateStep('d1', 'u1', 4, { guarantors: [guarantor(MINOR), complete] }))
      .rejects.toThrow('Guarantor 1 must be at least 18');
    await expect(drafts.updateStep('d1', 'u1', 4, { guarantors: [complete, guarantor(MINOR)] }))
      .rejects.toThrow('Guarantor 2 must be at least 18');
  });

  it('submit re-checks a draft saved before the rule existed', async () => {
    const saved = {
      step2Done: true, step3Done: true, step4Done: true,
      step2Data: { personal: { name: 'A', dob: ADULT, mobile: '9876543210', verifiedMobile: '9876543210' } },
      step3Data: { nominees: [{ name: 'N', dob: MINOR }] },
      step4Data: { guarantors: [guarantor(ADULT), guarantor(ADULT)] },
    };
    prismaMock.customerDraft.findFirst.mockResolvedValue(draft(saved));
    await expect(drafts.submit('d1', 'u1')).rejects.toThrow('Nominee 1 must be at least 18');
  });
});

describe('loans', () => {
  const terms = { customerId: 'c1', amount: 10000, interestRate: 12, tenure: 12, interestType: 'REDUCING' };
  const tx = {
    customer: { findUnique: jest.fn() },
    loan: { create: jest.fn().mockResolvedValue({ id: 'l1' }), findUnique: jest.fn().mockResolvedValue({ id: 'l1' }) },
    loanStatusHistory: { create: jest.fn() },
  };
  beforeEach(() => jest.clearAllMocks());

  it('refuses an under-18 customer', async () => {
    tx.customer.findUnique.mockResolvedValue({ id: 'c1', dob: new Date(MINOR) });
    await expect(loans.createWith(tx, terms, 'u1')).rejects.toThrow(UNDER_AGE);
    expect(tx.loan.create).not.toHaveBeenCalled();
  });
  it('refuses a customer with no date of birth', async () => {
    tx.customer.findUnique.mockResolvedValue({ id: 'c1', dob: null });
    await expect(loans.createWith(tx, terms, 'u1')).rejects.toThrow(NO_DOB);
    expect(tx.loan.create).not.toHaveBeenCalled();
  });
  it('creates a loan for an adult customer', async () => {
    tx.customer.findUnique.mockResolvedValue({ id: 'c1', dob: new Date(ADULT) });
    await expect(loans.createWith(tx, terms, 'u1')).resolves.toMatchObject({ id: 'l1' });
    expect(tx.loan.create).toHaveBeenCalled();
  });
});
