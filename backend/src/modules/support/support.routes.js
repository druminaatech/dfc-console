import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { validate } from '../../middlewares/validate.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import supportService from './support.service.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { sendTechTeamChatEmail } from '../../services/email.service.js';

const router = Router();
router.use(authenticateUser);

const text = (label, max) => z.string({ error: (iss) => (iss.input === undefined ? `${label} is required` : undefined) }).trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max} characters)`);
const email = z.string({ error: (iss) => (iss.input === undefined ? 'Email is required' : undefined) }).trim().email('Enter a valid email').max(255);

const techTeamSchema = z.object({
  name: text('Name', 100),
  email,
  issue: text('Issue', 5000),
  // An inline image only (about 2 MB at most), so it cannot point anywhere else
  screenshot: z.string().max(2_800_000, 'Screenshot is too large (max 2 MB)').regex(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/, 'Screenshot must be an image').optional(),
  messages: z.array(z.object({ from: z.enum(['user', 'bot']), text: z.string().max(2000) })).max(50).default([]),
}).strict();

const ticketSchema = z.object({
  name: text('Name', 100),
  email,
  subject: text('Subject', 200),
  message: text('Message', 5000),
  priority: z.string().transform((v) => v.toUpperCase()).pipe(z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], { error: 'Choose a priority' })).optional(),
  category: z.string().trim().max(50).optional(),
}).strict();

const statusSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
  resolution: z.string().trim().max(5000).optional(),
  adminReply: z.string().trim().max(5000).optional(),
}).strict();

// Each message is an email with up to a 2 MB image: cap it so one account cannot flood the team's inbox
const techTeamLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `tech-team:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many messages to the Tech Team. Please try again in an hour.' },
});

router.post('/tech-team', techTeamLimiter, validate(techTeamSchema), asyncHandler(async (req, res) => {
  await sendTechTeamChatEmail(req.body);
  ApiResponse.success(res, null, 'Your message has been sent to the Tech Team!');
}));

// Each ticket emails the address typed in the form and the support inbox: cap it so it cannot be used to send spam
const ticketLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `support-ticket:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many tickets in the last hour. Please try again later.' },
});

router.post('/', ticketLimiter, validate(ticketSchema), asyncHandler(async (req, res) => {
  const { name, email, subject, priority, category, message } = req.body;
  const ticket = await supportService.createTicket({ userId: req.user.id, name, email, subject, priority, category, message });
  ApiResponse.success(res, ticket, 'Support ticket submitted successfully', 201);
}));

router.get('/stats', requirePermission(PERMISSIONS.REPORT_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await supportService.getStats(), 'Stats fetched');
}));

router.get('/my', asyncHandler(async (req, res) => {
  ApiResponse.success(res, await supportService.getMyTickets(req.user.id, req.query), 'Tickets fetched');
}));

router.get('/', requirePermission(PERMISSIONS.AUDIT_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await supportService.getAllTickets(req.query), 'All tickets fetched');
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const ticket = await supportService.getTicketById(req.params.id);
  if (!ticket) return res.status(404).json({ success: false, message: 'Ticket not found' });
  // Same right as the all-tickets list above
  const canViewAll = req.user.role === 'SUPER_ADMIN' || req.user.permissions.includes(PERMISSIONS.AUDIT_VIEW);
  if (!canViewAll && ticket.userId !== req.user.id)
    return res.status(403).json({ success: false, message: 'Forbidden' });
  ApiResponse.success(res, ticket, 'Ticket fetched');
}));

router.patch('/:id/status', requirePermission(PERMISSIONS.SETTINGS_UPDATE), validate(statusSchema), asyncHandler(async (req, res) => {
  const ticket = await supportService.updateStatus(req.params.id, { ...req.body, resolvedBy: req.user.id });
  ApiResponse.success(res, ticket, 'Ticket updated');
}));

export default router;
