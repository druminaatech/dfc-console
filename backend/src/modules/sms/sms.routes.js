import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import smsService, { mask } from './sms.service.js';
import * as fast2sms from './fast2sms.client.js';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { dayStart, todayIST } from '../../utils/ist.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { sendSchema, bulkSchema, otpSendSchema, otpVerifySchema, historyQuerySchema } from './sms.validator.js';
import { logger } from '../../utils/logger.js';
import config from '../../config/env.js';

const router = Router();
router.use(authenticateUser);

// Sending endpoints are costly and abusable: cap per user, independent of the global limiter.
const sendLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  keyGenerator: (req) => req.user.id,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many SMS requests. Please slow down.' },
});

const VIEW = requirePermission(PERMISSIONS.SETTINGS_VIEW);
const MANAGE = requirePermission(PERMISSIONS.SETTINGS_UPDATE);
const idemKey = (req) => req.headers['x-idempotency-key'] || undefined;

router.get('/status', VIEW, (_req, res) => ApiResponse.success(res, smsService.status(), 'SMS status'));

// Provider being down must not break the page: report it as `available: false`.
router.get('/wallet', VIEW, asyncHandler(async (_req, res) => {
  try {
    const w = await fast2sms.getWallet();
    ApiResponse.success(res, { available: true, balance: Number(w.wallet), smsCount: Number(w.sms_count) || null }, 'SMS wallet fetched');
  } catch (err) {
    ApiResponse.success(res, { available: false, reason: err.code || 'UNAVAILABLE' }, 'SMS wallet unavailable');
  }
}));

router.get('/templates', VIEW, (_req, res) => ApiResponse.success(res, smsService.listTemplates(), 'SMS templates fetched'));

router.get('/history', VIEW, validate(historyQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const { messages, pagination } = await smsService.list(req.query);
  ApiResponse.paginated(res, messages, pagination, 'SMS history fetched');
}));

router.get('/counts', VIEW, validate(historyQuerySchema, 'query'), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsService.counts(req.query), 'SMS counts fetched');
}));

router.post('/send', MANAGE, sendLimiter, validate(sendSchema), asyncHandler(async (req, res) => {
  const { message, duplicate } = await smsService.enqueue({ ...req.body, createdBy: req.user.id, idempotencyKey: idemKey(req) });
  ApiResponse.success(res, message, duplicate ? 'Duplicate request — existing SMS returned' : 'SMS queued', duplicate ? 200 : 202);
}));

router.post('/bulk', MANAGE, sendLimiter, validate(bulkSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsService.sendBulk(req.body, req.user.id, idemKey(req)), 'Bulk SMS queued', 202);
}));

// OTP is customer verification done by staff — gated by customer.update, not settings.
const otpAuth = requirePermission(PERMISSIONS.CUSTOMER_UPDATE);
router.post('/otp/send', otpAuth, sendLimiter, validate(otpSendSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsService.sendOtp(req.body.phone, req.user.id), 'OTP sent');
}));
router.post('/otp/resend', otpAuth, sendLimiter, validate(otpSendSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsService.resendOtp(req.body.phone, req.user.id), 'OTP resent');
}));
router.post('/otp/verify', otpAuth, sendLimiter, validate(otpVerifySchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsService.verifyOtp(req.body.phone, req.body.otp, req.user.id), 'OTP checked');
}));
// Lets the screen show "Verified" again after Back / a reload without asking for another OTP
router.get('/otp/status', otpAuth, asyncHandler(async (req, res) => {
  ApiResponse.success(res, { verified: await smsService.isVerified(req.user.id, req.query.phone) }, 'OTP status');
}));

// ── Test numbers: only these, each verified by OTP, can receive a Test SMS blast ──────────────
const phoneField = z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number');

router.get('/test-numbers', MANAGE, asyncHandler(async (_req, res) => {
  ApiResponse.success(res, await prisma.smsTestNumber.findMany({ orderBy: { createdAt: 'desc' } }), 'Test numbers fetched');
}));

router.post('/test-numbers', MANAGE, sendLimiter, validate(z.object({ phone: phoneField, label: z.string().trim().max(50).optional() })), asyncHandler(async (req, res) => {
  const { phone, label } = req.body;
  const existing = await prisma.smsTestNumber.findUnique({ where: { phone } });
  if (existing?.verifiedAt) throw new AppError('This number is already on the list', 409);
  const row = existing ?? await prisma.smsTestNumber.create({ data: { phone, label: label || null, addedBy: req.user.id } });
  const otp = await smsService.sendOtp(phone, req.user.id);
  ApiResponse.success(res, { ...row, otp }, 'OTP sent. Enter it to add the number.', 201);
}));

