import nodemailer from 'nodemailer';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import config from '../config/env.js';
import { logger } from '../utils/logger.js';
import AppError from '../utils/appError.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOGO_B64 = (() => {
  try { return readFileSync(join(__dirname, '../../logo_b64.txt'), 'utf8').trim(); } catch { return null; }
})();

// ── Transporter ───────────────────────────────────────────────────────────────

const transporter = nodemailer.createTransport({
  host: config.email.host,
  port: config.email.port,
  secure: config.email.secure,
  auth: { user: config.email.user, pass: config.email.pass },
});

export const verifyEmailConnection = async () => {
  if (!config.email.user || !config.email.pass) {
    logger.warn('Email not configured — SMTP_USER or SMTP_PASS missing. Emails will be skipped.');
    return false;
  }
  try {
    await transporter.verify();
    logger.info('Email service connected ✓');
    return true;
  } catch (err) {
    logger.error({ err }, 'Email service connection failed');
    return false;
  }
};

const sendMail = async ({ to, subject, html, text }) => {
  if (!config.email.user || !config.email.pass) {
    logger.warn({ to, subject }, 'Email skipped — SMTP not configured');
    // Throw so callers record "not sent" instead of "sent"; fire-and-forget callers already catch
    throw new AppError('Email is not set up on the server', 503);
  }
  try {
    const info = await transporter.sendMail({ from: config.email.from, to, subject, html, text });
    logger.info({ to, subject, messageId: info.messageId }, 'Email sent');
    return info;
  } catch (err) {
    logger.error({ err, to, subject }, 'Email send failed');
    throw err;
  }
};

// ── Design tokens ─────────────────────────────────────────────────────────────

const APP_URL  = process.env.APP_URL || 'http://localhost:3000';
const BRAND    = '#462C7D';
const BRAND2   = '#831C91';
const YEAR     = new Date().getFullYear();

// ── Base template ─────────────────────────────────────────────────────────────

