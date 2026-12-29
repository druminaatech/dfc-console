'use client'
import { useState, type ReactNode } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { Download, Mail, Loader2 } from 'lucide-react'
import { RowActions } from '@/components/ui/RowActions'
import { amountLeft } from '@/lib/emiCollect'
import { modeLabel } from '@/components/emi/CollectEmiModal'

// A past-due EMI can still be stored as PENDING, so work out what to show from the date.
export const displayStatus = (emi: any): string =>
  emi.status === 'PENDING' && differenceInCalendarDays(new Date(), parseISO(emi.dueDate)) > 0 ? 'OVERDUE' : emi.status

export const fmt = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

export const penaltyOf = (emi: any): number => (emi.lateFee ?? 0) + (emi.penaltyFee ?? 0)

export const isPaid = (emi: any) => emi.status === 'PAID' || emi.status === 'WAIVED'

// Upcoming = still owed and not yet late; partly paid EMIs belong here too
const isUpcoming = (emi: any) => !isPaid(emi) && displayStatus(emi) !== 'OVERDUE'

const LABELS: Record<string, string> = {
  OVERDUE: 'Overdue', PAID: 'Paid', PENDING: 'Upcoming', PARTIAL: 'Partially paid', WAIVED: 'Waived',
}

// Overdue, paid and upcoming get their colours; any other status stays neutral
const STYLES: Record<string, { row: string; label: string }> = {
  OVERDUE: { row: 'var(--emi-overdue-row)', label: 'bg-[var(--emi-overdue-label)] text-white' },
  PAID:    { row: 'var(--emi-paid-row)', label: 'bg-[var(--emi-paid-label)] text-white' },
  PENDING: { row: 'var(--emi-upcoming-row)', label: 'bg-[var(--emi-upcoming-label)] text-[var(--emi-upcoming-text)]' },
}
const NEUTRAL = { row: 'var(--emi-card)', label: 'border border-[var(--emi-border)] text-[var(--emi-text-2)]' }
const styleOf = (status: string) => STYLES[status] ?? NEUTRAL

const EMAIL_NOTE: Record<string, string> = {
  SENT: 'last email was sent', FAILED: 'last email failed', NO_EMAIL: 'customer has no email address',
}

type Filter = 'all' | 'overdue' | 'upcoming' | 'paid'
const FILTERS: Array<[Filter, string, (e: any) => boolean]> = [
  ['all', 'All', () => true],
  ['overdue', 'Overdue', e => displayStatus(e) === 'OVERDUE'],
  ['upcoming', 'Upcoming', isUpcoming],
  ['paid', 'Paid', isPaid],
]

interface Props {
  emis: any[]
  canReverse: boolean
  canWaiveFee: boolean
  /** Receipt details by payment id, for the email status */
  receipts: Record<string, any>
  /** "download:<paymentId>" or "email:<paymentId>" while that request runs */
  busy: string | null
  onCollect: (emi: any) => void
  onReverse: (emi: any) => void
  onWaiveFee: (emi: any) => void
  onDownload: (paymentId: string) => void
  onResend: (paymentId: string) => void
}

