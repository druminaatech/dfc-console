import Decimal from 'decimal.js';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

// Mirrored by frontend/lib/loanCalc.ts so the form preview matches what is stored. Change both together.
export const INTERVALS = {
  DAYS_7: { label: 'Every 7 days', days: 7, perYear: 52 },
  DAYS_15: { label: 'Every 15 days', days: 15, perYear: 24 },
  MONTHLY: { label: 'Monthly', months: 1, perYear: 12 },
};

/** Loan length is entered in months; this is how many installments that makes at the chosen interval. */
export const installmentCount = (months, interval = 'MONTHLY') =>
  Math.max(1, Math.round((Number(months) * INTERVALS[interval].perYear) / 12));

/**
 * The date `steps` intervals after `base`.
 * Monthly keeps base's day of the month and falls back to the month's last day when it is shorter
 * (31 Jan -> 28 Feb -> 31 Mar), instead of rolling over into the next month.
 * shortcut: dates use UTC; a disbursement within 5.5h after IST midnight can land one calendar day early.
 */
export function addInterval(base, steps, interval = 'MONTHLY') {
  const b = new Date(base);
  if (interval !== 'MONTHLY') {
    const d = new Date(b);
    d.setUTCDate(d.getUTCDate() + steps * INTERVALS[interval].days);
    return d;
  }
  const month = b.getUTCMonth() + steps;
  const lastDay = new Date(Date.UTC(b.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    b.getUTCFullYear(), month, Math.min(b.getUTCDate(), lastDay),
    b.getUTCHours(), b.getUTCMinutes(), b.getUTCSeconds(), b.getUTCMilliseconds(),
  ));
}

/** @returns {{ n:number, emi:string, total:string, interest:string }} money as 2-decimal strings */
export function computeTerms({ amount, rate, months, type = 'REDUCING', interval = 'MONTHLY' }) {
  const P = new Decimal(amount);
  const n = installmentCount(months, interval);
  if (type === 'FLAT') {
    const interest = P.mul(new Decimal(rate).div(100)).mul(new Decimal(months).div(12));
    const emi = P.plus(interest).div(n).toDecimalPlaces(2);
    return { n, emi: emi.toString(), total: P.plus(interest).toDecimalPlaces(2).toString(), interest: interest.toDecimalPlaces(2).toString() };
  }
  const r = new Decimal(rate).div(100).div(INTERVALS[interval].perYear);
  const emi = r.isZero()
    ? P.div(n)
    : P.mul(r).mul(r.plus(1).pow(n)).div(r.plus(1).pow(n).minus(1));
  const e = emi.toDecimalPlaces(2);
  const total = e.mul(n);
  return { n, emi: e.toString(), total: total.toString(), interest: total.minus(P).toDecimalPlaces(2).toString() };
}

/**
 * Every installment with its due date. firstDue is the date of installment #1.
 * @returns {{emiNumber:number, dueDate:Date, amount:string, principal:string, interest:string, openingBalance:string, closingBalance:string}[]}
 */
export function buildSchedule({ amount, rate, months, type = 'REDUCING', interval = 'MONTHLY', firstDue }) {
  const P = new Decimal(amount);
  const { n, emi, interest: totalInterest } = computeTerms({ amount, rate, months, type, interval });
  const e = new Decimal(emi);
  const r = new Decimal(rate).div(100).div(INTERVALS[interval].perYear);
  const flatInterest = new Decimal(totalInterest).div(n).toDecimalPlaces(2);
  const flatPrincipal = P.div(n).toDecimalPlaces(2);

  const rows = [];
  let balance = P;
  let interestPaid = new Decimal(0);
  for (let i = 1; i <= n; i++) {
    const last = i === n;
    const interest = type === 'FLAT'
      ? (last ? new Decimal(totalInterest).minus(interestPaid) : flatInterest)
      : balance.mul(r).toDecimalPlaces(2);
    const principal = last ? balance : (type === 'FLAT' ? flatPrincipal : e.minus(interest).toDecimalPlaces(2));
    const closing = Decimal.max(balance.minus(principal), 0).toDecimalPlaces(2);
    rows.push({
      emiNumber: i,
      dueDate: addInterval(firstDue, i - 1, interval),
      amount: (last ? principal.plus(interest) : e).toDecimalPlaces(2).toString(),
      principal: principal.toDecimalPlaces(2).toString(),
      interest: interest.toDecimalPlaces(2).toString(),
      openingBalance: balance.toDecimalPlaces(2).toString(),
      closingBalance: closing.toString(),
    });
    interestPaid = interestPaid.plus(interest);
    balance = closing;
  }
  return rows;
}

/** Due date of installment #1: the staff-chosen date, else one interval after disbursement. */
export const firstDueDate = ({ emiStartDate, disbursedAt, interval }) =>
  emiStartDate ? new Date(emiStartDate) : addInterval(disbursedAt, 1, interval);
