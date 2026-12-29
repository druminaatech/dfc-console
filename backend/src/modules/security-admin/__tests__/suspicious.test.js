/**
 * Suspicious sign-ins: the newest events are read (so a busy week never hides today), and bursts are found oldest-first.
 */
import { describe, it, expect, jest } from '@jest/globals';

const prismaMock = { loginEvent: { findMany: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { findSuspicious } = await import('../security-admin.service.js');

describe('findSuspicious', () => {
  it('reads the newest events and still flags a failure burst returned newest-first', async () => {
    const now = new Date('2026-12-03T06:30:00Z'); // noon IST, so no night flag
    // 6 failures from one IP, one minute apart, as the DB returns them (desc)
    const rows = Array.from({ length: 6 }, (_, i) => ({
      id: BigInt(6 - i), ip: '1.2.3.4', userAgent: '', success: false, createdAt: new Date(now - i * 60_000), user: null,
    }));
    prismaMock.loginEvent.findMany.mockResolvedValue(rows);

    const flagged = await findSuspicious('SUPER_ADMIN', { now });

    expect(prismaMock.loginEvent.findMany.mock.calls[0][0]).toMatchObject({ orderBy: { createdAt: 'desc' }, take: 5000 });
    expect(flagged).toHaveLength(6);
    expect(flagged.every((f) => f.reasons.includes('FAILURE_BURST'))).toBe(true);
    expect(flagged[0].id).toBe('6'); // newest first in the result
  });
});
