// The disbursement form's rules. The API checks the same ones (backend/src/validators/loan.validator.js).
export interface DisbursementForm {
  mode: string
  disbursedAt: string
  receiverName: string
  receiverBank: string
  receiverAccount: string
  receiverIfsc: string
  disbursementRef: string
}

export const needsBankDetails = (mode: string) => mode !== 'CASH'

export const referenceLabel = (mode: string) =>
  mode === 'CHEQUE' ? 'Cheque Number' : mode === 'UPI' ? 'UPI Transaction ID' : 'Transaction / UTR Number'

export function disbursementDefaults(loan: any, today: string): DisbursementForm {
  return {
    mode: loan?.disbursementMode ?? 'CASH',
    disbursedAt: today,
    receiverName: loan?.receiverName || loan?.customer?.name || '',
    receiverBank: loan?.receiverBank ?? '',
    receiverAccount: loan?.receiverAccount ?? '',
    receiverIfsc: loan?.receiverIfsc ?? '',
    disbursementRef: loan?.disbursementRef ?? '',
  }
}

export function disbursementErrors(form: DisbursementForm, today: string): Partial<Record<keyof DisbursementForm, string>> {
  const errors: Partial<Record<keyof DisbursementForm, string>> = {}
  if (!form.disbursedAt) errors.disbursedAt = 'Enter the disbursement date'
  else if (form.disbursedAt > today) errors.disbursedAt = 'The disbursement date cannot be in the future'
  if (form.receiverName.trim().length < 2) errors.receiverName = 'Enter the receiver name'
  if (!needsBankDetails(form.mode)) return errors

  if (form.receiverBank.trim().length < 2) errors.receiverBank = 'Enter the bank name'
  const account = form.receiverAccount.trim()
  if (!account) errors.receiverAccount = 'Enter the account number'
  else if (!/^[A-Za-z0-9]{6,20}$/.test(account)) errors.receiverAccount = 'Enter a valid account number'
  const ifsc = form.receiverIfsc.trim().toUpperCase()
  if (!ifsc) errors.receiverIfsc = 'Enter the IFSC code'
  else if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errors.receiverIfsc = 'Enter a valid IFSC code, like SBIN0001234'
  if (form.disbursementRef.trim().length < 3) errors.disbursementRef = `Enter the ${referenceLabel(form.mode).toLowerCase()}`
  return errors
}

/** A first EMI due before the payout would be overdue, and could draw a late fee, as soon as the loan is disbursed. */
export function firstEmiWarning(emiStartDate: string | null | undefined, disbursedAt: string): string | null {
  const first = emiStartDate ? String(emiStartDate).slice(0, 10) : ''
  if (!first || !disbursedAt || first >= disbursedAt) return null
  const [y, m, d] = first.split('-')
  return `The first EMI is due on ${d}/${m}/${y}, before this disbursement date. It will show as overdue straight away.`
}
