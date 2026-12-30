import QRCode from 'qrcode';
import { assertCurrentPassword as checkPassword } from './password.js';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { sendTwoFactorChangedEmail } from '../../services/email.service.js';
import { TWO_FACTOR_ROLES } from '../../config/permissions.js';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, otpauthUri, RECOVERY_CODE_COUNT, verifyTotp,
} from './totp.js';

const audit = (userId, action, ip) =>
  prisma.auditLog.create({ data: { userId, action, entity: 'User', entityId: userId, ipAddress: ip } }).catch(() => {});

/**
 * Consumes a TOTP code (its time step must be newer than the last one used) or one unused recovery code.
 * Both writes are conditional, so two requests racing with the same code can't both succeed.
 */
export const consumeSecondFactor = async (userId, { totpCode, recoveryCode }) => {
  if (totpCode) {
    const row = await prisma.userTotp.findUnique({ where: { userId } });
    if (!row?.enabledAt) return false;
    let secret;
    try {
      secret = decryptSecret(row.secretEncrypted);
    } catch {
      // The secret was saved under another TOTP_ENC_KEY: no code can match, so say so instead of a bare 500
      logger.error({ userId, step: 'totp-decrypt' }, '[2FA] Stored secret cannot be decrypted: TOTP_ENC_KEY differs from the one used at setup');
      throw new AppError('Your authenticator codes cannot be checked right now. Sign in with a recovery code, or ask an admin to reset your 2FA.', 503, { code: 'TOTP_KEY_MISMATCH' });
    }
    const step = verifyTotp(secret, totpCode, row.lastUsedStep);
    if (step === null) return false;
    const { count } = await prisma.userTotp.updateMany({
      where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] },
      data: { lastUsedStep: BigInt(step) },
    });
    return count === 1;
  }
  if (recoveryCode) {
    const { count } = await prisma.recoveryCode.updateMany({
      where: { userId, codeHash: hashRecoveryCode(recoveryCode), usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1;
  }
  return false;
};

const replaceRecoveryCodes = async (tx, userId) => {
  const codes = generateRecoveryCodes();
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) });
  return codes;
};


class TwoFactorService {
  async status(userId) {
    const [row, remaining] = await Promise.all([
      prisma.userTotp.findUnique({ where: { userId }, select: { enabledAt: true } }),
      prisma.recoveryCode.count({ where: { userId, usedAt: null } }),
    ]);
    const enabled = !!row?.enabledAt;
    return { enabled, method: enabled ? 'totp' : null, recoveryCodesRemaining: enabled ? remaining : 0, recoveryCodesTotal: RECOVERY_CODE_COUNT };
  }

  /** Starts (or restarts) setup. The secret only takes effect after `enable` verifies a code. */
  async setup(user) {
    const existing = await prisma.userTotp.findUnique({ where: { userId: user.id } });
    if (existing?.enabledAt) throw new AppError('Two-factor authentication is already on', 409);
    const secret = generateSecret();
    const secretEncrypted = encryptSecret(secret);
    await prisma.userTotp.upsert({
      where: { userId: user.id },
      create: { userId: user.id, secretEncrypted },
      update: { secretEncrypted, lastUsedStep: null, enabledAt: null },
    });
    const uri = otpauthUri(secret, user.email);
    return { otpauthUri: uri, qrDataUrl: await QRCode.toDataURL(uri), secret };
  }

  /** Verifies the first code, turns 2FA on and returns the recovery codes. They are shown only here. */
  async enable(user, code, ip) {
    const row = await prisma.userTotp.findUnique({ where: { userId: user.id } });
    if (!row) throw new AppError('Start setup first', 400);
    if (row.enabledAt) throw new AppError('Two-factor authentication is already on', 409);
    const step = verifyTotp(decryptSecret(row.secretEncrypted), code, row.lastUsedStep);
    if (step === null) throw new AppError('That code is not valid. Check the time on your phone and try again.', 400);

    const codes = await prisma.$transaction(async (tx) => {
      const { count } = await tx.userTotp.updateMany({
        where: { userId: user.id, enabledAt: null },
        data: { enabledAt: new Date(), lastUsedStep: BigInt(step) },
      });
      if (count !== 1) throw new AppError('Two-factor authentication is already on', 409);
      return replaceRecoveryCodes(tx, user.id);
    });
    await audit(user.id, 'TWO_FACTOR_ENABLED', ip);
    sendTwoFactorChangedEmail({ to: user.email, name: user.name, enabled: true }).catch(() => {});
    return { recoveryCodes: codes };
  }

  async regenerateRecoveryCodes(user, { password, code }, ip) {
    await checkPassword(user.id, password);
    if (!(await consumeSecondFactor(user.id, { totpCode: code }))) throw new AppError('That code is not valid', 400);
    const codes = await prisma.$transaction((tx) => replaceRecoveryCodes(tx, user.id));
    await audit(user.id, 'RECOVERY_CODES_REGENERATED', ip);
    return { recoveryCodes: codes };
  }

  async disable(user, { password, code }, ip) {
    if (TWO_FACTOR_ROLES.includes(user.role)) throw new AppError('Administrators must keep two-factor authentication on', 403);
    await checkPassword(user.id, password);
    if (!(await consumeSecondFactor(user.id, { totpCode: code }))) throw new AppError('That code is not valid', 400);
    await prisma.$transaction([
      prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.userTotp.delete({ where: { userId: user.id } }),
    ]);
    await audit(user.id, 'TWO_FACTOR_DISABLED', ip);
    sendTwoFactorChangedEmail({ to: user.email, name: user.name, enabled: false }).catch(() => {});
  }
}

export default new TwoFactorService();
