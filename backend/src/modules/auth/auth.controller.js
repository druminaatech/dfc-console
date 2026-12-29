import authService from './auth.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { getPresignedUrl } from '../../services/storage.service.js';
import { csrfTokenFor } from '../../middlewares/csrf.js';

const register = asyncHandler(async (req, res) => {
  const user = await authService.register(req.body);
  ApiResponse.success(res, user, 'User registered successfully', 201);
});

const login = asyncHandler(async (req, res) => {
  const { email, password, totpCode, recoveryCode } = req.body;
  const result = await authService.login({ email, password, totpCode, recoveryCode, ip: req.ip, userAgent: req.get('user-agent') });
  if (result.twoFactorRequired) {
    return ApiResponse.success(res, { twoFactorRequired: true }, 'Enter the code from your authenticator app');
  }
  res.cookie('refreshToken', result.refreshToken, result.refreshCookieOptions);
  ApiResponse.success(res, {
    user:        result.user,
    accessToken: result.accessToken,
    csrfToken:   csrfTokenFor(result.refreshToken),
  }, 'Login successful');
});

const refreshToken = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  const result = await authService.refreshToken(token, req.ip);
  res.cookie('refreshToken', result.refreshToken, result.refreshCookieOptions);
  ApiResponse.success(res, {
    accessToken: result.accessToken,
    csrfToken:   csrfTokenFor(result.refreshToken),
  }, 'Token refreshed');
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user.id, req.user.sessionId, req.ip);
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path:     '/api/v1/auth/refresh',
  });
  ApiResponse.success(res, null, 'Logged out successfully');
});

const logoutAll = asyncHandler(async (req, res) => {
  await authService.logoutAll(req.user.id, req.ip);
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path:     '/api/v1/auth/refresh',
  });
  ApiResponse.success(res, null, 'Logged out from all devices');
});

const getProfile = asyncHandler(async (req, res) => {
  // req.user already has permissions loaded by authenticateUser middleware.
  // Profile edits go through /profile-requests (admin approval) — there is no direct update.
  const { default: prisma } = await import('../../config/database.js');
  const extra = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { phone: true, designation: true, photoPath: true },
  });
  const photoUrl = extra?.photoPath ? await getPresignedUrl(extra.photoPath).catch(() => null) : null;
  ApiResponse.success(res, { ...req.user, phone: extra?.phone ?? null, department: extra?.designation ?? null, photoUrl }, 'Profile fetched');
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  await authService.changePassword(req.user.id, req.user.sessionId, currentPassword, newPassword, req.ip);
  ApiResponse.success(res, null, 'Password changed. Other devices were signed out.');
});

const forgotPassword = asyncHandler(async (req, res) => {
  await authService.forgotPassword(req.body.email, req.ip);
  ApiResponse.success(res, null, 'If the email exists, a reset link has been sent');
});

const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  await authService.resetPassword(token, newPassword, req.ip);
  ApiResponse.success(res, null, 'Password reset successfully. Please log in.');
});

const assignRole = asyncHandler(async (req, res) => {
  const { userId, role } = req.body;
  await authService.assignRole(userId, role, req.user.id, req.user.role, req.ip);
  ApiResponse.success(res, null, 'Role assigned successfully');
});

export default {
  register, login, refreshToken, logout, logoutAll,
  getProfile, changePassword, forgotPassword, resetPassword, assignRole,
};
