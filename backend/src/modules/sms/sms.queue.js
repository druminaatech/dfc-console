import { Queue, Worker, UnrecoverableError } from 'bullmq';
import config from '../../config/env.js';
import { connectQueueRedis } from '../../config/queueRedis.js';
import { logger } from '../../utils/logger.js';

const QUEUE_NAME = 'sms';
let connection = null; // BullMQ's own Redis client; the shared config/redis proxy can be an in-memory stub
let queue = null;
let worker = null;

/** The queue only when its worker is running and Redis is up; otherwise null so messages are sent inline. */
export function getSmsQueue() {
  if (!worker || connection?.status !== 'ready') return null;
  queue ??= new Queue(QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: config.fast2sms.maxAttempts,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  });
  return queue;
}

/** processor(messageId, { isLastAttempt }) must throw only for retryable failures. Resolves to null when Redis is down. */
export async function startSmsWorker(processor) {
  if (worker) return worker;
  connection = await connectQueueRedis('SMS');
  if (!connection) return null;
  worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts || 1);
      try {
        await processor(job.data.messageId, { isLastAttempt });
      } catch (err) {
        if (!err.retryable) throw new UnrecoverableError(err.message);
        throw err;
      }
    },
    // Throttle outbound calls to the provider: 10/sec across the worker
    { connection, concurrency: 5, limiter: { max: 10, duration: 1000 } },
  );
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'SMS job failed'));
  worker.on('error', (err) => logger.warn({ err: err.message }, 'SMS worker error'));
  logger.info('SMS queue worker started');
  return worker;
}

export async function stopSmsWorker() {
  await worker?.close();
  await queue?.close();
  connection?.disconnect();
  worker = queue = connection = null;
}
