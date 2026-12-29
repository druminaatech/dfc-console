import loanService from './loan.service.js';
import foreclosureService from './foreclosure.service.js';
import writeOffService from './write-off.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import emailService from '../../services/email.service.js';
import sms from '../sms/sms.service.js';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { branchOf } from '../../utils/branchScope.js';

// Helper: fetch customer details for a loan
async function getLoanCustomer(loanId) {
  return prisma.loan.findUnique({
    where: { id: loanId },
    select: {
      loanNo: true, amount: true, tenure: true, interestRate: true, emiAmount: true,
      disbursedAt: true,
      customer: { select: { name: true, phone: true, email: true } },
      emiSchedules: { orderBy: { emiNumber: 'asc' }, take: 1, select: { dueDate: true } },
    },
  });
}

const fmtDate = (d) =>
  d ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(d)) : '';

export const create = asyncHandler(async (req, res) => {
  const branchId = branchOf(req.user);
  if (branchId && !(await prisma.customer.findFirst({ where: { id: req.body.customerId, branchId }, select: { id: true } }))) {
    throw new AppError('Customer not found', 404);
  }
  const loan = await loanService.create(req.body, req.user.id);
  ApiResponse.success(res, loan, 'Loan created', 201);
});

export const getAll = asyncHandler(async (req, res) => {
  const branchId = branchOf(req.user);
  const { loans, pagination } = await loanService.getAll(branchId ? { ...req.query, branchId } : req.query);
  ApiResponse.paginated(res, loans, pagination, 'Loans fetched');
});

export const getById = asyncHandler(async (req, res) => {
  const loan = await loanService.getById(req.params.id);
  ApiResponse.success(res, loan, 'Loan fetched');
});

export const update = asyncHandler(async (req, res) => {
  const loan = await loanService.update(req.params.id, req.body, req.user.id);
  ApiResponse.success(res, loan, 'Loan updated');
});

export const submit = asyncHandler(async (req, res) => {
  const loan = await loanService.getById(req.params.id);
  if (loan.status === 'DRAFT') {
    await loanService.transition(req.params.id, 'NEW', req.user.id, { ip: req.ip });
  }
  const updated = await loanService.transition(req.params.id, 'PENDING_APPROVAL', req.user.id, { ip: req.ip });

  if (loan.customer?.phone) {
    sms.notify('LOAN_SUBMITTED', {
      phone: loan.customer.phone, variables: { name: loan.customer.name, loanNo: loan.loanNo },
      idempotencyKey: `loan:${req.params.id}:LOAN_SUBMITTED`, refType: 'LOAN', refId: req.params.id, createdBy: req.user.id,
    });
  }
  if (loan.customer?.email) {
    emailService.sendLoanSubmittedEmail({
      to: loan.customer.email,
      name: loan.customer.name,
      loanNumber: loan.loanNo,
      amount: loan.amount,
    }).catch(() => {});
  }
  ApiResponse.success(res, updated, 'Loan submitted for approval');
});

export const approve = asyncHandler(async (req, res) => {
  const loan = await loanService.transition(req.params.id, 'APPROVED', req.user.id, { ip: req.ip, note: req.body.note });
  getLoanCustomer(req.params.id).then((l) => {
    if (l?.customer?.phone) {
      sms.notify('LOAN_APPROVED', {
        phone: l.customer.phone, variables: { name: l.customer.name, loanNo: l.loanNo, amount: l.amount },
        idempotencyKey: `loan:${req.params.id}:LOAN_APPROVED`, refType: 'LOAN', refId: req.params.id, createdBy: req.user.id,
      });
    }
    if (l?.customer?.email) {
      emailService.sendLoanApprovedEmail({
        to: l.customer.email,
        name: l.customer.name,
        loanNumber: l.loanNo,
        amount: l.amount,
        tenure: l.tenure,
        interestRate: l.interestRate,
      }).catch(() => {});
    }
  }).catch(() => {});
  ApiResponse.success(res, loan, 'Loan approved');
});

