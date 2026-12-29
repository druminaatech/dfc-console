import { logger } from '../../utils/logger.js';
import draftService from './customer-draft.service.js';

let intervalId = null;

const purge = async () => {
  try {
    const count = await draftService.purgeExpired();
    if (count) logger.info({ count }, 'Expired customer drafts deleted');
  } catch (err) {
    logger.error({ err }, 'Customer draft cleanup failed');
  }
  // Permanent deletion: off unless switched on explicitly
  if (process.env.AADHAAR_CLEANUP_ENABLED === 'true') {
    await draftService.clearClosedAadhaar().catch((err) => logger.error({ code: err.code }, 'Aadhaar cleanup failed'));
  }
};

export const startDraftCleanup = () => {
  if (intervalId) return;
  purge();
  intervalId = setInterval(purge, 60 * 1000);
};

export const stopDraftCleanup = () => {
  if (intervalId) { clearInterval(intervalId); intervalId = null; }
};
