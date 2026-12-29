import { z } from 'zod';
import { TEMPLATES } from './sms.templates.js';

const templateKey = z.string().refine((k) => k in TEMPLATES, 'Unknown template');
const variables = z.record(z.string(), z.string().max(60)).default({});
const phone = z.string().min(10).max(15);

export const sendSchema = z.object({
  templateKey,
  phone,
  variables,
  customerId: z.string().uuid().optional(),
});

export const bulkSchema = z.object({
  templateKey,
  variables,
  recipients: z.array(z.object({ customerId: z.string().uuid(), variables: variables.optional() })).min(1).max(500),
});

export const otpSendSchema = z.object({ phone });
export const otpVerifySchema = z.object({ phone, otp: z.string().regex(/^\d{4,10}$/, 'OTP must be 4-10 digits') });

export const historyQuerySchema = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  status: z.enum(['QUEUED', 'ACCEPTED', 'FAILED', 'SKIPPED', 'DRY_RUN']).optional(),
  mode: z.enum(['live', 'test']).optional(),
  templateKey: z.string().optional(),
  customerId: z.string().uuid().optional(),
  search: z.string().max(15).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
