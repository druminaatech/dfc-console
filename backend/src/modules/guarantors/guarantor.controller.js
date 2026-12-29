import guarantorService from './guarantor.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';

export const listByCustomer = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await guarantorService.listByCustomer(req.params.customerId), 'Guarantors fetched');
});

export const listByLoan = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await guarantorService.listByLoan(req.params.loanId), 'Guarantors fetched');
});

export const create = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await guarantorService.create(req.body, req.user.id), 'Guarantor added', 201);
});

export const update = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await guarantorService.update(req.params.id, req.body), 'Guarantor updated');
});

export const remove = asyncHandler(async (req, res) => {
  await guarantorService.remove(req.params.id);
  ApiResponse.success(res, null, 'Guarantor removed');
});
