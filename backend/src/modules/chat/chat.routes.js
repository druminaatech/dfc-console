import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser } from '../../middlewares/auth.js';
import chatService from './chat.service.js';

const MAX_MESSAGE_LENGTH = 1000;

// Each message runs full-table stats queries, so cap it per user (authenticateUser always runs first)
const messageLimiter = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user.id,
  message: { success: false, message: 'You are sending messages too quickly. Please wait a moment.' },
});

const router = Router();
router.use(authenticateUser);

router.get('/history', asyncHandler(async (req, res) => {
  const messages = await chatService.getHistory(req.user.id);
  ApiResponse.success(res, { messages }, 'Chat history fetched');
}));

router.post('/message', messageLimiter, asyncHandler(async (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content)
    return res.status(400).json({ success: false, message: 'Message content is required' });
  if (content.length > MAX_MESSAGE_LENGTH)
    return res.status(400).json({ success: false, message: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer` });
  // The whole user, so answers stay inside their branch and permissions
  const result = await chatService.sendMessage(req.user, content);
  ApiResponse.success(res, result, 'Message sent');
}));

router.delete('/history', asyncHandler(async (req, res) => {
  await chatService.clearHistory(req.user.id);
  ApiResponse.success(res, null, 'Chat history cleared');
}));

export default router;
