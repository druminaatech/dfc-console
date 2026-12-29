import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Queue, Worker } from 'bullmq';
import prisma from '../config/database.js';
import { connectQueueRedis } from '../config/queueRedis.js';
import { logger } from '../utils/logger.js';
import nodemailer from 'nodemailer';
import config from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECEIPTS_DIR = path.resolve(__dirname, '../../uploads/receipts');
const LOGO_PATH    = path.resolve(__dirname, '../../../frontend/public/LOGO.png');

// Ensure receipts directory exists
if (!fs.existsSync(RECEIPTS_DIR)) fs.mkdirSync(RECEIPTS_DIR, { recursive: true });

// ── Email transporter ─────────────────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host:   config.email.host,
  port:   config.email.port,
  secure: config.email.secure,
  auth:   config.email.user ? { user: config.email.user, pass: config.email.pass } : undefined,
});

// ── BullMQ receipt email queue ────────────────────────────────────────────────
const QUEUE_NAME = 'receipt-emails';
let connection    = null; // BullMQ's own Redis client
let receiptQueue  = null;
let receiptWorker = null;

/**
 * The queue only while its worker runs and Redis is up; otherwise null so the email is sent inline.
 * Queueing on the shared redis proxy while Redis was down waited forever and left receipts PENDING.
 */
export function getReceiptQueue() {
  if (!receiptWorker || connection?.status !== 'ready') return null;
  receiptQueue ??= new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 10000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });
  return receiptQueue;
}

/** Resolves to null when Redis is down: receipts are then emailed inline. */
export async function startReceiptWorker() {
  if (receiptWorker) return receiptWorker;
  connection = await connectQueueRedis('Receipt email');
  if (!connection) return null;
  receiptWorker = new Worker(
    QUEUE_NAME,
    async (job) => { await sendReceiptEmail(job.data.paymentId); },
    { connection, concurrency: 3 },
  );
  receiptWorker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'Receipt email job failed'));
  receiptWorker.on('error', (err) => logger.warn({ err: err.message }, 'Receipt email worker error'));
  logger.info('Receipt email worker started');
  return receiptWorker;
}

