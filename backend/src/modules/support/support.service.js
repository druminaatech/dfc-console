import prisma from '../../config/database.js';
import {
  sendSupportTicketCreatedEmail,
  sendSupportTicketResolvedEmail,
  sendAdminTicketNotificationEmail,
} from '../../services/email.service.js';

async function generateTicketNo() {
  const count = await prisma.supportTicket.count();
  return `TKT-${String(count + 1).padStart(6, '0')}`;
}

const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

// Bad or repeated query values (?page=abc, ?status=x, ?search=a&search=b) used to reach Prisma and fail with a 500
export function listQuery(query = {}, defaultLimit, maxLimit) {
  const one = (v) => (typeof v === 'string' ? v : undefined);
  const page = Math.max(1, parseInt(one(query.page), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(one(query.limit), 10) || defaultLimit));
  const where = {};
  if (STATUSES.includes(one(query.status))) where.status = query.status;
  if (PRIORITIES.includes(one(query.priority))) where.priority = query.priority;
  return { page, limit, skip: (page - 1) * limit, where, one };
}

class SupportService {
  async createTicket({ userId, name, email, subject, priority, category, message }) {
    let ticket;
    for (let attempt = 0; ; attempt++) {
      try {
        ticket = await prisma.supportTicket.create({
          data: {
            ticketNo: await generateTicketNo(),
            userId: userId || null,
            name,
            email,
            subject,
            priority: priority?.toUpperCase() || 'MEDIUM',
            category: category || 'General',
            message,
          },
        });
        break;
      } catch (err) {
        if (err.code !== 'P2002' || attempt >= 4) throw err; // two people got the same number at once: take the next
      }
    }
    const { ticketNo } = ticket;
    if (email) sendSupportTicketCreatedEmail({ to: email, name, ticketId: ticketNo, subject, message }).catch(() => {});
    sendAdminTicketNotificationEmail({ ticketNo, name, email, subject, priority: ticket.priority, category: ticket.category, message }).catch(() => {});
    return ticket;
  }

  async getMyTickets(userId, query = {}) {
    const { page, limit, skip, where } = listQuery(query, 10, 50);
    where.userId = userId;
    const [tickets, total] = await Promise.all([
      prisma.supportTicket.findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' } }),
      prisma.supportTicket.count({ where }),
    ]);
    return { tickets, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getAllTickets(query = {}) {
    const { page, limit, skip, where, one } = listQuery(query, 20, 100);
    if (one(query.category)) where.category = query.category;
    const search = one(query.search)?.trim();
    if (search) {
      where.OR = [
        { subject: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { ticketNo: { contains: search, mode: 'insensitive' } },
      ];
    }
    const [tickets, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where, skip, take: limit,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true, email: true, role: true } } },
      }),
      prisma.supportTicket.count({ where }),
    ]);
    return { tickets, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getStats() {
    const [total, open, inProgress, resolved, closed, urgent, high] = await Promise.all([
      prisma.supportTicket.count(),
      prisma.supportTicket.count({ where: { status: 'OPEN' } }),
      prisma.supportTicket.count({ where: { status: 'IN_PROGRESS' } }),
      prisma.supportTicket.count({ where: { status: 'RESOLVED' } }),
      prisma.supportTicket.count({ where: { status: 'CLOSED' } }),
      prisma.supportTicket.count({ where: { priority: 'URGENT' } }),
      prisma.supportTicket.count({ where: { priority: 'HIGH' } }),
    ]);
    return { total, open, inProgress, resolved, closed, urgent, high };
  }

  async updateStatus(id, { status, resolution, adminReply, resolvedBy }) {
    const data = { status };
    if (adminReply) data.resolution = adminReply;
    if (resolution) data.resolution = resolution;
    if (status === 'RESOLVED' || status === 'CLOSED') {
      data.resolvedAt = new Date();
      data.resolvedBy = resolvedBy || null;
    }
    const ticket = await prisma.supportTicket.update({ where: { id }, data });
    if ((status === 'RESOLVED' || status === 'CLOSED') && ticket.email) {
      sendSupportTicketResolvedEmail({ to: ticket.email, name: ticket.name, ticketId: ticket.ticketNo, resolution: ticket.resolution }).catch(() => {});
    }
    return ticket;
  }

  async getTicketById(id) {
    return prisma.supportTicket.findUnique({
      where: { id },
      include: { user: { select: { name: true, email: true, role: true } } },
    });
  }
}

export default new SupportService();
