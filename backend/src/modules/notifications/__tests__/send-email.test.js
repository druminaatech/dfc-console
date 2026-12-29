/**
 * "Share via Email" mails the customer's own address, worded by the loan's real status.
 * Run: npm test -- --testPathPattern="send-email"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const prismaMock = { loan: { findFirst: jest.fn() } };
const emailMock = { sendLoanSubmittedEmail: jest.fn(), sendLoanApprovedEmail: jest.fn() };
let user = { id: 'u1', role: 'AGENT', branchId: 'b1' };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({ default: emailMock }));
jest.unstable_mockModule('../notification.service.js', () => ({ default: {} }));
jest.unstable_mockModule('../../../middlewares/security.js', () => ({ pollingLimiter: (_q, _s, next) => next() }));
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({
  authenticateUser: (req, _res, next) => { req.user = user; next(); },
  requirePermission: () => (_q, _s, next) => next(),
}));

const { default: routes } = await import('../notification.routes.js');
const app = express();
app.use(express.json());
app.use('/n', routes);
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const LOAN_ID = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const loan = (status, email = 'asha@example.com') => ({ loanNo: 'L-1', status, amount: 50000, tenure: 12, interestRate: 18, customer: { name: 'Asha', email } });
const send = (body) => request(app).post('/n/send-email').send(body);

beforeEach(() => { jest.clearAllMocks(); user = { id: 'u1', role: 'AGENT', branchId: 'b1' }; });

describe('loan email', () => {
  it('a loan waiting for approval gets "application received", never "approved"', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan('PENDING_APPROVAL'));
    expect((await send({ loanId: LOAN_ID })).status).toBe(200);
    expect(emailMock.sendLoanSubmittedEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'asha@example.com', loanNumber: 'L-1' }));
    expect(emailMock.sendLoanApprovedEmail).not.toHaveBeenCalled();
  });

  it('an approved loan gets the approved email with figures from the database', async () => {
    prismaMock.loan.findFirst.mockResolvedValue(loan('APPROVED'));
    await send({ loanId: LOAN_ID });
    expect(emailMock.sendLoanApprovedEmail).toHaveBeenCalledWith({ to: 'asha@example.com', name: 'Asha', loanNumber: 'L-1', amount: 50000, tenure: 12, interestRate: 18 });
  });

  it('refuses any address or figures sent in the request', async () => {
    expect((await send({ loanId: LOAN_ID, to: 'someone@else.com' })).status).toBe(400);
    expect((await send({ to: 'x@y.com', name: 'X', loanNumber: 'L-9' })).status).toBe(400);
    expect(prismaMock.loan.findFirst).not.toHaveBeenCalled();
  });

  it('sends nothing for a draft or rejected loan, or a customer without email', async () => {
    for (const l of [loan('DRAFT'), loan('REJECTED'), loan('APPROVED', null)]) {
      prismaMock.loan.findFirst.mockResolvedValue(l);
      expect((await send({ loanId: LOAN_ID })).status).toBe(400);
    }
    expect(emailMock.sendLoanSubmittedEmail).not.toHaveBeenCalled();
    expect(emailMock.sendLoanApprovedEmail).not.toHaveBeenCalled();
  });

  it("only finds loans in the user's own branch", async () => {
    prismaMock.loan.findFirst.mockResolvedValue(null);
    expect((await send({ loanId: LOAN_ID })).status).toBe(404);
    expect(prismaMock.loan.findFirst.mock.calls[0][0].where).toMatchObject({ id: LOAN_ID, deletedAt: null, customer: { branchId: 'b1' } });
  });
});
