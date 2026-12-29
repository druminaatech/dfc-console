import { z } from 'zod';
import AppError from '../../utils/appError.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date')
  .refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'Not a real date');
const decimal = (max) => z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter a number with at most 2 decimals')
  .refine((s) => Number(s) <= max, `Must be at most ${max}`);

/** The LoanCategory enum in schema.prisma. */
export const LOAN_CATEGORIES = ['GOLD', 'PERSONAL', 'VEHICLE', 'BUSINESS', 'EDUCATION', 'HOME', 'AGRICULTURE'];

const feeType = z.enum(['FIXED', 'PERCENTAGE']);
const feeValue = decimal(1_000_000);
const graceDays = z.string().regex(/^\d{1,3}$/, 'Whole number of days');

// A loan type's own late fee. All three empty: the loan type uses the default late fee.
const categoryRules = Object.fromEntries(LOAN_CATEGORIES.flatMap((c) => [
  [`lateFee.${c}.type`, feeType.or(z.literal(''))],
  [`lateFee.${c}.value`, feeValue.or(z.literal(''))], // 0 = no late fee for this loan type
  [`lateFee.${c}.graceDays`, graceDays.or(z.literal(''))],
]));

/** Every setting the API accepts. Anything else is rejected with 400. */
export const SETTING_SCHEMAS = {
  'lateFee.type': feeType,
  'lateFee.value': feeValue, // 0 = no late fees
  'lateFee.graceDays': graceDays,
  'lateFee.startDate': isoDate.or(z.literal('')),
  ...categoryRules,
  'foreclosure.chargePercent': decimal(100),
};

/** Whether a loan type has its own late fee rather than the default. */
export const hasOwnLateFee = (s, category) => (s[`lateFee.${category}.value`] ?? '') !== '';

/** Rules that span several keys, checked on the settings as they would be after the change. */
export const policyProblems = (s) => {
  const problems = [];
  const value = Number(s['lateFee.value'] ?? 0);
  if (s['lateFee.type'] === 'PERCENTAGE' && value > 100) problems.push({ field: 'lateFee.value', message: 'A percentage late fee cannot be more than 100' });
  if (value > 0 && !s['lateFee.type']) problems.push({ field: 'lateFee.type', message: 'Choose a late fee type' });
  let anyFee = value > 0;
  for (const c of LOAN_CATEGORIES) {
    if (!hasOwnLateFee(s, c)) {
      // A type or grace period with no amount would be silently ignored
      if (s[`lateFee.${c}.type`] || s[`lateFee.${c}.graceDays`]) problems.push({ field: `lateFee.${c}.value`, message: 'Enter the fee, or clear this loan type to use the default' });
      continue;
    }
    const v = Number(s[`lateFee.${c}.value`]);
    if (!(v > 0)) continue; // 0: this loan type is never charged a late fee
    anyFee = true;
    if (!s[`lateFee.${c}.type`]) problems.push({ field: `lateFee.${c}.type`, message: 'Choose a late fee type' });
    else if (s[`lateFee.${c}.type`] === 'PERCENTAGE' && v > 100) problems.push({ field: `lateFee.${c}.value`, message: 'A percentage late fee cannot be more than 100' });
    if (!s[`lateFee.${c}.graceDays`]) problems.push({ field: `lateFee.${c}.graceDays`, message: 'Enter the grace period' });
  }
  if (anyFee && !s['lateFee.startDate']) problems.push({ field: 'lateFee.startDate', message: 'Choose the date late fees start from' });
  return problems;
};

/**
 * Validates [{ key, value }] against the allowlist, each key's schema and the combined policy.
 * Returns the normalised changes with old values. Throws 400 listing every problem.
 */
export const validateChanges = (changes, current) => {
  const errors = [];
  const seen = new Set();
  const normalised = [];
  for (const { key, value } of changes) {
    if (!Object.hasOwn(SETTING_SCHEMAS, key)) { errors.push({ field: key, message: 'Unknown setting' }); continue; }
    if (seen.has(key)) { errors.push({ field: key, message: 'Listed twice' }); continue; }
    seen.add(key);
    const parsed = SETTING_SCHEMAS[key].safeParse(String(value ?? '').trim());
    if (!parsed.success) { errors.push({ field: key, message: parsed.error.issues[0].message }); continue; }
    normalised.push({ key, oldValue: current[key] ?? null, newValue: parsed.data });
  }
  if (!errors.length) {
    const after = { ...current, ...Object.fromEntries(normalised.map((c) => [c.key, c.newValue])) };
    errors.push(...policyProblems(after));
  }
  if (errors.length) throw new AppError('Check the settings', 400, errors);
  return normalised.filter((c) => c.oldValue !== c.newValue);
};