router.post('/test-numbers/verify', MANAGE, sendLimiter, validate(z.object({ phone: phoneField, otp: z.string().regex(/^\d{4,8}$/) })), asyncHandler(async (req, res) => {
  const { phone, otp } = req.body;
  const row = await prisma.smsTestNumber.findUnique({ where: { phone } });
  if (!row) throw new AppError('Add the number first', 404);
  const { verified } = await smsService.verifyOtp(phone, otp, req.user.id);
  if (!verified) throw new AppError('That OTP is not valid or has expired', 400);
  const saved = await prisma.smsTestNumber.update({ where: { phone }, data: { verifiedAt: new Date() } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SMS_TEST_NUMBER_ADDED', entity: 'SmsTestNumber', entityId: saved.id, ipAddress: req.ip } }).catch(() => {});
  ApiResponse.success(res, saved, 'Test number added');
}));

router.delete('/test-numbers/:id', MANAGE, asyncHandler(async (req, res) => {
  const { count } = await prisma.smsTestNumber.deleteMany({ where: { id: req.params.id } });
  if (!count) throw new AppError('Test number not found', 404);
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SMS_TEST_NUMBER_REMOVED', entity: 'SmsTestNumber', entityId: req.params.id, ipAddress: req.ip } }).catch(() => {});
  ApiResponse.success(res, null, 'Test number removed');
}));

// Sample values go into real SMS text, so each is short and limited to plain characters
const sample = (max, re) => z.string().trim().max(max).regex(re, 'Contains characters that are not allowed').optional().or(z.literal(''));
const ID_CHARS = /^[A-Za-z0-9/-]*$/;
const AMOUNT = /^\d{0,9}(\.\d{1,2})?$/;
const blastSchema = z.object({
  phone: phoneField,
  name: sample(40, /^[A-Za-z .'-]*$/),
  loanNo: sample(30, ID_CHARS),
  amount: sample(12, AMOUNT),
  emiAmount: sample(12, AMOUNT),
  dueDate: sample(20, /^[A-Za-z0-9 /-]*$/),
  receiptNo: sample(30, ID_CHARS),
});

/**
 * POST /sms/test-blast
 * Queues every non-sensitive template to one verified test number through the normal queue, so each
 * message shows up in history. 3 blasts per user per IST day, one at a time. Poll GET /sms/test-blast/:id.
 */
router.post('/test-blast', MANAGE, sendLimiter, validate(blastSchema), asyncHandler(async (req, res) => {
  const { phone, name, loanNo, amount, emiAmount, dueDate, receiptNo } = req.body;
  const testNumber = await prisma.smsTestNumber.findUnique({ where: { phone } });
  if (!testNumber?.verifiedAt) throw new AppError('Add and verify this number under Test numbers first', 403);

  const max = config.sms.testBlastsPerUserPerDay;
  const today = await prisma.smsTestBlast.count({ where: { createdBy: req.user.id, createdAt: { gte: dayStart(todayIST()) } } });
  if (max > 0 && today >= max) throw new AppError(`You can run ${max} test blasts a day. Try again tomorrow.`, 429);
  const last = await prisma.smsTestBlast.findFirst({ where: { createdBy: req.user.id }, orderBy: { createdAt: 'desc' } });
  if (last && await prisma.smsMessage.count({ where: { refType: 'TEST_BLAST', refId: last.id, status: 'QUEUED' } })) {
    throw new AppError('Your previous test blast is still sending. Wait for it to finish.', 409);
  }

  const { dryRun } = config.fast2sms;
  const templates = smsService.listTemplates().filter((t) => !t.sensitive && (t.messageIdConfigured || dryRun));
  if (!templates.length) throw new AppError('No SMS template has a Fast2SMS Message ID configured', 404);

  const vars = {
    name: name || 'Test User', loanNo: loanNo || 'LN-TEST-001', amount: amount || '50000', emiAmount: emiAmount || '4500',
    dueDate: dueDate || new Date().toLocaleDateString('en-IN'), receiptNo: receiptNo || 'RCP-TEST-001', mode: 'NEFT', penalty: '250',
  };
  const blast = await prisma.smsTestBlast.create({ data: { phone, total: templates.length, createdBy: req.user.id } });
  for (const t of templates) {
    await smsService.enqueue({
      templateKey: t.key, phone, variables: vars, refType: 'TEST_BLAST', refId: blast.id, createdBy: req.user.id,
      idempotencyKey: `test-blast:${blast.id}:${t.key}`,
    }).catch((err) => logger.warn({ template: t.key, err: err.message }, 'Test blast: template not queued'));
  }
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SMS_TEST_BLAST', entity: 'SmsTestBlast', entityId: blast.id, ipAddress: req.ip, newValues: { to: mask(phone), total: templates.length } } }).catch(() => {});
  ApiResponse.success(res, { id: blast.id, total: templates.length }, `Test blast started: ${templates.length} messages`, 202);
}));

router.get('/test-blast/:id', MANAGE, asyncHandler(async (req, res) => {
  const blast = await prisma.smsTestBlast.findUnique({ where: { id: req.params.id } });
  if (!blast) throw new AppError('Test blast not found', 404);
  const messages = await prisma.smsMessage.findMany({
    where: { refType: 'TEST_BLAST', refId: blast.id }, orderBy: { queuedAt: 'asc' },
    select: { id: true, templateKey: true, status: true, attempts: true, errorCode: true, sentAt: true },
  });
  ApiResponse.success(res, {
    id: blast.id, phone: mask(blast.phone), total: blast.total, createdAt: blast.createdAt, messages,
    done: messages.length >= blast.total && messages.every((m) => m.status !== 'QUEUED'),
  }, 'Test blast status');
}));

router.post('/:id/retry', MANAGE, sendLimiter, asyncHandler(async (req, res) => {
  const { message, alreadyQueued } = await smsService.retry(req.params.id, req.user.id);
  ApiResponse.success(res, message, alreadyQueued ? 'Already re-queued' : 'SMS re-queued', 202);
}));

// Keep last: '/:id' would otherwise shadow the fixed paths above.
// Only settings.update sees the full number, and every such view is audited.
router.get('/:id', VIEW, asyncHandler(async (req, res) => {
  const fullNumber = req.user.role === 'SUPER_ADMIN' || req.user.permissions.includes(PERMISSIONS.SETTINGS_UPDATE);
  const msg = await smsService.getById(req.params.id, { fullNumber });
  if (fullNumber) {
    await prisma.auditLog.create({ data: { userId: req.user.id, action: 'SMS_NUMBER_VIEWED', entity: 'SmsMessage', entityId: msg.id, ipAddress: req.ip } }).catch(() => {});
  }
  ApiResponse.success(res, msg, 'SMS fetched');
}));

export default router;
