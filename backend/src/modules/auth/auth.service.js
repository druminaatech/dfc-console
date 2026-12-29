import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import prisma from '../../config/database.js';
import config from '../../config/env.js';
import AppError from '../../utils/appError.js';
import { logAuthEvent } from '../../utils/logger.js';
import { assertAdult } from '../../utils/age.js';
import { ROLE_PERMISSIONS, TWO_FACTOR_ROLES } from '../../config/permissions.js';
import emailService, { sendNewDeviceEmail, sendPasswordChangedEmail, sendPasswordResetEmail } from '../../services/email.service.js';
import {
  createSession, hashToken, isNewDevice, recordLoginEvent, revokeSessions, SESSION_TTL_MS, tokenMatches,
} from './session.service.js';
import { consumeSecondFactor } from './twofa.service.js';
import { describeDevice, maskIp } from './device.js';
import { isPwnedPassword } from './hibp.js';

// ── Token helpers ─────────────────────────────────────────────────────────────

// `sid` ties every token to a user_sessions row, so revoking the row ends the session.
const signAccessToken = (user, permissions, sid) =>
  jwt.sign(
    {
      userId:      user.id,
      sid,
      role:        user.role,
      branchId:    user.branchId,
      permissions, // embedded for fast client-side checks (not trusted server-side)
    },
    config.jwt.accessSecret,
    { expiresIn: config.jwt.accessExpiry, algorithm: 'HS256' }
  );

const signRefreshToken = (userId, sid) =>
  jwt.sign(
    { userId, sid, jti: uuidv4() },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiry, algorithm: 'HS256' }
  );

const GENERIC_LOGIN_ERROR = 'Invalid email or password';
// A real hash, so checking a password for an unknown email takes as long as for a real one
let dummyHash;
const getDummyHash = () => (dummyHash ??= argon2.hash(uuidv4()));
const resetLinkUrl = () => `${config.cors.origins[0]}/forgot-password`;

// Keyed on the current password hash → link dies once the password changes (single-use, no DB table)
const resetSecret = (user) => `${config.jwt.accessSecret}:${user.password}`;

const refreshCookieOptions = {
  httpOnly: true,
  secure:   config.isProduction,
  sameSite: 'strict',
  maxAge:   7 * 24 * 60 * 60 * 1000,
  path:     '/api/v1/auth/refresh',
};

// ── Permission loader ─────────────────────────────────────────────────────────

/**
 * Load user's effective permissions:
 * 1. Start with role defaults from ROLE_PERMISSIONS
 * 2. Merge any extra permissions stored in user_permissions table
 */
const loadPermissions = async (userId, role) => {
  const roleDefaults = ROLE_PERMISSIONS[role] || [];

  const extra = await prisma.userPermission.findMany({
    where: { userId },
    select: { permission: { select: { name: true } } },
  });

  const extraNames = extra.map((e) => e.permission.name);
  return [...new Set([...roleDefaults, ...extraNames])];
};

// ── AuthService ───────────────────────────────────────────────────────────────

class AuthService {
  async register(data) {
    assertAdult(data.dob, 'Employee');
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) throw new AppError('Email already registered', 409);

    const hashedPassword = await argon2.hash(data.password);

    const user = await prisma.user.create({
      data: {
        name:     data.name,
        email:    data.email,
        phone:    data.phone || null,
        dob:      new Date(data.dob),
        role:     data.role || 'EMPLOYEE',
        password: hashedPassword,
      },
      select: { id: true, email: true, name: true, role: true, phone: true, createdAt: true },
    });

    // Email: employee account credentials
    if (data.plainPassword) {
      emailService.sendEmployeeWelcomeEmail({
        to: user.email,
        name: user.name,
        email: user.email,
        password: data.plainPassword,
        designation: data.designation || null,
        employeeCode: data.employeeCode || null,
        branchName: data.branchName || null,
      }).catch(() => {});
    }

