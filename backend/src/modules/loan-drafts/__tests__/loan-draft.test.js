/**
 * Loan drafts: incomplete is fine to save, everything required is enforced on submit.
 * Run: npm test -- --testPathPattern="loan-draft.test"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = {
  loanDraft: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn(), findMany: jest.fn() },
  document: { findMany: jest.fn(), updateMany: jest.fn() },
  user: { findFirst: jest.fn() },
  loan: { findFirst: jest.fn() },
  customer: { findFirst: jest.fn() },
  $transaction: jest.fn(async (fn) => (typeof fn === 'function' ? fn(prismaMock) : Promise.all(fn))),
};
const loanService = { createWith: jest.fn() };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../loans/loan.service.js', () => ({ default: loanService }));
jest.unstable_mockModule('../../../services/storage.service.js', () => ({ uploadFile: jest.fn(), getPresignedUrl: jest.fn(), deleteFile: jest.fn() }));

const { default: svc, cleanValues } = await import('../loan-draft.service.js');

const EMP = '11111111-1111-4111-8111-111111111111';
const user = { id: 'u1', role: 'LOAN_OFFICER' };
const full = (over = {}) => ({
  assignedEmployeeId: EMP, loanDate: '2026-11-03', loanCategory: 'PERSONAL', amount: 100000, interestRate: 18,
  interestType: 'REDUCING', tenure: 12, repaymentInterval: 'DAYS_15', processingFee: 1000, extraCharges: 0,
  receiverName: 'Ravi Kumar', receiverMobile: '9876543210', ...over,
});
const bothDocs = [{ category: 'SECURITY_DEPOSIT' }, { category: 'RECEIVER_ID' }];
const labels = (r) => r.found.map((f) => f.label);

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.user.findFirst.mockResolvedValue({ id: EMP });
  prismaMock.loan.findFirst.mockResolvedValue(null);
});

describe('saving an incomplete draft', () => {
  it('keeps only known fields and drops blanks, so a half-filled form saves', () => {
    expect(cleanValues({ loanNo: 'X1', amount: '', tenure: 12, hacker: 'x', receiverMobile: '98', securityData: { goldDescription: 'ring' } }))
      .toEqual({ tenure: 12, receiverMobile: '98', securityData: { goldDescription: 'ring' } });
  });

  it('cannot store an absurd amount of text', () => {
    expect(cleanValues({ notes: 'x'.repeat(5000) }).notes).toHaveLength(1000);
  });
});

describe('what submission requires', () => {
  it('an empty draft lists every required field and both documents', async () => {
    const r = await svc.problems({}, [], 'd1');
    expect(labels(r)).toEqual(expect.arrayContaining([
      'Assigned Employee', 'Loan Date', 'Repayment interval', 'File Charges', 'Extra Charges',
      'Receiver Name', 'Receiver Mobile Number', 'Security Deposit Document', 'Receiver Document',
    ]));
    expect(labels(r)).not.toContain('Loan ID'); // the system assigns it
  });

  it('a complete draft has no problems', async () => {
    expect(labels(await svc.problems(full(), bothDocs, 'd1'))).toEqual([]);
  });

  it('zero charges are accepted, negative ones are not', async () => {
    expect(labels(await svc.problems(full({ processingFee: 0, extraCharges: 0 }), bothDocs, 'd1'))).toEqual([]);
    const bad = await svc.problems(full({ processingFee: -1, extraCharges: -50 }), bothDocs, 'd1');
    expect(bad.found.map((f) => [f.field, f.message])).toEqual([['processingFee', 'Cannot be negative'], ['extraCharges', 'Cannot be negative']]);
  });

  it('charges left empty are "required", not silently zero', async () => {
    const r = await svc.problems(full({ processingFee: undefined, extraCharges: '' }), bothDocs, 'd1');
    expect(r.found.map((f) => f.field)).toEqual(expect.arrayContaining(['processingFee', 'extraCharges']));
  });

  it.each(['12345', '5876543210', '98765432100', 'abcdefghij', '98765 4321'])('receiver mobile %p is rejected', async (m) => {
    const r = await svc.problems(full({ receiverMobile: m }), bothDocs, 'd1');
    expect(r.found.map((f) => f.field)).toContain('receiverMobile');
  });

  it('repayment interval must be one of the three choices', async () => {
    expect((await svc.problems(full({ repaymentInterval: 'DAILY' }), bothDocs, 'd1')).found.map((f) => f.field)).toContain('repaymentInterval');
    for (const i of ['DAYS_7', 'DAYS_15', 'MONTHLY']) expect(labels(await svc.problems(full({ repaymentInterval: i }), bothDocs, 'd1'))).toEqual([]);
  });

  it('the security deposit document and the receiver document are each required', async () => {
    expect(labels(await svc.problems(full(), [{ category: 'RECEIVER_ID' }], 'd1'))).toEqual(['Security Deposit Document']);
    expect(labels(await svc.problems(full(), [{ category: 'SECURITY_DEPOSIT' }], 'd1'))).toEqual(['Receiver Document']);
  });

  it('a Loan ID typed into the draft is ignored (the system assigns it)', async () => {
    const r = await svc.problems(full({ loanNo: 'MY-OWN-1' }), bothDocs, 'd1');
    expect(r.found).toEqual([]);
    expect(r.data.loanNo).toBeUndefined();
  });

  it('the assigned employee must exist and be active', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    expect(labels(await svc.problems(full(), bothDocs, 'd1'))).toEqual(['Assigned Employee']);
  });
});

describe('submit', () => {
  const draft = { id: 'd1', customerId: 'c1', createdBy: 'u1', status: 'DRAFT', stage2Data: full() };
  beforeEach(() => {
    prismaMock.loanDraft.findFirst.mockResolvedValue(draft);
    prismaMock.document.findMany.mockResolvedValue(bothDocs);
    loanService.createWith.mockResolvedValue({ id: 'loan1', loanNo: 'LN-2026-001' });
  });

  it('creates the loan with the assigned employee, hands the files to it, and closes the draft', async () => {
    const loan = await svc.submit('d1', { termsLanguage: 'gu', termsVersion: 'v1' }, user);
    expect(loan.id).toBe('loan1');
    const [, data, by] = loanService.createWith.mock.calls[0];
    expect(data.loanNo).toBeUndefined();
    expect(data).toMatchObject({ customerId: 'c1', createdBy: EMP, repaymentInterval: 'DAYS_15', processingFee: 1000, extraCharges: 0, receiverMobile: '9876543210', termsAccepted: true });
    expect(data.loanDate).toBeInstanceOf(Date);
    expect(by).toBe('u1');
    expect(prismaMock.document.updateMany.mock.calls[0][0]).toMatchObject({
      where: { draftId: 'd1', deletedAt: null }, data: { loanId: 'loan1', entityType: 'LOAN', draftId: null },
    });
    expect(prismaMock.loanDraft.update.mock.calls[0][0].data).toMatchObject({ status: 'SUBMITTED', loanId: 'loan1' });
  });

  it('an incomplete draft is refused with the list of what is missing, and nothing is created', async () => {
    prismaMock.loanDraft.findFirst.mockResolvedValue({ ...draft, stage2Data: full({ extraCharges: undefined, receiverName: '' }) });
    await expect(svc.submit('d1', {}, user)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('Extra Charges') });
    expect(loanService.createWith).not.toHaveBeenCalled();
    expect(prismaMock.document.updateMany).not.toHaveBeenCalled();
  });

  it('if someone else takes the same loan number at that moment, it simply tries again', async () => {
    const clash = Object.assign(new Error('unique'), { code: 'P2002', meta: { target: ['loan_no'] } });
    prismaMock.$transaction.mockRejectedValueOnce(clash);
    await expect(svc.submit('d1', { termsLanguage: 'en' }, user)).resolves.toMatchObject({ id: 'loan1' });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
  });

  it('submitting twice cannot create a second loan (the draft is no longer open)', async () => {
    prismaMock.loanDraft.findFirst.mockResolvedValue(null);
    await expect(svc.submit('d1', {}, user)).rejects.toMatchObject({ statusCode: 404 });
    expect(loanService.createWith).not.toHaveBeenCalled();
  });
});

describe('who can touch a draft', () => {
  it("someone else's draft is a 404; an admin can open any", async () => {
    prismaMock.loanDraft.findFirst.mockResolvedValue({ id: 'd1', createdBy: 'someone-else', status: 'DRAFT' });
    await expect(svc.load('d1', user)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.load('d1', { id: 'a1', role: 'ADMIN' })).resolves.toMatchObject({ id: 'd1' });
  });

  it("the list only shows the user's own drafts (not an admin's view)", async () => {
    prismaMock.loanDraft.findMany.mockResolvedValue([]);
    await svc.list('c1', user);
    expect(prismaMock.loanDraft.findMany.mock.calls[0][0].where).toMatchObject({ createdBy: 'u1', customerId: 'c1', status: 'DRAFT' });
  });
});
