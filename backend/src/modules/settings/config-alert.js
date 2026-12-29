import prisma from '../../config/database.js';
import { logger } from '../../utils/logger.js';
import { sendManualNotificationEmail } from '../../services/email.service.js';

const DAY = 86_400_000;

/**
 * Tells Super Admins that a money rule is broken instead of silently skipping it.
 * Writes an audit entry and emails them, at most once a day per `code` (the sweep runs hourly).
 * Never throws: an alert must not stop the job that raised it.
 */
export const raiseConfigAlert = async (code, message) => {
  try {
    logger.error({ code }, message);
    const recent = await prisma.auditLog.findFirst({
      where: { action: 'CONFIG_ALERT', entityId: code, createdAt: { gte: new Date(Date.now() - DAY) } },
      select: { id: true },
    });
    if (recent) return false;
    await prisma.auditLog.create({ data: { action: 'CONFIG_ALERT', entity: 'SystemSetting', entityId: code, newValues: { message } } });
    const admins = await prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', isActive: true, deletedAt: null }, select: { email: true },
    });
    await Promise.all(admins.map((a) => sendManualNotificationEmail({
      to: a.email, subject: 'Action needed: Loan Rules setting is invalid', message, senderName: 'Loan CRM (automatic check)',
    }).catch(() => {})));
    return true;
  } catch (err) {
    logger.error({ err: err.message, code }, 'Config alert could not be recorded');
    return false;
  }
};
