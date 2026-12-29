import documentService from './document.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { branchOf } from '../../utils/branchScope.js';

export const upload = asyncHandler(async (req, res) => {
  const doc = await documentService.upload(req.file, req.body, req.user.id, branchOf(req.user), req.ip);
  ApiResponse.success(res, doc, 'Document uploaded', 201);
});

export const download = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await documentService.getDownloadUrl(req.params.id, req.user.id, req.ip), 'Download URL generated');
});

export const listByEntity = asyncHandler(async (req, res) => {
  const docs = await documentService.listByEntity(req.params.entityType, req.params.entityId, branchOf(req.user));
  ApiResponse.success(res, docs, 'Documents fetched');
});

export const verify = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await documentService.verify(req.params.id, req.user.id), 'Document verified');
});

export const remove = asyncHandler(async (req, res) => {
  await documentService.remove(req.params.id, req.user.id);
  ApiResponse.success(res, null, 'Document deleted');
});
