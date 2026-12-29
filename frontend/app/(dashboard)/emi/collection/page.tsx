'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { AlertTriangle, IndianRupee, Loader2 } from 'lucide-react'
import { toast } from '@/store/toastStore'
import { useAuthStore } from '@/store/authStore'
import { emiApi, loansApi } from '@/lib/apiService'
import { amountLeft } from '@/lib/emiCollect'
import { INTERVALS, type Interval } from '@/lib/loanCalc'
import { LoanSearchPicker } from '@/components/emi/LoanSearchPicker'
import { TodayEmiList } from '@/components/emi/TodayEmiList'
import { CollectEmiModal } from '@/components/emi/CollectEmiModal'
import { ReversePaymentModal } from '@/components/emi/ReversePaymentModal'
import { LoanSchedule, displayStatus, fmt, isPaid } from '@/components/emi/LoanSchedule'

// Closed loans stay findable: the last payment on one can still bounce and need reversing.
// Written-off loans stay so money recovered later can still be collected.
const PICKER_STATUSES = 'DISBURSED,ACTIVE,OVERDUE,WRITTEN_OFF,COMPLETED,CLOSED'

const byDueDate = (a: any, b: any) => a.dueDate.localeCompare(b.dueDate)

const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

const penaltyStatus = (emi: any) =>
  emi.lateFee > 0 ? `Late fee of ${fmt(emi.lateFee)} added`
    : emi.lateFeeAppliedAt ? 'Late fee waived'
    : 'No late fee charged yet'

const card = 'rounded-[14px] border border-[var(--emi-border)] bg-[var(--emi-card)]'

