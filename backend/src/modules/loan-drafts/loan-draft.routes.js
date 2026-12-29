import { Router } from 'express';
import { z } from 'zod';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';
import drafts from './loan-draft.service.js';
import { receiveFile, saveFile, removeFile, fileUrl } from './loan-files.js';

const router = Router();
router.use(authenticateUser);

const create = requirePermission(PERMISSIONS.LOAN_CREATE);
const uuid = z.string().uuid();

router.post('/', create, validate(z.object({ customerId: uuid })), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await drafts.create(req.body.customerId, req.user), 'Draft created', 201);
}));

router.get('/', create, asyncHandler(async (req, res) => {
  const customerId = uuid.safeParse(req.query.customerId).success ? String(req.query.customerId) : undefined;
  ApiResponse.success(res, await drafts.list(customerId, req.user), 'Drafts fetched');
}));

router.get('/:id', create, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await drafts.get(req.params.id, req.user), 'Draft fetched');
}));

// Whatever the form holds right now; incomplete is fine
router.put('/:id', create, asyncHandler(async (req, res) => {
  ApiResponse.success(res, await drafts.save(req.params.id, req.body?.values, req.user), 'Draft saved');
}));

router.delete('/:id', create, asyncHandler(async (req, res) => {
  await drafts.remove(req.params.id, req.user);
  ApiResponse.success(res, null, 'Draft discarded');
}));

// Everything required is enforced here, not on save
router.post('/:id/submit', create, validate(z.object({
  termsAccepted: z.literal(true, { error: 'The loan agreement must be accepted' }),
  termsLanguage: z.enum(['en', 'gu']).default('en'),
  termsVersion: z.string().max(30).optional(),
})), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await drafts.submit(req.params.id, req.body, req.user), 'Loan created', 201);
}));

// Security deposit / receiver documents of a draft
router.post('/:id/documents', create, receiveFile, asyncHandler(async (req, res) => {
  const draft = await drafts.load(req.params.id, req.user);
  const doc = await saveFile({ scope: { draft }, kind: String(req.body.kind || ''), file: req.file, userId: req.user.id, ip: req.ip });
  ApiResponse.success(res, doc, 'Document uploaded', 201);
}));
router.delete('/:id/documents/:docId', create, asyncHandler(async (req, res) => {
  const draft = await drafts.load(req.params.id, req.user);
  await removeFile({ scope: { draft }, docId: req.params.docId, userId: req.user.id });
  ApiResponse.success(res, null, 'Document removed');
}));
router.get('/:id/documents/:docId/url', requirePermission(PERMISSIONS.LOAN_VIEW), requirePermission(PERMISSIONS.DOCUMENT_DOWNLOAD), asyncHandler(async (req, res) => {
  const draft = await drafts.load(req.params.id, req.user);
  ApiResponse.success(res, await fileUrl({ scope: { draft }, docId: req.params.docId, userId: req.user.id, ip: req.ip }), 'Document link generated');
}));

export default router;
