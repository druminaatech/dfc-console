import nomineeService from './nominee.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';

export const listByCustomer = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await nomineeService.listByCustomer(req.params.customerId), 'Nominees fetched');
});

export const listByLoan = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await nomineeService.listByLoan(req.params.loanId), 'Nominees fetched');
});

export const create = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await nomineeService.create(req.body, req.user.id), 'Nominee added', 201);
});

export const update = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await nomineeService.update(req.params.id, req.body), 'Nominee updated');
});

export const remove = asyncHandler(async (req, res) => {
  await nomineeService.remove(req.params.id);
  ApiResponse.success(res, null, 'Nominee removed');
});
