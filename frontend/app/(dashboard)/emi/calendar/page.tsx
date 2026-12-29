'use client'
import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { LoanSearchPicker } from '@/components/emi/LoanSearchPicker'
import { CollectEmiModal } from '@/components/emi/CollectEmiModal'
import { format, parseISO, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameMonth } from 'date-fns'
import { ChevronLeft, ChevronRight, CalendarDays, CalendarCheck, Wallet, PiggyBank, AlertTriangle, Hourglass, Inbox, RefreshCw } from 'lucide-react'
import { emiApi } from '@/lib/apiService'

type Status = 'PAID' | 'PAID_LATE' | 'OVERDUE' | 'PENDING' | 'PARTIAL'

// dot: legend; pill: soft chip used in day cells, badges and the day list
const STATUS: Record<Status, { label: string; dot: string; pill: string }> = {
  OVERDUE:   { label: 'Overdue',   dot: 'bg-rose-400',    pill: 'bg-rose-100/80 text-rose-700' },
  PARTIAL:   { label: 'Partial',   dot: 'bg-amber-400',   pill: 'bg-amber-100/80 text-amber-700' },
  PENDING:   { label: 'Upcoming',  dot: 'bg-sky-400',     pill: 'bg-sky-100/80 text-sky-700' },
  PAID_LATE: { label: 'Paid late', dot: 'bg-violet-400',  pill: 'bg-violet-100/80 text-violet-700' },
  PAID:      { label: 'Paid',      dot: 'bg-emerald-400', pill: 'bg-emerald-100/80 text-emerald-700' },
}
const card = 'rounded-3xl bg-white shadow-[0_6px_24px_-8px_rgba(15,23,42,0.10)]'
const softBtn = 'inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-slate-700 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.12)] transition hover:bg-slate-50 disabled:opacity-50'
const ORDER: Status[] = ['OVERDUE', 'PARTIAL', 'PENDING', 'PAID_LATE', 'PAID']
const OPEN: Status[] = ['OVERDUE', 'PARTIAL', 'PENDING']
const FILTERS: { value: 'all' | Status; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'PENDING', label: 'Upcoming' }, { value: 'OVERDUE', label: 'Overdue' },
  { value: 'PARTIAL', label: 'Partial' }, { value: 'PAID', label: 'Paid' },
]
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n || 0)
const compact = (n: number) => (n >= 1e5 ? `₹${+(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${+(n / 1e3).toFixed(1)}K` : `₹${Math.round(n)}`)
const amountOf = (e: any) => Number(e.amount ?? e.emiAmount ?? 0)
const paidOf = (e: any) => Number(e.paidAmount ?? 0)

// An unpaid EMI from before today counts as overdue even if the nightly sweep has not marked it yet
function statusOf(e: any, todayKey: string): Status {
  const s = String(e.status ?? 'PENDING').toUpperCase() as Status
  if (!STATUS[s]) return 'PENDING'
  if ((s === 'PENDING' || s === 'PARTIAL') && format(parseISO(e.dueDate), 'yyyy-MM-dd') < todayKey) return 'OVERDUE'
  return s
}

