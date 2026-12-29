import { z } from 'zod';
import { todayIST, dayEnd } from '../utils/ist.js';

const BANK_FIELDS = [
  ['receiverBank', 'Enter the bank name'],
  ['receiverAccount', 'Enter the account number'],
  ['receiverIfsc', 'Enter the IFSC code'],
  ['disbursementRef', 'Enter the transaction, UTR or cheque number'],
];

/** Every disbursement names its receiver and date. Anything but cash also needs the bank details. */
export const disburseSchema = z
  .object({
    mode: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS']),
    disbursedAt: z.string({ error: (iss) => (iss.input === undefined ? 'Enter the disbursement date' : undefined) }).datetime(),
    receiverName: z.string({ error: (iss) => (iss.input === undefined ? 'Enter the receiver name' : undefined) }).trim().min(2, 'Enter the receiver name').max(100),
    receiverBank: z.string().trim().min(2, 'Enter the bank name').max(100).optional(),
    receiverAccount: z.string().trim().regex(/^[A-Za-z0-9]{6,20}$/, 'Enter a valid account number').optional(),
    receiverIfsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC code, like SBIN0001234').optional(),
    disbursementRef: z.string().trim().min(3, 'Enter the transaction, UTR or cheque number').max(100).optional(),
  })
  .superRefine((d, ctx) => {
    if (new Date(d.disbursedAt) > dayEnd(todayIST())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['disbursedAt'], message: 'The disbursement date cannot be in the future' });
    }
    if (d.mode === 'CASH') return;
    for (const [field, message] of BANK_FIELDS) {
      if (!d[field]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    }
  })
  .transform((d) => (d.mode === 'CASH' ? { ...d, receiverBank: undefined, receiverAccount: undefined, receiverIfsc: undefined, disbursementRef: undefined } : d));

const create = z
  .object({
    customerId: z.string().uuid(),
    loanCategory: z.enum(['GOLD', 'PERSONAL', 'VEHICLE']).default('PERSONAL'),
    amount: z.number().positive().max(100_000_000),
    interestRate: z.number().positive().max(100),
    interestType: z.enum(['FLAT', 'REDUCING']).default('FLAT'),
    tenure: z.number().int().positive().max(360),
    processingFee: z.number().nonnegative().default(0),
    purpose: z.string().max(500).optional(),
    notes: z.string().max(1000).optional(),
    securityType: z.string().max(100).optional(),
    receiverMobile: z.string().regex(/^[6-9]\d{9}$/).optional(),
  })
  .strict();

const update = z
  .object({
    amount: z.number().positive().max(100_000_000).optional(),
    interestRate: z.number().positive().max(100).optional(),
    tenure: z.number().int().positive().max(360).optional(),
    purpose: z.string().max(500).optional(),
    notes: z.string().max(1000).optional(),
  })
  .strict();

const reject = z
  .object({
    rejectionReason: z.string().min(5).max(500),
  })
  .strict();

const disburse = z
  .object({
    disbursedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export default { create, update, reject, disburse };
