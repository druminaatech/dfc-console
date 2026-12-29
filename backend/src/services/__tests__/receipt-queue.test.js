/**
 * Without Redis a receipt email must be sent inline at once, never wait on a queue that cannot connect
 * (that left receipts PENDING for good).
 * Run: npm test -- --testPathPattern="receipt-queue"
 */
import { describe, it, expect, jest } from '@jest/globals';

const findUnique = jest.fn().mockResolvedValue(null);
jest.unstable_mockModule('../../config/database.js', () => ({ default: { payment: { findUnique } } }));
jest.unstable_mockModule('../../config/queueRedis.js', () => ({ connectQueueRedis: jest.fn().mockResolvedValue(null) }));
jest.unstable_mockModule('../../config/env.js', () => ({ default: { email: { host: 'localhost', port: 25, secure: false } } }));
jest.unstable_mockModule('../../utils/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
const { startReceiptWorker, getReceiptQueue, queueReceiptEmail } = await import('../receipt.service.js');

describe('receipt email queue without Redis', () => {
  it('starts no worker and offers no queue', async () => {
    await expect(startReceiptWorker()).resolves.toBeNull();
    expect(getReceiptQueue()).toBeNull();
  });

  it('sends the email inline straight away', async () => {
    await queueReceiptEmail('pay-1');
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'pay-1' } }));
  });
});
