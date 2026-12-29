import prisma from '../../config/database.js';
import emiService from './emi.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { generateReceiptPdf, sendReceiptEmail } from '../../services/receipt.service.js';
import { branchOf, paymentInBranch } from '../../utils/branchScope.js';
import fs from 'fs';

export const getByLoan = asyncHandler(async (req, res) => {
  const emis = await emiService.getByLoan(req.params.loanId, branchOf(req.user));
  ApiResponse.success(res, emis, 'EMI schedule fetched');
});

export const getCalendar = asyncHandler(async (req, res) => {
  const emis = await emiService.getCalendar(req.query, branchOf(req.user));
  ApiResponse.success(res, emis, 'EMI calendar fetched');
});

export const getUpcoming = asyncHandler(async (req, res) => {
  const emis = await emiService.getUpcoming(req.query.days, branchOf(req.user));
  ApiResponse.success(res, emis, 'Upcoming EMIs fetched');
});

export const getOverdue = asyncHandler(async (req, res) => {
  const result = await emiService.getOverdue(req.query, branchOf(req.user));
  ApiResponse.paginated(res, result.emis, result.pagination, 'Overdue EMIs fetched');
});

export const getTodayCollections = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await emiService.getTodayCollections(branchOf(req.user)), "Today's collections fetched");
});

export const listPayments = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await emiService.listPayments(req.query, branchOf(req.user)), 'Payments fetched');
});

export const collectPayment = asyncHandler(async (req, res) => {
  const result = await emiService.collectPayment(req.params.id, req.body, req.user.id, branchOf(req.user));
  ApiResponse.success(res, result, 'Payment collected', 201);
});

export const reversePayment = asyncHandler(async (req, res) => {
  const result = await emiService.reversePayment(req.params.paymentId, req.user.id, req.body.reason, branchOf(req.user));
  ApiResponse.success(res, result, 'Payment reversed');
});

export const waiveLateFee = asyncHandler(async (req, res) => {
  const emi = await emiService.waiveLateFee(req.params.id, req.user.id, req.body.note, branchOf(req.user));
  ApiResponse.success(res, emi, 'Late fee waived');
});

// ── Receipt actions ───────────────────────────────────────────────────────────

const findPayment = (req, select) => prisma.payment.findFirst({
  where: { id: req.params.paymentId, ...paymentInBranch(branchOf(req.user)) },
  select,
});

export const getPaymentReceipt = asyncHandler(async (req, res) => {
  const payment = await findPayment(req, {
    id: true, receiptNo: true, receiptPdfPath: true,
    receiptEmailStatus: true, receiptEmailSentAt: true, receiptEmailError: true,
    amount: true, paymentMode: true, paidAt: true, collectedByName: true, branchName: true,
    emi: { select: { emiNumber: true, dueDate: true, loanId: true,
      loan: { select: { loanNo: true, customer: { select: { name: true, email: true, phone: true } } } } } },
  });
  if (!payment) return ApiResponse.error(res, 'Payment not found', 404);
  ApiResponse.success(res, payment, 'Receipt fetched');
});

export const downloadReceipt = asyncHandler(async (req, res) => {
  const payment = await findPayment(req, { id: true, receiptNo: true, receiptPdfPath: true });
  if (!payment) return ApiResponse.error(res, 'Payment not found', 404);

  // Always fresh: current balance and layout, even for payments made before the redesign
  let pdfPath;
  try {
    pdfPath = await generateReceiptPdf(payment.id);
  } catch {
    return ApiResponse.error(res, 'Failed to generate receipt PDF', 500);
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Receipt-${payment.receiptNo}.pdf"`);
  fs.createReadStream(pdfPath).pipe(res);
});

export const resendReceiptEmail = asyncHandler(async (req, res) => {
  const payment = await findPayment(req, { id: true, receiptEmailStatus: true });
  if (!payment) return ApiResponse.error(res, 'Payment not found', 404);

  await prisma.payment.update({
    where: { id: payment.id },
    data:  { receiptEmailStatus: 'PENDING', receiptEmailError: null },
  });

  try {
    if (!(await sendReceiptEmail(payment.id))) return ApiResponse.error(res, 'This customer has no email address', 400);
    ApiResponse.success(res, null, 'Receipt email sent successfully');
  } catch (err) {
    ApiResponse.error(res, err.message || 'Failed to send receipt email', 500);
  }
});