const base = (content, accentColor = BRAND) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Dada Finance &amp; Corporation</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#eef2f9;font-family:'Segoe UI',Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
    a{color:${accentColor};text-decoration:none}
    .wrap{max-width:620px;margin:32px auto 48px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(70,44,125,.14)}
    .hd-banner{background:linear-gradient(135deg,${BRAND} 0%,${BRAND2} 100%);padding:28px 36px 24px;text-align:center}
    .hd-banner h1{color:#fff;font-size:22px;font-weight:700;letter-spacing:.3px;line-height:1.3}
    .hd-banner p{color:rgba(255,255,255,.75);font-size:11px;text-transform:uppercase;letter-spacing:1.4px;margin-top:6px}
    .bd{padding:32px 36px}
    .bd h2{font-size:17px;font-weight:700;color:#0a1628;margin-bottom:14px}
    .bd p{font-size:14px;line-height:1.8;color:#2d3a4e;margin-bottom:14px}
    .bd strong{color:#0a1628}
    .box{background:#f7f9fc;border:1px solid #dde4ef;border-left:4px solid ${accentColor};border-radius:10px;padding:18px 22px;margin:22px 0}
    .box table{width:100%;border-collapse:collapse}
    .box td{padding:9px 0;font-size:13px;color:#2d3a4e;border-bottom:1px solid #e8edf5;vertical-align:top}
    .box tr:last-child td{border-bottom:none}
    .box td:first-child{font-weight:700;color:#0a1628;width:44%;padding-right:12px}
    .divider{height:1px;background:linear-gradient(90deg,transparent,#dde4ef 20%,#dde4ef 80%,transparent);margin:24px 0}
    .otp-wrap{text-align:center;margin:28px 0}
    .otp{display:inline-block;font-size:40px;font-weight:800;letter-spacing:14px;color:${accentColor};background:#eef2ff;border:2px dashed ${accentColor}44;border-radius:12px;padding:14px 32px}
    .btn-wrap{text-align:center;margin:28px 0}
    .btn{display:inline-block;background:linear-gradient(135deg,${BRAND},${BRAND2});color:#fff!important;text-decoration:none;padding:14px 36px;border-radius:10px;font-size:14px;font-weight:700;letter-spacing:.4px}
    .badge{display:inline-block;padding:3px 11px;border-radius:20px;font-size:12px;font-weight:700;vertical-align:middle}
    .b-green{background:#d1fae5;color:#065f46}
    .b-red{background:#fee2e2;color:#7f1d1d}
    .b-blue{background:#dbeafe;color:#1e3a8a}
    .b-yellow{background:#fef3c7;color:#78350f}
    .b-purple{background:#ede9fe;color:#4c1d95}
    .alert{background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:12px 16px;font-size:13px;color:#92400e;margin:16px 0}
    .alert-red{background:#fef2f2;border-color:#fecaca;color:#7f1d1d}
    .ft{background:#f1f5fb;border-top:1px solid #dde4ef;padding:22px 36px;text-align:center}
    .ft p{font-size:11.5px;color:#64748b;line-height:1.75}
    .ft-brand{font-size:15px;font-weight:700;color:#462C7D;letter-spacing:.5px;margin-bottom:10px}
  </style>
</head>
<body>
<div class="wrap">
  <div class="hd-banner">
    ${LOGO_B64
      ? `<img src="data:image/png;base64,${LOGO_B64}" alt="Dada Finance" style="max-height:56px;max-width:220px;margin-bottom:10px;display:block;margin-left:auto;margin-right:auto"/>`
      : '<h1>Dada Finance &amp; Corporation</h1>'}
    <p>Loan Management System</p>
  </div>
  <div class="bd">${content}</div>
  <div class="ft">
    <p class="ft-brand">Dada Finance &amp; Corporation</p>
    <p>This is an automated message. Please do not reply.<br/>For support, contact your nearest branch.</p>
    <p style="margin-top:10px;color:#94a3b8">© ${YEAR} Dada Finance &amp; Corporation. All rights reserved.</p>
  </div>
</div>
</body>
</html>`;

// ── Helpers ───────────────────────────────────────────────────────────────────

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

// ── Email senders ─────────────────────────────────────────────────────────────

export const sendWelcomeEmail = ({ to, name }) =>
  sendMail({
    to, subject: 'Welcome to Dada Finance & Corporation',
    html: base(`
      <h2>Welcome aboard, ${name}! </h2>
      <p>Your account has been successfully created at <strong>Dada Finance &amp; Corporation</strong>. We're glad to have you with us.</p>
      <p>You can now log in to access your loan details, EMI schedule, documents, and more.</p>
      <div class="divider"></div>
      <p style="font-size:13px;color:#64748b">If you have any questions, please contact your nearest branch.</p>
    `),
  });

export const sendPasswordResetEmail = ({ to, name, resetLink }) =>
  sendMail({
    to, subject: 'Password Reset Request — Dada Finance',
    html: base(`
      <h2>Reset Your Password </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>We received a request to reset your password. Click the button below — this link expires in <strong>15 minutes</strong>.</p>
      <div class="btn-wrap"><a href="${resetLink}" class="btn">Reset My Password</a></div>
      <div class="alert alert-red">If you did not request this, please ignore this email. Your password remains unchanged.</div>
    `),
  });

export const sendOtpEmail = ({ to, name, otp }) =>
  sendMail({
    to, subject: 'Your OTP — Dada Finance',
    html: base(`
      <h2>One-Time Password</h2>
      <p>Hi <strong>${name}</strong>, use the OTP below to complete your login:</p>
      <div class="otp-wrap"><span class="otp">${otp}</span></div>
      <p style="text-align:center;font-size:13px;color:#64748b">Valid for <strong>10 minutes</strong>. Do not share this with anyone.</p>
    `),
  });

export const sendLoanSubmittedEmail = ({ to, name, loanNumber, amount }) =>
  sendMail({
    to, subject: `Loan Application Submitted — ${loanNumber}`,
    html: base(`
      <h2>Application Received </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your loan application has been <span class="badge b-blue">Submitted</span> and is currently under review by our team.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td><strong>${loanNumber}</strong></td></tr>
        <tr><td>Requested Amount</td><td>${inr(amount)}</td></tr>
        <tr><td>Status</td><td><span class="badge b-blue">Under Review</span></td></tr>
      </table></div>
      <p>We will notify you once a decision has been made.</p>
    `),
  });

export const sendLoanApprovedEmail = ({ to, name, loanNumber, amount, tenure, interestRate }) =>
  sendMail({
    to, subject: `Loan Approved — ${loanNumber}`,
    html: base(`
      <h2>Your Loan is Approved! </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Congratulations! Your loan application has been <span class="badge b-green">Approved</span>.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td><strong>${loanNumber}</strong></td></tr>
        <tr><td>Approved Amount</td><td><strong>${inr(amount)}</strong></td></tr>
        <tr><td>Tenure</td><td>${tenure} months</td></tr>
        <tr><td>Interest Rate</td><td>${interestRate}% per annum</td></tr>
      </table></div>
      <p>Our team will contact you shortly to complete the disbursement process.</p>
    `, '#0d9488'),
  });

export const sendLoanRejectedEmail = ({ to, name, loanNumber, reason }) =>
  sendMail({
    to, subject: `Loan Application Update — ${loanNumber}`,
    html: base(`
      <h2>Application Status Update</h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>We regret to inform you that your loan application <strong>${loanNumber}</strong> has been <span class="badge b-red">Rejected</span>.</p>
      ${reason ? `<div class="box"><table><tr><td>Reason</td><td>${reason}</td></tr></table></div>` : ''}
      <div class="divider"></div>
      <p style="font-size:13px;color:#64748b">You may re-apply after 30 days or visit your nearest branch for assistance.</p>
    `, '#dc2626'),
  });

export const sendLoanDisbursedEmail = ({ to, name, loanNumber, amount, disbursedDate }) =>
  sendMail({
    to, subject: `Loan Disbursed — ${loanNumber}`,
    html: base(`
      <h2>Funds Disbursed Successfully </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your loan amount has been <span class="badge b-green">Disbursed</span> to your account.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td><strong>${loanNumber}</strong></td></tr>
        <tr><td>Disbursed Amount</td><td><strong>${inr(amount)}</strong></td></tr>
        <tr><td>Disbursement Date</td><td>${disbursedDate}</td></tr>
      </table></div>
      <p>Please ensure timely EMI payments to maintain a healthy credit score.</p>
    `, '#0d9488'),
  });

export const sendEmiReminderEmail = ({ to, name, loanNumber, emiAmount, dueDate, daysLeft }) =>
  sendMail({
    to, subject: `EMI Reminder — ${loanNumber} due in ${daysLeft} day(s)`,
    html: base(`
      <h2>Upcoming EMI Reminder </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>This is a friendly reminder that your EMI payment is due soon.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td>${loanNumber}</td></tr>
        <tr><td>EMI Amount</td><td><strong>${inr(emiAmount)}</strong></td></tr>
        <tr><td>Due Date</td><td><strong>${dueDate}</strong></td></tr>
        <tr><td>Days Remaining</td><td><span class="badge b-yellow">${daysLeft} day(s)</span></td></tr>
      </table></div>
      <p>Please ensure sufficient balance in your account to avoid late payment charges.</p>
    `, '#d97706'),
  });

export const sendEmiOverdueEmail = ({ to, name, loanNumber, emiAmount, dueDate, penaltyAmount }) =>
  sendMail({
    to, subject: `Overdue EMI Alert — ${loanNumber}`,
    html: base(`
      <h2>EMI Payment Overdue </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your EMI for loan <strong>${loanNumber}</strong> is <span class="badge b-red">Overdue</span>. Please make the payment immediately.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td>${loanNumber}</td></tr>
        <tr><td>EMI Amount</td><td>${inr(emiAmount)}</td></tr>
        <tr><td>Due Date</td><td>${dueDate}</td></tr>
        ${penaltyAmount ? `<tr><td>Penalty Charges</td><td><strong style="color:#dc2626">${inr(penaltyAmount)}</strong></td></tr>` : ''}
      </table></div>
      <div class="alert alert-red">Continued non-payment may affect your credit score and result in legal action.</div>
    `, '#dc2626'),
  });

export const sendEmiPaidEmail = ({ to, name, loanNumber, emiAmount, paidDate, receiptNumber, emiNumber, paymentMode }) =>
  sendMail({
    to, subject: `Payment Receipt — ${loanNumber}`,
    html: base(`
      <h2>Payment Received </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>We have successfully received your EMI payment. Thank you for paying on time!</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td><strong>${loanNumber}</strong></td></tr>
        ${emiNumber ? `<tr><td>EMI Number</td><td>#${emiNumber}</td></tr>` : ''}
        <tr><td>Amount Paid</td><td><strong>${inr(emiAmount)}</strong></td></tr>
        <tr><td>Payment Date</td><td>${paidDate}</td></tr>
        ${paymentMode ? `<tr><td>Payment Mode</td><td>${paymentMode}</td></tr>` : ''}
        <tr><td>Receipt No.</td><td><strong>${receiptNumber}</strong></td></tr>
        <tr><td>Status</td><td><span class="badge b-green">Paid</span></td></tr>
      </table></div>
      <p>Keep up the excellent payment record! </p>
    `, '#0d9488'),
  });

export const sendLoanClosureEmail = ({ to, name, loanNumber, totalPaid, closedDate }) =>
  sendMail({
    to, subject: `Loan Fully Repaid — ${loanNumber}`,
    html: base(`
      <h2>Congratulations — Loan Closed! </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your loan <strong>${loanNumber}</strong> has been <span class="badge b-green">Closed</span> successfully. All dues have been cleared.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td>${loanNumber}</td></tr>
        <tr><td>Total Amount Paid</td><td><strong>${inr(totalPaid)}</strong></td></tr>
        <tr><td>Closure Date</td><td>${closedDate}</td></tr>
      </table></div>
      <p>Thank you for your timely payments. We look forward to serving you again!</p>
    `, '#0d9488'),
  });

export const sendEmployeeWelcomeEmail = ({ to, name, email, password, designation, employeeCode, branchName }) =>
  sendMail({
    to, subject: 'Welcome to Dada Finance & Corporation — Your Account is Ready',
    html: base(`
      <h2>Welcome to the Team, ${name}! </h2>
      <p>Your employee account at <strong>Dada Finance &amp; Corporation</strong> is ready. Here are your login credentials:</p>
      <div class="box"><table>
        ${employeeCode ? `<tr><td>Employee Code</td><td><strong>${employeeCode}</strong></td></tr>` : ''}
        <tr><td>Full Name</td><td>${name}</td></tr>
        <tr><td>Login Email</td><td>${email}</td></tr>
        <tr><td>Temporary Password</td><td><strong>${password}</strong></td></tr>
        ${designation ? `<tr><td>Designation</td><td>${designation}</td></tr>` : ''}
        ${branchName ? `<tr><td>Branch</td><td>${branchName}</td></tr>` : ''}
      </table></div>
      <div class="alert">Please change your password immediately after your first login for security.</div>
      <div class="btn-wrap">
        <a href="${APP_URL}/login" class="btn">Login to Portal</a>
      </div>
    `),
  });

export const sendKycVerifiedEmail = ({ to, name, appNo }) =>
  sendMail({
    to, subject: 'KYC Verification Successful — Dada Finance',
    html: base(`
      <h2>KYC Verified </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your KYC verification has been <span class="badge b-green">Approved</span>. You are now eligible to apply for loans.</p>
      <div class="box"><table>
        <tr><td>Application No.</td><td><strong>${appNo}</strong></td></tr>
        <tr><td>Status</td><td><span class="badge b-green">KYC Verified</span></td></tr>
      </table></div>
      <p>You can now proceed with your loan application at your nearest branch.</p>
    `, '#0d9488'),
  });

export const sendKycRejectedEmail = ({ to, name, appNo, reason }) =>
  sendMail({
    to, subject: 'KYC Verification Update — Dada Finance',
    html: base(`
      <h2>KYC Verification Status</h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your KYC verification has been <span class="badge b-red">Rejected</span>.</p>
      <div class="box"><table>
        <tr><td>Application No.</td><td>${appNo}</td></tr>
        ${reason ? `<tr><td>Reason</td><td>${reason}</td></tr>` : ''}
      </table></div>
      <p>Please visit your nearest branch with valid documents to re-submit your KYC.</p>
    `, '#dc2626'),
  });

export const sendPasswordChangedEmail = ({ to, name, resetLink }) =>
  sendMail({
    to, subject: 'Password Changed — Dada Finance',
    html: base(`
      <h2>Password Changed </h2>
      <p>Hi <strong>${esc(name)}</strong>,</p>
      <p>Your account password has been changed successfully. Other devices were signed out.</p>
      <div class="alert alert-red">If you did not make this change, please contact your branch immediately or reset your password.</div>
      ${resetLink ? `<div class="btn-wrap"><a href="${esc(resetLink)}" class="btn">Wasn't you? Reset password</a></div>` : ''}
    `),
  });

// Values below can come from user input (names, browser strings), so they are escaped.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const sendNewDeviceEmail = ({ to, name, device, ip, when, resetLink }) =>
  sendMail({
    to, subject: 'New sign-in to your account — Dada Finance',
    html: base(`
      <h2>New sign-in</h2>
      <p>Hi <strong>${esc(name)}</strong>, your account was just used to sign in from a device we haven't seen before.</p>
      <div class="box"><table>
        <tr><td>Device</td><td>${esc(device)}</td></tr>
        <tr><td>Network</td><td>${esc(ip)}</td></tr>
        <tr><td>Time</td><td>${esc(when)}</td></tr>
      </table></div>
      <p>If this was you, you don't need to do anything.</p>
      <div class="btn-wrap"><a href="${esc(resetLink)}" class="btn">Not you? Reset password</a></div>
    `, '#d97706'),
  });

export const sendForcedLogoutEmail = ({ to, name, resetLink }) =>
  sendMail({
    to, subject: 'You were signed out — Dada Finance',
    html: base(`
      <h2>You were signed out</h2>
      <p>Hi <strong>${esc(name)}</strong>, an administrator signed your account out of all devices.</p>
      <p>You can sign in again with your password. If you think someone else used your account, reset your password now.</p>
      <div class="btn-wrap"><a href="${esc(resetLink)}" class="btn">Reset password</a></div>
    `, '#dc2626'),
  });

export const sendProfileChangeApprovedEmail = ({ to, name, fields }) =>
  sendMail({
    to, subject: 'Your profile was updated — Dada Finance',
    html: base(`
      <h2>Profile updated</h2>
      <p>Hi <strong>${esc(name)}</strong>, an administrator approved changes to your profile${fields?.length ? `: <strong>${fields.map(esc).join(', ')}</strong>` : ''}.</p>
      <div class="alert alert-red">If you did not ask for this change, contact your administrator immediately.</div>
    `),
  });

export const sendTwoFactorChangedEmail =({ to, name, enabled }) =>
  sendMail({
    to, subject: `Two-factor authentication ${enabled ? 'turned on' : 'turned off'} — Dada Finance`,
    html: base(`
      <h2>Two-factor authentication ${enabled ? 'turned on' : 'turned off'}</h2>
      <p>Hi <strong>${esc(name)}</strong>, two-factor authentication was ${enabled ? 'turned on' : 'turned off'} for your account.</p>
      <div class="alert alert-red">If you did not do this, contact your administrator immediately.</div>
    `),
  });

export const sendAccountDeactivatedEmail = ({ to, name }) =>
  sendMail({
    to, subject: 'Account Deactivated — Dada Finance',
    html: base(`
      <h2>Account Deactivated</h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your account at <strong>Dada Finance &amp; Corporation</strong> has been <span class="badge b-red">Deactivated</span>.</p>
      <p>If you believe this is a mistake, please contact your nearest branch for assistance.</p>
    `, '#dc2626'),
  });

export const sendDocumentUploadedEmail = ({ to, name, documentType, loanNumber }) =>
  sendMail({
    to, subject: 'Document Uploaded Successfully — Dada Finance',
    html: base(`
      <h2>Document Received </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your document has been uploaded and received successfully.</p>
      <div class="box"><table>
        <tr><td>Document Type</td><td>${documentType}</td></tr>
        ${loanNumber ? `<tr><td>Loan Number</td><td>${loanNumber}</td></tr>` : ''}
      </table></div>
      <p>Our team will review the document and update you if any further action is required.</p>
    `),
  });

export const sendSupportTicketCreatedEmail = ({ to, name, ticketId, subject: ticketSubject, message }) =>
  sendMail({
    to, subject: `Support Ticket Raised — #${ticketId}`,
    html: base(`
      <h2>Support Ticket Created </h2>
      <p>Hi <strong>${esc(name)}</strong>,</p>
      <p>Your support request has been received. Our team will get back to you shortly.</p>
      <div class="box"><table>
        <tr><td>Ticket ID</td><td><strong>#${ticketId}</strong></td></tr>
        <tr><td>Subject</td><td>${esc(ticketSubject)}</td></tr>
        ${message ? `<tr><td>Message</td><td style="white-space:pre-wrap">${esc(message)}</td></tr>` : ''}
      </table></div>
      <p>You will be notified once your ticket is resolved.</p>
    `),
  });

export const sendSupportTicketResolvedEmail = ({ to, name, ticketId, resolution }) =>
  sendMail({
    to, subject: `Support Ticket Resolved — #${ticketId}`,
    html: base(`
      <h2>Ticket Resolved </h2>
      <p>Hi <strong>${esc(name)}</strong>,</p>
      <p>Your support ticket <strong>#${ticketId}</strong> has been <span class="badge b-green">Resolved</span>.</p>
      ${resolution ? `<div class="box"><table><tr><td>Resolution</td><td style="white-space:pre-wrap">${esc(resolution)}</td></tr></table></div>` : ''}
      <p>If you have further questions, please contact your nearest branch.</p>
    `, '#0d9488'),
  });

export const sendLoanRenewalEmail = ({ to, name, loanNumber, newAmount, newTenure, renewalDate }) =>
  sendMail({
    to, subject: `Loan Renewal Processed — ${loanNumber}`,
    html: base(`
      <h2>Loan Renewed </h2>
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your loan has been <span class="badge b-purple">Renewed</span> successfully.</p>
      <div class="box"><table>
        <tr><td>Loan Number</td><td>${loanNumber}</td></tr>
        <tr><td>New Amount</td><td><strong>${inr(newAmount)}</strong></td></tr>
        <tr><td>New Tenure</td><td>${newTenure} months</td></tr>
        <tr><td>Renewal Date</td><td>${renewalDate}</td></tr>
      </table></div>
      <p>Your new EMI schedule will be updated shortly. Please ensure timely payments.</p>
    `),
  });

export const sendTechTeamChatEmail = ({ name, email, issue, screenshot, messages }) =>
  sendMail({
    to: 'druminaaa@gmail.com',
    subject: `Tech Team Chat — ${name} (${email})`,
    html: base(`
      <h2>New Tech Team Chat Inquiry </h2>
      <p>A user has reached out via the <strong>Tech Team Chatbot</strong> on the Help &amp; Support page.</p>
      <div class="box"><table>
        <tr><td>Name</td><td><strong>${esc(name)}</strong></td></tr>
        <tr><td>Email</td><td>${esc(email)}</td></tr>
        <tr><td>Issue</td><td>${esc(issue)}</td></tr>
      </table></div>
      ${screenshot ? `<h2 style="margin-top:20px">Screenshot</h2><div style="margin:12px 0"><img src="${esc(screenshot)}" alt="screenshot" style="max-width:100%;border-radius:8px;border:1px solid #dde4ef"/></div>` : ''}
      <h2 style="margin-top:20px">Full Conversation</h2>
      <div class="box" style="padding:14px 18px">
        ${messages.map(m => `
          <div style="margin-bottom:10px">
            <span style="font-weight:700;color:${m.from === 'user' ? '#462C7D' : '#0d9488'}">${m.from === 'user' ? esc(name) : 'Bot'}:</span>
            <span style="font-size:13px;color:#2d3a4e;margin-left:6px">${esc(m.text)}</span>
          </div>`).join('')}
      </div>
      <p style="font-size:12px;color:#64748b">Please follow up with the user at <a href="mailto:${esc(email)}">${esc(email)}</a>.</p>
    `),
  });

export const sendAdminTicketNotificationEmail = ({ ticketNo, name, email, subject, priority, category, message }) =>
  sendMail({
    to: 'druminaaa@gmail.com',
    subject: `[New Ticket] ${ticketNo} — ${subject}`,
    html: base(`
      <h2>New Support Ticket Received </h2>
      <p>A new support ticket has been submitted via the Help &amp; Support page.</p>
      <div class="box"><table>
        <tr><td>Ticket No.</td><td><strong>${ticketNo}</strong></td></tr>
        <tr><td>From</td><td>${esc(name)} &lt;${esc(email)}&gt;</td></tr>
        <tr><td>Subject</td><td>${esc(subject)}</td></tr>
        <tr><td>Category</td><td>${esc(category)}</td></tr>
        <tr><td>Priority</td><td><span class="badge ${priority === 'URGENT' ? 'b-red' : priority === 'HIGH' ? 'b-yellow' : 'b-blue'}">${priority}</span></td></tr>
      </table></div>
      <h2 style="margin-top:20px">Message</h2>
      <div class="box"><p style="font-size:13px;color:#2d3a4e;white-space:pre-wrap">${esc(message)}</p></div>
      <p style="font-size:12px;color:#64748b">Reply directly to the user at <a href="mailto:${esc(email)}">${esc(email)}</a>.</p>
    `, priority === 'URGENT' ? '#dc2626' : priority === 'HIGH' ? '#d97706' : BRAND),
  });

export const sendManualNotificationEmail = ({ to, subject, message, senderName }) =>
  sendMail({
    to, subject,
    html: base(`
      <h2>${subject}</h2>
      <p>${message.replace(/\n/g, '<br/>')}</p>
      ${senderName ? `<div class="divider"></div><p style="font-size:13px;color:#64748b">Sent by: <strong>${senderName}</strong></p>` : ''}
    `),
  });

export default {
  verifyEmailConnection,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendOtpEmail,
  sendLoanSubmittedEmail,
  sendLoanApprovedEmail,
  sendLoanRejectedEmail,
  sendLoanDisbursedEmail,
  sendEmiReminderEmail,
  sendEmiOverdueEmail,
  sendEmiPaidEmail,
  sendLoanClosureEmail,
  sendTechTeamChatEmail,
  sendManualNotificationEmail,
  sendEmployeeWelcomeEmail,
  sendKycVerifiedEmail,
  sendKycRejectedEmail,
  sendPasswordChangedEmail,
  sendAccountDeactivatedEmail,
  sendDocumentUploadedEmail,
  sendSupportTicketCreatedEmail,
  sendSupportTicketResolvedEmail,
  sendAdminTicketNotificationEmail,
  sendLoanRenewalEmail,
};