export default function EMICalendarPage() {
  const [loan, setLoan] = useState<any | null>(null)
  const [emis, setEmis] = useState<any[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [currentMonth, setCurrentMonth] = useState(() => new Date())
  const [filter, setFilter] = useState<'all' | Status>('all')
  const [selected, setSelected] = useState<string | null>(() => format(new Date(), 'yyyy-MM-dd'))
  const [collect, setCollect] = useState<any | null>(null)

  const loanId = loan?.id
  const month = currentMonth.getMonth() + 1
  const year = currentMonth.getFullYear()
  const todayKey = format(new Date(), 'yyyy-MM-dd')

  // Only the newest request may fill the calendar (quick month or loan changes would otherwise show the wrong month)
  const fetchSeq = useRef(0)
  const fetchEmis = useCallback(async () => {
    const seq = ++fetchSeq.current
    setFailed(false)
    try {
      const data = await emiApi.getCalendar({ month, year, loanId })
      if (seq === fetchSeq.current) setEmis(Array.isArray(data) ? data : [])
    } catch {
      if (seq !== fetchSeq.current) return
      setFailed(true)
      setEmis([])
    }
  }, [month, year, loanId])
  useEffect(() => { fetchEmis() }, [fetchEmis])

  const goTo = (d: Date) => {
    setEmis(null)
    setCurrentMonth(d)
    setSelected(isSameMonth(d, new Date()) ? todayKey : null)
  }

  const rows = useMemo(() => (emis ?? []).map(e => ({ ...e, _status: statusOf(e, todayKey), _key: format(parseISO(e.dueDate), 'yyyy-MM-dd') })), [emis, todayKey])

  // Month totals ignore the status filter, so the tiles always describe the whole month
  const totals = useMemo(() => rows.reduce((t, e) => {
    const left = Math.max(0, amountOf(e) - paidOf(e))
    t.due += amountOf(e)
    t.collected += paidOf(e)
    if (e._status === 'OVERDUE') { t.overdue += left; t.overdueCount++ }
    if (OPEN.includes(e._status)) { t.left += left; t.leftCount++ }
    return t
  }, { due: 0, collected: 0, overdue: 0, overdueCount: 0, left: 0, leftCount: 0 }), [rows])

  const byDay = useMemo(() => {
    const map: Record<string, any[]> = {}
    rows.forEach(e => {
      if (filter !== 'all' && e._status !== filter && !(filter === 'PAID' && e._status === 'PAID_LATE')) return
      ;(map[e._key] ??= []).push(e)
    })
    Object.values(map).forEach(list => list.sort((a, b) => ORDER.indexOf(a._status) - ORDER.indexOf(b._status)))
    return map
  }, [rows, filter])

  const days = eachDayOfInterval({ start: startOfMonth(currentMonth), end: endOfMonth(currentMonth) })
  const startPad = getDay(startOfMonth(currentMonth))
  const dayList = selected ? byDay[selected] ?? [] : []
  const dayTotal = dayList.reduce((s, e) => s + amountOf(e), 0)
  const loading = emis === null

  const tiles = [
    { label: 'Due this month', value: totals.due, note: `${rows.length} EMIs`, icon: Wallet, bg: 'bg-violet-50', icon_: 'text-violet-600' },
    { label: 'Collected', value: totals.collected, note: totals.due ? `${Math.round((totals.collected / totals.due) * 100)}% of due` : '—', icon: PiggyBank, bg: 'bg-emerald-50', icon_: 'text-emerald-600' },
    { label: 'Overdue', value: totals.overdue, note: `${totals.overdueCount} EMIs past due`, icon: AlertTriangle, bg: 'bg-rose-50', icon_: 'text-rose-600' },
    { label: 'Still to collect', value: totals.left, note: `${totals.leftCount} EMIs open`, icon: Hourglass, bg: 'bg-sky-50', icon_: 'text-sky-600' },
  ]

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">EMI Calendar</h1>
          <p className="text-sm text-slate-500">See what falls due each day and collect from here.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex h-10 items-center rounded-full bg-white px-1 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.12)]">
            <button onClick={() => goTo(new Date(year, month - 2, 1))} aria-label="Previous month" className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"><ChevronLeft size={17} /></button>
            <span className="min-w-[9rem] text-center text-sm font-semibold text-slate-800" aria-live="polite">{format(currentMonth, 'MMMM yyyy')}</span>
            <button onClick={() => goTo(new Date(year, month, 1))} aria-label="Next month" className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"><ChevronRight size={17} /></button>
          </div>
          <button onClick={() => goTo(new Date())} disabled={isSameMonth(currentMonth, new Date()) && selected === todayKey} className={softBtn}>
            <CalendarCheck size={15} />Today
          </button>
        </div>
      </header>

      {failed && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl bg-rose-50 px-5 py-3 text-sm text-rose-700">
          Could not load EMIs for {format(currentMonth, 'MMMM yyyy')}.
          <button onClick={fetchEmis} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold shadow-sm"><RefreshCw size={14} />Retry</button>
        </div>
      )}

      {/* Month totals — pastel tiles */}
      <section aria-label="Month totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(t => (
          <div key={t.label} className={`rounded-3xl p-5 ${t.bg}`}>
            <span className={`flex h-10 w-10 items-center justify-center rounded-2xl bg-white/80 ${t.icon_}`}><t.icon size={18} aria-hidden /></span>
            <p className="mt-4 text-sm font-medium text-slate-600">{t.label}</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-800">{loading ? '…' : inr(t.value)}</p>
            <p className="text-xs text-slate-500">{loading ? ' ' : t.note}</p>
          </div>
        ))}
      </section>

      {/* Filters */}
      <section className={`${card} flex flex-col gap-4 p-5 lg:flex-row lg:items-end`}>
        <div className="flex-1">
          <LoanSearchPicker label="Loan" loan={loan} onChange={l => { setEmis(null); setLoan(l) }} placeholder="All loans — search to show one" />
        </div>
        <div role="radiogroup" aria-label="Status" className="inline-flex flex-wrap gap-1 rounded-full bg-slate-100/80 p-1">
          {FILTERS.map(f => (
            <button key={f.value} type="button" role="radio" aria-checked={filter === f.value} onClick={() => setFilter(f.value)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${filter === f.value ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {/* Calendar + day list */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1fr_360px]">
        <section aria-label={`${format(currentMonth, 'MMMM yyyy')} calendar`} className={`${card} p-3 sm:p-5`}>
          <div className="mb-2 grid grid-cols-7 gap-1.5 sm:gap-2">
            {WEEKDAYS.map(d => <div key={d} className="py-1 text-center text-xs font-medium text-slate-400">{d}</div>)}
          </div>
          <div className={`grid grid-cols-7 gap-1.5 sm:gap-2 ${loading ? 'animate-pulse' : ''}`}>
            {Array.from({ length: startPad }).map((_, i) => <div key={`pad-${i}`} aria-hidden />)}
            {days.map(day => {
              const key = format(day, 'yyyy-MM-dd')
              const list = byDay[key] ?? []
              const total = list.reduce((s, e) => s + amountOf(e), 0)
              const isToday = key === todayKey
              const isSel = key === selected
              const counts = ORDER.map(s => [s, list.filter(e => e._status === s).length] as const).filter(([, n]) => n)
              return (
                <button key={key} type="button" onClick={() => setSelected(key)} aria-pressed={isSel}
                  aria-label={`${format(day, 'EEEE d MMMM')}: ${list.length ? `${list.length} EMI${list.length > 1 ? 's' : ''}, ${inr(total)}` : 'nothing due'}`}
                  className={`flex min-h-[72px] flex-col items-start gap-1 rounded-2xl p-1.5 text-left transition sm:min-h-[96px] sm:p-2.5
                    ${isSel ? 'bg-[var(--accent-tint)]' : list.length ? 'bg-slate-50 hover:bg-slate-100' : 'hover:bg-slate-50'}
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]`}>
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold
                    ${isSel ? 'bg-[var(--accent-fill)] text-white shadow-sm' : isToday ? 'text-[var(--accent)] ring-2 ring-[var(--accent)]/40' : 'text-slate-600'}`}>
                    {format(day, 'd')}
                  </span>
                  {list.length > 0 && (
                    <>
                      <span className="hidden text-xs font-semibold tabular-nums text-slate-700 sm:block">{compact(total)}</span>
                      <span className="flex flex-wrap gap-1" aria-hidden>
                        {counts.map(([s, n]) => (
                          <span key={s} className={`rounded-full px-1.5 text-[11px] font-semibold leading-5 ${STATUS[s].pill}`}>{n}</span>
                        ))}
                      </span>
                    </>
                  )}
                </button>
              )
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-slate-500">
            {ORDER.map(s => <span key={s} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-full ${STATUS[s].dot}`} />{STATUS[s].label}</span>)}
            <span className="ml-auto text-slate-400">Amounts are EMI amounts, without late fees</span>
          </div>
        </section>

        {/* Day list */}
        <aside aria-live="polite" className={`${card} xl:sticky xl:top-4`}>
          {!selected ? (
            <div className="flex flex-col items-center px-6 py-14 text-center text-sm text-slate-500">
              <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><CalendarDays size={22} aria-hidden /></span>
              Pick a day to see its EMIs.
            </div>
          ) : (
            <>
              <header className="px-5 pb-3 pt-5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
                  {format(parseISO(selected), 'EEEE, d MMMM')}
                  {selected === todayKey && <span className="rounded-full bg-[var(--accent-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent)]">Today</span>}
                </h2>
                <p className="text-sm text-slate-500">{loading ? 'Loading…' : dayList.length ? `${dayList.length} EMI${dayList.length > 1 ? 's' : ''} · ${inr(dayTotal)}` : 'Nothing due'}</p>
              </header>
              {!loading && dayList.length === 0 ? (
                <div className="flex flex-col items-center px-6 pb-12 pt-6 text-center text-sm text-slate-500">
                  <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Inbox size={22} aria-hidden /></span>
                  {filter === 'all' ? 'No EMIs fall due on this day.' : 'No EMIs match this filter on this day.'}
                </div>
              ) : (
                <ul className="space-y-2 px-3 pb-3 xl:max-h-[calc(100vh-220px)] xl:overflow-y-auto">
                  {dayList.map(e => {
                    const st = STATUS[e._status as Status]
                    const left = Math.max(0, amountOf(e) - paidOf(e))
                    return (
                      <li key={e.id} className="flex items-start gap-3 rounded-2xl bg-slate-50 px-4 py-3.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-800">{e.loan?.customer?.name ?? '—'}</p>
                          <p className="text-xs text-slate-500">{e.loan?.loanNo ?? '—'} · EMI #{e.emiNumber ?? e.instNo ?? '—'}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${st.pill}`}>{st.label}</span>
                            {e._status === 'PARTIAL' || (e._status === 'OVERDUE' && paidOf(e) > 0)
                              ? <span className="text-xs text-slate-500">{inr(left)} left</span> : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-2">
                          <span className="text-sm font-semibold tabular-nums text-slate-800">{inr(amountOf(e))}</span>
                          {OPEN.includes(e._status) && (
                            <button onClick={() => setCollect(e)} className="rounded-full bg-[var(--accent-fill)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--accent-fill-hover)]">Collect</button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </aside>
      </div>

      {collect && <CollectEmiModal emi={collect} onClose={() => setCollect(null)} onChanged={fetchEmis} />}
    </div>
  )
}