/** The installment table (768px and up) and its card version for phones. */
export function LoanSchedule({ emis, canReverse, canWaiveFee, receipts, busy, onCollect, onReverse, onWaiveFee, onDownload, onResend }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [showAllUpcoming, setShowAllUpcoming] = useState(false)
  const showPenalty = emis.some(e => penaltyOf(e) > 0)
  const rows = emis.filter(FILTERS.find(([key]) => key === filter)![2])

  const canCollect = (emi: any) => ['OVERDUE', 'PENDING', 'PARTIAL'].includes(emi.status)
  const canReverseEmi = (emi: any) => canReverse && emi.payments?.length > 0
  const canWaive = (emi: any) => canWaiveFee && emi.lateFee > 0 && canCollect(emi)
  const paymentOf = (emi: any) => emi.payments?.[0]
  const paymentText = (emi: any) => {
    const p = paymentOf(emi)
    const date = emi.paidDate ?? p?.paidAt
    const mode = p?.paymentMode ?? emi.paymentMode
    return [date && format(parseISO(date), 'dd MMM yyyy'), mode && modeLabel(mode)].filter(Boolean).join(', ') || '—'
  }

  const statusLabel = (emi: any) => {
    const s = displayStatus(emi)
    return (
      <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${styleOf(s).label}`}>
        {LABELS[s] ?? s}
      </span>
    )
  }

  const receiptButtons = (emi: any, big: boolean) => {
    const pid = paymentOf(emi).id
    const note = EMAIL_NOTE[receipts[pid]?.receiptEmailStatus]
    const emailLabel = `Email receipt for EMI ${emi.emiNumber}${note ? ` (${note})` : ''}`
    const size = big ? 'h-11 w-11' : 'h-9 w-9'
    const iconBtn = `inline-flex ${size} items-center justify-center rounded-lg border border-[var(--emi-border)] bg-[var(--emi-card)] text-[var(--accent)] transition-colors hover:bg-[var(--hover)] disabled:cursor-not-allowed disabled:opacity-50`
    return <>
      <button type="button" onClick={() => onDownload(pid)} disabled={busy === `download:${pid}`}
        aria-label={`Download receipt for EMI ${emi.emiNumber}`} title="Download receipt" className={iconBtn}>
        {busy === `download:${pid}` ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
      </button>
      <button type="button" onClick={() => onResend(pid)} disabled={busy === `email:${pid}`}
        aria-label={emailLabel} title={emailLabel} className={iconBtn}>
        {busy === `email:${pid}` ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
      </button>
    </>
  }

  const collectButton = (emi: any, big: boolean) => (
    <button type="button" onClick={() => onCollect(emi)}
      className={`${big ? 'h-11 flex-1' : 'h-9'} rounded-lg px-4 text-sm font-semibold transition-colors ${displayStatus(emi) === 'OVERDUE'
        ? 'bg-[var(--accent-fill)] text-white hover:bg-[var(--accent-fill-hover)]'
        : 'border border-[var(--emi-border)] bg-[var(--emi-card)] text-[var(--accent)] hover:bg-[var(--hover)]'}`}>
      Collect
    </button>
  )

  const tableActions = (emi: any) => (
    <div className="flex items-center justify-end gap-1.5">
      {canCollect(emi) ? collectButton(emi, false)
        : isPaid(emi) && paymentOf(emi) ? receiptButtons(emi, false)
        : null}
      <RowActions items={[
        { label: 'Reverse payment', danger: true, hidden: !canReverseEmi(emi), onClick: () => onReverse(emi) },
        { label: 'Waive late fee', hidden: !canWaive(emi), onClick: () => onWaiveFee(emi) },
      ]} />
    </div>
  )

  // Phones: no menus, every action is a full-size button
  const cardActions = (emi: any) => {
    const textBtn = 'h-11 rounded-lg border border-[var(--emi-border)] bg-[var(--emi-card)] px-4 text-sm font-semibold'
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {canCollect(emi) && collectButton(emi, true)}
        {isPaid(emi) && paymentOf(emi) && receiptButtons(emi, true)}
        {canWaive(emi) && <button type="button" onClick={() => onWaiveFee(emi)} className={`${textBtn} text-[var(--emi-text)]`}>Waive late fee</button>}
        {canReverseEmi(emi) && <button type="button" onClick={() => onReverse(emi)} className={`${textBtn} text-[var(--emi-overdue-label)]`}>Reverse payment</button>}
      </div>
    )
  }

  const card = (emi: any) => {
    const s = displayStatus(emi)
    const penalty = penaltyOf(emi)
    return (
      <li key={emi.id} className="flex flex-col gap-2 rounded-[14px] border border-[var(--emi-border)] p-4" style={{ background: styleOf(s).row }}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-[var(--emi-text)]">EMI {emi.emiNumber} · {format(parseISO(emi.dueDate), 'dd MMM yyyy')}</p>
          {statusLabel(emi)}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
          {[
            ['Amount', fmt(emi.amount ?? 0), ''],
            ['Paid', emi.paidAmount ? fmt(emi.paidAmount) : '—', s === 'PAID' ? 'text-[var(--emi-paid-amount)]' : ''],
            ['Balance', fmt(amountLeft(emi)), s === 'OVERDUE' ? 'text-[var(--emi-overdue-balance)]' : ''],
            ...(penalty > 0 ? [['Penalty', fmt(penalty), '']] : []),
          ].map(([label, value, tone]) => (
            <div key={label}>
              <dt className="text-xs text-[var(--emi-text-2)]">{label}</dt>
              <dd className={`font-semibold ${tone || 'text-[var(--emi-text)]'}`}>{value}</dd>
            </div>
          ))}
        </dl>
        {paymentOf(emi) && <p className="text-xs text-[var(--emi-text-2)]">Paid {paymentText(emi)}</p>}
        {cardActions(emi)}
      </li>
    )
  }

  const overdue = emis.filter(e => displayStatus(e) === 'OVERDUE')
  const upcoming = emis.filter(isUpcoming)
  const paid = emis.filter(isPaid)
  // A single overdue EMI is already in the banner; list it too only if it has actions the banner lacks
  const listOverdue = overdue.length > 1 || overdue.some(e => canWaive(e) || canReverseEmi(e))
  const group = (title: string, items: any[], total = items.length, extra?: ReactNode) => items.length > 0 && (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-[var(--emi-text-2)]">{title} ({total})</h3>
      <ul className="flex flex-col gap-3">{items.map(card)}</ul>
      {extra}
    </section>
  )

  const th = 'px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--emi-text-2)] whitespace-nowrap'
  const td = 'px-4 whitespace-nowrap'

  return (
    <div className="rounded-[14px] border border-[var(--emi-border)] bg-[var(--emi-card)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--emi-border)] px-5 py-4">
        <h2 className="text-lg font-semibold text-[var(--emi-text)]">Installment schedule</h2>
        <div role="group" aria-label="Show installments" className="hidden gap-2 md:flex">
          {FILTERS.map(([key, label, test]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
              className={`h-9 rounded-lg border px-3 text-sm font-semibold transition-colors ${filter === key
                ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-white'
                : 'border-[var(--emi-border)] bg-[var(--emi-card)] text-[var(--emi-text-2)] hover:bg-[var(--hover)]'}`}>
              {label} <span className="tabular-nums">{emis.filter(test).length}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 768px and up */}
      <div className="hidden overflow-x-auto md:block">
        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-[var(--emi-text-2)]">No {filter === 'all' ? '' : `${filter} `}installments.</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--emi-border)]">
                <th scope="col" className={`${th} text-left`}>EMI</th>
                <th scope="col" className={`${th} text-left`}>Due date</th>
                <th scope="col" className={`${th} text-right`}>Amount</th>
                <th scope="col" className={`${th} text-right`}>Paid</th>
                <th scope="col" className={`${th} text-right`}>Balance</th>
                {showPenalty && <th scope="col" className={`${th} text-right`}>Penalty</th>}
                <th scope="col" className={`${th} text-left`}>Status</th>
                <th scope="col" className={`${th} text-left`}>Payment</th>
                <th scope="col" className={`${th} text-right`}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(emi => {
                const s = displayStatus(emi)
                const penalty = penaltyOf(emi)
                return (
                  <tr key={emi.id} className="h-14 border-b border-[var(--emi-border)] text-[var(--emi-text)]" style={{ background: styleOf(s).row }}>
                    <td className={`${td} font-semibold tabular-nums`}>{emi.emiNumber}</td>
                    <td className={td}>{format(parseISO(emi.dueDate), 'dd MMM yyyy')}</td>
                    <td className={`${td} text-right tabular-nums`}>{fmt(emi.amount ?? 0)}</td>
                    <td className={`${td} text-right tabular-nums ${s === 'PAID' ? 'font-semibold text-[var(--emi-paid-amount)]' : ''}`}>
                      {emi.paidAmount ? fmt(emi.paidAmount) : '—'}
                    </td>
                    <td className={`${td} text-right tabular-nums ${s === 'OVERDUE' ? 'font-semibold text-[var(--emi-overdue-balance)]' : ''}`}>
                      {fmt(amountLeft(emi))}
                    </td>
                    {showPenalty && <td className={`${td} text-right tabular-nums`}>{penalty > 0 ? fmt(penalty) : '—'}</td>}
                    <td className={td}>{statusLabel(emi)}</td>
                    <td className={`${td} text-[var(--emi-text-2)]`}>{paymentText(emi)}</td>
                    <td className={td}>{tableActions(emi)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Phones */}
      <div className="flex flex-col gap-5 p-4 md:hidden">
        {listOverdue && group('Overdue', overdue)}
        {group('Upcoming', showAllUpcoming ? upcoming : upcoming.slice(0, 3), upcoming.length, upcoming.length > 3 && (
          <button type="button" onClick={() => setShowAllUpcoming(v => !v)} aria-expanded={showAllUpcoming}
            className="h-11 rounded-lg border border-[var(--emi-border)] text-sm font-semibold text-[var(--accent)]">
            {showAllUpcoming ? 'Show less' : `Show ${upcoming.length - 3} more`}
          </button>
        ))}
        {group('Paid', paid)}
      </div>
    </div>
  )
}
