import nodemailer from 'nodemailer';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';

// ── Email transporter ─────────────────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host: config.email.host,
  port: config.email.port,
  secure: config.email.secure,
  auth: config.email.user ? { user: config.email.user, pass: config.email.pass } : undefined,
});

// ── Channel adapters ──────────────────────────────────────────────────────────

async function sendEmail(to, subject, html) {
  if (!config.email.user || !config.email.pass) throw new Error('Email is not set up on the server');
  await transporter.sendMail({ from: config.email.from, to, subject, html });
}

class NotificationService {
  /** List notifications (in-app) for a user */
  async listForUser(userId, query) {
    const { skip, take } = { skip: parseInt(query.page || 1, 10) * parseInt(query.limit || 20, 10) - parseInt(query.limit || 20, 10), take: parseInt(query.limit || 20, 10) };
    const where = { userId, channel: 'IN_APP' };
    if (query.unread === 'true') where.readAt = null;
    const [notifications, total] = await Promise.all([
      prisma.notification.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      prisma.notification.count({ where }),
    ]);
    return { notifications, total };
  }

  /** Mark notification as read */
  async markRead(notificationId, userId) {
    return prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { readAt: new Date() },
    });
  }

  /** Mark all in-app notifications as read */
  async markAllRead(userId) {
    return prisma.notification.updateMany({
      where: { userId, channel: 'IN_APP', readAt: null },
      data: { readAt: new Date() },
    });
  }

  /** Admin: list all notifications with filters */
  async listAll(query) {
    const where = {};
    if (query.channel) where.channel = query.channel;
    if (query.status) where.status = query.status;
    if (query.templateKey) where.templateKey = query.templateKey;
    const skip = (parseInt(query.page || 1, 10) - 1) * parseInt(query.limit || 20, 10);
    const take = parseInt(query.limit || 20, 10);
    const [notifications, total] = await Promise.all([
      prisma.notification.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      prisma.notification.count({ where }),
    ]);
    return { notifications, total };
  }

  /**
   * Admin: send a manual notification to one or more recipients.
   * @param {object} opts
   * @param {string[]} opts.emails - recipient email addresses
   * @param {string} opts.subject
   * @param {string} opts.message
   * @param {string} opts.senderName - name of the admin sending
   */
  async sendManual({ emails = [], subject, message, senderName }) {
    const results = [];
    for (const to of emails) {
      try {
        await sendEmail(to, subject,
          `<p>${message.replace(/\n/g, '<br/>')}</p>${senderName ? `<p style="margin-top:16px;font-size:13px;color:#6b7280;">Sent by: <strong>${senderName}</strong></p>` : ''}`
        );
        await prisma.notification.create({
          data: {
            channel: 'EMAIL',
            templateKey: 'MANUAL',
            recipient: to,
            subject,
            body: message,
            status: 'SENT',
            sentAt: new Date(),
            metadata: { senderName },
          },
        }).catch(() => {});
        results.push({ to, status: 'SENT' });
      } catch (err) {
        logger.error({ err, to }, 'Manual notification failed');
        results.push({ to, status: 'FAILED', error: err.message });
      }
    }
    return results;
  }
}

export default new NotificationService();
