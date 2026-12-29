import { Router } from 'express';
import crypto from 'crypto';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';

const router = Router();

// ── Signature helpers ─────────────────────────────────────────────────────────

function verifySandboxSignature(req) {
  const secret = config.creditScore.apiSecret || config.sandbox.apiSecret;
  if (!secret) return true; // skip if not configured
  const sig = req.headers['x-sandbox-signature'] || req.headers['x-signature'];
  if (!sig) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(req.rawBody || JSON.stringify(req.body))
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function verifyDecentroSignature(req) {
  const secret = config.creditScore.decentroClientSecret;
  if (!secret) return true; // skip if not configured
  const sig = req.headers['x-decentro-signature'] || req.headers['x-signature'];
  if (!sig) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(req.rawBody || JSON.stringify(req.body))
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

// ── Payload normalizers ───────────────────────────────────────────────────────

function normalizeSandboxPayload(body) {
  const d = body?.data || {};
  return {
    reportId: d.report_id || d.reference_id || body.reference_id,
    score: d.score ?? d.credit_score ?? null,
    bureau: 'CIBIL',
    reportDate: d.report_date ? new Date(d.report_date) : new Date(),
    summary: {
      accounts: d.total_accounts ?? null,
      activeAccounts: d.active_accounts ?? null,
      overdueAccounts: d.overdue_accounts ?? null,
    },
    status: body.status === 'SUCCESS' || d.score != null ? 'SUCCESS' : 'FAILED',
    errorMessage: body.message || body.error || null,
  };
}

function normalizeDecentroPayload(body) {
  const scoreDetail = body?.data?.scoreDetails?.[0];
  return {
    reportId: body.decentroTxnId || body.reference_id,
    score: scoreDetail ? parseInt(scoreDetail.value, 10) : null,
    bureau: 'Equifax',
    reportDate: new Date(),
    summary: {
      scoringModel: scoreDetail?.name ?? null,
      scoringElements: scoreDetail?.scoringElements ?? [],
    },
    status: body.status === 'SUCCESS' && scoreDetail ? 'SUCCESS' : 'FAILED',
    errorMessage: body.message || body.error || null,
  };
}

// ── Core processor ────────────────────────────────────────────────────────────

async function processWebhookEvent(provider, normalized, rawPayload) {
  // Log the raw event
  await prisma.webhookLog.create({
    data: {
      provider,
      eventType: 'cibil_score_callback',
      payload: rawPayload,
      status: 'RECEIVED',
    },
  });

  if (!normalized.reportId) {
    logger.warn({ provider }, '[CIBIL-WEBHOOK] Missing reportId, cannot match record');
    return;
  }

  // Find the pending credit score request by reportId
  const record = await prisma.creditScoreRequest.findFirst({
    where: { reportId: normalized.reportId, status: 'PENDING' },
    select: { id: true, customerId: true },
  });

  if (!record) {
    logger.warn({ provider, reportId: normalized.reportId }, '[CIBIL-WEBHOOK] No matching PENDING request found');
    return;
  }

  // Update the credit score request
  await prisma.creditScoreRequest.update({
    where: { id: record.id },
    data: {
      status: normalized.status,
      score: normalized.score,
      bureau: normalized.bureau,
      reportDate: normalized.reportDate,
      reportSummary: normalized.summary,
      errorMessage: normalized.errorMessage,
    },
  });

  // Update customer's civil score on success
  if (normalized.status === 'SUCCESS' && normalized.score) {
    await prisma.customer.update({
      where: { id: record.customerId },
      data: { civilScore: normalized.score, civilScoreDate: new Date() },
    });
  }

  // Mark webhook log as processed
  await prisma.webhookLog.updateMany({
    where: { provider, eventType: 'cibil_score_callback', status: 'RECEIVED' },
    data: { status: 'PROCESSED', processedAt: new Date() },
  });

  logger.info({ provider, reportId: normalized.reportId, score: normalized.score, status: normalized.status }, '[CIBIL-WEBHOOK] Processed');
}

// ── POST /api/v1/webhooks/cibil/sandbox ───────────────────────────────────────

router.post('/sandbox', async (req, res) => {
  res.sendStatus(200); // acknowledge immediately

  if (!verifySandboxSignature(req)) {
    logger.warn('[CIBIL-WEBHOOK] Sandbox signature verification failed');
    return;
  }

  try {
    await processWebhookEvent('sandboxdotin', normalizeSandboxPayload(req.body), req.body);
  } catch (err) {
    logger.error({ err }, '[CIBIL-WEBHOOK] Sandbox processing error');
  }
});

// ── POST /api/v1/webhooks/cibil/decentro ─────────────────────────────────────

router.post('/decentro', async (req, res) => {
  res.sendStatus(200); // acknowledge immediately

  if (!verifyDecentroSignature(req)) {
    logger.warn('[CIBIL-WEBHOOK] Decentro signature verification failed');
    return;
  }

  try {
    await processWebhookEvent('decentro', normalizeDecentroPayload(req.body), req.body);
  } catch (err) {
    logger.error({ err }, '[CIBIL-WEBHOOK] Decentro processing error');
  }
});

export default router;