export const reject = asyncHandler(async (req, res) => {
  const loan = await loanService.transition(req.params.id, 'REJECTED', req.user.id, { reason: req.body.reason, ip: req.ip });
  getLoanCustomer(req.params.id).then((l) => {
    if (l?.customer?.phone) {
      sms.notify('LOAN_REJECTED', {
        phone: l.customer.phone, variables: { name: l.customer.name, loanNo: l.loanNo },
        idempotencyKey: `loan:${req.params.id}:LOAN_REJECTED`, refType: 'LOAN', refId: req.params.id, createdBy: req.user.id,
      });
    }
    if (l?.customer?.email) {
      emailService.sendLoanRejectedEmail({
        to: l.customer.email,
        name: l.customer.name,
        loanNumber: l.loanNo,
        reason: req.body.reason,
      }).catch(() => {});
    }
  }).catch(() => {});
  ApiResponse.success(res, loan, 'Loan rejected');
});

export const requestChanges = asyncHandler(async (req, res) => {
  const loan = await loanService.transition(req.params.id, 'CHANGES_REQUESTED', req.user.id, { reason: req.body.reason, ip: req.ip });
  ApiResponse.success(res, loan, 'Changes requested');
});

export const markDisbursementPending = asyncHandler(async (req, res) => {
  const loan = await loanService.transition(req.params.id, 'DISBURSEMENT_PENDING', req.user.id, { ip: req.ip });
  ApiResponse.success(res, loan, 'Loan marked for disbursement');
});

export const disburse = asyncHandler(async (req, res) => {
  const loan = await loanService.disburse(req.params.id, req.user.id, req.body);
  if (loan?.customer?.phone) {
    sms.notify('LOAN_DISBURSED', {
      phone: loan.customer.phone,
      variables: { amount: loan.amount, mode: req.body.mode.replace('_', ' '), loanNo: loan.loanNo },
      idempotencyKey: `loan:${req.params.id}:LOAN_DISBURSED`, refType: 'LOAN', refId: req.params.id, createdBy: req.user.id,
    });
  }
  if (loan?.customer?.email) {
    emailService.sendLoanDisbursedEmail({
      to: loan.customer.email,
      name: loan.customer.name,
      loanNumber: loan.loanNo,
      amount: loan.amount,
      disbursedDate: fmtDate(loan.disbursedAt || new Date()),
    }).catch(() => {});
  }
  ApiResponse.success(res, loan, 'Loan disbursed');
});

export const cancel = asyncHandler(async (req, res) => {
  const loan = await loanService.transition(req.params.id, 'CANCELLED', req.user.id, { reason: req.body.reason, ip: req.ip });
  ApiResponse.success(res, loan, 'Loan cancelled');
});

export const getForeclosureQuote = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await foreclosureService.getQuote(req.params.id, branchOf(req.user)), 'Foreclosure quote');
});

export const foreclose = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await foreclosureService.foreclose(req.params.id, req.body, req.user.id, branchOf(req.user)), 'Loan foreclosed');
});

export const requestWriteOff = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await writeOffService.request(req.params.id, req.body.reason, req.user.id, branchOf(req.user)), 'Write-off requested');
});

export const approveWriteOff = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await writeOffService.approve(req.params.id, req.user.id, branchOf(req.user)), 'Loan written off');
});

export const rejectWriteOff = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await writeOffService.reject(req.params.id, req.body.reason, req.user.id, branchOf(req.user)), 'Write-off request rejected');
});

export const releaseCollateral = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await loanService.releaseCollateral(req.params.id, req.body, req.user.id, branchOf(req.user)), 'Collateral released');
});

export const deleteLoan = asyncHandler(async (req, res) => {
  await loanService.delete(req.params.id, req.user.id);
  ApiResponse.success(res, null, 'Loan deleted');
});

export const getStatusHistory = asyncHandler(async (req, res) => {
  const history = await loanService.getStatusHistory(req.params.id);
  ApiResponse.success(res, history, 'Status history fetched');
});
