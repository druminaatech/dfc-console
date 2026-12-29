import userService from './user.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';

export const list = asyncHandler(async (req, res) => {
  const { users, pagination } = await userService.list(req.query, req.user);
  ApiResponse.paginated(res, users, pagination, 'Users fetched');
});

export const getMe = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await userService.getMe(req.user.id), 'Profile fetched');
});

export const getById = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await userService.getById(req.params.id, req.user), 'User fetched');
});

export const toggleActive = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await userService.toggleActive(req.params.id, req.user), 'User status toggled');
});
