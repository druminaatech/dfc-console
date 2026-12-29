// Mirrors backend/src/utils/repayment.js so the preview matches what the server stores. Change both together.
export type InterestType = 'FLAT' | 'REDUCING'
export type Interval = 'DAYS_7' | 'DAYS_15' | 'MONTHLY'

export interface ScheduleRow { no: number; due: Date | null; emi: number; principal: number; interest: number; balance: number }

export const INTERVALS: Record<Interval, { label: string; days?: number; perYear: number }> = {
  DAYS_7: { label: 'Every 7 days', days: 7, perYear: 52 },
  DAYS_15: { label: 'Every 15 days', days: 15, perYear: 24 },
  MONTHLY: { label: 'Monthly', perYear: 12 },
}
export const INTERVAL_OPTIONS = (Object.keys(INTERVALS) as Interval[]).map(value => ({ value, label: INTERVALS[value].label }))

const r2 = (n: number) => Math.round(n * 100) / 100

/** Loan length is entered in months; this is how many installments that makes at the chosen interval. */
export const installmentCount = (months: number, interval: Interval = 'MONTHLY') =>
  Math.max(1, Math.round((months * INTERVALS[interval].perYear) / 12))

/**
 * The date `steps` intervals after `base`. Monthly keeps base's day of the month and uses the month's last day
 * when it is shorter (31 Jan -> 28 Feb -> 31 Mar). UTC throughout, like the server.
 */
export function addInterval(base: Date, steps: number, interval: Interval = 'MONTHLY'): Date {
  if (interval !== 'MONTHLY') {
    const d = new Date(base)
    d.setUTCDate(d.getUTCDate() + steps * INTERVALS[interval].days!)
    return d
  }
  const month = base.getUTCMonth() + steps
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(base.getUTCFullYear(), month, Math.min(base.getUTCDate(), lastDay), base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds(), base.getUTCMilliseconds()))
}

export function calcLoan(amount: number, rate: number, months: number, type: InterestType, interval: Interval = 'MONTHLY') {
  if (!(amount > 0) || !(rate > 0) || !(months > 0)) return null
  const n = installmentCount(months, interval)
  if (type === 'FLAT') {
    const interest = amount * (rate / 100) * (months / 12)
    return { n, emi: r2((amount + interest) / n), total: r2(amount + interest), interest: r2(interest) }
  }
  const r = rate / 100 / INTERVALS[interval].perYear
  const f = Math.pow(1 + r, n)
  const emi = r2((amount * r * f) / (f - 1))
  const total = r2(emi * n)
  return { n, emi, total, interest: r2(total - amount) }
}

/** Annualised rate (%) that includes the charges: the per-installment rate at which the installments repay what the borrower actually receives, times installments per year. */
export function calcApr(amount: number, fee: number, emi: number, months: number, interval: Interval = 'MONTHLY'): number | null {
  const net = amount - fee
  const n = installmentCount(months, interval)
  if (!(net > 0) || !(emi > 0) || !(months > 0)) return null
  const pv = (r: number) => (r === 0 ? emi * n : (emi * (1 - Math.pow(1 + r, -n))) / r)
  let lo = 0, hi = 1
  if (pv(0) < net) return null // installments total less than the cash received: no meaningful rate
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (pv(mid) > net) lo = mid; else hi = mid
  }
  return r2(((lo + hi) / 2) * INTERVALS[interval].perYear * 100)
}

/** firstDue: due date of installment #1 (YYYY-MM-DD). Without it (set at disbursement) rows carry no date. */
export function buildSchedule(amount: number, rate: number, months: number, type: InterestType, firstDue?: string, interval: Interval = 'MONTHLY'): ScheduleRow[] {
  const calc = calcLoan(amount, rate, months, type, interval)
  if (!calc) return []
  const n = calc.n
  const first = firstDue ? new Date(firstDue) : null
  const r = rate / 100 / INTERVALS[interval].perYear
  const flatInterest = r2(calc.interest / n)
  const rows: ScheduleRow[] = []
  let balance = amount
  let interestPaid = 0
  for (let i = 0; i < n; i++) {
    const last = i === n - 1
    const interest = type === 'FLAT' ? (last ? r2(calc.interest - interestPaid) : flatInterest) : r2(balance * r)
    const principal = last ? r2(balance) : type === 'FLAT' ? r2(amount / n) : r2(calc.emi - interest)
    const closing = Math.max(0, r2(balance - principal))
    rows.push({ no: i + 1, due: first ? addInterval(first, i, interval) : null, emi: last ? r2(principal + interest) : calc.emi, principal, interest, balance: closing })
    balance = closing
    interestPaid += interest
  }
  return rows
}
