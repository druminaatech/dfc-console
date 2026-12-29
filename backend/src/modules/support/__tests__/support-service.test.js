/**
 * Ticket numbers survive two people submitting at once; bad list queries no longer reach Prisma.
 * Run: npm test -- --testPathPatterns="support-service"
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prisma = { supportTicket: { count: jest.fn(), create: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prisma }));
jest.unstable_mockModule('../../../services/email.service.js', () => ({
  sendSupportTicketCreatedEmail: jest.fn().mockResolvedValue(),
  sendSupportTicketResolvedEmail: jest.fn().mockResolvedValue(),
  sendAdminTicketNotificationEmail: jest.fn().mockResolvedValue(),
}));

const { default: svc, listQuery } = await import('../support.service.js');
const input = { userId: 'u1', name: 'Asha', email: 'asha@example.com', subject: 'Help', message: 'Broken' };
const clash = () => Object.assign(new Error('unique'), { code: 'P2002' });

beforeEach(() => jest.clearAllMocks());

describe('createTicket', () => {
  it('takes the next number when another ticket got the same one', async () => {
    prisma.supportTicket.count.mockResolvedValueOnce(4).mockResolvedValueOnce(5);
    prisma.supportTicket.create.mockRejectedValueOnce(clash()).mockImplementation(async ({ data }) => data);
    const t = await svc.createTicket(input);
    expect(t.ticketNo).toBe('TKT-000006');
    expect(prisma.supportTicket.create).toHaveBeenCalledTimes(2);
  });

  it('gives up after five clashes and rethrows other errors at once', async () => {
    prisma.supportTicket.count.mockResolvedValue(1);
    prisma.supportTicket.create.mockRejectedValue(clash());
    await expect(svc.createTicket(input)).rejects.toMatchObject({ code: 'P2002' });
    expect(prisma.supportTicket.create).toHaveBeenCalledTimes(5);

    prisma.supportTicket.create.mockReset().mockRejectedValue(new Error('db down'));
    await expect(svc.createTicket(input)).rejects.toThrow('db down');
    expect(prisma.supportTicket.create).toHaveBeenCalledTimes(1);
  });
});

describe('listQuery', () => {
  it('falls back to safe paging and drops unknown or repeated filters', () => {
    const q = listQuery({ page: 'abc', limit: '0', status: 'DELETED', priority: ['HIGH', 'LOW'] }, 10, 50);
    expect(q).toMatchObject({ page: 1, limit: 10, skip: 0, where: {} });
    expect(listQuery({ page: '3', limit: '999', status: 'OPEN', priority: 'URGENT' }, 10, 50))
      .toMatchObject({ page: 3, limit: 50, skip: 100, where: { status: 'OPEN', priority: 'URGENT' } });
    expect(listQuery({}, 10, 50)).toMatchObject({ page: 1, limit: 10 });
  });
});
