import { randomUUID } from 'crypto';
import prisma from '../../config/database.js';
import redis from '../../config/redis.js';
import config from '../../config/env.js';
import AppError from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { dayStart, todayIST } from '../../utils/ist.js';
import { TEMPLATES, getTemplate, messageIdFor, buildVariablesValues } from './sms.templates.js';
import { getSmsQueue } from './sms.queue.js';
import * as fast2sms from './fast2sms.client.js';

/** Returns the 10-digit Indian mobile or null. Accepts +91 / 91 / 0 prefixes. */
export function normalizePhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export const mask = (p) => `${'X'.repeat(6)}${String(p).slice(-4)}`;
const DAY = 86_400_000;
const OTP_MAX_SENDS = 5;       // per phone per window; Fast2SMS itself caps resends at 5 in 10 minutes
const OTP_WINDOW_SECONDS = 600;
const OTP_TTL_SECONDS = 120;   // OTP validity; sent to Fast2SMS as otp_expiry (minutes), so keep it a multiple of 60
const otpPendingKey = (mobile) => `sms:otp:pending:${mobile}`;
const OTP_VERIFIED_SECONDS = 3600; // a number the staff user verified stays trusted this long (an unfinished customer draft also lives 1 hour)
const otpVerifiedKey = (userId, mobile) => `sms:otp:verified:${userId}:${mobile}`;

const HTTP_FOR = { INVALID_NUMBER: 400, RATE_LIMIT: 429, TIMEOUT: 504 };
const toAppError = (err) => {
  if (err.name !== 'SmsProviderError') return err;
  // Auth/balance/account problems are ours to fix — don't leak provider detail to the caller.
  const exposed = ['INVALID_NUMBER', 'RATE_LIMIT', 'TIMEOUT', 'PROVIDER_REJECTED'].includes(err.code);
  return new AppError(exposed ? err.message : 'SMS provider unavailable', HTTP_FOR[err.code] || (err.code === 'PROVIDER_REJECTED' ? 400 : 502));
};

class SmsService {
  /**
   * Create (or return the existing) message for this idempotency key and hand it to the queue.
   * Sensitive templates are delivered inline and their variables are never persisted.
   */
  async enqueue({ templateKey, phone, variables = {}, idempotencyKey, customerId, refType, refId, createdBy }) {
    const tpl = getTemplate(templateKey);
    const recipient = normalizePhone(phone);
    if (!recipient) throw new AppError('Invalid mobile number', 400);
    buildVariablesValues(templateKey, variables); // validate early so bad input is a 400, not a queued failure
    const { enabled, dryRun } = config.fast2sms;
    if (enabled && !dryRun && !messageIdFor(templateKey)) {
      throw new AppError(`SMS template ${templateKey} has no Fast2SMS Message ID configured`, 422);
    }

    const key = idempotencyKey || randomUUID();
    let message = await prisma.smsMessage.findUnique({ where: { idempotencyKey: key } });
    if (message) return { message, duplicate: true };

    const limited = await this.#limitReason(recipient, refType);
    try {
      message = await prisma.smsMessage.create({
        data: {
          templateKey, recipient, customerId, refType, refId, createdBy,
          idempotencyKey: key,
          variables: tpl.sensitive ? undefined : variables,
          // Over a limit: kept in history as SKIPPED so it's visible, but never sent
          ...(limited && { status: 'SKIPPED', errorCode: limited }),
        },
      });
    } catch (err) {
      if (err.code === 'P2002') return { message: await prisma.smsMessage.findUnique({ where: { idempotencyKey: key } }), duplicate: true };
      throw err;
    }

    if (limited) {
      logger.warn({ messageId: message.id, to: mask(recipient), reason: limited }, 'SMS not sent: limit reached');
      return { message, duplicate: false };
    }
    await this.dispatch(message, tpl.sensitive ? variables : undefined);
    return { message, duplicate: false };
  }

