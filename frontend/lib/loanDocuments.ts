// Values printed on the loan documents, worked out in one place so every document agrees.
import { buildSchedule, calcLoan, installmentCount, type Interval, type ScheduleRow } from './loanCalc'

const round2 = (n: number) => Math.round(n * 100) / 100

const intervalOf = (loan: any): Interval =>
  ['DAYS_7', 'DAYS_15'].includes(loan?.repaymentInterval) ? loan.repaymentInterval : 'MONTHLY'

const interestTypeOf = (loan: any) => (loan?.interestType === 'REDUCING' ? 'REDUCING' : 'FLAT')

/** Same figures as Schedule A of the formal agreement. */
export function documentAmounts(loan: any) {
  const amount = Number(loan?.amount) || 0
  const months = Number(loan?.tenure) || 0
  const interval = intervalOf(loan)
  const fee = Number(loan?.processingFee) || 0
  const extra = Number(loan?.extraCharges) || 0
  const total = Number(loan?.totalAmount) || calcLoan(amount, Number(loan?.interestRate) || 0, months, interestTypeOf(loan), interval)?.total || amount
  return {
    amount,
    months,
    fee,
    extra,
    interest: round2(total - amount),
    totalPayable: round2(total + fee + extra),
    installments: loan?.emiSchedules?.length || installmentCount(months, interval),
    // Agreement clause 2.2: fees and charges are deducted when the loan is paid out
    netPaid: Number(loan?.netDisbursement) || round2(amount - fee - extra),
  }
}

export const isGoldLoan = (loan: any) => loan?.loanCategory === 'GOLD' || /^gold$/i.test(loan?.securityType ?? '')

/** The loan form saves goldDescription / netWeightGrams / itemCount; older edits saved itemName / weight / pieces. */
export function goldDetails(loan: any) {
  const sd = loan?.securityData ?? {}
  return {
    item: sd.goldDescription || sd.itemName || loan?.securityDesc || undefined,
    netWeight: sd.netWeightGrams || sd.weight || undefined,
    grossWeight: sd.grossWeightGrams || undefined,
    purity: sd.purityKarat || undefined,
    pieces: sd.itemCount || sd.pieces || undefined,
  }
}

/** Schedule B. Foreclosure rewrites the saved EMIs, so a foreclosed loan rebuilds the schedule the customer signed. */
export function repaymentRows(loan: any): ScheduleRow[] {
  const saved: any[] = loan?.emiSchedules ?? []
  if (saved.length && !loan?.foreclosedAt) {
    return saved.map(e => ({ no: e.emiNumber, due: new Date(e.dueDate), emi: e.amount, principal: e.principal, interest: e.interest, balance: e.balance }))
  }
  const first = loan?.emiStartDate ?? saved[0]?.dueDate
  return buildSchedule(Number(loan?.amount) || 0, Number(loan?.interestRate) || 0, Number(loan?.tenure) || 0, interestTypeOf(loan), first ? String(first).slice(0, 10) : undefined, intervalOf(loan))
}

const asText = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]))

/** What "Edit document details" sends. Collateral details are merged in, so nothing the form doesn't show is lost. */
export function documentEditPayload(values: Record<string, any>, loan: any) {
  const { goldDescription, netWeightGrams, itemCount, receiverName, receiverMobile, securityValue, cheque1No, cheque2No, cheque3No, chequeBank, ...rest } = values
  return {
    ...rest,
    // shortcut: the API refuses a blank name or mobile, so these two can be changed here but not cleared
    ...(receiverName?.trim() && { receiverName }),
    ...(receiverMobile?.trim() && { receiverMobile }),
    securityValue: securityValue ? Number(securityValue) : undefined,
    securityData: asText({
      ...(loan?.securityData ?? {}),
      ...(isGoldLoan(loan) && { goldDescription, netWeightGrams, itemCount }),
      // Security cheques printed on the promissory note. A cleared box is saved empty (the API takes only text), so it is not printed
      ...Object.fromEntries(Object.entries({ cheque1No, cheque2No, cheque3No, chequeBank })
        .map(([k, v]) => [k, String(v ?? '').trim()])
        .filter(([k, v]) => v || loan?.securityData?.[k] !== undefined)),
    }),
  }
}
