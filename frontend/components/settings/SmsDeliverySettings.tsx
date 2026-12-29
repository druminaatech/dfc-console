'use client'
import { useState, useEffect, useCallback, type ReactNode } from 'react'
import {
  RefreshCw, RotateCcw, CheckCircle, AlertCircle, Search, FileText, ChevronLeft, ChevronRight,
  Inbox, Settings2, X, Copy, Check, Circle, Clock, Eye,
  Wallet, MessageSquare, Send, XCircle,
} from 'lucide-react'
import { apiClient } from '@/lib/apiClient'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { inputCls, primaryBtnCls, secondaryBtnCls } from './ui'

type Status = 'QUEUED' | 'ACCEPTED' | 'FAILED' | 'SKIPPED' | 'DRY_RUN'
type Mode = '' | 'live' | 'test'

interface SmsMessage {
  id: string
  templateKey: string
  recipient: string
  customerName: string | null
  status: Status
  providerRequestId: string | null
  attempts: number
  errorCode: string | null
  errorMessage: string | null
  queuedAt: string
  sentAt: string | null
}

interface SmsTemplateInfo {
  key: string
  variables: string[]
  text: string
  sensitive: boolean
  messageIdConfigured: boolean
}

interface SmsStatusInfo { enabled: boolean; dryRun: boolean; senderIdConfigured: boolean; apiKeyConfigured: boolean }

// Accepted = Fast2SMS took the request. There is no delivery receipt, so nothing here is green "delivered".
const STATUS_STYLE: Record<Status, { cls: string; dot: string; label: string }> = {
  QUEUED:   { cls: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', label: 'Queued' },
  ACCEPTED: { cls: 'bg-blue-50 text-blue-800 ring-blue-200', dot: 'bg-blue-500', label: 'Accepted by provider' },
  FAILED:   { cls: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-500', label: 'Failed' },
  SKIPPED:  { cls: 'bg-slate-100 text-slate-600 ring-slate-200', dot: 'bg-slate-400', label: 'Skipped' },
  DRY_RUN:  { cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200', dot: 'bg-indigo-500', label: 'Test (not sent)' },
}
const smallBtn = `${secondaryBtnCls} h-9! px-3! gap-1.5`
const LIVE_STATUSES: Status[] = ['QUEUED', 'ACCEPTED', 'FAILED', 'SKIPPED']

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
const fmtTime = (d: string | null) => (d ? new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '')
const fmtFull = (d: string | null) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : '—')
const pretty = (k: string) => k.toLowerCase().split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

// A queued row that already has an error is waiting for an automatic retry.
const isRetrying = (r: SmsMessage) => r.status === 'QUEUED' && !!r.errorCode

function retryState(r: SmsMessage): { ok: boolean; reason: string } {
  if (isRetrying(r)) return { ok: false, reason: 'Automatic retry is already scheduled' }
  if (r.status === 'QUEUED') return { ok: false, reason: 'Still waiting to be sent' }
  if (r.status !== 'FAILED') return { ok: false, reason: 'Only failed messages can be retried' }
  if (r.templateKey === 'OTP' || r.templateKey === 'EMPLOYEE_CREDENTIALS') return { ok: false, reason: 'Sensitive messages cannot be re-sent' }
  return { ok: true, reason: '' }
}

// Table shows only the last 4 digits; the full number stays in the details drawer.
const mask = (n: string) => (n.length > 4 ? `${'•'.repeat(n.length - 4)}${n.slice(-4)}` : n)

function Recipient({ r }: { r: SmsMessage }) {
  return (
    <>
      <div className={r.customerName ? 'font-medium text-slate-800' : 'text-slate-500 italic'}>{r.customerName || 'Unknown recipient'}</div>
      <div className="text-xs text-slate-500 font-mono">{mask(r.recipient)}</div>
    </>
  )
}

function StatusPill({ r }: { r: SmsMessage }) {
  if (isRetrying(r)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ring-1 bg-amber-50 text-amber-800 ring-amber-200">
        <Clock size={12} /> Retry scheduled
      </span>
    )
  }
  const s = STATUS_STYLE[r.status]
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ring-1 ${s.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />{s.label}
    </span>
  )
}

/** Plain-language summary; raw codes live in the details drawer. */
function summary(r: SmsMessage): string {
  if (isRetrying(r)) return `Attempt ${r.attempts} didn't go through. Retrying automatically.`
  switch (r.status) {
    case 'ACCEPTED': return 'Handed to Fast2SMS. Handset delivery is not confirmed.'
    case 'FAILED': if (r.errorMessage) return r.errorMessage.slice(0, 90); return r.attempts > 1 ? `Failed after ${r.attempts} attempts.` : 'Could not be sent.'
    case 'DRY_RUN': return 'Test mode. Nothing was sent.'
    case 'SKIPPED': return 'Not sent (for example, customer opted out or EMI already paid).'
    default: return 'Waiting to be sent.'
  }
}

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/40" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}
        className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">{children}</div>
      </aside>
    </div>
  )
}