  /**
   * Caps cost and spam: per number per 24 h (test blasts to verified test numbers are exempt, they have
   * their own daily cap) and for the whole system per IST day.
   * shortcut: counts by query on each send; add an index on sms_messages(recipient, queuedAt) if volume grows.
   */
  async #limitReason(recipient, refType) {
    const { perNumberDailyMax, dailyMaxMessages } = config.sms;
    if (refType !== 'TEST_BLAST' && perNumberDailyMax > 0) {
      const toNumber = await prisma.smsMessage.count({
        where: { recipient, queuedAt: { gte: new Date(Date.now() - DAY) }, status: { in: ['QUEUED', 'ACCEPTED'] } },
      });
      if (toNumber >= perNumberDailyMax) return 'NUMBER_DAILY_LIMIT';
    }
    if (dailyMaxMessages > 0) {
      const today = await prisma.smsMessage.count({
        where: { queuedAt: { gte: dayStart(todayIST()) }, status: { in: ['QUEUED', 'ACCEPTED'] } },
      });
      if (today >= dailyMaxMessages) return 'DAILY_CAP_REACHED';
    }
    return null;
  }

  async dispatch(message, inlineVariables) {
    const queue = inlineVariables ? null : getSmsQueue();
    if (queue) {
      try {
        // queue.add() can hang forever if Redis drops; a late duplicate job is harmless (process() skips non-QUEUED)
        let timer;
        await Promise.race([
          queue.add('send', { messageId: message.id }, { jobId: `${message.id}-${Date.now()}` }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('enqueue timed out')), 3000); }),
        ]).finally(() => clearTimeout(timer));
        return;
      } catch (err) {
        logger.warn({ err: err.message, messageId: message.id }, 'SMS enqueue failed — sending inline');
      }
    }
    await this.process(message.id, { isLastAttempt: true, variables: inlineVariables }).catch((err) =>
      logger.error({ err: err.message, messageId: message.id }, 'Inline SMS processing failed'));
  }

  /** Worker entry. Throws only for retryable provider failures that BullMQ should retry. */
  async process(messageId, { isLastAttempt = true, variables } = {}) {
    const msg = await prisma.smsMessage.findUnique({ where: { id: messageId } });
    if (!msg || msg.status !== 'QUEUED') return; // already handled — queue redelivery is a no-op

    const finish = (status, extra = {}) =>
      prisma.smsMessage.update({ where: { id: msg.id }, data: { status, ...extra } });
    const log = { messageId: msg.id, templateKey: msg.templateKey, to: mask(msg.recipient) };

    // Never remind about an installment that was paid between scheduling and sending.
    if (msg.refType === 'EMI') {
      const emi = await prisma.eMISchedule.findUnique({ where: { id: msg.refId }, select: { status: true } });
      if (!emi || ['PAID', 'WAIVED'].includes(emi.status)) return finish('SKIPPED', { errorCode: 'EMI_ALREADY_SETTLED' });
    }
    if (!config.fast2sms.enabled) return finish('SKIPPED', { errorCode: 'SMS_DISABLED' });

    let values;
    try {
      values = buildVariablesValues(msg.templateKey, variables ?? msg.variables ?? {});
    } catch (err) {
      return finish('FAILED', { errorCode: 'INVALID_VARIABLES', errorMessage: err.message });
    }

    if (config.fast2sms.dryRun) {
      logger.info(log, 'SMS dry-run — not sent');
      return finish('DRY_RUN', { attempts: msg.attempts + 1 });
    }

    const providerMessageId = messageIdFor(msg.templateKey);
    if (!providerMessageId) return finish('FAILED', { errorCode: 'TEMPLATE_NOT_CONFIGURED', errorMessage: 'No Fast2SMS Message ID configured' });

    try {
      const res = await fast2sms.sendDlt({ number: msg.recipient, messageId: providerMessageId, variablesValues: values });
      logger.info({ ...log, requestId: res.request_id }, 'SMS accepted by provider');
      await finish('ACCEPTED', { attempts: msg.attempts + 1, providerRequestId: res.request_id, sentAt: new Date(), errorCode: null, errorMessage: null });
    } catch (err) {
      const fields = { attempts: msg.attempts + 1, errorCode: err.code || 'UNKNOWN', errorMessage: String(err.message).slice(0, 500) };
      logger.warn({ ...log, errorCode: fields.errorCode }, 'SMS provider call failed');
      if (err.retryable && !isLastAttempt) {
        await prisma.smsMessage.update({ where: { id: msg.id }, data: fields }); // stays QUEUED for the next attempt
        throw err;
      }
      await finish('FAILED', fields);
    }
  }

  /** Fire-and-forget for business workflows: never throws, never blocks the caller's transaction. */
  async notify(templateKey, opts) {
    try {
      return await this.enqueue({ templateKey, ...opts });
    } catch (err) {
      logger.warn({ err: err.message, templateKey, refId: opts?.refId }, 'SMS notification not sent');
      return null;
    }
  }

  /** Re-dispatch messages left QUEUED (e.g. enqueued while Redis was down). Called once at startup. */
  async recoverStuck() {
    const stuck = await prisma.smsMessage.findMany({
      where: { status: 'QUEUED', queuedAt: { lt: new Date(Date.now() - 60_000) } },
      take: 200, orderBy: { queuedAt: 'asc' },
    });
    for (const m of stuck) await this.dispatch(m);
    if (stuck.length) logger.info({ count: stuck.length }, 'Re-dispatched stuck QUEUED SMS');
    return stuck.length;
  }

  /**
   * Safe to repeat: only the call that moves the message out of FAILED dispatches it; a second click
   * gets the already re-queued message back. Opt-out and EMI payment are checked again first,
   * because they may have changed since the message failed.
   */
  async retry(id, userId) {
    const msg = await prisma.smsMessage.findUnique({ where: { id } });
    if (!msg) throw new AppError('SMS not found', 404);
    if (msg.status === 'QUEUED') return { message: msg, alreadyQueued: true };
    if (msg.status !== 'FAILED') throw new AppError('Only FAILED messages can be retried', 409);
    if (getTemplate(msg.templateKey).sensitive) throw new AppError('Sensitive messages cannot be retried', 409);
    if (msg.customerId) {
      const c = await prisma.customer.findUnique({ where: { id: msg.customerId }, select: { smsOptOut: true } });
      if (c?.smsOptOut) throw new AppError('The customer has opted out of SMS', 409);
    }
    if (msg.refType === 'EMI') {
      const emi = await prisma.eMISchedule.findUnique({ where: { id: msg.refId }, select: { status: true } });
      if (!emi || ['PAID', 'WAIVED'].includes(emi.status)) throw new AppError('This installment is already settled, so the reminder is not needed', 409);
    }
    const { count } = await prisma.smsMessage.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'QUEUED', errorCode: null, errorMessage: null, createdBy: msg.createdBy ?? userId },
    });
    const requeued = await prisma.smsMessage.findUnique({ where: { id } });
    if (count !== 1) return { message: requeued, alreadyQueued: true };
    await this.dispatch(requeued);
    return { message: requeued, alreadyQueued: false };
  }

  /** Admin bulk: only existing, active customers who have not opted out. Others are reported, not sent. */
  async sendBulk({ templateKey, recipients, variables = {} }, userId, batchKey) {
    const tpl = getTemplate(templateKey);
    if (tpl.sensitive) throw new AppError('Sensitive templates cannot be sent in bulk', 400);
    const batch = batchKey || randomUUID();
    const customers = await prisma.customer.findMany({
      where: { id: { in: recipients.map((r) => r.customerId) }, deletedAt: null, isActive: true },
      select: { id: true, name: true, phone: true, smsOptOut: true },
    });
    const byId = new Map(customers.map((c) => [c.id, c]));

    const results = [];
    for (const r of recipients) {
      const c = byId.get(r.customerId);
      if (!c) { results.push({ customerId: r.customerId, status: 'SKIPPED', reason: 'CUSTOMER_NOT_FOUND' }); continue; }
      if (c.smsOptOut) { results.push({ customerId: c.id, status: 'SKIPPED', reason: 'OPTED_OUT' }); continue; }
      try {
        const { message } = await this.enqueue({
          templateKey, phone: c.phone, customerId: c.id, createdBy: userId, refType: 'BULK', refId: batch,
          variables: { name: c.name, ...variables, ...r.variables },
          idempotencyKey: `bulk:${batch}:${c.id}`,
        });
        results.push({ customerId: c.id, status: 'QUEUED', id: message.id });
      } catch (err) {
        results.push({ customerId: c.id, status: 'REJECTED', reason: err.message });
      }
    }
    return { batch, queued: results.filter((x) => x.status === 'QUEUED').length, total: results.length, results };
  }

  // ── OTP (Fast2SMS generates, stores and verifies the OTP; we never see or keep it) ──────────

  async #otp(phone, userId, call) {
    const mobile = normalizePhone(phone);
    if (!mobile) throw new AppError('Invalid mobile number', 400);
    const { enabled, dryRun } = config.fast2sms;
    if (!enabled) throw new AppError('SMS is disabled', 503);

    // An OTP is still valid for this number (e.g. the tab was closed): don't send another SMS
    const left = await redis.ttl(otpPendingKey(mobile));
    if (left > 0) return { alreadySent: true, expiresIn: left };

    const counterKey = `sms:otp:${mobile}`;
    const sends = await redis.incr(counterKey);
    if (sends === 1) await redis.expire(counterKey, OTP_WINDOW_SECONDS);
    if (sends > OTP_MAX_SENDS) throw new AppError('Too many OTP requests. Try again later.', 429);

    const row = { templateKey: 'OTP', recipient: mobile, createdBy: userId, idempotencyKey: randomUUID(), attempts: 1 };
    if (dryRun) {
      await prisma.smsMessage.create({ data: { ...row, status: 'DRY_RUN' } });
      await redis.setex(otpPendingKey(mobile), OTP_TTL_SECONDS, '1');
      return { requestId: 'dry-run', dryRun: true, expiresIn: OTP_TTL_SECONDS };
    }
    try {
      const res = await call(mobile);
      await prisma.smsMessage.create({ data: { ...row, status: 'ACCEPTED', providerRequestId: res.request_id, sentAt: new Date() } });
      await redis.setex(otpPendingKey(mobile), OTP_TTL_SECONDS, '1');
      return { requestId: res.request_id, expiresIn: OTP_TTL_SECONDS };
    } catch (err) {
      await prisma.smsMessage.create({ data: { ...row, status: 'FAILED', errorCode: err.code || 'UNKNOWN', errorMessage: String(err.message).slice(0, 500) } });
      throw toAppError(err);
    }
  }

  sendOtp(phone, userId) {
    if (!config.fast2sms.dryRun && !config.fast2sms.otpId) throw new AppError('FAST2SMS_OTP_ID is not configured', 422);
    return this.#otp(phone, userId, (mobile) => fast2sms.sendOtp(mobile, OTP_TTL_SECONDS / 60));
  }

  resendOtp(phone, userId) {
    return this.#otp(phone, userId, fast2sms.resendOtp);
  }

  /** True when this staff user verified the number by OTP within the last hour */
  async isVerified(userId, phone) {
    const mobile = normalizePhone(phone);
    return !!mobile && !!userId && (await redis.ttl(otpVerifiedKey(userId, mobile))) > 0;
  }

  async verifyOtp(phone, otp, userId) {
    const mobile = normalizePhone(phone);
    if (!mobile) throw new AppError('Invalid mobile number', 400);
    if (!config.fast2sms.enabled) throw new AppError('SMS is disabled', 503);
    const markVerified = async () => {
      await redis.del(otpPendingKey(mobile));
      if (userId) await redis.setex(otpVerifiedKey(userId, mobile), OTP_VERIFIED_SECONDS, '1');
    };
    if (config.fast2sms.dryRun) { // dry-run only: no provider call is made
      const verified = otp === '000000';
      if (verified) await markVerified();
      return { verified, dryRun: true };
    }
    try {
      await fast2sms.verifyOtp(mobile, otp);
      await markVerified();
      return { verified: true };
    } catch (err) {
      if (err.code === 'PROVIDER_REJECTED') return { verified: false }; // invalid/expired/already-used — documented as 400/404
      throw toAppError(err);
    }
  }

  // ── Reads ──────────────────────────────────────────────────────────────────────────────────

  // mode=test is dry-run rows; mode=live is everything else. `status` is left out so counts can reuse this.
  #historyWhere(query) {
    const where = {};
    if (query.templateKey) where.templateKey = query.templateKey;
    if (query.customerId) where.customerId = query.customerId;
    if (query.search) where.recipient = { contains: query.search.replace(/\D/g, '') };
    if (query.from || query.to) where.queuedAt = { ...(query.from && { gte: new Date(query.from) }), ...(query.to && { lte: new Date(query.to) }) };
    if (query.mode === 'test') where.status = 'DRY_RUN';
    else if (query.mode === 'live') where.status = { not: 'DRY_RUN' };
    return where;
  }

  /** Message counts per status for the same filters as the history list (ignoring the status filter). */
  async counts(query) {
    const groups = await prisma.smsMessage.groupBy({ by: ['status'], where: this.#historyWhere(query), _count: { _all: true } });
    return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  }

  async list(query) {
    const { skip, take, page, limit } = paginate(query);
    const where = this.#historyWhere(query);
    if (query.status) where.status = query.status;
    const [rows, total] = await Promise.all([
      prisma.smsMessage.findMany({ where, skip, take, orderBy: { queuedAt: 'desc' } }),
      prisma.smsMessage.count({ where }),
    ]);
    const ids = [...new Set(rows.map((r) => r.customerId).filter(Boolean))];
    const customers = ids.length ? await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(customers.map((c) => [c.id, c.name]));
    // Lists never carry full numbers or message contents; the detail view decides who sees more
    const messages = rows.map((r) => ({ ...r, variables: undefined, recipient: mask(r.recipient), customerName: names.get(r.customerId) ?? null }));
    return { messages, pagination: paginationMeta(total, page, limit) };
  }

  /** Full number only when `fullNumber` is true (the caller checks the permission and audits the view). */
  async getById(id, { fullNumber = false } = {}) {
    const msg = await prisma.smsMessage.findUnique({ where: { id } });
    if (!msg) throw new AppError('SMS not found', 404);
    return { ...msg, variables: undefined, recipient: fullNumber ? msg.recipient : mask(msg.recipient) };
  }

  listTemplates() {
    return Object.values(TEMPLATES).map((t) => ({
      key: t.key, variables: t.vars, text: t.text, sensitive: t.sensitive,
      messageIdConfigured: !!messageIdFor(t.key),
    }));
  }

  /** Booleans only: nothing configured on the server is echoed back. */
  status() {
    const { enabled, dryRun, senderId, apiKey } = config.fast2sms;
    return { enabled: !!enabled, dryRun: !!dryRun, senderIdConfigured: !!senderId, apiKeyConfigured: !!apiKey };
  }
}

export default new SmsService();
