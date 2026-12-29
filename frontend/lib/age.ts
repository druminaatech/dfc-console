// Same rule as backend/src/utils/age.js, which is the real check; this one gives staff the message before saving.
export const MIN_AGE = 18

const pad = (n: number) => String(n).padStart(2, '0')

/** The latest date of birth that is 18 today, as YYYY-MM-DD. */
export function latestAdultDob(now = new Date()): string {
  const year = now.getFullYear() - MIN_AGE
  const month = now.getMonth()
  // On 29 Feb the same date may not exist 18 years back: use the last day of that month
  const day = Math.min(now.getDate(), new Date(year, month + 1, 0).getDate())
  return `${year}-${pad(month + 1)}-${pad(day)}`
}

const isDate = (dob?: string | null): dob is string => !!dob && /^\d{4}-\d{2}-\d{2}/.test(dob)

export const isAdult = (dob?: string | null) => isDate(dob) && dob.slice(0, 10) <= latestAdultDob()

/** The message to show for this date of birth, or null when it is fine. */
export function adultDobError(dob: string | null | undefined, who: string): string | null {
  if (!isDate(dob)) return `${who} date of birth is required`
  return isAdult(dob) ? null : `${who} must be at least ${MIN_AGE} years old`
}
