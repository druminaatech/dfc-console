'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { AlertTriangle, CalendarClock, CheckCircle2, Phone } from 'lucide-react'
import { StandardTable } from '@/components/ui/StandardTable'
import { Button } from '@/components/ui/Button'
import { emiApi } from '@/lib/apiService'
import { amountLeft } from '@/lib/emiCollect'

const fmt = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

type Filter = 'all' | 'today' | 'overdue' | 'partial'

interface Props {
  /** Change this value to reload the list, e.g. after a collection is saved */
  refreshKey: number
  onCollect: (emi: any) => void
  onViewSchedule: (loan: any) => void
}

export function TodayEmiList({ refreshKey, onCollect, onViewSchedule }: Props) {
  const [emis, setEmis] = useState<any[]>([])
  const [collected, setCollected] = useState({ count: 0, amount: 0 })
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const res = await emiApi.getToday()
      setEmis(res?.emis ?? [])
      setCollected(res?.collectedToday ?? { count: 0, amount: 0 })
    } catch {
      setFailed(true)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load, refreshKey])

  const rows = useMemo(() => emis.map(emi => ({
    ...emi,
    customerName: emi.loan?.customer?.name ?? '—',
    phone: emi.loan?.customer?.phone ?? '',
    loanNo: emi.loan?.loanNo ?? '—',
    daysLate: differenceInCalendarDays(new Date(), parseISO(emi.dueDate)),
    left: amountLeft(emi),
  })), [emis])

  const groups: Record<Filter, typeof rows> = useMemo(() => ({
    all: rows,
    today: rows.filter(r => r.daysLate === 0),
    overdue: rows.filter(r => r.daysLate > 0),
    partial: rows.filter(r => r.status === 'PARTIAL'),
  }), [rows])

  const total = (list: typeof rows) => list.reduce((s, r) => s + r.left, 0)

  const cards = [
    { label: 'Due today', value: fmt(total(groups.today)), sub: `${groups.today.length} EMIs`, Icon: CalendarClock, color: 'var(--accent)' },
    { label: 'Overdue', value: fmt(total(groups.overdue)), sub: `${groups.overdue.length} EMIs`, Icon: AlertTriangle, color: '#ea580c' },
    { label: 'Collected today', value: fmt(collected.amount), sub: `${collected.count} payments`, Icon: CheckCircle2, color: '#16a34a' },
  ]

  const chips: Array<[Filter, string]> = [['all', 'All'], ['today', 'Due today'], ['overdue', 'Overdue'], ['partial', 'Part paid']]

  if (failed) {
    return (
      <div role="alert" className="rounded-2xl border p-10 flex flex-col items-center gap-3 text-center [background:var(--card)] [border-color:var(--border)]">
        <p className="text-sm font-semibold [color:var(--text-primary)]">Could not load today&apos;s EMIs</p>
        <Button variant="outline" onClick={load}>Try again</Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {cards.map(({ label, value, sub, Icon, color }) => (
          <div key={label} className="rounded-2xl border p-4 flex items-center gap-3 [background:var(--card)] [border-color:var(--border)] [box-shadow:var(--shadow-sm)]">
            <Icon size={20} style={{ color }} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide [color:var(--text-muted)]">{label}</p>
              <p className="text-xl md:text-[22px] font-bold leading-tight tabular-nums truncate [color:var(--text-primary)]">{loading ? '…' : value}</p>
              <p className="text-xs [color:var(--text-secondary)]">{loading ? ' ' : sub}</p>
            </div>
          </div>
        ))}
      </div>

      <StandardTable
        key={`${filter}-${groups[filter].length}`}
        data={groups[filter]}
        loading={loading}
        pageSize={25}
        searchValue={search}
        filters={
          <>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search customer, phone or loan no" aria-label="Search customer, phone or loan number"
              className="flex-1 min-w-[200px] max-w-sm rounded-lg border px-3 py-1.5 text-sm [background:var(--card)] [border-color:var(--border)] [color:var(--text-primary)]" />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter EMIs">
              {chips.map(([key, label]) => (
                <button key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}
                  className="rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={filter === key
                    ? { background: 'var(--accent-fill)', borderColor: 'var(--accent-fill)', color: '#fff' }
                    : { borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
                  {label} ({groups[key].length})
                </button>
              ))}
            </div>
          </>
        }
        columns={[
          {
            key: 'customerName', header: 'Customer',
            accessor: r => (
              <div className="min-w-[140px]">
                <p className="font-semibold">{r.customerName}</p>
                <p className="text-xs [color:var(--text-secondary)]">{r.phone || 'No phone'}</p>
              </div>
            ),
          },
          { key: 'loanNo', header: 'Loan No' },
          { key: 'emiNumber', header: 'EMI', sortable: false },
          { key: 'dueDate', header: 'Due Date', accessor: r => <span className="whitespace-nowrap">{format(parseISO(r.dueDate), 'dd MMM yyyy')}</span> },
          {
            key: 'daysLate', header: 'Status', sortable: false,
            accessor: r => (
              <div className="flex flex-wrap gap-1 min-w-[90px]">
                <span className="rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap"
                  style={r.daysLate > 0 ? { background: '#ffedd5', color: '#9a3412' } : { background: 'var(--accent-tint)', color: 'var(--accent)' }}>
                  {r.daysLate > 0 ? `${r.daysLate} ${r.daysLate === 1 ? 'day' : 'days'} late` : 'Due today'}
                </span>
                {r.status === 'PARTIAL' && (
                  <span className="rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap [background:#fef3c7] [color:#92400e]">Part paid</span>
                )}
              </div>
            ),
          },
          { key: 'left', header: 'To Collect', sortable: false, accessor: r => <span className="font-bold whitespace-nowrap">{fmt(r.left)}</span> },
          {
            key: 'actions', header: 'Action', sortable: false,
            accessor: r => (
              <div className="flex items-center gap-2 whitespace-nowrap">
                <button onClick={() => onCollect(r)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-white transition-opacity hover:opacity-85 [background:var(--accent-fill)]">
                  Collect
                </button>
                {r.phone && (
                  <a href={`tel:${r.phone}`} aria-label={`Call ${r.customerName}`} title="Call customer"
                    className="rounded-lg border p-1.5 transition-opacity hover:opacity-70 [border-color:var(--border)] [color:var(--text-secondary)]">
                    <Phone size={14} />
                  </a>
                )}
                <button onClick={() => onViewSchedule(r.loan)} className="text-xs font-semibold hover:underline [color:var(--accent)]">
                  View schedule
                </button>
              </div>
            ),
          },
        ]}
      />
    </div>
  )
}
