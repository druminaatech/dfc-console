'use client'
import { useRef, useState } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { AlertTriangle, Banknote, CheckCircle2, FileText, IndianRupee, Landmark, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { DatePicker } from '@/components/ui/DatePicker'
import { emiApi } from '@/lib/apiService'
import { NOTE_VALUES, amountLeft, balanceAfter, cleanAmount, cleanCount, collectErrors, fmtExact, notesTotal } from '@/lib/emiCollect'
import { toast } from '@/store/toastStore'

const MODE_GROUPS = [
  { label: 'Cash', Icon: Banknote, modes: ['CASH'] },
  { label: 'UPI / Paytm', Icon: Smartphone, modes: ['UPI', 'PAYTM'] },
  { label: 'Bank', Icon: Landmark, modes: ['BANK_TRANSFER', 'NEFT', 'RTGS', 'IMPS'] },
  { label: 'Cheque / DD', Icon: FileText, modes: ['CHEQUE', 'DD'] },
]

export const modeLabel = (mode: string) =>
  mode === 'BANK_TRANSFER' ? 'Bank Transfer' : mode === 'PAYTM' ? 'Paytm' : mode === 'CASH' ? 'Cash' : mode === 'CHEQUE' ? 'Cheque' : mode

const CASH_DENOMS = [
  ['note2000', '₹2000'], ['note500', '₹500'], ['note200', '₹200'], ['note100', '₹100'],
  ['note50', '₹50'], ['note20', '₹20'], ['note10', '₹10'], ['coins', 'Coins ₹'],
] as const

/** A real radio button, so arrow keys and screen readers work, drawn as a tile. */
function ModeOption({ name, checked, onSelect, children }: { name: string; checked: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <label
      className="flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs whitespace-nowrap cursor-pointer transition-colors has-[:focus-visible]:[outline:2px_solid_var(--accent)] has-[:focus-visible]:[outline-offset:2px]"
      style={checked
        ? { borderColor: 'var(--accent)', boxShadow: 'inset 0 0 0 1px var(--accent)', background: 'var(--accent-tint)', color: 'var(--accent)', fontWeight: 700 }
        : { borderColor: 'var(--border)', color: 'var(--text-secondary)', fontWeight: 600 }}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      {children}
    </label>
  )
}

interface Props {
  emi: any
  /** For screens whose EMI rows do not carry their loan */
  customerName?: string
  loanNo?: string
  onClose: () => void
  /** Refresh the list. Also called after a failed save, since the EMI may have changed. */
  onChanged: () => void
}

/** Mount this only while collecting: each opening starts clean and gets its own retry key. */
export function CollectEmiModal({ emi, customerName, loanNo, onClose, onChanged }: Props) {
  const left = amountLeft(emi)
  const [form, setForm] = useState({ paidAmount: String(left), paymentMode: 'CASH', transactionId: '', remarks: '' })
  const [details, setDetails] = useState<Record<string, string>>({})
  const [tried, setTried] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // Stays the same across retries of this form, so a lost response cannot save the payment twice
  const [idempotencyKey] = useState(() => `emi-collect-${emi.id}-${Date.now()}`)
  const fieldsRef = useRef<HTMLDivElement>(null)

  const amount = Number(form.paidAmount) || 0
  const allErrors = collectErrors(form, details, left)
  const errors = tried ? allErrors : {}
  const cashTotal = notesTotal(details)
  const notesOff = Math.round((amount - cashTotal) * 100) / 100
  const group = MODE_GROUPS.find(g => g.modes.includes(form.paymentMode)) ?? MODE_GROUPS[0]
  const name = emi.loan?.customer?.name ?? customerName
  const number = emi.loan?.loanNo ?? loanNo
  const daysLate = emi.dueDate ? differenceInCalendarDays(new Date(), parseISO(emi.dueDate)) : 0
  const isTransfer = form.paymentMode === 'UPI' || form.paymentMode === 'PAYTM'
  const isBank = group.label === 'Bank'
  const isInstrument = group.label === 'Cheque / DD'
  const instrument = form.paymentMode === 'DD' ? 'DD' : 'Cheque'

  const setDetail = (key: string, value: string) => setDetails(d => ({ ...d, [key]: value }))
  const setMode = (paymentMode: string) => {
    setForm(f => ({ ...f, paymentMode, transactionId: '' }))
    setDetails({})
    setTried(false)
  }
  // A save in progress must finish here: reopening would not know it had gone through
  const close = () => { if (!submitting) onClose() }
  const detailInput = (key: string, label: string, extra: React.ComponentProps<typeof Input> = {}) => (
    <Input label={label} value={details[key] ?? ''} maxLength={100} error={errors[key]}
      onChange={e => setDetail(key, e.target.value)} {...extra} />
  )

  async function handleCollect() {
    setTried(true)
    if (Object.keys(allErrors).length) {
      requestAnimationFrame(() => fieldsRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setSubmitting(true)
    try {
      const paymentDetails: Record<string, any> = {}
      // Only note counts are numbers: a cheque number like 00123 must keep its zeros
      Object.entries(details).forEach(([k, v]) => { if (v) paymentDetails[k] = k in NOTE_VALUES ? Number(v) : v })
      await emiApi.collect(emi.id, {
        amount,
        paymentMode: form.paymentMode,
        transactionId: form.transactionId.trim() || undefined,
        remarks: form.remarks.trim() || undefined,
        paymentDetails: Object.keys(paymentDetails).length ? paymentDetails : undefined,
      }, idempotencyKey)
      toast.success('EMI Collected', `${fmtExact(amount)} collected by ${modeLabel(form.paymentMode)}`)
      onChanged()
      onClose()
    } catch (e: any) {
      toast.error('Collection Failed', e.message)
      onChanged()
    } finally { setSubmitting(false) }
  }

  return (
    <Modal open fullScreenMobile onClose={close} title={`Collect EMI #${emi.emiNumber}`}
      subtitle={name ? `${name} · ${number}` : undefined}
      footer={<>
        <Button variant="outline" onClick={close} disabled={submitting}>Cancel</Button>
        <Button onClick={handleCollect} loading={submitting} className="flex-1 sm:flex-none">
          {submitting ? 'Saving…' : amount > 0 ? `Save ${fmtExact(amount)}` : 'Save Collection'}
        </Button>
      </>}>
      <div ref={fieldsRef} className="flex flex-col gap-5">

        {/* What is owed */}
        <div className="rounded-xl border p-4 [background:var(--form-field)] [border-color:var(--border)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold [color:var(--text-secondary)]">To collect</p>
              <p className="text-2xl font-bold [color:var(--text-primary)]">{fmtExact(left)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold [color:var(--text-secondary)]">Due</p>
              <p className="text-sm font-semibold [color:var(--text-primary)]">
                {emi.dueDate ? format(parseISO(emi.dueDate), 'dd MMM yyyy') : '—'}
              </p>
              {daysLate > 0 && (
                <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold [color:var(--text-primary)]">
                  <AlertTriangle size={12} className="[color:var(--warning)]" aria-hidden="true" />
                  {daysLate} {daysLate === 1 ? 'day' : 'days'} late
                </p>
              )}
            </div>
          </div>
          {left !== emi.amount && (
            <dl className="mt-3 border-t pt-2 grid grid-cols-2 gap-y-0.5 text-xs [border-color:var(--border)] [color:var(--text-secondary)]">
              {([
                ['EMI', emi.amount, ''],
                ['Late fee', emi.lateFee, '+ '],
                ['Penalty', emi.penaltyFee, '+ '],
                ['Already paid', emi.paidAmount, '− '],
              ] as const).filter(([, v]) => v > 0).map(([label, v, sign]) => (
                <div key={label} className="contents">
                  <dt>{label}</dt>
                  <dd className="text-right font-semibold">{sign}{fmtExact(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {/* Amount. Text, not a number box: scrolling over a number box silently changes the money. */}
        <div className="flex flex-col gap-1.5">
          <Input label="Amount received" required inputMode="decimal" autoComplete="off" className="text-base font-bold"
            icon={<IndianRupee size={15} />} value={form.paidAmount} error={errors.paidAmount}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setForm(f => ({ ...f, paidAmount: cleanAmount(e.target.value) }))} />
          {!errors.paidAmount && amount > 0 && amount <= left && (
            <p role="status" className="text-xs [color:var(--text-secondary)]">
              {amount === left ? 'This clears the EMI.' : <>
                Part payment. {fmtExact(balanceAfter(left, amount))} will still be due.{' '}
                <button type="button" className="font-semibold underline [color:var(--accent)]"
                  onClick={() => setForm(f => ({ ...f, paidAmount: String(left) }))}>
                  Collect the full amount
                </button>
              </>}
            </p>
          )}
        </div>

        {/* Payment mode: the kind first, then the exact mode only where there is a choice */}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs font-semibold mb-1.5 [color:var(--text-secondary)]">Paid by</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {MODE_GROUPS.map(g => (
              <ModeOption key={g.label} name="collect-group" checked={g === group} onSelect={() => setMode(g.modes[0])}>
                <g.Icon size={14} className="shrink-0" aria-hidden="true" /> {g.label}
              </ModeOption>
            ))}
          </div>
          {group.modes.length > 1 && (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${group.label} type`}>
              {group.modes.map(mode => (
                <ModeOption key={mode} name="collect-mode" checked={form.paymentMode === mode} onSelect={() => setMode(mode)}>
                  {modeLabel(mode)}
                </ModeOption>
              ))}
            </div>
          )}
        </fieldset>

        {/* Cash count */}
        {form.paymentMode === 'CASH' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold mb-1.5 [color:var(--text-secondary)]">Count the notes (optional)</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CASH_DENOMS.map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs font-semibold [color:var(--text-secondary)]">
                  <span className="w-11 shrink-0 text-right">{label}</span>
                  <input inputMode="numeric" autoComplete="off" aria-label={`${label} count`} placeholder="0" value={details[key] ?? ''}
                    onChange={e => setDetail(key, cleanCount(e.target.value))}
                    className="h-9 w-full min-w-0 rounded-lg border px-2 text-sm text-right outline-none focus:[border-color:var(--accent)] [border-color:var(--border)] [background:var(--form-field)] [color:var(--text-primary)]" />
                </label>
              ))}
            </div>
            {cashTotal > 0 && (
              <p role={errors.notes ? 'alert' : 'status'} className="flex items-center gap-1.5 text-xs font-semibold [color:var(--text-primary)]">
                {Math.abs(notesOff) <= 1
                  ? <><CheckCircle2 size={14} className="shrink-0 [color:var(--success)]" aria-hidden="true" /> Notes match: {fmtExact(cashTotal)}</>
                  : <><AlertTriangle size={14} className={`shrink-0 ${errors.notes ? '[color:var(--error)]' : '[color:var(--warning)]'}`} aria-hidden="true" />
                      Notes add up to {fmtExact(cashTotal)}, {notesOff > 0 ? 'short by' : 'over by'} {fmtExact(Math.abs(notesOff))}. Fix this to save.</>}
              </p>
            )}
          </fieldset>
        )}

        {/* The proof each mode needs. The rest stays out of the way. */}
        {(isTransfer || isBank) && (
          <Input label={isTransfer ? 'Transaction ID' : 'Transaction / UTR ID'} required maxLength={100} autoComplete="off"
            value={form.transactionId} error={errors.transactionId}
            onChange={e => setForm(f => ({ ...f, transactionId: e.target.value }))} />
        )}
        {isInstrument && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {detailInput('chequeNo', `${instrument} number`, { required: true, autoComplete: 'off' })}
            <DatePicker label={`${instrument} date`} required value={details.chequeDate ?? ''} error={errors.chequeDate}
              onChange={v => setDetail('chequeDate', v)} />

            <div className="sm:col-span-2">{detailInput('bankName', 'Bank name', { required: true })}</div>
          </div>
        )}
        {form.paymentMode !== 'CASH' && (
          <details className="text-sm [color:var(--text-secondary)]">
            <summary className="cursor-pointer text-xs font-semibold">More details (optional)</summary>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {isTransfer && <>
                {detailInput('payerName', 'Payer name')}
                {detailInput('payerMobile', 'Payer mobile', { inputMode: 'tel' })}
                {form.paymentMode === 'UPI' && detailInput('upiId', 'UPI ID')}
              </>}
              {isBank && <>
                {detailInput('referenceNo', 'Reference no')}
                {detailInput('senderBank', 'Sender bank')}
                {detailInput('senderAccount', 'Sender account')}
              </>}
              {isInstrument && <>
                {detailInput('bankBranch', 'Bank branch')}
                {detailInput('accountNo', 'Account number')}
                {detailInput('ifsc', 'IFSC code')}
              </>}
            </div>
          </details>
        )}

        <Input label="Remarks (optional)" maxLength={500} value={form.remarks}
          onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))} />

        <p className="text-xs [color:var(--text-muted)]">Saved with today&apos;s date, {format(new Date(), 'dd MMM yyyy')}.</p>
      </div>
    </Modal>
  )
}
