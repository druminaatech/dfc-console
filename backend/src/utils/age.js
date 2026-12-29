import AppError from './appError.js';

export const MIN_AGE = 18;

const pad = (n) => String(n).padStart(2, '0');

/** True from the person's 18th birthday onward. Missing, invalid and future dates are not adult. */
export function isAdult(dob, now = new Date()) {
  if (!dob) return false;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return false;
  // YYYY-MM-DD strings sort like dates; someone born on 29 Feb turns 18 on 1 Mar in a non-leap year
  const cutoff = `${now.getFullYear() - MIN_AGE}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return d.toISOString().slice(0, 10) <= cutoff;
}

/** Whole years since the date of birth. */
export function ageFromDob(dob, now = new Date()) {
  const d = new Date(dob);
  const hadBirthday = now.getMonth() > d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() >= d.getDate());
  return now.getFullYear() - d.getFullYear() - (hadBirthday ? 0 : 1);
}

/** Throws a 400 naming who failed, e.g. assertAdult(dob, 'Guarantor 1'). */
export function assertAdult(dob, who) {
  if (!dob || isNaN(new Date(dob).getTime())) throw new AppError(`${who} date of birth is required`, 400);
  if (!isAdult(dob)) throw new AppError(`${who} must be at least ${MIN_AGE} years old`, 400);
}
