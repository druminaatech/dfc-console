import draftService, { safeDraft } from './customer-draft.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';

export const createDraft = asyncHandler(async (req, res) => {
  const draft = await draftService.create(req.user.id);
  ApiResponse.success(res, draft, 'Draft created', 201);
});

export const listDrafts = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await draftService.listUnfinished(req.user.id), 'Unfinished drafts');
});

export const getDraft =asyncHandler(async (req, res) => {
  const draft = await draftService.getById(req.params.draftId, req.user.id);
  ApiResponse.success(res, safeDraft(draft), 'Draft fetched');
});

export const revealAadhaar = asyncHandler(async (req, res) => {
  const result = await draftService.revealAadhaar(req.params.draftId, req.user.id);
  res.set('Cache-Control', 'no-store');
  ApiResponse.success(res, result, 'Aadhaar fetched');
});

export const updateStep = asyncHandler(async (req, res) => {
  const { step } = req.params;
  const draft = await draftService.updateStep(req.params.draftId, req.user.id, parseInt(step), req.body);
  ApiResponse.success(res, safeDraft(draft), `Step ${step} saved`);
});

export const savePhoto = asyncHandler(async (req, res) => {
  const draft = await draftService.savePhoto(req.params.draftId, req.user.id, req.body.photoKey);
  ApiResponse.success(res, safeDraft(draft), 'Photo saved');
});

export const getPreview = asyncHandler(async (req, res) => {
  const preview = await draftService.getPreview(req.params.draftId, req.user.id);
  ApiResponse.success(res, preview, 'Preview fetched');
});

export const submitDraft = asyncHandler(async (req, res) => {
  const customer = await draftService.submit(req.params.draftId, req.user.id);
  ApiResponse.success(res, customer, 'Customer registered successfully', 201);
});

export const deleteDraft = asyncHandler(async (req, res) => {
  await draftService.deleteDraft(req.params.draftId, req.user.id);
  ApiResponse.success(res, null, 'Draft cancelled');
});
