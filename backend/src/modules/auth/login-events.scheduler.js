import prisma from '../../config/database.js';
import { logger } from '../../utils/logger.js';

const DAY = 24 * 60 * 60 * 1000;
export const LOGIN_EVENT_RETENTION_DAYS = 90;
let intervalId = null;

/** The only delete path for login_events: rows past the retention window. */
export const purgeOldLoginEvents = async (now = new Date()) => {
  const cutoff = new Date(now.getTime() - LOGIN_EVENT_RETENTION_DAYS * DAY);
  const { count } = await prisma.loginEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
};

const run = async () => {
  try {
    logger.info({ deleted: await purgeOldLoginEvents() }, 'Login events cleanup completed');
  } catch (err) {
    logger.error({ err }, 'Login events cleanup failed');
  }
};

export const startLoginEventsCleanup = () => {
  if (intervalId) return;
  run();
  intervalId = setInterval(run, DAY);
};

export const stopLoginEventsCleanup = () => {
  if (intervalId) { clearInterval(intervalId); intervalId = null; }
};
