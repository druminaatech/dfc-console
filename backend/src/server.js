import config from './config/env.js';
import app from './app.js';
import prisma from './config/database.js';
import { logger } from './utils/logger.js';
import { startReminderScheduler, stopReminderScheduler } from './modules/reminders/reminder.scheduler.js';
import { verifyEmailConnection } from './services/email.service.js';
import { initKycProvider } from './modules/kyc/kyc-provider.factory.js';
import { startReceiptWorker, stopReceiptWorker } from './services/receipt.service.js';
import { startSmsWorker, stopSmsWorker } from './modules/sms/sms.queue.js';
import smsService from './modules/sms/sms.service.js';
import { startDraftCleanup, stopDraftCleanup } from './modules/customer-drafts/customer-draft.scheduler.js';
import { startOverdueSweep, stopOverdueSweep } from './modules/loans/overdue.scheduler.js';
import { startLoginEventsCleanup, stopLoginEventsCleanup } from './modules/auth/login-events.scheduler.js';
const startSms = async () => {
  await startSmsWorker((id, opts) => smsService.process(id, opts)); // null when Redis is down: SMS then sends inline
  await smsService.recoverStuck();
};
const startServer = async () => {
  try {
    await prisma.$connect();
    logger.info('Database connected');
    await verifyEmailConnection();
    // A broken KYC provider must not take down the rest of the API
    await initKycProvider().catch((err) => logger.error({ err }, 'KYC provider init failed — KYC routes will error'));

    const server = app.listen(config.port, () => {
      logger.info(`Server running on port ${config.port} [${config.nodeEnv}]`);
      if (!config.isProduction) {
        logger.info(`Swagger: http://localhost:${config.port}/api-docs | Health: /health/ready | API: /api/v1`);
      }
      for (const start of [startReminderScheduler, startReceiptWorker, startSms, startDraftCleanup, startOverdueSweep, startLoginEventsCleanup]) {
        Promise.resolve().then(start).catch((err) => logger.error({ err }, `${start.name} failed to start`));
      }
    });

    const shutdown = async (signal) => {
      logger.info(`${signal} received — shutting down`);
      stopReminderScheduler();
      stopDraftCleanup();
      stopOverdueSweep();
      stopLoginEventsCleanup();
      await stopSmsWorker().catch(() => {});
      await stopReceiptWorker().catch(() => {});
      server.close(async () => {
        await prisma.$disconnect();
        logger.info('Server closed');
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10000);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    logger.error({ err: error }, 'Failed to start server');
    process.exit(1);
  }
};

process.on('unhandledRejection', (reason) => {
  logger.error({ reason: String(reason) }, 'Unhandled Promise Rejection');
});

process.on('uncaughtException', (error) => {
  // State may be broken after this: exit and let Docker (restart: unless-stopped) start a clean process
  logger.fatal({ err: error }, 'Uncaught Exception — exiting');
  setTimeout(() => process.exit(1), 500); // let the log line flush
});

startServer();
