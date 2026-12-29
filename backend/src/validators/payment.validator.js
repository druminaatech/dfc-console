import { z } from 'zod';

export const PAYMENT_MODES = ['CASH', 'PAYTM', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS', 'DD'];

export const paymentDetailsSchema = z.object({
  // CASH
  note2000: z.number().int().min(0).optional(),
  note500: z.number().int().min(0).optional(),
  note200: z.number().int().min(0).optional(),
  note100: z.number().int().min(0).optional(),
  note50: z.number().int().min(0).optional(),
  note20: z.number().int().min(0).optional(),
  note10: z.number().int().min(0).optional(),
  coins: z.number().min(0).optional(),
  // UPI / PAYTM
  payerMobile: z.string().optional(),
  payerName: z.string().optional(),
  upiId: z.string().optional(),
  // CHEQUE / DD
  chequeNo: z.string().optional(),
  chequeDate: z.string().optional(),
  bankName: z.string().optional(),
  bankBranch: z.string().optional(),
  accountNo: z.string().optional(),
  ifsc: z.string().optional(),
  // NEFT / RTGS / IMPS / BANK_TRANSFER
  referenceNo: z.string().optional(),
  senderBank: z.string().optional(),
  senderAccount: z.string().optional(),
}).optional();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional();
export const paymentListQuerySchema = z.object({ from: day, to: day, mode: z.enum(PAYMENT_MODES).optional(), all: z.literal('true').optional() });

export const calendarQuerySchema = z.object({
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
  loanId: z.string().min(1).optional(),
});

const TRANSFER_MODES = ['UPI', 'PAYTM', 'BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS'];
const INSTRUMENT_FIELDS = [['chequeNo', 'number'], ['chequeDate', 'date'], ['bankName', 'bank name']];
const NOTE_VALUES = { note2000: 2000, note500: 500, note200: 200, note100: 100, note50: 50, note20: 20, note10: 10, coins: 1 };

export const collectSchema = z.object({
  amount: z.number().positive().refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most 2 decimal places'),
  paymentMode: z.enum(PAYMENT_MODES),
  transactionId: z.string().max(100).optional(),
  remarks: z.string().max(500).optional(),
  paymentDetails: paymentDetailsSchema,
}).superRefine((d, ctx) => {
  const details = d.paymentDetails ?? {};
  if (TRANSFER_MODES.includes(d.paymentMode) && !d.transactionId) {
    ctx.addIssue({ code: 'custom', path: ['transactionId'], message: 'Enter the transaction ID' });
  }
  if (d.paymentMode === 'CHEQUE' || d.paymentMode === 'DD') {
    for (const [field, label] of INSTRUMENT_FIELDS) {
      if (!details[field]) ctx.addIssue({ code: 'custom', path: ['paymentDetails', field], message: `Enter the ${d.paymentMode.toLowerCase()} ${label}` });
    }
  }
  if (d.paymentMode === 'CASH') {
    const counted = Object.entries(NOTE_VALUES).reduce((sum, [key, value]) => sum + (details[key] || 0) * value, 0);
    // Within a rupee, because paise cannot be counted in notes
    if (counted > 0 && Math.abs(counted - d.amount) > 1) {
      ctx.addIssue({ code: 'custom', path: ['paymentDetails'], message: `The notes add up to ${counted}, but the amount is ${d.amount}` });
    }
  }
});