function CopyField({ label, value }: { label: string; value: string | null }) {
  const [done, setDone] = useState(false)
  if (!value) return null
  return (
    <div>
      <div className="text-xs text-slate-500 mb-1">{label}</div>
      <div className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-100">
        <code className="flex-1 text-xs text-slate-700 break-all">{value}</code>
        <button aria-label={`Copy ${label}`} className="p-1 text-slate-400 hover:text-slate-700"
          onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }).catch(() => {}) }}>
          {done ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
    </div>
  )
}

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm py-2 border-b border-slate-100 last:border-0">
    <span className="text-slate-500">{k}</span><span className="text-slate-800 text-right">{v}</span>
  </div>
)

export default function SmsDeliverySettings() {
  const { token } = useAuthStore()
  const [view, setView] = useState<'history' | 'templates'>('history')
  const [rows, setRows] = useState<SmsMessage[]>([])
  const [templates, setTemplates] = useState<SmsTemplateInfo[]>([])
  const [info, setInfo] = useState<SmsStatusInfo | null>(null)
  const [wallet, setWallet] = useState<{ available: boolean; balance?: number; smsCount?: number | null; reason?: string } | null>(null)
  const [counts, setCounts] = useState<Partial<Record<Status, number>>>({})
  const [status, setStatus] = useState('')
  const [mode, setMode] = useState<Mode>('live') // live by default so test rows aren't mistaken for customer messages
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [selected, setSelected] = useState<SmsMessage | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const showToast = (msg: string, ok = true) => (ok ? toast.success(msg) : toast.error(msg))

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // counts ignore `mode` so the KPI cards stay stable when one is selected
      const base = new URLSearchParams()
      if (search.trim()) base.set('search', search.trim())
      if (from) base.set('from', new Date(`${from}T00:00:00`).toISOString())
      if (to) base.set('to', new Date(`${to}T23:59:59.999`).toISOString())
      const list = new URLSearchParams(base)
      if (mode) list.set('mode', mode)
      list.set('page', String(page)); list.set('limit', '20')
      if (status) list.set('status', status)
      const [hist, cnt, tpl, st, wal]: any[] = await Promise.all([
        apiClient.get(`/sms/history?${list}`, token ?? undefined),
        apiClient.get(`/sms/counts?${base}`, token ?? undefined),
        apiClient.get('/sms/templates', token ?? undefined),
        apiClient.get('/sms/status', token ?? undefined),
        apiClient.get('/sms/wallet', token ?? undefined).catch(() => null),
      ])
      setWallet(wal?.data ?? null)
      setRows(hist.data || [])
      setTotal(hist.meta?.pagination?.total ?? (hist.data || []).length)
      setTotalPages(hist.meta?.pagination?.totalPages || 1)
      setCounts(cnt.data || {})
      setTemplates(tpl.data || [])
      setInfo(st.data || null)
    } catch (e: any) {
      showToast(e.message || 'Failed to load SMS data', false)
    } finally {
      setLoading(false)
    }
  }, [token, page, status, mode, search, from, to])
  useEffect(() => { load() }, [load])

  async function retry(id: string) {
    setRetrying(id)
    try {
      await apiClient.post(`/sms/${id}/retry`, {}, token ?? undefined)
      showToast('SMS re-queued')
      setSelected(null)
      load()
    } catch (e: any) {
      showToast(e.message || 'Retry failed', false)
    } finally {
      setRetrying(null)
    }
  }

  const unmapped = templates.filter(t => !t.messageIdConfigured)
  const checklist = info ? [
    { done: info.apiKeyConfigured, label: 'API key', hint: 'Set FAST2SMS_API_KEY in backend/.env', env: 'FAST2SMS_API_KEY' },
    { done: info.senderIdConfigured, label: 'Sender ID', hint: 'Set your DLT-approved sender ID', env: 'FAST2SMS_SENDER_ID' },
    { done: templates.length > 0 && unmapped.length === 0, label: 'Template mapping', hint: unmapped.length ? `${unmapped.length} of ${templates.length} templates have no Message ID` : 'Map each DLT template to its Fast2SMS Message ID', env: 'FAST2SMS_MSG_<TEMPLATE>' },
    { done: info.enabled, label: 'Service activation', hint: 'Turn the service on', env: 'FAST2SMS_ENABLED=true' },
  ] : []
  const incomplete = checklist.filter(c => !c.done)

  // The list only has masked numbers; the detail call returns the full one to settings.update (and audits it)
  const openDetails = (r: SmsMessage) => {
    setSelected(r)
    apiClient.get<{ data: SmsMessage }>(`/sms/${r.id}`, token ?? undefined)
      .then(d => setSelected(prev => (prev?.id === r.id ? { ...prev, ...d.data } : prev)))
      .catch(() => {})
  }

  const ViewBtn = ({ r }: { r: SmsMessage }) => (
    <button onClick={() => openDetails(r)} className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)] hover:underline">
      <Eye size={14} /> Details
    </button>
  )

  const statusFilters: Array<[string, string, number | undefined]> = [
    ['', 'All', Object.entries(counts).filter(([k]) => mode === 'test' ? k === 'DRY_RUN' : mode === 'live' ? k !== 'DRY_RUN' : true).reduce((a, [, v]) => a + (v || 0), 0)],
    ...(mode === 'test' ? [] : LIVE_STATUSES.map((s): [string, string, number | undefined] => [s, STATUS_STYLE[s].label, counts[s] ?? 0])),
  ]

  const live = LIVE_STATUSES.reduce((a, s) => a + (counts[s] || 0), 0)
  const accepted = counts.ACCEPTED || 0
  const failed = counts.FAILED || 0
  // Skipped and Test runs stay available as filters only.
  const kpis: Array<{ label: string; value: number; sub: string; icon: typeof Send; tone: string; apply: { mode: Mode; status: string } }> = [
    { label: 'Live messages', value: live, sub: 'All live messages', icon: MessageSquare, tone: 'bg-[var(--accent-tint-md)] text-[var(--accent)]', apply: { mode: 'live', status: '' } },
    { label: 'Accepted by provider', value: accepted, sub: 'Handset delivery not confirmed', icon: Send, tone: 'bg-blue-50 text-blue-600', apply: { mode: 'live', status: 'ACCEPTED' } },
    { label: 'Queued', value: counts.QUEUED || 0, sub: 'Waiting or retrying', icon: Clock, tone: 'bg-amber-50 text-amber-600', apply: { mode: 'live', status: 'QUEUED' } },
    { label: 'Failed', value: failed, sub: failed ? 'Needs attention' : 'No failures', icon: XCircle, tone: 'bg-red-50 text-red-600', apply: { mode: 'live', status: 'FAILED' } },
  ]
  const lowBalance = wallet?.available && (wallet.balance ?? 0) < 100

  const filtersOn = !!(search || from || to || mode !== 'live' || status)

  return (
    <div className="space-y-5 pb-24">
      {/* 1. Connection status + actions */}
      {info ? (
        <section aria-label="Connection status" className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3">
          <div className="flex flex-1 flex-wrap items-center gap-2 text-xs font-medium">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ring-1 ${info.enabled ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-600 ring-slate-200'}`}>
              <span className={`h-2 w-2 rounded-full ${info.enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />SMS {info.enabled ? 'enabled' : 'off'}
            </span>
            <span className={`rounded-full px-2.5 py-1 ring-1 ${info.dryRun ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : 'bg-slate-50 text-slate-700 ring-slate-200'}`}>{info.dryRun ? 'Test mode · nothing sent' : 'Live mode'}</span>
            <span className={`rounded-full px-2.5 py-1 ring-1 ${info.apiKeyConfigured ? 'bg-slate-50 text-slate-700 ring-slate-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>{info.apiKeyConfigured ? 'Provider connected' : 'API key missing'}</span>
            <span className={`rounded-full px-2.5 py-1 ring-1 ${info.senderIdConfigured ? 'bg-slate-50 text-slate-700 ring-slate-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>Sender ID {info.senderIdConfigured ? 'set' : 'not set'}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ring-1 ${lowBalance ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-50 text-slate-700 ring-slate-200'}`}>
              <Wallet size={13} aria-hidden />
              {wallet?.available
                ? <>₹{(wallet.balance ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{lowBalance && ' · low, recharge soon'}</>
                : wallet ? 'Balance unavailable' : 'Balance …'}
            </span>
          </div>
          <div className="flex gap-2">
            <button onClick={load} className={smallBtn}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
            <button onClick={() => setSetupOpen(true)} className={`${primaryBtnCls} h-9! px-3!`}><Settings2 size={15} />Configure SMS</button>
          </div>
        </section>
      ) : (
        <div className="h-14 animate-pulse rounded-xl bg-slate-100" aria-busy="true" />
      )}

      {/* 2. Setup checklist */}
      {info && incomplete.length > 0 && (
        <section aria-label="SMS setup" className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertCircle size={18} aria-hidden />SMS setup incomplete</p>
            <span className="text-xs font-medium text-amber-800">{checklist.length - incomplete.length} of {checklist.length} done</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-amber-100" aria-hidden>
            <div className="h-full rounded-full bg-amber-500" style={{ width: `${((checklist.length - incomplete.length) / checklist.length) * 100}%` }} />
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {checklist.map(c => (
              <li key={c.label} className="flex items-center justify-between gap-3 rounded-lg border border-amber-100 bg-white px-3 py-2">
                <span className="flex items-center gap-2 text-sm text-slate-700">
                  {c.done ? <CheckCircle size={16} className="text-emerald-600" aria-label="Done" /> : <Circle size={16} className="text-amber-500" aria-label="To do" />}
                  {c.label}
                </span>
                {!c.done && (
                  c.label === 'Template mapping'
                    ? <button onClick={() => setView('templates')} className="text-xs font-medium text-[var(--accent)] hover:underline">Map templates</button>
                    : <button onClick={() => setSetupOpen(true)} className="text-xs font-medium text-[var(--accent)] hover:underline">
                        {c.label === 'API key' ? 'Add API key' : c.label === 'Sender ID' ? 'Set sender ID' : 'How to enable'}
                      </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 3. Summary tiles: click to filter the history table */}
      <section aria-label="Delivery summary" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map(k => {
          const active = k.apply.mode === mode && k.apply.status === status && view === 'history'
          return (
            <button key={k.label} onClick={() => { setPage(1); setMode(k.apply.mode); setStatus(k.apply.status); setView('history') }}
              aria-pressed={active}
              className={`flex items-center gap-3 rounded-xl border bg-white p-4 text-left transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${
                active ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-slate-200'}`}>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${k.tone}`}><k.icon size={20} aria-hidden /></span>
              <span className="min-w-0">
                <span className="block text-xl md:text-[22px] font-bold tabular-nums text-slate-900">{loading && !rows.length ? '…' : k.value.toLocaleString('en-IN')}</span>
                <span className="block text-xs font-medium text-slate-500">{k.label}</span>
                <span className="block truncate text-xs text-slate-400">{k.sub}</span>
              </span>
            </button>
          )
        })}
      </section>

      {/* 4. Main card: view switch, filters, table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3">
          <div role="tablist" aria-label="SMS views" className="inline-flex rounded-lg bg-slate-100 p-1">
            {([['history', 'Delivery history', Inbox], ['templates', 'Template mappings', FileText]] as const).map(([v, label, Icon]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${
                  view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                <Icon size={15} aria-hidden />{label}
                {v === 'templates' && unmapped.length > 0 && <span className="rounded-full bg-red-100 px-1.5 text-xs font-semibold text-red-700">{unmapped.length} missing</span>}
              </button>
            ))}
          </div>
          {view === 'history' && filtersOn && (
            <button onClick={() => { setPage(1); setSearch(''); setFrom(''); setTo(''); setMode('live'); setStatus('') }} className="text-sm font-medium text-[var(--accent)] hover:underline">Clear filters</button>
          )}
        </div>

        {view === 'history' ? (
          <>
            {/* Filters */}
            <div className="space-y-3 border-b border-slate-100 bg-slate-50/60 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input value={search} onChange={e => { setPage(1); setSearch(e.target.value) }} placeholder="Search mobile number" aria-label="Search mobile number"
                    className={`${inputCls} h-9! pl-9`} />
                </div>
                <input type="date" value={from} max={to || undefined} onChange={e => { setPage(1); setFrom(e.target.value) }} aria-label="From date" className={`${inputCls} h-9! sm:w-auto`} />
                <span className="text-sm text-slate-400">to</span>
                <input type="date" value={to} min={from || undefined} onChange={e => { setPage(1); setTo(e.target.value) }} aria-label="To date" className={`${inputCls} h-9! sm:w-auto`} />
                <select value={mode} onChange={e => { setPage(1); setStatus(''); setMode(e.target.value as Mode) }} aria-label="Mode" className={`${inputCls} h-9! sm:w-auto`}>
                  <option value="live">Live only</option>
                  <option value="test">Test only</option>
                  <option value="">Live &amp; test</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
                {statusFilters.map(([v, label, n]) => (
                  <button key={v} onClick={() => { setPage(1); setStatus(v) }} aria-pressed={status === v}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      status === v ? 'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}>
                    {label} <span className={status === v ? 'text-white/80' : 'text-slate-400'}>{n ?? 0}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    {['Message', 'Recipient', 'Created', 'Status', 'Attempts', ''].map(h => (
                      <th key={h || 'action'} scope="col" className={`px-4 py-2.5 font-medium whitespace-nowrap ${h === 'Attempts' ? 'text-center' : ''}`}>{h || <span className="sr-only">Action</span>}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(r => (
                    <tr key={r.id} onClick={() => openDetails(r)} className="cursor-pointer align-middle hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{pretty(r.templateKey)}</div>
                        <div className="max-w-[280px] text-xs text-slate-500">{summary(r)}</div>
                      </td>
                      <td className="px-4 py-3"><Recipient r={r} /></td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="text-slate-700">{fmtDate(r.queuedAt)}</div>
                        <div className="text-xs text-slate-500">{fmtTime(r.queuedAt)}</div>
                      </td>
                      <td className="px-4 py-3"><StatusPill r={r} /></td>
                      <td className="px-4 py-3 text-center tabular-nums text-slate-700">{r.attempts}</td>
                      <td className="px-4 py-3 text-right" onClick={e => e.stopPropagation()}><ViewBtn r={r} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="divide-y divide-slate-100 md:hidden">
              {rows.map(r => (
                <div key={r.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-900">{pretty(r.templateKey)}</div>
                      <div className="text-xs text-slate-500">{fmtFull(r.queuedAt)}</div>
                    </div>
                    <StatusPill r={r} />
                  </div>
                  <Recipient r={r} />
                  <div className="text-xs text-slate-500">{summary(r)}</div>
                  <ViewBtn r={r} />
                </div>
              ))}
            </div>

            {rows.length === 0 && (
              <div className="px-4 py-14 text-center">
                {loading ? (
                  <div className="mx-auto max-w-md space-y-2" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}</div>
                ) : (
                  <>
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Inbox size={22} aria-hidden /></div>
                    <p className="font-medium text-slate-700">No messages found</p>
                    <p className="text-sm text-slate-500">{filtersOn ? 'Try clearing the filters.' : 'Messages appear here once SMS is enabled and a notification is triggered.'}</p>
                  </>
                )}
              </div>
            )}

            {/* Result count + pages */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
              <span>{total === 0 ? '0 messages' : `Showing ${(page - 1) * 20 + 1}–${(page - 1) * 20 + rows.length} of ${total} messages`}</span>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className={`${smallBtn} disabled:opacity-40`}><ChevronLeft size={16} />Previous</button>
                <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className={`${smallBtn} disabled:opacity-40`}>Next<ChevronRight size={16} /></button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    {['Template', 'Message text', 'Variables', 'Status'].map(h => <th key={h} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {templates.map(t => (
                    <tr key={t.key} className="align-top hover:bg-slate-50/60">
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-medium text-slate-900">{pretty(t.key)}</div>
                        <div className="font-mono text-xs text-slate-400">{t.key}</div>
                        {t.sensitive && <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Sensitive · never stored</span>}
                      </td>
                      <td className="max-w-md px-4 py-3 leading-relaxed text-slate-600">{t.text}</td>
                      <td className="px-4 py-3">
                        <div className="flex max-w-[240px] flex-wrap gap-1.5">
                          {t.variables.map((v, j) => <span key={v} className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">{j + 1}. {v}</span>)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${
                          t.messageIdConfigured ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>
                          {t.messageIdConfigured ? <CheckCircle size={12} aria-hidden /> : <AlertCircle size={12} aria-hidden />}
                          {t.messageIdConfigured ? 'Mapped' : 'Message ID missing'}
                        </span>
                        {!t.messageIdConfigured && (
                          <div className="mt-1.5 max-w-[220px] text-xs text-slate-500">Set <code className="break-all rounded bg-slate-100 px-1">FAST2SMS_MSG_{t.key}</code> (Fast2SMS → DLT Manager).</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {templates.length === 0 && !loading && <p className="py-10 text-center text-sm text-slate-500">No templates configured.</p>}
          </>
        )}
      </section>

      {/* Message details drawer */}
      {selected && (
        <Drawer title="Message details" onClose={() => setSelected(null)}>
          <div className="flex items-center justify-between">
            <div className="font-semibold text-slate-800">{pretty(selected.templateKey)}</div>
            <StatusPill r={selected} />
          </div>
          <p className="text-sm text-slate-600">{summary(selected)}</p>
          {selected.status === 'ACCEPTED' && (
            <div className="text-xs p-3 rounded-lg bg-blue-50 text-blue-800">
              Fast2SMS accepted this request. Final delivery to the handset isn&apos;t reported back, so it can&apos;t be shown as delivered.
            </div>
          )}
          <div>
            <Row k="Recipient" v={selected.customerName ? `${selected.customerName} · ${selected.recipient}` : selected.recipient} />
            <Row k="Queued" v={fmtFull(selected.queuedAt)} />
            <Row k="Accepted by provider" v={fmtFull(selected.sentAt)} />
            <Row k="Attempts" v={selected.attempts} />
          </div>
          <CopyField label="Provider request ID" value={selected.providerRequestId} />
          <CopyField label="Message ID" value={selected.id} />
          {selected.errorCode && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Technical error</div>
              <CopyField label="Error code" value={selected.errorCode} />
              <CopyField label="Provider message" value={selected.errorMessage} />
            </div>
          )}
          {(() => {
            const s = retryState(selected)
            return (
              <div className="pt-2">
                <button onClick={() => retry(selected.id)} disabled={!s.ok || retrying === selected.id}
                  className={primaryBtnCls}>
                  <RotateCcw size={14} className={retrying === selected.id ? 'animate-spin' : ''} /> Retry message
                </button>
                {!s.ok && <p className="text-xs text-slate-500 mt-2">{s.reason}.</p>}
              </div>
            )
          })()}
        </Drawer>
      )}

      {/* Configure SMS drawer */}
      {setupOpen && (
        <Drawer title="Configure SMS" onClose={() => setSetupOpen(false)}>
          <p className="text-sm text-slate-600">
            For security, credentials are never entered in the browser. Set them in <code className="px-1 rounded bg-slate-100">backend/.env</code> and restart the server.
          </p>
          <ol className="space-y-3">
            {checklist.map((c, i) => (
              <li key={c.label} className="flex gap-3 p-3 rounded-xl border border-slate-200">
                <div className="mt-0.5">{c.done ? <CheckCircle size={18} className="text-emerald-600" /> : <Circle size={18} className="text-amber-500" />}</div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800">{i + 1}. {c.label}</div>
                  <div className="text-xs text-slate-500">{c.done ? 'Done' : c.hint}</div>
                  {!c.done && <code className="inline-block mt-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-xs break-all">{c.env}</code>}
                  {!c.done && c.label === 'Template mapping' && (
                    <button onClick={() => { setSetupOpen(false); setView('templates') }} className="block mt-2 text-xs font-medium text-[var(--accent-hover)] hover:underline">View template mappings</button>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className="text-xs text-slate-500 space-y-1">
            <p className="font-semibold text-slate-600">Recommended rollout</p>
            <p>1. Fill the items above. 2. Set <code>FAST2SMS_ENABLED=true</code> and <code>FAST2SMS_DRY_RUN=true</code>. 3. Trigger an action and check the result under Delivery history (Test only). 4. Set <code>FAST2SMS_DRY_RUN=false</code> to go live.</p>
          </div>
        </Drawer>
      )}
    </div>
  )
}

