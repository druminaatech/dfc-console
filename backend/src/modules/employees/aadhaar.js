import prisma from '../../config/database.js';
import { decrypt } from '../../utils/encryption.js';

/**
 * Is this Aadhaar already on another employee? Aadhaar is stored encrypted with a random IV,
 * so the same number never matches in SQL: decrypt and compare instead.
 * shortcut: reads every employee that has an Aadhaar; add a lookup-hash column if staff grow past a few thousand.
 */
export async function aadhaarTaken(aadhaar, exceptId) {
  const wanted = String(aadhaar ?? '').trim();
  if (!wanted) return false;
  const rows = await prisma.user.findMany({
    where: { aadhaar: { not: null }, deletedAt: null, ...(exceptId && { NOT: { id: exceptId } }) },
    select: { aadhaar: true },
  });
  return rows.some((r) => {
    try { return decrypt(r.aadhaar) === wanted; } catch { return false; }
  });
}
