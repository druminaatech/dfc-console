'use client'
import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { emiApi } from '@/lib/apiService'
import { fmtExact } from '@/lib/emiCollect'
import { modeLabel } from '@/components/emi/CollectEmiModal'
import { toast } from '@/store/toastStore'

interface Props {
  /** An EMI with its payments loaded */
  emi: any
  onClose: () => void
  onReversed: () => void
}

/** For a bounced cheque or a wrong entry. Mount this only while reversing, so each opening starts clean. */
export function ReversePaymentModal({ emi, onClose, onReversed }: Props) {
  const payments: any[] = emi.payments ?? []
  const [paymentId, setPaymentId] = useState<string>(payments.length === 1 ? payments[0].id : '')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const chosen = payments.find(p => p.id === paymentId)

  async function handleReverse() {
    if (!paymentId) { toast.error('Choose a Payment', 'Choose the payment to reverse'); return }
    if (reason.trim().length < 5) { toast.error('Reason Needed', 'Enter a reason of at least 5 characters'); return }
    setSubmitting(true)
    try {
      await emiApi.reversePayment(paymentId, reason.trim())
      toast.success('Payment Reversed', `The money is owed again on EMI #${emi.emiNumber}`)
      onReversed()
      onClose()
    } catch (e: any) {
      toast.error('Could Not Reverse', e.message)
    } finally { setSubmitting(false) }
  }

  return (
    <Modal open onClose={onClose} title={`Reverse a payment on EMI #${emi.emiNumber}`} sheetOnMobile>
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 rounded-xl border p-3 text-sm [border-color:var(--border)]">
          {[
            ['EMI', `#${emi.emiNumber}`],
            ['Amount', chosen ? fmtExact(chosen.amount) : '—'],
            ['Date', chosen ? format(parseISO(chosen.paidAt), 'dd MMM yyyy') : '—'],
            ['Mode', chosen ? modeLabel(chosen.paymentMode) : '—'],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs [color:var(--text-secondary)]">{label}</dt>
              <dd className="font-semibold tabular-nums [color:var(--text-primary)]">{value}</dd>
            </div>
          ))}
        </dl>
        {payments.length > 1 && (
          <div role="radiogroup" aria-label="Payment to reverse" className="flex flex-col gap-2">
            {payments.map(p => (
              <button key={p.id} type="button" role="radio" aria-checked={paymentId === p.id} onClick={() => setPaymentId(p.id)}
                className="rounded-xl border px-3 py-2 text-left text-sm transition-colors"
                style={paymentId === p.id
                  ? { borderColor: 'var(--accent)', background: 'var(--accent-tint)' }
                  : { borderColor: 'var(--border)' }}>
                <span className="font-bold [color:var(--text-primary)]">{fmtExact(p.amount)}</span>
                <span className="[color:var(--text-secondary)]"> · {modeLabel(p.paymentMode)} · {format(parseISO(p.paidAt), 'dd MMM yyyy')}</span>
                {p.receiptNo && <span className="block text-xs [color:var(--text-muted)]">{p.receiptNo}{p.transactionId ? ` · Ref ${p.transactionId}` : ''}</span>}
              </button>
            ))}
          </div>
        )}
        {chosen?.receiptNo && payments.length === 1 && (
          <p className="text-xs [color:var(--text-muted)]">{chosen.receiptNo}{chosen.transactionId ? ` · Ref ${chosen.transactionId}` : ''}</p>
        )}
        <p className="text-sm [color:var(--text-secondary)]">
          The money goes back to being owed, a closed loan reopens, and the receipt is stamped REVERSED. This cannot be undone.
        </p>
        <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Example: Cheque bounced" />
        <div className="flex flex-col-reverse gap-3 pt-1 md:flex-row md:justify-end">
          <Button variant="outline" onClick={onClose} disabled={submitting} className="min-h-11 md:min-h-0">Keep payment</Button>
          <Button variant="danger" onClick={handleReverse} disabled={submitting} className="min-h-11 md:min-h-0">
            {submitting ? 'Reversing…' : 'Reverse payment'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