export async function stopReceiptWorker() {
  await receiptWorker?.close();
  await receiptQueue?.close();
  connection?.disconnect();
  receiptWorker = receiptQueue = connection = null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const inr = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Indian time always: the server runs on UTC
const IST = { timeZone: 'Asia/Kolkata' };
const fmt = (d) => d ? new Intl.DateTimeFormat('en-IN', { ...IST, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d)) : 'N/A';
// DD/MM/YYYY, like the loan documents
const docDate = (d) => d ? new Intl.DateTimeFormat('en-IN', { ...IST, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d)) : '-';
const docDateTime = (d) => d ? new Intl.DateTimeFormat('en-IN', { ...IST, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d)) : '-';
const fmtPhone = (p) => (/^\d{10}$/.test(p || '') ? `${p.slice(0, 5)} ${p.slice(5)}` : p || '-');

/** What is still owed on these EMIs: the EMI plus its fees, minus what was paid, never below zero on one EMI. */
export const balanceDueOf = (emis) => Math.round(
  emis.reduce((sum, e) => sum + Math.max(0, e.amount + (e.lateFee || 0) + (e.penaltyFee || 0) - (e.paidAmount || 0)), 0) * 100,
) / 100;

/**
 * What a receipt says, in order: rows of [label, value, bold?]. Only what the customer needs;
 * kept apart from drawing so it can be tested. The balance is rebuilt at each print, so it carries that date.
 */
export function receiptContent({ payment, emi, loan, customer, totalInstallments, balanceDue, installmentsLeft, printedAt = new Date() }) {
  const fees = (emi.lateFee || 0) + (emi.penaltyFee || 0);
  const notes = [fees > 0 && `includes late fee ${inr(fees)}`, emi.waivedAmount > 0 && `waiver ${inr(emi.waivedAmount)}`].filter(Boolean);
  return {
    receiptNo: payment.receiptNo || '-',
    date: docDateTime(payment.paidAt),
    reversed: !!payment.isReversed,
    rows: [
      ['Customer', customer.appNo ? `${customer.name} (${customer.appNo})` : customer.name],
      ['Mobile', fmtPhone(customer.phone)],
      ['Loan ID', loan.loanNo],
      ['Installment', `${emi.emiNumber} of ${totalInstallments} · due ${docDate(emi.dueDate)}`],
      ['Amount Paid', `${inr(payment.amount)}${notes.length ? ` (${notes.join(', ')})` : ''}`, true],
      ['Mode', [String(payment.paymentMode || '').replace(/_/g, ' '), payment.transactionId && `Ref ${payment.transactionId}`].filter(Boolean).join(' · ')],
      ['Balance Due', `${inr(balanceDue)} as on ${docDate(printedAt)} · ${installmentsLeft} installment${installmentsLeft === 1 ? '' : 's'} left`],
      ['Collected By', payment.collectedByName || 'Staff'],
      ...(payment.remarks ? [['Remarks', payment.remarks]] : []),
    ],
  };
}

// Letterhead, word for word as on the loan documents (frontend/components/loan-documents/DocTemplate.tsx)
const COMPANY = 'Dada Finance & Corporation';
const REG_NO = 'R.G. No.: GMLAHC2526000074';
const ADDRESS = ['Shop Non W-32, Devandan Supermys, Opp. RAD Camp,', '200 Ft Ring Road, Vastral, Ahmedabad-382418.'];
const MOBILE = '8000957765';

const BLACK = '#000000';
const TEXT = '#0f172a';
const MUTED = '#475569';
const GRID = '#777777';
const LABEL_BG = '#fcfcfc';
const RED = '#dc2626';

/** Draw the receipt on one A5 page, in the same black-and-white letterhead style as the loan documents. */
export function drawReceipt(doc, c) {
  const W = doc.page.width;
  const H = doc.page.height;
  const M = 28;
  const CW = W - M * 2;
  let y = M;

  // Faint diagonal watermark, behind everything
  doc.save().rotate(-35, { origin: [W / 2, H / 2] })
    .font('Helvetica-Bold').fontSize(24).fillColor(BLACK).fillOpacity(0.05)
    .text(COMPANY.toUpperCase(), -W / 2, H / 2 - 12, { width: W * 2, align: 'center', lineBreak: false })
    .restore();
  doc.fillOpacity(1);

  // Letterhead: logo + name + reg no on the left, address on the right, thick black rule
  let tx = M;
  if (fs.existsSync(LOGO_PATH)) {
    try { doc.image(LOGO_PATH, M, y, { fit: [38, 38] }); tx = M + 44; } catch { /* no logo, text only */ }
  }
  doc.font('Helvetica-Bold').fontSize(11).fillColor(BLACK).text(COMPANY, tx, y + 6, { lineBreak: false });
  const rx = tx + doc.widthOfString(COMPANY) + 10;
  doc.font('Helvetica-Bold').fontSize(7).fillColor(TEXT).text(REG_NO, tx, y + 21, { lineBreak: false });
  // Address on the right, shrunk just enough that each line stays on one line
  const aw = W - M - rx;
  let size = 6.5;
  doc.font('Helvetica');
  while (size > 5 && Math.max(...ADDRESS.map((a) => doc.fontSize(size).widthOfString(a))) > aw) size -= 0.25;
  doc.fontSize(size).fillColor(TEXT)
    .text(ADDRESS[0], rx, y + 6, { width: aw, align: 'right', lineBreak: false })
    .text(ADDRESS[1], rx, y + 6 + size * 1.4, { width: aw, align: 'right', lineBreak: false });
  doc.font('Helvetica-Bold').text(`Mob.: ${MOBILE}`, rx, y + 6 + size * 2.8, { width: aw, align: 'right', lineBreak: false });
  y += 44;
  doc.moveTo(M, y).lineTo(W - M, y).lineWidth(2).strokeColor(BLACK).stroke();
  y += 10;

  // Title block
  doc.font('Helvetica-Bold').fontSize(8).fillColor(BLACK)
    .text('SUBJECT TO AHMEDABAD JURISDICTION', M, y, { width: CW, align: 'center', characterSpacing: 0.4 });
  y += 13;
  doc.font('Helvetica-Bold').fontSize(12).text('PAYMENT RECEIPT', M, y, { width: CW, align: 'center', underline: true });
  y += 20;
  // "Label: value" pairs, the value in bold; drawn as two pieces so the right-hand one can be right-aligned
  const pair = (label, value, x) => {
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(label, x, y, { lineBreak: false });
    const vx = x + doc.widthOfString(label);
    doc.font('Helvetica-Bold').fillColor(BLACK).text(value, vx, y, { lineBreak: false });
  };
  pair('Receipt No: ', c.receiptNo, M);
  const dateW = doc.font('Helvetica').fontSize(8).widthOfString('Date: ') + doc.font('Helvetica-Bold').widthOfString(c.date);
  pair('Date: ', c.date, W - M - dateW);
  y += 12;
  doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.6).strokeColor('#cbd5e1').stroke();
  y += 10;

  // Two-column bordered table
  const LW = Math.round(CW * 0.38);
  const PAD = 6;
  for (const [label, value, bold] of c.rows) {
    const v = String(value ?? '-');
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 9);
    const h = Math.max(doc.heightOfString(v, { width: CW - LW - PAD * 2 }), 11) + PAD * 2;
    doc.rect(M, y, LW, h).fillAndStroke(LABEL_BG, GRID);
    doc.rect(M + LW, y, CW - LW, h).lineWidth(0.8).stroke(GRID);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(BLACK).text(label, M + PAD, y + PAD, { width: LW - PAD * 2 });
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 9).fillColor(TEXT).text(v, M + LW + PAD, y + PAD - (bold ? 1 : 0), { width: CW - LW - PAD * 2 });
    y += h;
  }
  y += 14;

  // A cancelled payment is stamped, so it cannot pass as a valid receipt
  if (c.reversed) {
    const sw = 150, sh = 30, sx = W / 2 - sw / 2;
    doc.save().rotate(-8, { origin: [W / 2, y + sh / 2] });
    doc.rect(sx, y, sw, sh).lineWidth(2).stroke(RED);
    doc.font('Helvetica-Bold').fontSize(16).fillColor(RED).text('REVERSED', sx, y + 8, { width: sw, align: 'center', characterSpacing: 2 });
    doc.restore();
    y += sh + 14;
  }

  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
    .text('Computer-generated receipt, no signature needed.', M, y, { width: CW, align: 'center' });
}

