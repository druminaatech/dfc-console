import AppError from './appError.js';

/** A customer's mobile and two alternates must be three different numbers. Blanks are ignored here; required-ness is checked by the form rules. */
export function assertDifferentPhones(phone, alt1, alt2) {
  const clean = (v) => String(v ?? '').replace(/\D/g, '');
  const [p, a, b] = [phone, alt1, alt2].map(clean);
  if (a && a === p) throw new AppError('Alternate Mobile 1 must be different from the mobile number', 400);
  if (b && b === p) throw new AppError('Alternate Mobile 2 must be different from the mobile number', 400);
  if (a && a === b) throw new AppError('Alternate Mobile 1 and Alternate Mobile 2 must be different', 400);
}
