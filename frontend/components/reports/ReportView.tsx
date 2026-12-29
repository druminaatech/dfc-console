'use client'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { format, subDays } from 'date-fns'
import { CalendarRange, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ExportMenu } from '@/components/ui/ExportMenu'
import { useTableExport } from '@/hooks/useTableExport'
import { branchesApi } from '@/lib/apiService'
import { datePresets, firstOfMonthBefore, reportHeading } from '@/lib/reportHelpers'
import { useAuthStore } from '@/store/authStore'

export type ColType = 'money' | 'date' | 'datetime' | 'pct' | 'num' | 'text'
export interface Col {
  header: string; key: string; type?: ColType
  /** Makes the cell a link, for example from a loan number to its schedule */
  link?: (row: any) => string | null
}
export interface Extra {
  key: string; label: string; type: 'number' | 'text' | 'select'
  options?: { value: string; label: string }[]; default?: string; placeholder?: string
}
interface Props {
  title: string
  subtitle: string
  fetcher: (params: any) => Promise<any>
  /** Show a from/to date filter; the number is how many days back it starts (null = empty) */
  dateRange?: { defaultDays: number | null; monthStart?: boolean }
  /** Show a single-date filter (key `date`) instead of a range */
  singleDate?: boolean
  branch?: boolean
  extras?: Extra[]
  /** Show a search box (key `search`), searched on the server */
  searchPlaceholder?: string
  /** The server sends one page at a time. Exporting all still fetches every page. */
  paged?: boolean
  /** Do not call the API until these filter keys have a value */
  require?: string[]
  cards?: (d: any) => { label: string; value: number | string; type?: ColType }[]
  rows: (d: any) => any[]
  columns: Col[] | ((vals: Record<string, string>) => Col[])
  /** Values for a bold totals row, keyed like the columns */
  totals?: (d: any) => Record<string, any> | null
  /** Extra content between the cards and the table */
  aside?: (d: any) => React.ReactNode
  fileName: string
  emptyText?: string
  /** Shown when the report ran and found nothing */
  noDataText?: string
}

const PAGE_SIZE = 50

export const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n ?? 0)

/** Opens the loan's EMI schedule, where its payments can be seen and worked on. */
export const loanLink = (row: any) => (row.loanId ? `/emi/collection?loan=${row.loanId}` : null)

const show = (v: any, type: ColType = 'text') => {
  if (v === null || v === undefined || v === '') return '—'
  switch (type) {
    case 'money': return inr(Number(v))
    case 'pct':   return `${v}%`
    case 'num':   return new Intl.NumberFormat('en-IN').format(Number(v))
    case 'date':  { const d = new Date(v); return isNaN(d.getTime()) ? String(v) : format(d, 'dd MMM yyyy') }
    case 'datetime': { const d = new Date(v); return isNaN(d.getTime()) ? String(v) : format(d, 'dd MMM yyyy, hh:mm a') }
    default:      return String(v)
  }
}

const isNumeric = (t?: ColType) => t === 'money' || t === 'num' || t === 'pct'
const field = 'h-9 px-3 text-sm rounded-xl outline-none [background:var(--surface)] [color:var(--text-primary)] [border:1px_solid_var(--border)]'

