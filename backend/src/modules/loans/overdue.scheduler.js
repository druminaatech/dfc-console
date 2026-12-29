import { logger } from '../../utils/logger.js';
import { runOverdueSweep } from './overdue.service.js';

const HOUR = 60 * 60 * 1000;
let intervalId = null;

const sweep = async () => {
  try {
    logger.info(await runOverdueSweep(), 'Overdue sweep completed');
  } catch (err) {
    logger.error({ err }, 'Overdue sweep failed');
  }
};

export const startOverdueSweep = () => {
  if (intervalId) return;
  sweep();
  intervalId = setInterval(sweep, HOUR);
};

export const stopOverdueSweep = () => {
  if (intervalId) { clearInterval(intervalId); intervalId = null; }
};
