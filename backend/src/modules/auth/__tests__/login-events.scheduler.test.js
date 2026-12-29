/**
 * Login events are kept 90 days, then deleted. Database is mocked.
 */
import { describe, it, expect, jest } from '@jest/globals';

const prismaMock = { loginEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 3 }) } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { purgeOldLoginEvents } = await import('../login-events.scheduler.js');

describe('purgeOldLoginEvents', () => {
  it('deletes only rows older than 90 days', async () => {
    const count = await purgeOldLoginEvents(new Date('2026-12-03T00:00:00Z'));
    expect(count).toBe(3);
    expect(prismaMock.loginEvent.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date('2026-09-04T00:00:00Z') } },
    });
  });
});