export function ReportView(p: Props) {
  const now = new Date()
  const today = format(now, 'yyyy-MM-dd')
  const days = p.dateRange?.defaultDays
  const [from, setFrom] = useState(days == null ? '' : p.dateRange?.monthStart ? firstOfMonthBefore(now, days) : format(subDays(now, days), 'yyyy-MM-dd'))
  const [to, setTo] = useState(days == null ? '' : today)
  const [date, setDate] = useState(today)
  const [branchId, setBranchId] = useState('')
  const [branches, setBranches] = useState<any[]>([])
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((p.extras ?? []).map(e => [e.key, e.default ?? ''])))
  const [searchText, setSearchText] = useState('')
  const [search, setSearch] = useState('')
  const [pageOf, setPageOf] = useState({ key: '', page: 1 })
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)

  const user = useAuthStore(s => s.user)
  const canExport = useAuthStore(s => s.hasPermission('report.export'))
  // Everyone else always gets their own branch from the API, so a choice here would only mislabel the numbers
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN'
  const showBranch = !!p.branch && isAdmin

  useEffect(() => {
    if (!showBranch) return
    branchesApi.getAll().then((r: any) => setBranches(r?.branches ?? r?.data ?? (Array.isArray(r) ? r : []))).catch(() => {})
  }, [showBranch])

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 300)
    return () => clearTimeout(timer)
  }, [searchText])

  const filters = useMemo(() => ({
    ...(p.dateRange && { from: from || undefined, to: to || undefined }),
    ...(p.singleDate && { date }),
    ...(branchId && { branchId }),
    ...(search && { search }),
    ...Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== '')),
  }), [from, to, date, branchId, search, vals])

  // Any change of filter goes back to the first page
  const filterKey = JSON.stringify(filters)
  const page = pageOf.key === filterKey ? pageOf.page : 1
  const params = useMemo(() => (p.paged ? { ...filters, page, limit: PAGE_SIZE } : filters), [filters, page, p.paged])

  const ready = (p.require ?? []).every(k => (filters as any)[k])

  useEffect(() => {
    if (!ready) { setData(null); setLoading(false); return }
    // A slower, older reply must not overwrite the answer to the newest filter
    let current = true
    setLoading(true)
    setFailed(null)
    p.fetcher(params)
      .then((res: any) => { if (current) { setData(res); setLoadedAt(new Date()) } })
      .catch((e: any) => { if (current) { setData(null); setFailed(e.message || 'Please try again.') } })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [params, ready, attempt])

  const columns = typeof p.columns === 'function' ? p.columns(vals) : p.columns
  const rows = data ? p.rows(data) : []
  const cards = data && p.cards ? p.cards(data) : []
  const totals = data && p.totals ? p.totals(data) : null
  const pagination = p.paged ? data?.pagination : null
  const totalPages = pagination?.totalPages ?? 1

  const toExport = (list: any[]) =>
    list.map(r => Object.fromEntries(columns.map(c => [c.key, c.type === 'date' || c.type === 'datetime' ? show(r[c.key], c.type) : r[c.key]])))

  const branchLabel = showBranch
    ? branches.find((b: any) => b.id === branchId)?.name ?? 'All branches'
    : p.branch && user?.branchId ? 'Own branch' : undefined
  const chosen = (p.extras ?? []).flatMap(e => {
    const value = vals[e.key] ?? ''
    if (!value || value === (e.default ?? '')) return []
    return [`${e.label}: ${e.options?.find(o => o.value === value)?.label ?? value}`]
  })

  const { isExporting, handleExport } = useTableExport({
    fileName: p.fileName, // the export adds the date
    title: reportHeading(p.title, {
      from, to, date: p.singleDate ? date : undefined, branch: branchLabel, showsDates: !!p.dateRange,
      filters: [...chosen, ...(search ? [`Search: ${search}`] : [])],
    }),
    // Total only what the report itself totals on screen; a running balance must not be summed
    columns: columns.map(c => ({ header: c.header, key: c.key, total: totals?.[c.key] != null && (c.type === 'money' || c.type === 'num') })),
    fetchData: p.paged ? async () => {
      const all: any[] = []
      for (let n = 1; ; n++) {
        const res = await p.fetcher({ ...filters, page: n, limit: 200 })
        const batch = p.rows(res)
        all.push(...batch)
        if (!batch.length || !res?.pagination?.hasNext) break
      }
      return toExport(all)
    } : undefined,
  })

  const hasFilter = !!(from || to || branchId || searchText || Object.entries(vals).some(([k, v]) => v !== ((p.extras ?? []).find(e => e.key === k)?.default ?? '')))
  const clearFilters = () => {
    setFrom(''); setTo(''); setBranchId(''); setSearchText('')
    setVals(Object.fromEntries((p.extras ?? []).map(e => [e.key, e.default ?? ''])))
  }

  return (
    <>
      <PageHeader title={p.title} subtitle={p.subtitle} />

      <div className="rounded-2xl p-4 mb-5 flex flex-wrap items-center gap-3 [background:var(--card)] [border:1px_solid_var(--border)]">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center [background:var(--accent-tint)]"><CalendarRange size={15} className="[color:var(--accent)]" /></div>
          <span className="text-sm font-bold [color:var(--text-primary)]">Filters</span>
        </div>
        {p.dateRange && (<>
          <label className="flex items-center gap-2 text-xs font-semibold [color:var(--text-secondary)]">
            From <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={field} />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold [color:var(--text-secondary)]">
            To <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date shortcuts">
            {datePresets(now).map(d => {
              const active = from === d.from && to === d.to
              return (
                <button key={d.label} type="button" aria-pressed={active} onClick={() => { setFrom(d.from); setTo(d.to) }}
                  className="h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors"
                  style={active
                    ? { background: 'var(--accent-tint)', color: 'var(--accent)', border: '1px solid var(--accent)' }
                    : { color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
                  {d.label}
                </button>
              )
            })}
          </div>
        </>)}
        {p.singleDate && (
          <label className="flex items-center gap-2 text-xs font-semibold [color:var(--text-secondary)]">
            Date <input type="date" value={date} onChange={e => setDate(e.target.value)} className={field} />
          </label>
        )}
        {showBranch && (
          <select aria-label="Branch" value={branchId} onChange={e => setBranchId(e.target.value)} className={field}>
            <option value="">All branches</option>
            {branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        {(p.extras ?? []).map(e => (
          <label key={e.key} className="flex items-center gap-2 text-xs font-semibold [color:var(--text-secondary)]">
            {e.label}
            {e.type === 'select' ? (
              <select value={vals[e.key] ?? ''} onChange={ev => setVals(v => ({ ...v, [e.key]: ev.target.value }))} className={field}>
                {e.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input type={e.type} value={vals[e.key] ?? ''} placeholder={e.placeholder}
                onChange={ev => setVals(v => ({ ...v, [e.key]: ev.target.value }))} className={field} />
            )}
          </label>
        ))}
        {p.searchPlaceholder && (
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <Search size={14} className="shrink-0 [color:var(--text-muted)]" />
            <input type="search" aria-label="Search" placeholder={p.searchPlaceholder} value={searchText} onChange={e => setSearchText(e.target.value)} className={`${field} w-full`} />
          </div>
        )}
        {hasFilter && (
          <button onClick={clearFilters}
            className="h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1 [color:var(--text-secondary)] [border:1px_solid_var(--border)]">
            <X size={12} /> Clear
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          {loadedAt && <span className="text-xs [color:var(--text-secondary)]">Generated {format(loadedAt, 'dd MMM yyyy, hh:mm a')}</span>}
          {canExport && <ExportMenu isExporting={isExporting} onExport={(f, scope) => handleExport(f, toExport(rows), scope)} />}
        </div>
      </div>

      {cards.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {cards.map(c => (
            <div key={c.label} className="rounded-2xl p-5 [background:var(--card)] [border:1px_solid_var(--border)]">
              <p className="text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]">{c.label}</p>
              <p className="text-xl md:text-[22px] font-bold tabular-nums mt-1 [color:var(--text-primary)]">{loading ? '…' : show(c.value, c.type ?? 'text')}</p>
            </div>
          ))}
        </div>
      )}

      {data && p.aside?.(data)}

      <div className="rounded-2xl overflow-hidden [background:var(--card)] [border:1px_solid_var(--border)]">
        <div className="px-5 py-4 flex items-center justify-between [border-bottom:1px_solid_var(--border)]">
          <h3 className="text-sm font-bold [color:var(--text-primary)]">{p.title}</h3>
          <span className="text-xs px-2.5 py-1 rounded-full font-semibold [background:var(--accent-tint)] [color:var(--accent)]">
            {(() => { const n = pagination?.total ?? rows.length; return `${new Intl.NumberFormat('en-IN').format(n)} ${n === 1 ? 'row' : 'rows'}` })()}
          </span>
        </div>
        {failed ? (
          <div role="alert" className="py-16 flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-semibold [color:var(--text-primary)]">Could not load this report</p>
            <p className="text-xs [color:var(--text-secondary)]">{failed}. This does not mean there is no data.</p>
            <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>Try again</Button>
          </div>
        ) : loading ? (
          <div className="py-20 text-center text-sm [color:var(--text-secondary)]">Loading…</div>
        ) : !ready ? (
          <div className="py-20 text-center text-sm [color:var(--text-secondary)]">{p.emptyText ?? 'Fill in the filters above to see this report'}</div>
        ) : rows.length === 0 ? (
          <div className="py-20 text-center text-sm [color:var(--text-secondary)]">{p.noDataText ?? 'No data for the selected filters'}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="[background:var(--surface)] [border-bottom:1px_solid_var(--border)]">
                  {columns.map(c => (
                    <th key={c.key} className={`px-4 py-3 text-xs font-bold uppercase tracking-wide whitespace-nowrap [color:var(--text-secondary)] ${isNumeric(c.type) ? 'text-right' : 'text-left'}`}>{c.header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="[border-bottom:1px_solid_var(--border)]" style={{ background: i % 2 === 1 ? 'var(--surface)' : 'transparent' }}>
                    {columns.map(c => {
                      const href = c.link?.(r)
                      return (
                        <td key={c.key} className={`px-4 py-3 text-xs [color:var(--text-primary)] ${isNumeric(c.type) ? 'text-right font-semibold' : ''}`}>
                          {href ? <Link href={href} className="font-bold hover:underline [color:var(--accent)]">{show(r[c.key], c.type)}</Link> : show(r[c.key], c.type)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
              {totals && (
                <tfoot>
                  <tr className="[background:var(--surface)] [border-top:2px_solid_var(--border)]">
                    {columns.map((c, i) => (
                      <td key={c.key} className={`px-4 py-3 text-xs font-black [color:var(--text-primary)] ${isNumeric(c.type) ? 'text-right' : ''}`}>
                        {i === 0 && totals[c.key] === undefined ? (totalPages > 1 ? 'Total, all pages' : 'Total') : totals[c.key] === undefined ? '' : show(totals[c.key], c.type)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        {totalPages > 1 && !failed && (
          <div className="px-5 py-3 flex items-center justify-end gap-3 [border-top:1px_solid_var(--border)]">
            <span className="text-xs [color:var(--text-secondary)]">Page {page} of {totalPages}</span>
            <Button variant="ghost" size="sm" disabled={page <= 1 || loading} onClick={() => setPageOf({ key: filterKey, page: page - 1 })}>
              <ChevronLeft size={14} /> Previous
            </Button>
            <Button variant="ghost" size="sm" disabled={page >= totalPages || loading} onClick={() => setPageOf({ key: filterKey, page: page + 1 })}>
              Next <ChevronRight size={14} />
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
