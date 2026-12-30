'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Eye, EyeOff, Lock, Laptop, Smartphone, LogOut, AlertTriangle, CheckCircle2, XCircle,
  ShieldCheck, ShieldOff, KeyRound, RefreshCw, ChevronDown, ArrowRight,
} from 'lucide-react'
import { toast } from '@/store/toastStore'
import { accountSecurityApi, fieldErrors } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { Modal } from '@/components/ui/Modal'
import { buildTimeline, groupSessions, unacknowledgedFailures, type Session, type SignIn } from '@/lib/securityTimeline'
import { Field, inputCls, primaryBtnCls, secondaryBtnCls } from './ui'
import { RecoveryCodesView, TwoFactorSetup } from './TwoFactor'

type TwoFA = { enabled: boolean; recoveryCodesRemaining: number; recoveryCodesTotal: number }

const fmt = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const clock = (d: string, seconds = false) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000)
  return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmt(d)
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2'
const btn = `${secondaryBtnCls} ${focusRing} h-11! px-4! gap-2`
const dangerBtn = `${btn} border-red-300! text-red-700! hover:bg-red-50!`
const solidBtn = `${primaryBtnCls} h-11!`
const ACK_KEY = 'security-ack:'

// Rough guide only; the server is the real check (length, and known breached passwords)
function strength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: '' }
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++
  if (pw.length < 8) s = Math.min(s, 1)
  return { score: s as 0 | 1 | 2 | 3 | 4, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][s] }
}
const BAR = ['bg-slate-200', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-green-600']

/* ── Small layout pieces ─────────────────────────────────────────── */

function Row({ icon: Icon, title, detail, children }: { icon: typeof Lock; title: ReactNode; detail: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-4 px-5 py-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-tint)] text-[var(--accent)]"><Icon size={18} aria-hidden /></span>
      <div className="min-w-[12rem] flex-1">
        <div className="text-sm font-medium text-slate-900">{title}</div>
        <div className="text-sm text-slate-600">{detail}</div>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </li>
  )
}

function Card({ title, action, children, footer }: { title: string; action?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {action}
      </header>
      {children}
      {footer && <footer className="border-t border-slate-200 px-5 py-4">{footer}</footer>}
    </section>
  )
}

const Loading = ({ rows }: { rows: number }) => (
  <div className="space-y-2 p-5" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />)}</div>
)
const LoadError = ({ what, retry }: { what: string; retry: () => void }) => (
  <div role="alert" className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 text-sm text-red-700">Couldn&apos;t load {what}.<button type="button" onClick={retry} className={btn}><RefreshCw size={15} aria-hidden />Retry</button></div>
)

/* ── Dialogs ──────────────────────────────────────────────────────── */

function PasswordDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const st = strength(form.newPassword)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (!form.currentPassword) errs.currentPassword = 'Enter your current password'
    if (form.newPassword.length < 8) errs.newPassword = 'Use at least 8 characters'
    else if (form.newPassword === form.currentPassword) errs.newPassword = 'Choose a password you are not using now'
    if (form.confirmPassword !== form.newPassword) errs.confirmPassword = 'The passwords do not match'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    try {
      await accountSecurityApi.changePassword(form.currentPassword, form.newPassword)
      toast.success('Password changed', 'Other devices have been signed out')
      onChanged()
      onClose()
    } catch (e: any) {
      const f = fieldErrors(e)
      setErrors(Object.keys(f).length ? f : { form: e.message || 'Could not change the password' })
    } finally { setSaving(false) }
  }

  const fields = [
    { key: 'currentPassword', label: 'Current password', auto: 'current-password' },
    { key: 'newPassword', label: 'New password', auto: 'new-password' },
    { key: 'confirmPassword', label: 'Confirm new password', auto: 'new-password' },
  ] as const

  return (
    <Modal open onClose={onClose} title="Change password" subtitle="You stay signed in here; all other devices are signed out." size="sm">
      <form onSubmit={submit} noValidate className="space-y-4">
        {fields.map(({ key, label, auto }) => (
          <div key={key}>
            <Field id={`pw-${key}`} label={label} error={errors[key] || undefined}>
              <div className="relative">
                <input id={`pw-${key}`} type={show ? 'text' : 'password'} autoComplete={auto} value={form[key]}
                  aria-invalid={!!errors[key]} aria-describedby={`pw-${key}-msg`}
                  onChange={e => { setForm(p => ({ ...p, [key]: e.target.value })); setErrors(p => ({ ...p, [key]: '', form: '' })) }}
                  className={`${inputCls} pr-10 ${errors[key] ? 'border-red-500!' : ''}`} />
                {key === 'currentPassword' && (
                  <button type="button" aria-label={show ? 'Hide passwords' : 'Show passwords'} aria-pressed={show} onClick={() => setShow(s => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                )}
              </div>
            </Field>
            {key === 'newPassword' && form.newPassword && (
              <div className="mt-2" aria-live="polite">
                <div className="flex gap-1" aria-hidden>
                  {[1, 2, 3, 4].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${st.score >= i ? BAR[st.score] : 'bg-slate-200'}`} />)}
                </div>
                <p className="mt-1 text-xs text-slate-500">Strength: {st.label}. Longer is better; avoid passwords used on other sites.</p>
              </div>
            )}
          </div>
        ))}
        {errors.form && <p role="alert" className="text-sm text-red-600">{errors.form}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtnCls}><Lock size={16} /> {saving ? 'Updating…' : 'Update password'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ConfirmWithCode({ title, action, danger, onSubmit, onClose }: {
  title: string; action: string; danger?: boolean
  onSubmit: (password: string, code: string) => Promise<void>; onClose: () => void
}) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try { await onSubmit(password, code) } catch (e: any) { setError(e.message || 'That did not work') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={title} size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Field id="cwc-pw" label="Your password">
          <input id="cwc-pw" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className={inputCls} />
        </Field>
        <Field id="cwc-code" label="Code from your authenticator app">
          <input id="cwc-code" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} tracking-[0.3em]`} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={busy || !password || code.length !== 6}
            className={danger ? `${primaryBtnCls} bg-red-600! hover:bg-red-700!` : primaryBtnCls}>{busy ? 'Checking…' : action}</button>
        </div>
      </form>
    </Modal>
  )
}

/* ── Sections ─────────────────────────────────────────────────────── */

function DeviceGroupRow({ label, sessions, lastActive, busy, onRevoke }: {
  label: string; sessions: Session[]; lastActive: string; busy: string; onRevoke: (s: Session) => void
}) {
  const [open, setOpen] = useState(false)
  const Icon = sessions[0].deviceKind === 'phone' ? Smartphone : Laptop
  const panelId = `sessions-${sessions[0].id}`
  const what = label === 'Unknown device'
    ? `${plural(sessions.length, 'other session')} on an unknown device`
    : `${sessions.length} other ${label} session${sessions.length === 1 ? '' : 's'}`
  return (
    <li>
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Icon size={18} aria-hidden /></span>
        <div className="min-w-[10rem] flex-1 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
            {what}
            {sessions.some(s => s.isNewDevice) && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">New device</span>}
          </p>
          <p className="text-slate-600">Last active {ago(lastActive)}</p>
        </div>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls={panelId} className={btn}>
          {open ? 'Hide' : 'Show'}<ChevronDown size={15} aria-hidden className={open ? 'rotate-180' : ''} />
        </button>
      </div>
      {open && (
        <ul id={panelId} className="mx-5 mb-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {sessions.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <dl className="grid min-w-[12rem] flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-slate-600">
                <dt>Signed in</dt><dd className="text-slate-900">{fmt(s.createdAt)}</dd>
                <dt>Last active</dt><dd className="text-slate-900">{ago(s.lastSeenAt)}</dd>
                <dt>IP address</dt><dd className="text-slate-900">{[s.ip ?? 'Unknown', s.city].filter(Boolean).join(' · ')}</dd>
              </dl>
              <button type="button" onClick={() => onRevoke(s)} disabled={!!busy} className={btn}>
                <LogOut size={15} aria-hidden />{busy === s.id ? 'Signing out…' : 'Sign out'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function Activity({ logins, failed, refreshing, retry, canSeeAll }: { logins: SignIn[] | null; failed: boolean; refreshing: boolean; retry: () => void; canSeeAll: boolean }) {
  const days = logins ? buildTimeline(logins.slice(0, 20)) : []
  return (
    <Card title="Recent activity"
      action={<button type="button" onClick={retry} disabled={refreshing} className={btn}><RefreshCw size={15} aria-hidden className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Refreshing…' : 'Refresh'}</button>}
      footer={canSeeAll && logins?.length ? (
        <Link href="/settings?tab=login-activity" className={`inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-[var(--accent-hover)] hover:underline ${focusRing}`}>
          See all in Login Activity<ArrowRight size={15} aria-hidden />
        </Link>
      ) : undefined}>
      {failed ? <LoadError what="your recent activity" retry={retry} /> : !logins ? <Loading rows={4} /> : !days.length ? (
        <p className="px-5 py-6 text-sm text-slate-600">No sign-ins recorded in the last 90 days.</p>
      ) : (
        <div className="space-y-5 px-5 py-4">
          {days.map(day => (
            <section key={day.key} aria-label={day.label}>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{day.label}</h4>
              <ol className="space-y-3 border-l border-slate-200 pl-4">
                {day.items.map(({ key, events }) => {
                  const e = events[0]
                  const many = events.length > 1
                  return (
                    <li key={key} className="relative text-sm">
                      <span className={`absolute -left-[23px] top-0.5 rounded-full bg-white ${e.success ? 'text-emerald-700' : 'text-red-700'}`}>
                        {e.success ? <CheckCircle2 size={14} aria-hidden /> : <XCircle size={14} aria-hidden />}
                      </span>
                      <p className={`font-medium ${e.success ? 'text-emerald-700' : 'text-red-700'}`}>
                        {e.success ? 'Signed in' : many ? `${e.failureReason}, ${events.length} times` : `Failed: ${e.failureReason}`}
                      </p>
                      <p className="text-slate-600">
                        {many ? events.map(x => clock(x.createdAt, true)).join(', ') : clock(e.createdAt)} · {e.deviceLabel}
                        {e.isNewDevice && <span className="ml-2 text-xs font-semibold text-amber-800">New device</span>}
                      </p>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </Card>
  )
}

/* ── Page ─────────────────────────────────────────────────────────── */

export default function SecuritySettings() {
  const router = useRouter()
  const userId = useAuthStore(s => s.user?.id)
  const role = useAuthStore(s => s.user?.role)
  const logout = useAuthStore(s => s.logout)
  const canSeeAll = useAuthStore(s => s.hasPermission('security.view'))
  const mustKeep = role === 'ADMIN' || role === 'SUPER_ADMIN'

  const [twoFA, setTwoFA] = useState<TwoFA | null>(null)
  const [twoFAFailed, setTwoFAFailed] = useState(false)
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [sessionsFailed, setSessionsFailed] = useState(false)
  const [logins, setLogins] = useState<SignIn[] | null>(null)
  const [loginsFailed, setLoginsFailed] = useState(false)
  // undefined until read from storage, so the banner doesn't flash
  const [ackedAt, setAckedAt] = useState<string | null | undefined>(undefined)
  const [secured, setSecured] = useState(false)

  // '' = no dialog. Closing setup or the new-codes view early is safe: new codes can be created again.
  const [dialog, setDialog] = useState<'' | 'password' | 'setup' | 'regenerate' | 'disable' | 'others'>('')
  const [fromBanner, setFromBanner] = useState(false)
  const [othersError, setOthersError] = useState('')
  const [newCodes, setNewCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState('')

  const loadTwoFA = useCallback(() => {
    setTwoFAFailed(false)
    accountSecurityApi.twoFactorStatus().then(setTwoFA).catch(() => setTwoFAFailed(true))
  }, [])
  const loadSessions = useCallback(() => {
    setSessionsFailed(false)
    accountSecurityApi.sessions().then(setSessions).catch(() => setSessionsFailed(true))
  }, [])
  const [refreshing, setRefreshing] = useState(false)
  const loadLogins = useCallback(() => {
    setLoginsFailed(false)
    setRefreshing(true)
    accountSecurityApi.logins(50).then(setLogins).catch(() => setLoginsFailed(true)).finally(() => setRefreshing(false))
  }, [])
  useEffect(() => { loadTwoFA(); loadSessions(); loadLogins() }, [loadTwoFA, loadSessions, loadLogins])
  useEffect(() => {
    if (!userId) return
    try { setAckedAt(localStorage.getItem(ACK_KEY + userId)) } catch { setAckedAt(null) }
  }, [userId])

  const close = () => { setDialog(''); setOthersError('') }
  const { current, groups } = groupSessions(sessions ?? [])
  const others = groups.reduce((n, g) => n + g.sessions.length, 0)
  const failures = logins && ackedAt !== undefined ? unacknowledgedFailures(logins, ackedAt) : []
  const codesLow = !!twoFA?.enabled && twoFA.recoveryCodesRemaining <= 3

  // shortcut: acknowledgement lives in this browser only; move to a server field if it must follow the user
  const acknowledge = () => {
    const newest = failures[0]?.createdAt
    if (!newest || !userId) return
    try { localStorage.setItem(ACK_KEY + userId, newest) } catch { /* storage unavailable: dismiss for this visit only */ }
    setAckedAt(newest)
  }

  const revoke = async (s: Session) => {
    setBusy(s.id)
    try {
      await accountSecurityApi.revokeSession(s.id)
      if (s.isCurrent) { logout(); router.replace('/login'); return }
      toast.success('Signed out', s.deviceLabel)
      loadSessions()
    } catch (e: any) { toast.error('Could not sign out that session', e.message) } finally { setBusy('') }
  }

  const openOthers = (banner: boolean) => { setFromBanner(banner); setOthersError(''); setDialog('others') }
  const revokeOthers = async () => {
    setBusy('others')
    setOthersError('')
    try {
      const res = await accountSecurityApi.revokeOthers()
      toast.success(res.count ? `Signed out ${plural(res.count, 'other session')}` : 'No other devices were signed in', '')
      if (fromBanner) { acknowledge(); setSecured(true) }
      close()
      loadSessions()
    } catch (e: any) { setOthersError(e.message || 'Could not sign out other devices. Try again.') } finally { setBusy('') }
  }

  const range = failures.length
    ? failures.length === 1 ? `At ${fmt(failures[0].createdAt)}` : `Between ${fmt(failures[failures.length - 1].createdAt)} and ${fmt(failures[0].createdAt)}`
    : ''
  const failureDevices = [...new Set(failures.map(f => f.deviceLabel))].join(', ')

  return (
    <div className="space-y-6">
      {secured ? (
        <section aria-label="Next step" role="status" className="flex flex-wrap items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
          <CheckCircle2 size={20} aria-hidden className="shrink-0 text-emerald-700" />
          <div className="min-w-[12rem] flex-1 text-sm text-emerald-900">
            <p className="font-semibold">Your other devices are signed out.</p>
            <p>Now change your password, so whoever tried can&apos;t sign in again.</p>
          </div>
          <button type="button" onClick={() => setDialog('password')} className={solidBtn}><Lock size={16} aria-hidden />Change password</button>
        </section>
      ) : failures.length > 0 && (
        <section aria-labelledby="wrong-codes-title" className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4">
          <AlertTriangle size={20} aria-hidden className="shrink-0 text-amber-700" />
          <div className="min-w-[12rem] flex-1 text-sm text-amber-900">
            <p id="wrong-codes-title" className="font-semibold">{plural(failures.length, 'wrong verification code')}. Was this you?</p>
            <p>{range}, on {failureDevices}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={acknowledge} className={btn}>Yes, it was me</button>
            <button type="button" onClick={() => openOthers(true)} disabled={!sessions} className={dangerBtn}>No, secure my account</button>
          </div>
        </section>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6">
          <Card title="Sign-in methods">
            {twoFAFailed ? <LoadError what="your two-factor status" retry={loadTwoFA} /> : (
              <ul className="divide-y divide-slate-100">
                <Row icon={Lock} title="Password" detail="At least 8 characters. Changing it signs out your other devices.">
                  <button type="button" onClick={() => setDialog('password')} className={btn}>Change password</button>
                </Row>

                <Row icon={twoFA?.enabled ? ShieldCheck : ShieldOff}
                  title={<span className="flex flex-wrap items-center gap-2">Two-factor authentication
                    {twoFA && (twoFA.enabled
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 size={12} aria-hidden />On</span>
                      : <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200"><XCircle size={12} aria-hidden />Off</span>)}
                  </span>}
                  detail={!twoFA ? <span className="inline-block h-4 w-40 animate-pulse rounded bg-slate-100" aria-label="Loading" />
                    : `Code from an authenticator app at every sign-in.${mustKeep ? ' Required for administrators.' : ''}`}>
                  {twoFA && !twoFA.enabled && <button type="button" onClick={() => setDialog('setup')} className={solidBtn}>Turn on</button>}
                  {twoFA?.enabled && !mustKeep && <button type="button" onClick={() => setDialog('disable')} className={dangerBtn}>Turn off</button>}
                </Row>

                <Row icon={KeyRound} title="Recovery codes"
                  detail={!twoFA ? <span className="inline-block h-4 w-40 animate-pulse rounded bg-slate-100" aria-label="Loading" />
                    : !twoFA.enabled ? 'Available once two-factor authentication is on.'
                    : <span className={`inline-flex items-center gap-1.5 ${codesLow ? 'text-amber-800' : ''}`}>
                        {codesLow && <AlertTriangle size={14} aria-hidden />}
                        {twoFA.recoveryCodesRemaining} of {twoFA.recoveryCodesTotal} left. Use one if you lose your phone.
                      </span>}>
                  {twoFA?.enabled && <button type="button" onClick={() => setDialog('regenerate')} className={btn}>Create new codes</button>}
                </Row>
              </ul>
            )}
          </Card>

          <Card title="Devices"
            footer={sessions && others > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">See one you don&apos;t recognise? Sign it out, then change your password.</p>
                <button type="button" onClick={() => openOthers(false)} disabled={!!busy} className={dangerBtn}><LogOut size={15} aria-hidden />Sign out all other devices</button>
              </div>
            ) : undefined}>
            {sessionsFailed ? <LoadError what="your devices" retry={loadSessions} /> : !sessions ? <Loading rows={2} /> : (
              <ul className="divide-y divide-slate-100">
                {current && (
                  <li className="flex flex-wrap items-center gap-4 bg-[var(--accent-tint)] px-5 py-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[var(--accent)]">
                      {current.deviceKind === 'phone' ? <Smartphone size={18} aria-hidden /> : <Laptop size={18} aria-hidden />}
                    </span>
                    <div className="min-w-[10rem] flex-1 text-sm">
                      <p className="font-medium text-slate-900">This device: {current.deviceLabel}</p>
                      <p className="text-slate-700">Signed in {fmt(current.createdAt)}</p>
                    </div>
                    <button type="button" onClick={() => revoke(current)} disabled={!!busy} className={btn}>
                      <LogOut size={15} aria-hidden />{busy === current.id ? 'Signing out…' : 'Sign out'}
                    </button>
                  </li>
                )}
                {groups.map(g => <DeviceGroupRow key={g.label} {...g} busy={busy} onRevoke={revoke} />)}
                {!others && <li className="px-5 py-4 text-sm text-slate-600">You&apos;re not signed in anywhere else.</li>}
              </ul>
            )}
          </Card>
        </div>

        <Activity logins={logins} failed={loginsFailed} refreshing={refreshing} retry={loadLogins} canSeeAll={canSeeAll} />
      </div>

      {/* Dialogs */}
      {dialog === 'password' && <PasswordDialog onChanged={() => setSecured(false)} onClose={() => { close(); loadSessions(); loadLogins() }} />}

      {dialog === 'setup' && (
        <Modal open onClose={() => { close(); loadTwoFA() }} title="Turn on two-factor authentication" size="md">
          <TwoFactorSetup onCancel={close}
            onEnabled={() => { close(); loadTwoFA(); toast.success('Two-factor authentication is on', '') }} />
        </Modal>
      )}

      {dialog === 'regenerate' && (
        <ConfirmWithCode title="Create new recovery codes" action="Create codes" onClose={close}
          onSubmit={async (password, code) => {
            const res = await accountSecurityApi.regenerateRecoveryCodes(password, code)
            close()
            setNewCodes(res.recoveryCodes)
          }} />
      )}
      {newCodes && (
        <Modal open onClose={() => { setNewCodes(null); loadTwoFA() }} title="Your new recovery codes" size="md">
          <RecoveryCodesView codes={newCodes} onDone={() => { setNewCodes(null); loadTwoFA() }} />
        </Modal>
      )}

      {dialog === 'disable' && (
        <ConfirmWithCode title="Turn off two-factor authentication" action="Turn off" danger onClose={close}
          onSubmit={async (password, code) => {
            await accountSecurityApi.twoFactorDisable(password, code)
            close()
            toast.success('Two-factor authentication is off', '')
            loadTwoFA()
          }} />
      )}

      {dialog === 'others' && (
        <Modal open onClose={() => { if (busy !== 'others') close() }} title={others ? 'Sign out other devices?' : 'No other devices'} size="sm">
          <div className="space-y-5 text-sm text-slate-700">
            <p>{others
              ? `${plural(others, 'other session')} will end. This device stays signed in.`
              : "You're not signed in anywhere else, so there is nothing to sign out. Change your password to keep your account safe."}</p>
            {othersError && <p role="alert" className="text-red-700">{othersError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={close} disabled={busy === 'others'} className={btn}>Cancel</button>
              {others ? (
                <button type="button" onClick={revokeOthers} disabled={busy === 'others'} className={`${solidBtn} bg-red-600! hover:bg-red-700!`}>
                  {busy === 'others' ? 'Signing out…' : 'Sign out other devices'}
                </button>
              ) : (
                <button type="button" onClick={() => { if (fromBanner) acknowledge(); setOthersError(''); setDialog('password') }} className={solidBtn}>Change password</button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
