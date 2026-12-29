import customerService from './customer.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import emailService from '../../services/email.service.js';
import { branchOf } from '../../utils/branchScope.js';

// Branch staff work inside their own branch: their branch always wins over what the browser sent
const ownBranch = (req, obj) => {
  const branchId = branchOf(req.user);
  return branchId ? { ...obj, branchId } : obj;
};

export const create = asyncHandler(async (req, res) => {
  const customer = await customerService.create(ownBranch(req, req.body), req.user.id);
  // Email: new customer registration confirmation
  if (customer.email) {
    emailService.sendWelcomeEmail({ to: customer.email, name: customer.name })
      .catch(() => {});
  }
  ApiResponse.success(res, customer, 'Customer created', 201);
});

export const getAll = asyncHandler(async (req, res) => {
  const { customers, pagination } = await customerService.getAll(ownBranch(req, req.query));
  ApiResponse.paginated(res, customers, pagination, 'Customers fetched');
});

export const getById = asyncHandler(async (req, res) => {
  const customer = await customerService.getById(req.params.id);
  ApiResponse.success(res, customer, 'Customer fetched');
});

export const documentUrl = asyncHandler(async (req, res) => {
  const out = await customerService.getDocumentUrl(req.params.id, req.params.docId, req.user.id, req.ip);
  ApiResponse.success(res, out, 'Document link generated');
});

export const replaceDocument = asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError('File is required', 400);
  const doc = await customerService.replaceDocument(req.params.id, req.file, req.body, req.user.id, req.ip);
  ApiResponse.success(res, doc, 'Document uploaded', 201);
});

export const update = asyncHandler(async (req, res) => {
  const customer = await customerService.update(req.params.id, ownBranch(req, req.body), req.user.id, req.ip);
  ApiResponse.success(res, customer, 'Customer updated');
});

export const deactivate = asyncHandler(async (req, res) => {
  await customerService.deactivate(req.params.id, req.user.id, req.ip);
  ApiResponse.success(res, null, 'Customer deactivated');
});

export const getLoanHistory = asyncHandler(async (req, res) => {
  const loans = await customerService.getLoanHistory(req.params.id);
  ApiResponse.success(res, loans, 'Loan history fetched');
});

export const findOrCreate = asyncHandler(async (req, res) => {
  const result = await customerService.findOrCreate(ownBranch(req, req.body), req.user.id, branchOf(req.user));
  ApiResponse.success(res, result, result.created ? 'Customer created' : 'Existing customer found', result.created ? 201 : 200);
});