// ── PDF Generator ─────────────────────────────────────────────────────────────
export async function generateReceiptPdf(paymentId) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { emi: { include: { loan: { include: { customer: true } } } } },
  });
  if (!payment) throw new Error('Payment not found');

  const { emi } = payment;
  const { loan } = emi;
  // Real installment count (7/15-day loans have more installments than months)
  const [totalInstallments, unpaid] = await Promise.all([
    prisma.eMISchedule.count({ where: { loanId: emi.loanId } }),
    prisma.eMISchedule.findMany({ where: { loanId: emi.loanId, status: { notIn: ['PAID', 'WAIVED'] } }, select: { amount: true, lateFee: true, penaltyFee: true, paidAmount: true } }),
  ]);
  const balanceDue = balanceDueOf(unpaid);

  const content = receiptContent({
    payment, emi, loan, customer: loan.customer,
    totalInstallments, balanceDue, installmentsLeft: unpaid.length,
  });

  const fileName = `receipt-${payment.receiptNo || paymentId}.pdf`;
  const filePath = path.join(RECEIPTS_DIR, fileName);

  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 0, info: { Title: `Receipt ${payment.receiptNo}`, Author: 'Dada Finance & Corporation' } });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    stream.on('finish', resolve);
    stream.on('error', reject);
    drawReceipt(doc, content);
    doc.end();
  });

  await prisma.payment.update({
    where: { id: paymentId },
    data:  { receiptPdfPath: `uploads/receipts/${fileName}` },
  });

  return filePath;
}

