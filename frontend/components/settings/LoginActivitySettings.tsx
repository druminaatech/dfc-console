'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { RefreshCw, CheckCircle2, XCircle, ChevronLeft, ChevronRight, LogOut, Radio, Lock, AlertTriangle, Users, History, ShieldAlert } from 'lucide-react'
import { securityAdminApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { secondaryBtnCls } from './ui'

type Person = { id: string; name: string; email: string; role: string }
type Event = { id: string; user: Person | null; success: boolean; failureReason: string | null; deviceLabel: string; ip: string | null; city: string | null; isNewDevice: boolean; createdAt: string; userAgent?: string; reasons?: string[] }
type Online = { id: string; user: Person; deviceLabel: string; ip: string | null; city: string | null; authMethod: string; createdAt: string; lastSeenAt: string; canForceLogout: boolean }

const fmt = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const where = (x: { city: string | null; ip: string | null }) => [x.city, x.ip].filter(Boolean).join(' · ') || 'Unknown'
const roleName = (r: string) => r.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
const REASON: Record<string, string> = { NEW_DEVICE: 'New device', FAILURE_BURST: 'Many failed attempts', NIGHT_SIGN_IN: 'Night-time sign-in (IST)' }
const FAILURE: Record<string, string> = { BAD_PASSWORD: 'Wrong password', UNKNOWN_EMAIL: 'Unknown email', LOCKED: 'Account locked', INACTIVE: 'Account inactive', BAD_SECOND_FACTOR: 'Wrong 2FA code' }
const VIEWS = [['online', 'Online now', Users], ['history', 'Login history', History], ['suspicious', 'Suspicious', ShieldAlert]] as const
type View = (typeof VIEWS)[number][0]
const smallBtn = `${secondaryBtnCls} h-9! px-3! gap-1.5`
const TH = 'px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-slate-500'
const TD = 'px-4 py-3 align-middle'

const Empty = ({ text }: { text: string }) => <p className="px-4 py-12 text-center text-sm text-slate-500">{text}</p>
const Loading = () => <div className="space-y-2 p-4" aria-busy="true">{[0, 1, 2, 3].map(i => <div key={i} className="h-11 animate-pulse rounded bg-slate-100" />)}</div>
const Failed = ({ retry }: { retry: () => void }) => (
  <div role="alert" className="flex items-center justify-between gap-4 p-4 text-sm text-red-700">Couldn&apos;t load this list.<button onClick={retry} className={smallBtn}>Retry</button></div>
)

function PersonCell({ user }: { user: Person | null }) {
  const initials = user ? user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() : '?'
  return (
    <div className="flex items-center gap-3 min-w-0">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${user ? 'bg-[var(--accent-tint-md)] text-[var(--accent)]' : 'bg-slate-100 text-slate-400'}`}>{initials}</span>
      <div className="min-w-0">
        <p className="truncate font-medium text-slate-900">{user?.name ?? 'Unknown account'}</p>
        <p className="truncate text-xs text-slate-500">{user ? `${user.email} · ${roleName(user.role)}` : 'No matching user'}</p>
      </div>
    </div>
  )
}

const Badge = ({ tone, children }: { tone: 'ok' | 'bad' | 'warn'; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${
    { ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', bad: 'bg-red-50 text-red-700 ring-red-200', warn: 'bg-amber-50 text-amber-800 ring-amber-200' }[tone]}`}>{children}</span>
)

function EventTable({ rows, onOpen }: { rows: Event[]; onOpen: (e: Event) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-slate-50"><tr><th className={TH}>Person</th><th className={TH}>Result</th><th className={TH}>Device</th><th className={TH}>Location</th><th className={TH}>When</th><th className={TH}><span className="sr-only">Details</span></th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(e => (
            <tr key={e.id} onClick={() => onOpen(e)} className="cursor-pointer hover:bg-slate-50">
              <td className={TD}><PersonCell user={e.user} /></td>
              <td className={TD}>
                <div className="flex flex-wrap gap-1">
                  {e.success
                    ? <Badge tone="ok"><CheckCircle2 size={12} aria-hidden />Signed in</Badge>
                    : <Badge tone="bad"><XCircle size={12} aria-hidden />{FAILURE[e.failureReason ?? ''] ?? 'Failed'}</Badge>}
                  {(e.reasons ?? (e.isNewDevice ? ['NEW_DEVICE'] : [])).map(r => <Badge key={r} tone="warn"><AlertTriangle size={12} aria-hidden />{REASON[r] ?? r}</Badge>)}
                </div>
              </td>
              <td className={`${TD} text-slate-700`}>{e.deviceLabel}</td>
              <td className={`${TD} text-slate-500`}>{where(e)}</td>
              <td className={`${TD} whitespace-nowrap text-slate-500`}>{fmt(e.createdAt)}</td>
              <td className={`${TD} text-right`}>
                <button onClick={ev => { ev.stopPropagation(); onOpen(e) }} className="text-sm font-medium text-[var(--accent)] hover:underline">Details</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function LoginActivitySettings() {
  const canManage = useAuthStore(s => s.hasPermission('security.manage'))
  const [view, setView] = useState<View>('online')
  const [summary, setSummary] = useState<{ onlineNow: number; failed24h: number; lockedAccounts: number; suspicious24h: number } | null>(null)
  const [online, setOnline] = useState<Online[] | null>(null)
  const [history, setHistory] = useState<{ rows: Event[]; page: number; totalPages: number } | null>(null)
  const [outcome, setOutcome] = useState('')
  const [page, setPage] = useState(1)
  const [suspicious, setSuspicious] = useState<Event[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [detail, setDetail] = useState<Event | null>(null)
  const [kick, setKick] = useState<Online | null>(null)

  const loadSummary = useCallback(() => { securityAdminApi.summary().then(setSummary).catch(() => {}) }, [])

  const load = useCallback(() => {
    setFailed(false)
    const fail = () => setFailed(true)
    if (view === 'online') { setOnline(null); securityAdminApi.activeSessions().then(setOnline).catch(fail) }
    if (view === 'suspicious') { setSuspicious(null); securityAdminApi.suspicious().then(setSuspicious).catch(fail) }
    if (view === 'history') {
      setHistory(null)
      securityAdminApi.logins({ page, success: outcome })
        .then((r: any) => setHistory({ rows: r.data, page, totalPages: r.meta?.pagination?.totalPages || 1 }))
        .catch(fail)
    }
  }, [view, page, outcome])
  useEffect(() => { loadSummary() }, [loadSummary])
  useEffect(load, [load])

  const openDetail = (e: Event) => {
    setDetail(e)
    securityAdminApi.login(e.id).then((d: Event) => setDetail(prev => (prev?.id === e.id ? { ...prev, ...d } : prev))).catch(() => {})
  }

  const forceLogout = async (s: Online) => {
    try {
      await securityAdminApi.forceLogout(s.user.id)
      toast.success('Signed out', `${s.user.name} was signed out of every device`)
      load(); loadSummary()
    } catch (e: any) { toast.error('Could not sign them out', e.message) }
  }

  const tiles: { label: string; value?: number; icon: typeof Radio; tone: string; go?: View; outcome?: string }[] = [
    { label: 'Online now', value: summary?.onlineNow, icon: Radio, tone: 'bg-emerald-50 text-emerald-600', go: 'online' },
    { label: 'Failed sign-ins · 24 h', value: summary?.failed24h, icon: XCircle, tone: 'bg-red-50 text-red-600', go: 'history', outcome: 'false' },
    { label: 'Locked accounts', value: summary?.lockedAccounts, icon: Lock, tone: 'bg-slate-100 text-slate-600' },
    { label: 'Suspicious · 24 h', value: summary?.suspicious24h, icon: AlertTriangle, tone: 'bg-amber-50 text-amber-600', go: 'suspicious' },
  ]
  const isActiveTile = (t: (typeof tiles)[number]) => !!t.go && t.go === view && (t.outcome === undefined || t.outcome === outcome)

  return (
    <div className="space-y-5">
      {/* Summary tiles; clickable ones jump to the matching list */}
      <section aria-label="Summary" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(t => {
          const body = (
            <>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${t.tone}`}><t.icon size={20} aria-hidden /></span>
              <span className="min-w-0">
                <span className="block text-xl md:text-[22px] font-bold tabular-nums text-slate-900">{t.value ?? '…'}</span>
                <span className="block text-xs font-medium text-slate-500">{t.label}</span>
              </span>
            </>
          )
          const cls = 'flex items-center gap-3 rounded-xl border bg-white p-4 text-left'
          return t.go ? (
            <button key={t.label} aria-pressed={isActiveTile(t)}
              onClick={() => { setView(t.go!); if (t.outcome !== undefined) { setOutcome(t.outcome); setPage(1) } }}
              className={`${cls} transition hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${isActiveTile(t) ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-slate-200'}`}>{body}</button>
          ) : <div key={t.label} className={`${cls} border-slate-200`}>{body}</div>
        })}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        {/* Toolbar: view switch, filter, refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3">
          <div role="tablist" aria-label="Login activity views" className="inline-flex rounded-lg bg-slate-100 p-1"
            onKeyDown={e => {
              const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
              if (!step) return
              const i = (VIEWS.findIndex(([v]) => v === view) + step + VIEWS.length) % VIEWS.length
              setView(VIEWS[i][0])
              document.getElementById(`la-tab-${VIEWS[i][0]}`)?.focus()
            }}>
            {VIEWS.map(([v, label, Icon]) => (
              <button key={v} id={`la-tab-${v}`} role="tab" aria-selected={view === v} tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${
                  view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                <Icon size={15} aria-hidden />{label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {view === 'history' && (
              <>
                <label htmlFor="la-outcome" className="sr-only">Show</label>
                <select id="la-outcome" value={outcome} onChange={e => { setOutcome(e.target.value); setPage(1) }}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-tint-md)]">
                  <option value="">All attempts</option>
                  <option value="true">Successful</option>
                  <option value="false">Failed</option>
                </select>
              </>
            )}
            <button onClick={() => { load(); loadSummary() }} className={smallBtn}><RefreshCw size={15} />Refresh</button>
          </div>
        </div>

        <div role="tabpanel" aria-labelledby={`la-tab-${view}`}>
          {failed ? <Failed retry={load} /> : view === 'online' ? (
            online === null ? <Loading /> : online.length === 0 ? <Empty text="Nobody has been active in the last few minutes." /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-slate-50"><tr><th className={TH}>Person</th><th className={TH}>Device</th><th className={TH}>Location</th><th className={TH}>Last active</th><th className={TH}><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {online.map(s => (
                      <tr key={s.id}>
                        <td className={TD}><PersonCell user={s.user} /></td>
                        <td className={`${TD} text-slate-700`}>
                          {s.deviceLabel}{s.authMethod !== 'password' && <span className="ml-2 text-xs text-slate-500">via {s.authMethod}</span>}
                        </td>
                        <td className={`${TD} text-slate-500`}>{where(s)}</td>
                        <td className={`${TD} whitespace-nowrap`}>
                          <span className="inline-flex items-center gap-1.5 text-slate-700"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />{fmt(s.lastSeenAt)}</span>
                        </td>
                        <td className={`${TD} text-right`}>
                          {canManage && s.canForceLogout && (
                            <button onClick={() => setKick(s)} className={`${smallBtn} text-red-700!`}><LogOut size={15} />Force logout</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : view === 'suspicious' ? (
            suspicious === null ? <Loading /> : suspicious.length === 0 ? <Empty text="Nothing unusual in the last 7 days." /> : (
              <>
                <p className="flex items-center gap-2 border-b border-slate-100 bg-amber-50/60 px-4 py-2.5 text-xs text-amber-800">
                  <AlertTriangle size={14} aria-hidden />Last 7 days. Sign-ins from outside India are not detected yet.
                </p>
                <EventTable rows={suspicious} onOpen={openDetail} />
              </>
            )
          ) : history === null ? <Loading /> : history.rows.length === 0 ? <Empty text="No sign-ins match." /> : (
            <>
              <EventTable rows={history.rows} onOpen={openDetail} />
              {history.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
                  <span>Page {history.page} of {history.totalPages}</span>
                  <div className="flex gap-2">
                    <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className={`${smallBtn} disabled:opacity-40`}><ChevronLeft size={16} />Previous</button>
                    <button disabled={page >= history.totalPages} onClick={() => setPage(p => p + 1)} className={`${smallBtn} disabled:opacity-40`}>Next<ChevronRight size={16} /></button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <Modal open={!!detail} onClose={() => setDetail(null)} title="Sign-in details" size="md">
        {detail && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
              <PersonCell user={detail.user} />
              {detail.success
                ? <Badge tone="ok"><CheckCircle2 size={12} aria-hidden />Signed in</Badge>
                : <Badge tone="bad"><XCircle size={12} aria-hidden />{FAILURE[detail.failureReason ?? ''] ?? 'Failed'}</Badge>}
            </div>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-3 text-sm">
              <dt className="text-slate-500">When</dt><dd className="text-slate-900">{new Date(detail.createdAt).toLocaleString('en-IN')}</dd>
              <dt className="text-slate-500">Device</dt><dd className="text-slate-900">{detail.deviceLabel}{detail.isNewDevice ? ' (new device)' : ''}</dd>
              <dt className="text-slate-500">IP address</dt><dd className="font-mono text-slate-900">{detail.ip ?? '—'}</dd>
              <dt className="text-slate-500">City</dt><dd className="text-slate-900">{detail.city ?? 'Unknown'}</dd>
              {detail.userAgent && <><dt className="text-slate-500">Browser</dt><dd className="break-all text-xs text-slate-700">{detail.userAgent}</dd></>}
            </dl>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!kick} onCancel={() => setKick(null)} onConfirm={() => kick && forceLogout(kick)} isDanger
        title={`Sign out ${kick?.user.name ?? ''}?`} confirmText="Force logout"
        message={`${kick?.user.name} will be signed out of every device within 30 seconds and emailed about it. They can sign in again with their password.`} />
    </div>
  )
}
