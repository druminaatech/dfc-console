// The collect form's rules. The API checks the same ones (backend/src/validators/payment.validator.js).

/** What the customer still owes on this EMI, including fees and minus part payments. */
export const amountLeft = (emi: any): number => {
  if (emi.status === 'PAID' || emi.status === 'WAIVED') return 0
  const left = (emi.amount ?? 0) + (emi.lateFee ?? 0) + (emi.penaltyFee ?? 0) - (emi.paidAmount ?? 0)
  return Math.max(0, Math.round(left * 100) / 100)
}

export const NOTE_VALUES: Record<string, number> = {
  note2000: 2000, note500: 500, note200: 200, note100: 100,
  note50: 50, note20: 20, note10: 10, coins: 1,
}

export const notesTotal = (details: Record<string, string>) =>
  Object.entries(NOTE_VALUES).reduce((sum, [key, value]) => sum + Number(details[key] || 0) * value, 0)

export const fmtExact = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)

/** Keeps only a money value: digits and one point, at most 2 decimals. */
export const cleanAmount = (value: string) => value.replace(/[^\d.]/g, '').match(/^\d*\.?\d{0,2}/)?.[0] ?? ''

/** Keeps only digits: note counts must be whole numbers. */
export const cleanCount = (value: string) => value.replace(/\D/g, '')

export const balanceAfter = (left: number, amount: number) => Math.max(0, Math.round((left - amount) * 100) / 100)

// What each payment mode must have before it can be saved: [where it lives, field, label]
const REQUIRED_FIELDS: Record<string, Array<['form' | 'details', string, string]>> = {
  UPI: [['form', 'transactionId', 'Transaction ID']],
  PAYTM: [['form', 'transactionId', 'Transaction ID']],
  BANK_TRANSFER: [['form', 'transactionId', 'Transaction / UTR ID']],
  NEFT: [['form', 'transactionId', 'Transaction / UTR ID']],
  RTGS: [['form', 'transactionId', 'Transaction / UTR ID']],
  IMPS: [['form', 'transactionId', 'Transaction / UTR ID']],
  CHEQUE: [['details', 'chequeNo', 'Cheque Number'], ['details', 'chequeDate', 'Cheque Date'], ['details', 'bankName', 'Bank Name']],
  DD: [['details', 'chequeNo', 'DD Number'], ['details', 'chequeDate', 'DD Date'], ['details', 'bankName', 'Bank Name']],
}

export interface CollectForm {
  paidAmount: string
  paymentMode: string
  transactionId: string
}

/** Everything wrong with the form, by field, in words staff can act on. Empty when it can be saved. */
export function collectErrors(form: CollectForm, details: Record<string, string>, left: number): Record<string, string> {
  const errors: Record<string, string> = {}
  const amount = Number(form.paidAmount)
  if (!form.paidAmount || !(amount > 0)) errors.paidAmount = 'Enter the amount received'
  else if (amount > left) errors.paidAmount = `Only ${fmtExact(left)} is left to pay on this EMI`

  for (const [where, key, label] of REQUIRED_FIELDS[form.paymentMode] ?? []) {
    if (!(where === 'form' ? form.transactionId : details[key])?.trim()) errors[key] = `Enter the ${label}`
  }

  if (form.paymentMode === 'CASH') {
    const counted = notesTotal(details)
    // Within a rupee, because paise cannot be counted in notes
    if (counted > 0 && Math.abs(counted - amount) > 1) {
      errors.notes = `Notes add up to ${fmtExact(counted)}, but the amount is ${fmtExact(amount || 0)}`
    }
  }
  return errors
}