    return user;
  }

  /**
   * Password, then (if on) a TOTP or recovery code. Without a code for a 2FA account it returns
   * { twoFactorRequired: true } and issues nothing; the client sends the same request again with the code.
   */
  async login({ email, password, totpCode, recoveryCode, ip, userAgent }) {
    const user = await prisma.user.findUnique({ where: { email }, include: { totp: { select: { enabledAt: true } } } });
    const event = { userId: user?.id ?? null, email, ip, userAgent };

    const countFailure = async () => {
      if (!user) return;
      const attempts = (user.loginAttempts || 0) + 1;
      const lock = attempts >= config.lockout.maxAttempts;
      await prisma.user.update({
        where: { id: user.id },
        // Counter restarts after a lock, so the next lock again needs a full run of failures
        data: lock
          ? { loginAttempts: 0, lockedUntil: new Date(Date.now() + config.lockout.durationMs) }
          : { loginAttempts: attempts },
      });
      if (lock) {
        logAuthEvent('ACCOUNT_LOCKED', { ip, email });
        await prisma.auditLog.create({ data: { userId: user.id, action: 'ACCOUNT_LOCKED', entity: 'User', entityId: user.id, ipAddress: ip } }).catch(() => {});
      }
    };
    const fail = async (reason, { count = true, message = GENERIC_LOGIN_ERROR } = {}) => {
      if (count) await countFailure();
      await recordLoginEvent({ ...event, success: false, failureReason: reason });
      logAuthEvent('LOGIN_FAILED', { ip, email, reason });
      throw new AppError(message, 401);
    };

    // Always run one hash check so timing doesn't reveal whether the email exists or is locked
    let isValid;
    try {
      isValid = await argon2.verify(user?.password || await getDummyHash(), String(password));
    } catch {
      isValid = false;
    }

    if (!user) return fail('UNKNOWN_EMAIL', { count: false });
    if (user.lockedUntil && user.lockedUntil > new Date()) return fail('LOCKED', { count: false });
    if (!user.isActive || user.deletedAt) return fail('INACTIVE', { count: false });
    if (!isValid) return fail('BAD_PASSWORD');

    let authMethod = 'password';
    if (user.totp?.enabledAt) {
      if (!totpCode && !recoveryCode) return { twoFactorRequired: true };
      if (!(await consumeSecondFactor(user.id, { totpCode, recoveryCode }))) {
        return fail('BAD_SECOND_FACTOR', { message: 'Invalid verification code' });
      }
      authMethod = 'password+totp';
    }

    const newDevice     = await isNewDevice(user.id, userAgent, ip).catch(() => false);
    const sid           = uuidv4();
    const permissions   = await loadPermissions(user.id, user.role);
    const accessToken   = signAccessToken(user, permissions, sid);
    const refreshToken  = signRefreshToken(user.id, sid);

    await prisma.$transaction([
      createSession({ id: sid, userId: user.id, refreshToken, ip, userAgent, authMethod, isNewDevice: newDevice }),
      prisma.user.update({
        where: { id: user.id },
        data:  { loginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), lastLoginIp: ip },
      }),
    ]);
    await recordLoginEvent({ ...event, success: true, isNewDevice: newDevice });

    if (newDevice) {
      sendNewDeviceEmail({
        to: user.email, name: user.name, device: describeDevice(userAgent).label, ip: maskIp(ip),
        when: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }), resetLink: resetLinkUrl(),
      }).catch(() => {});
    }

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId:    user.id,
        action:    'LOGIN',
        entity:    'User',
        entityId:  user.id,
        ipAddress: ip,
      },
    }).catch(() => {});

    logAuthEvent('LOGIN_SUCCESS', { ip, email, userId: user.id });

    return {
      user: {
        id:          user.id,
        email:       user.email,
        name:        user.name,
        role:        user.role,
        branchId:    user.branchId,
        permissions,
        twoFactorSetupRequired: TWO_FACTOR_ROLES.includes(user.role) && !user.totp?.enabledAt,
      },
      accessToken,
      refreshToken,
      refreshCookieOptions,
    };
  }

  async refreshToken(token, ip) {
    if (!token) throw new AppError('Refresh token required', 401);

    let decoded;
    try {
      decoded = jwt.verify(token, config.jwt.refreshSecret, { algorithms: ['HS256'] });
    } catch {
      throw new AppError('Invalid or expired refresh token', 401);
    }

    const session = decoded.sid
      ? await prisma.userSession.findUnique({ where: { id: decoded.sid } })
      : null;
    if (!session || session.userId !== decoded.userId || session.isRevoked || session.expiresAt <= new Date()) {
      throw new AppError('Session expired. Please sign in again.', 401);
    }
    // An older token of a live session = the token was copied and already rotated: end the user's sessions
    if (!tokenMatches(token, session.refreshToken)) {
      await revokeSessions({ userId: decoded.userId }, { reason: 'REFRESH_TOKEN_REUSE' });
      logAuthEvent('TOKEN_REUSE_DETECTED', { ip, userId: decoded.userId });
      throw new AppError('Refresh token invalid or reused', 401);
    }

    const user = await prisma.user.findUnique({
      where:  { id: decoded.userId },
      select: { id: true, email: true, name: true, role: true, branchId: true, isActive: true, deletedAt: true },
    });

    if (!user?.isActive || user.deletedAt) throw new AppError('Account deactivated', 401);

    const permissions      = await loadPermissions(user.id, user.role);
    const newAccessToken   = signAccessToken(user, permissions, session.id);
    const newRefreshToken  = signRefreshToken(user.id, session.id);

    // Rotate in place: the session keeps its id; the guard makes a parallel refresh lose cleanly
    const { count } = await prisma.userSession.updateMany({
      where: { id: session.id, refreshToken: session.refreshToken, isRevoked: false },
      data:  {
        refreshToken: hashToken(newRefreshToken),
        expiresAt:    new Date(Date.now() + SESSION_TTL_MS),
        lastSeenAt:   new Date(),
      },
    });
    if (count !== 1) throw new AppError('Session expired. Please sign in again.', 401);

    return { accessToken: newAccessToken, refreshToken: newRefreshToken, refreshCookieOptions };
  }

  async logout(userId, sessionId, ip) {
    if (sessionId) await revokeSessions({ id: sessionId, userId }, { by: userId, reason: 'LOGOUT' });
    await prisma.auditLog.create({
      data: { userId, action: 'LOGOUT', entity: 'User', entityId: userId, ipAddress: ip },
    }).catch(() => {});
    logAuthEvent('LOGOUT', { ip, userId });
  }

  async logoutAll(userId, ip) {
    await revokeSessions({ userId }, { by: userId, reason: 'LOGOUT_ALL' });
    await prisma.auditLog.create({
      data: { userId, action: 'LOGOUT_ALL', entity: 'User', entityId: userId, ipAddress: ip },
    }).catch(() => {});
    logAuthEvent('LOGOUT_ALL', { ip, userId });
  }

  /** Keeps the current session; every other session of the user is signed out. */
  async changePassword(userId, sessionId, currentPassword, newPassword, ip) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);

    let valid;
    try { valid = await argon2.verify(user.password, currentPassword); } catch { valid = false; }
    if (!valid) throw new AppError('Current password is incorrect', 400);
    if (newPassword === currentPassword) throw new AppError('The new password must be different from the current one', 400);
    if (await isPwnedPassword(newPassword)) {
      throw new AppError('This password has appeared in a known data breach. Choose a different one.', 400);
    }

    await prisma.user.update({
      where: { id: userId },
      data:  { password: await argon2.hash(newPassword), passwordChangedAt: new Date() },
    });
    const signedOut = await revokeSessions(
      { userId, ...(sessionId ? { id: { not: sessionId } } : {}) },
      { by: userId, reason: 'PASSWORD_CHANGED' },
    );

    await prisma.auditLog.create({
      data: { userId, action: 'PASSWORD_CHANGED', entity: 'User', entityId: userId, ipAddress: ip, newValues: { otherSessionsSignedOut: signedOut } },
    }).catch(() => {});
    logAuthEvent('PASSWORD_CHANGED', { ip, userId });

    sendPasswordChangedEmail({ to: user.email, name: user.name, resetLink: resetLinkUrl() }).catch(() => {});
  }

  // Never reveals whether the email exists
  async forgotPassword(email, ip) {
    const user = await prisma.user.findUnique({ where: { email } });
    logAuthEvent('PASSWORD_RESET_REQUESTED', { ip, email });
    if (!user || !user.isActive || user.deletedAt) return;

    const token = jwt.sign(
      { userId: user.id, purpose: 'pwreset' },
      resetSecret(user),
      { expiresIn: '15m', algorithm: 'HS256' },
    );
    const resetLink = `${config.cors.origins[0]}/reset-password?token=${encodeURIComponent(token)}`;
    sendPasswordResetEmail({ to: user.email, name: user.name, resetLink }).catch(() => {});
  }

  async resetPassword(token, newPassword, ip) {
    const invalid = new AppError('Invalid or expired reset link', 400);
    const userId = jwt.decode(token)?.userId;
    if (typeof userId !== 'string') throw invalid;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || user.deletedAt) throw invalid;

    try {
      const payload = jwt.verify(token, resetSecret(user), { algorithms: ['HS256'] });
      if (payload.purpose !== 'pwreset') throw invalid;
    } catch {
      throw invalid;
    }

    const hashed = await argon2.hash(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data:  { password: hashed, passwordChangedAt: new Date(), loginAttempts: 0, lockedUntil: null },
      }),
      prisma.userSession.updateMany({
        where: { userId: user.id },
        data:  { isRevoked: true, revokedAt: new Date() },
      }),
    ]);

    await prisma.auditLog.create({
      data: { userId: user.id, action: 'PASSWORD_RESET', entity: 'User', entityId: user.id, ipAddress: ip },
    }).catch(() => {});
    logAuthEvent('PASSWORD_RESET', { ip, userId: user.id });

    sendPasswordChangedEmail({ to: user.email, name: user.name }).catch(() => {});
  }

  /**
   * Assign a role to a user and revoke all active sessions (force re-login).
   * Only SUPER_ADMIN can assign SUPER_ADMIN role.
   */
  async assignRole(targetUserId, newRole, actorId, actorRole, ip) {
    if (newRole === 'SUPER_ADMIN' && actorRole !== 'SUPER_ADMIN') {
      throw new AppError('Only SUPER_ADMIN can assign SUPER_ADMIN role', 403);
    }

    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new AppError('User not found', 404);

    // Prevent removing the last active SUPER_ADMIN
    if (target.role === 'SUPER_ADMIN' && newRole !== 'SUPER_ADMIN') {
      const superAdminCount = await prisma.user.count({
        where: { role: 'SUPER_ADMIN', isActive: true, deletedAt: null },
      });
      if (superAdminCount <= 1) {
        throw new AppError('Cannot change role of the last active SUPER_ADMIN', 400);
      }
    }

    await prisma.$transaction([
      prisma.user.update({ where: { id: targetUserId }, data: { role: newRole } }),
      // Revoke all sessions — user must re-login to get new permissions
      prisma.userSession.updateMany({
        where: { userId: targetUserId },
        data:  { isRevoked: true, revokedAt: new Date() },
      }),
    ]);

    await prisma.auditLog.create({
      data: {
        userId:    actorId,
        action:    'ROLE_ASSIGNED',
        entity:    'User',
        entityId:  targetUserId,
        oldValues: { role: target.role },
        newValues: { role: newRole },
        ipAddress: ip,
      },
    }).catch(() => {});
  }
}

export default new AuthService();