// ── Send receipt email ────────────────────────────────────────────────────────
/** Returns false when the customer has no email address, which is not a failure. */
export async function sendReceiptEmail(paymentId) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      emi: {
        include: {
          loan: { include: { customer: { select: { name: true, email: true } } } },
        },
      },
    },
  });
  if (!payment) throw new Error('Payment not found');

  const email = payment.emi.loan.customer?.email;
  if (!email) {
    await prisma.payment.update({
      where: { id: paymentId },
      data:  { receiptEmailStatus: 'NO_EMAIL', receiptEmailError: null },
    });
    return false;
  }

  // Always fresh, so the receipt shows the current balance and layout (old stored files are replaced)
  const pdfPath = await generateReceiptPdf(paymentId);

  const { receiptNo, amount, paidAt } = payment;
  const customerName = payment.emi.loan.customer.name;
  const loanNo       = payment.emi.loan.loanNo;
  const PURPLE       = '#462C7D';
  const YEAR         = new Date().getFullYear();

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#eef2f9;font-family:'Segoe UI',Helvetica,Arial,sans-serif}
  .wrap{max-width:600px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(70,44,125,.14)}
  .hd{background:linear-gradient(135deg,${PURPLE},#831C91);padding:28px 36px;text-align:center}
  .hd h1{color:#fff;font-size:20px;font-weight:700}
  .hd p{color:rgba(255,255,255,.75);font-size:11px;text-transform:uppercase;letter-spacing:1.4px;margin-top:6px}
  .bd{padding:28px 36px}
  .bd p{font-size:14px;line-height:1.8;color:#2d3a4e;margin-bottom:12px}
  .box{background:#f7f9fc;border:1px solid #dde4ef;border-left:4px solid ${PURPLE};border-radius:10px;padding:16px 20px;margin:20px 0}
  .box table{width:100%;border-collapse:collapse}
  .box td{padding:8px 0;font-size:13px;color:#2d3a4e;border-bottom:1px solid #e8edf5;vertical-align:top}
  .box tr:last-child td{border-bottom:none}
  .box td:first-child{font-weight:700;color:#0a1628;width:45%}
  .total{background:${PURPLE};border-radius:8px;padding:14px 20px;margin:16px 0;display:flex;justify-content:space-between}
  .total span{color:#fff;font-size:15px;font-weight:700}
  .attach{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px 16px;font-size:13px;color:#065f46;margin:16px 0}
  .ft{background:#f1f5fb;border-top:1px solid #dde4ef;padding:20px 36px;text-align:center}
  .ft p{font-size:11px;color:#64748b;line-height:1.75}
  .ft-brand{font-size:14px;font-weight:700;color:${PURPLE};margin-bottom:8px}
</style></head><body>
<div class="wrap">
  <div class="hd"><h1>Payment Receipt</h1><p>Dada Finance &amp; Corporation</p></div>
  <div class="bd">
    <p>Dear <strong>${customerName}</strong>,</p>
    <p>Your EMI payment has been successfully recorded. Please find your receipt attached to this email.</p>
    <div class="box"><table>
      <tr><td>Receipt No.</td><td><strong>${receiptNo}</strong></td></tr>
      <tr><td>Loan Account</td><td>${loanNo}</td></tr>
      <tr><td>Payment Date</td><td>${fmt(paidAt)}</td></tr>
    </table></div>
    <div class="total">
      <span>Amount Paid</span>
      <span>Rs. ${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
    </div>
    <div class="attach">Your PDF receipt is attached to this email. Please save it for your records.</div>
    <p style="font-size:13px;color:#64748b">For any queries, please contact your nearest branch or reply to this email.</p>
  </div>
  <div class="ft">
    <p class="ft-brand">Dada Finance &amp; Corporation</p>
    <p>This is an automated message. © ${YEAR} Dada Finance &amp; Corporation. All rights reserved.</p>
  </div>
</div></body></html>`;

  try {
    await transporter.sendMail({
      from:        config.email.from,
      to:          email,
      subject:     `Payment Receipt ${receiptNo} — ${loanNo}`,
      html,
      attachments: [{ filename: `Receipt-${receiptNo}.pdf`, path: pdfPath, contentType: 'application/pdf' }],
    });

    await prisma.payment.update({
      where: { id: paymentId },
      data:  { receiptEmailStatus: 'SENT', receiptEmailSentAt: new Date(), receiptEmailError: null },
    });
    logger.info({ paymentId, receiptNo, email }, 'Receipt email sent');
    return true;
  } catch (err) {
    await prisma.payment.update({
      where: { id: paymentId },
      data:  { receiptEmailStatus: 'FAILED', receiptEmailError: err.message },
    });
    logger.error({ err, paymentId }, 'Receipt email failed');
    throw err;
  }
}

// ── Queue a receipt email job ─────────────────────────────────────────────────
export async function queueReceiptEmail(paymentId) {
  const queue = getReceiptQueue();
  if (queue) {
    try {
      await queue.add('send-receipt', { paymentId }, { jobId: `receipt-${paymentId}` });
      return;
    } catch (err) {
      logger.warn({ err: err.message, paymentId }, 'Receipt email could not be queued — sending inline');
    }
  }
  // No Redis or queueing failed: send now (non-blocking)
  sendReceiptEmail(paymentId).catch((err) =>
    logger.error({ err, paymentId }, 'Inline receipt email failed')
  );
}
