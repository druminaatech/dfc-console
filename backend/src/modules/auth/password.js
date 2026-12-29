import argon2 from 'argon2';
import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';

/** Re-asks the signed-in user's password before a sensitive action. Pair the route with passwordCheckLimiter. */
export const assertCurrentPassword = async (userId, password) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  let ok;
  try { ok = !!user && await argon2.verify(user.password, String(password ?? '')); } catch { ok = false; }
  if (!ok) throw new AppError('Password is incorrect', 400);
};