export default function EMICollectionPage() {
  const [tab, setTab] = useState<'today' | 'loan'>('today')
  const [todayRefresh, setTodayRefresh] = useState(0)
  const [loan, setLoan] = useState<any | null>(null)
  const selectedLoan = loan ? String(loan.id) : ''
  const customer = loan?.customer ?? null
  const [loanEmis, setLoanEmis] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [collectModal, setCollectModal] = useState<any | null>(null)
  const [reverseEmi, setReverseEmi] = useState<any | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [receiptData, setReceiptData] = useState<Record<string, any>>({})

  const [waiveFeeEmi, setWaiveFeeEmi] = useState<any | null>(null)
  const [waiveFeeNote, setWaiveFeeNote] = useState('')
  const role = useAuthStore(s => s.user?.role)
  // UI convenience only: the API enforces the same roles and permission
  const canWaiveFee = ['SUPER_ADMIN', 'ADMIN', 'BRANCH_MANAGER', 'MANAGER'].includes(role ?? '')
  const canReverse = useAuthStore(s => s.hasPermission('payment.refund'))

  async function handleWaiveFee() {
    if (!waiveFeeEmi) return
    if (waiveFeeNote.trim().length < 5) { toast.error('Reason Needed', 'Enter a reason of at least 5 characters'); return }
    setSubmitting(true)
    try {
      await emiApi.waiveLateFee(waiveFeeEmi.id, waiveFeeNote.trim())
      toast.success('Late Fee Waived', `${fmt(waiveFeeEmi.lateFee)} removed from this EMI`)
      setWaiveFeeEmi(null)
      if (selectedLoan) fetchEmis(selectedLoan)
      setTodayRefresh(n => n + 1)
    } catch (e: any) {
      toast.error('Could Not Waive Fee', e.message)
    } finally { setSubmitting(false) }
  }

  const loadReceipt = useCallback(async (paymentId: string) => {
    if (receiptData[paymentId] !== undefined) return
    try {
      const data = await emiApi.getReceipt(paymentId)
      setReceiptData(prev => ({ ...prev, [paymentId]: data ?? null }))
    } catch {
      setReceiptData(prev => ({ ...prev, [paymentId]: null }))
    }
  }, [receiptData])

  const handleDownload = async (paymentId: string) => {
    setBusy(`download:${paymentId}`)
    try {
      await emiApi.downloadReceipt(paymentId)
    } catch (e: any) {
      toast.error('Download Failed', e.message)
    } finally { setBusy(null) }
  }

  const handleResend = async (paymentId: string) => {
    setBusy(`email:${paymentId}`)
    try {
      await emiApi.resendReceipt(paymentId)
      toast.success('Email Sent', 'Receipt email queued successfully')
      setReceiptData(prev => ({ ...prev, [paymentId]: undefined })) // force reload
    } catch (e: any) {
      toast.error('Email Failed', e.message)
    } finally { setBusy(null) }
  }

  // A report's loan number links here with ?loan=<id>
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('loan')
    if (!id) return
    setTab('loan')
    loansApi.getById(id).then(setLoan).catch((e: any) => toast.error('Could not open this loan', e.message))
  }, [])

  // Only the newest request may fill the table: after a quick switch from loan A to B,
  // A's slower reply would otherwise show A's installments under B's name
  const fetchSeq = useRef(0)
  const fetchEmis = useCallback(async (loanId: string) => {
    const seq = ++fetchSeq.current
    setLoading(true)
    setLoadError('')
    try {
      const data = await emiApi.getByLoan(loanId)
      if (seq === fetchSeq.current) setLoanEmis(Array.isArray(data) ? data : [])
    } catch (e: any) {
      if (seq !== fetchSeq.current) return
      setLoadError(e.message || 'The schedule could not be loaded')
      setLoanEmis([])
    } finally { if (seq === fetchSeq.current) setLoading(false) }
  }, [])

  useEffect(() => {
    setLoanEmis([]) // a different loan: never show the previous loan's rows while the new ones load
    if (selectedLoan) fetchEmis(selectedLoan)
  }, [selectedLoan, fetchEmis])

  const paidEmis         = loanEmis.filter(isPaid)
  const dueEmis          = loanEmis.filter(e => !isPaid(e))
  const totalCollected   = loanEmis.reduce((s, e) => s + (e.paidAmount ?? 0), 0)
  const totalOutstanding = dueEmis.reduce((s, e) => s + amountLeft(e), 0)
  const overdueEmis      = loanEmis.filter(e => displayStatus(e) === 'OVERDUE').sort(byDueDate)
  const oldestOverdue    = overdueEmis[0]
  const daysLate         = oldestOverdue ? differenceInCalendarDays(new Date(), parseISO(oldestOverdue.dueDate)) : 0
  const nextUpcoming     = dueEmis.filter(e => differenceInCalendarDays(parseISO(e.dueDate), new Date()) >= 0).sort(byDueDate)[0]
  const completionPct    = loanEmis.length ? Math.round((paidEmis.length / loanEmis.length) * 100) : 0
  const interval         = INTERVALS[loan?.repaymentInterval as Interval]

  const reload = () => {
    if (selectedLoan) fetchEmis(selectedLoan)
    setTodayRefresh(n => n + 1)
  }

  // Load receipt data when EMIs change (for PAID rows that have a payment)
  useEffect(() => {
    loanEmis.forEach(emi => {
      const pid = emi.payments?.[0]?.id
      if (isPaid(emi) && pid) loadReceipt(pid)
    })

  }, [loanEmis])

  const viewSchedule = (rowLoan: any) => {
    setLoan(rowLoan)
    setTab('loan')
  }

  return (
    <div className="flex flex-col gap-4 pb-10">

      {/* ── Header ── */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest [color:var(--accent)]">EMI Management</p>
        <h1 className="mt-0.5 text-2xl font-bold text-[var(--emi-text)]">Collection Center</h1>
      </div>

      {/* ── Tabs ── */}
      <div role="tablist" className="flex gap-6 border-b [border-color:var(--border)]">
        {([['today', "Today's EMIs"], ['loan', 'Find by Loan']] as const).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className="pb-2.5 -mb-px text-sm font-bold border-b-2 transition-colors"
            style={tab === key
              ? { color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-secondary)', borderColor: 'transparent' }}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'today' && (
        <TodayEmiList refreshKey={todayRefresh} onCollect={setCollectModal} onViewSchedule={viewSchedule} />
      )}

      {tab === 'loan' && !loan && <>
        <div className={`${card} flex flex-col gap-3 p-4`}>
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--emi-text-2)]">Select Loan</p>
          <LoanSearchPicker label="" loan={loan} onChange={setLoan} status={PICKER_STATUSES} />
        </div>
        <div className={`${card} flex flex-col items-center gap-4 p-16 text-center`}>
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl [background:var(--accent-tint)]">
            <IndianRupee size={28} className="[color:var(--accent)]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold text-[var(--emi-text)]">No loan selected</p>
            <p className="mt-1 text-sm text-[var(--emi-text-2)]">Search and select a disbursed loan above to view its EMI schedule</p>
          </div>
        </div>
      </>}

      {tab === 'loan' && loan && <>
        {/* ── Loan card ── */}
        <div className={`${card} flex flex-wrap items-center gap-x-8 gap-y-4 p-4`}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold [background:var(--accent-tint)] [color:var(--accent)]">
              {initials(customer?.name)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-[var(--emi-text)]">{customer?.name ?? '—'}</p>
              <p className="truncate text-sm text-[var(--emi-text-2)]">{[loan.loanNo, customer?.phone].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {[
              ['Loan amount', fmt(loan.amount ?? 0)],
              [interval ? `EMI (${interval.label})` : 'EMI', fmt(loan.emiAmount ?? 0)],
              ['Tenure', loan.tenure ? `${loan.tenure} months` : '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-[var(--emi-text-2)]">{label}</dt>
                <dd className="font-semibold tabular-nums text-[var(--emi-text)]">{value}</dd>
              </div>
            ))}
          </dl>
          <Button variant="outline" onClick={() => setLoan(null)} className="min-h-11 md:min-h-0">Change loan</Button>
        </div>

        {loading ? (
          <div role="status" className={`${card} flex items-center justify-center gap-2 py-16 text-sm text-[var(--emi-text-2)]`}>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading schedule…
          </div>
        ) : loadError ? (
          <div role="alert" className={`${card} flex flex-col items-center gap-3 py-12 text-center`}>
            <p className="text-sm font-semibold text-[var(--emi-text)]">The schedule could not be loaded</p>
            <p className="text-sm text-[var(--emi-text-2)]">{loadError}</p>
            <Button variant="outline" onClick={() => fetchEmis(selectedLoan)} className="min-h-11 md:min-h-0">Try again</Button>
          </div>
        ) : loanEmis.length === 0 ? (
          <div className={`${card} py-12 text-center text-sm text-[var(--emi-text-2)]`}>This loan has no installments yet.</div>
        ) : <>
          {/* ── Overdue banner ── */}
          {oldestOverdue && (
            <section aria-label="Overdue EMI"
              className="flex flex-wrap items-center gap-4 rounded-[14px] border border-[var(--emi-banner-border)] bg-[var(--emi-banner-bg)] p-4 text-[var(--emi-banner-text)]">
              <AlertTriangle size={22} className="shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-base font-semibold">
                  EMI {oldestOverdue.emiNumber} is {daysLate} {daysLate === 1 ? 'day' : 'days'} overdue
                </p>
                <p>{fmt(oldestOverdue.amount ?? 0)} was due on {format(parseISO(oldestOverdue.dueDate), 'dd MMM yyyy')} · {penaltyStatus(oldestOverdue)}</p>
                {overdueEmis.length > 1 && <p className="font-semibold">{overdueEmis.length} EMIs are overdue in total</p>}
              </div>
              <button type="button" onClick={() => setCollectModal(oldestOverdue)}
                className="h-11 w-full rounded-lg bg-[var(--accent-fill)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-fill-hover)] md:h-10 md:w-auto">
                Collect {fmt(amountLeft(oldestOverdue))}
              </button>
            </section>
          )}

          {/* ── Summary ── */}
          <div className={`${card} flex flex-col gap-4 p-5`}>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-[var(--emi-border)]">
              {[
                { label: 'Collected', value: fmt(totalCollected), sub: `${paidEmis.length} EMIs paid` },
                {
                  label: 'Outstanding', value: fmt(totalOutstanding),
                  sub: <>{dueEmis.length} EMIs left{overdueEmis.length > 0 && <span className="font-medium text-[var(--emi-overdue-label)]"> · {overdueEmis.length} overdue</span>}</>,
                },
                {
                  label: 'Next upcoming EMI', value: nextUpcoming ? format(parseISO(nextUpcoming.dueDate), 'dd MMM yyyy') : 'None',
                  sub: nextUpcoming ? `EMI ${nextUpcoming.emiNumber} · ${fmt(amountLeft(nextUpcoming))}` : 'No EMI due from today on',
                },
              ].map(({ label, value, sub }) => (
                <div key={label} className="flex min-w-0 flex-col gap-1 sm:px-5 sm:first:pl-0 sm:last:pr-0">
                  <dt className="text-sm font-medium text-[var(--emi-text-2)]">{label}</dt>
                  <dd className="truncate text-xl font-bold leading-7 tabular-nums text-[var(--emi-text)] md:text-[22px] md:leading-8">{value}</dd>
                  <dd className="text-sm text-[var(--emi-text-2)]">{sub}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-1.5">
              <div role="progressbar" aria-label="Installments recovered" aria-valuenow={completionPct} aria-valuemin={0} aria-valuemax={100}
                className="h-2.5 overflow-hidden rounded-full bg-[var(--emi-border)]">
                <div className="h-full rounded-full bg-[var(--emi-progress)] transition-[width] duration-700" style={{ width: `${completionPct}%` }} />
              </div>
              <p className="text-sm text-[var(--emi-text-2)]">{completionPct}% recovered</p>
            </div>
          </div>

          <LoanSchedule
            emis={loanEmis}
            canReverse={canReverse}
            canWaiveFee={canWaiveFee}
            receipts={receiptData}
            busy={busy}
            onCollect={setCollectModal}
            onReverse={setReverseEmi}
            onWaiveFee={emi => { setWaiveFeeEmi(emi); setWaiveFeeNote('') }}
            onDownload={handleDownload}
            onResend={handleResend}
          />
        </>}
      </>}

      {collectModal && (
        <CollectEmiModal emi={collectModal} customerName={customer?.name} loanNo={loan?.loanNo}
          onClose={() => setCollectModal(null)} onChanged={reload} />
      )}

      {reverseEmi && (
        <ReversePaymentModal emi={reverseEmi} onClose={() => setReverseEmi(null)} onReversed={reload} />
      )}

      {/* ── Waive Late Fee Modal ── */}
      <Modal open={!!waiveFeeEmi} onClose={() => setWaiveFeeEmi(null)} title={`Waive late fee on EMI #${waiveFeeEmi?.emiNumber}`}>
        <div className="flex flex-col gap-4">
          <p className="text-sm [color:var(--text-secondary)]">
            This removes the {fmt(waiveFeeEmi?.lateFee ?? 0)} late fee from this EMI and records your reason. The fee will not be charged again.
          </p>
          <Input label="Reason" value={waiveFeeNote} onChange={e => setWaiveFeeNote(e.target.value)} />
          <div className="flex gap-3 pt-1">
            <Button onClick={handleWaiveFee} disabled={submitting} className="flex-1">
              {submitting ? 'Saving…' : 'Waive Fee'}
            </Button>
            <Button variant="outline" onClick={() => setWaiveFeeEmi(null)}>Cancel</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
