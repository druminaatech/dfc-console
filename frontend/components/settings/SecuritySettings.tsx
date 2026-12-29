'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import {
  Eye, EyeOff, Lock, Laptop, Smartphone, LogOut, AlertTriangle, CheckCircle2, XCircle,
  ShieldCheck, ShieldOff, KeyRound, MonitorSmartphone, RefreshCw,
} from 'lucide-react'
import { toast } from '@/store/toastStore'
import { accountSecurityApi, fieldErrors } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field, inputCls, primaryBtnCls, secondaryBtnCls } from './ui'
import { RecoveryCodesView, TwoFactorSetup } from './TwoFactor'

type TwoFA = { enabled: boolean; recoveryCodesRemaining: number }
type Session = { id: string; deviceLabel: string; deviceKind: string; city: string | null; ip: string | null; createdAt: string; lastSeenAt: string; isCurrent: boolean; isNewDevice: boolean }
type SignIn = { id: string; success: boolean; failureReason: string | null; deviceLabel: string; city: string | null; ip: string | null; isNewDevice: boolean; createdAt: string }

const fmt = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000)
  return m < 2 ? 'Active now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmt(d)
}
const where = (x: { city: string | null; ip: string | null }) => [x.city, x.ip].filter(Boolean).join(' · ') || 'Location unknown'
const smallBtn = `${secondaryBtnCls} h-9! px-3!`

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

function Tile({ icon: Icon, label, value, note, tone }: { icon: typeof Lock; label: string; value: ReactNode; note: string; tone: 'ok' | 'warn' | 'muted' }) {
  const ring = { ok: 'bg-emerald-50 text-emerald-600', warn: 'bg-amber-50 text-amber-600', muted: 'bg-slate-100 text-slate-500' }[tone]
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${ring}`}><Icon size={20} aria-hidden /></span>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className="mt-0.5 text-lg font-semibold text-slate-900">{value}</p>
        <p className="text-xs text-slate-500">{note}</p>
      </div>
    </div>
  )
}

function Row({ icon: Icon, title, detail, children }: { icon: typeof Lock; title: string; detail: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-4 px-6 py-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-tint)] text-[var(--accent)]"><Icon size={18} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-900">{title}</p>
        <div className="text-sm text-slate-500">{detail}</div>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </li>
  )
}

function Card({ title, description, action, children }: { title: string; description: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

const LoadError = ({ what, retry }: { what: string; retry: () => void }) => (
  <div role="alert" className="flex items-center justify-between gap-4 px-6 py-4 text-sm text-red-700">Couldn&apos;t load {what}.<button onClick={retry} className={smallBtn}>Retry</button></div>
)

/* ── Dialogs ──────────────────────────────────────────────────────── */

function PasswordDialog({ onClose }: { onClose: () => void }) {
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

/* ── Page ─────────────────────────────────────────────────────────── */

export default function SecuritySettings() {
  const router = useRouter()
  const role = useAuthStore(s => s.user?.role)
  const logout = useAuthStore(s => s.logout)
  const mustKeep = role === 'ADMIN' || role === 'SUPER_ADMIN'

  const [twoFA, setTwoFA] = useState<TwoFA | null>(null)
  const [twoFAFailed, setTwoFAFailed] = useState(false)
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [sessionsFailed, setSessionsFailed] = useState(false)
  const [logins, setLogins] = useState<SignIn[] | null>(null)
  const [loginsFailed, setLoginsFailed] = useState(false)
  const [showAllLogins, setShowAllLogins] = useState(false)

  // '' = no dialog. Closing setup or the new-codes view early is safe: new codes can be created again.
  const [dialog, setDialog] = useState<'' | 'password' | 'setup' | 'regenerate' | 'disable' | 'others'>('')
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
  const loadLogins = useCallback(() => {
    setLoginsFailed(false)
    accountSecurityApi.logins(30).then(setLogins).catch(() => setLoginsFailed(true))
  }, [])
  useEffect(() => { loadTwoFA(); loadSessions(); loadLogins() }, [loadTwoFA, loadSessions, loadLogins])

  const close = () => setDialog('')
  const others = sessions?.filter(s => !s.isCurrent).length ?? 0
  const codesLow = !!twoFA?.enabled && twoFA.recoveryCodesRemaining <= 3

  const revoke = async (s: Session) => {
    setBusy(s.id)
    try {
      await accountSecurityApi.revokeSession(s.id)
      if (s.isCurrent) { logout(); router.replace('/login'); return }
      toast.success('Signed out', s.deviceLabel)
      loadSessions()
    } catch (e: any) { toast.error('Could not sign out that device', e.message) } finally { setBusy('') }
  }

  const revokeOthers = async () => {
    setBusy('others')
    try {
      const res = await accountSecurityApi.revokeOthers()
      toast.success(res.count ? `Signed out ${res.count} other device${res.count === 1 ? '' : 's'}` : 'No other devices were signed in', '')
      loadSessions()
    } catch (e: any) { toast.error('Could not sign out other devices', e.message) } finally { setBusy(''); close() }
  }

  const visibleLogins = logins ? (showAllLogins ? logins : logins.slice(0, 6)) : []

  return (
    <div className="space-y-6">
      {/* Overview */}
      <section aria-label="Security overview" className="grid gap-4 sm:grid-cols-3">
        <Tile icon={twoFA?.enabled ? ShieldCheck : ShieldOff} label="Two-factor"
          value={!twoFA ? '…' : twoFA.enabled ? 'On' : 'Off'}
          note={!twoFA ? '' : twoFA.enabled ? 'Authenticator app' : 'Turn it on for extra protection'}
          tone={!twoFA ? 'muted' : twoFA.enabled ? 'ok' : 'warn'} />
        <Tile icon={KeyRound} label="Recovery codes"
          value={twoFA?.enabled ? `${twoFA.recoveryCodesRemaining} of 10` : '—'}
          note={!twoFA?.enabled ? 'Available once two-factor is on' : codesLow ? 'Running low, create new ones' : 'Left to use'}
          tone={!twoFA?.enabled ? 'muted' : codesLow ? 'warn' : 'ok'} />
        <Tile icon={MonitorSmartphone} label="Signed-in devices"
          value={sessions ? sessions.length : '…'}
          note={!sessions ? '' : others ? `${others} other than this one` : 'Only this device'}
          tone={!sessions ? 'muted' : sessions.some(s => s.isNewDevice && !s.isCurrent) ? 'warn' : 'ok'} />
      </section>

      {/* Sign-in settings */}
      <Card title="Sign-in" description="How you prove it's you when signing in.">
        {twoFAFailed ? <LoadError what="your two-factor status" retry={loadTwoFA} /> : (
          <ul className="divide-y divide-slate-100">
            <Row icon={Lock} title="Password" detail="Use at least 8 characters. Changing it signs out your other devices.">
              <button onClick={() => setDialog('password')} className={smallBtn}>Change</button>
            </Row>

            <Row icon={twoFA?.enabled ? ShieldCheck : ShieldOff} title="Two-factor authentication"
              detail={!twoFA ? <span className="inline-block h-4 w-40 animate-pulse rounded bg-slate-100" />
                : twoFA.enabled
                  ? <span className="inline-flex items-center gap-1.5 text-emerald-700"><CheckCircle2 size={14} aria-hidden />On · code from an authenticator app at every sign-in</span>
                  : 'Off · add a code from your phone on top of your password'}>
              {twoFA && !twoFA.enabled && <button onClick={() => setDialog('setup')} className={`${primaryBtnCls} h-9! px-3!`}>Turn on</button>}
              {twoFA?.enabled && !mustKeep && <button onClick={() => setDialog('disable')} className={`${smallBtn} text-red-700!`}>Turn off</button>}
              {twoFA?.enabled && mustKeep && <span className="text-xs text-slate-500">Required for administrators</span>}
            </Row>

            {twoFA?.enabled && (
              <Row icon={KeyRound} title="Recovery codes"
                detail={<span className={`inline-flex items-center gap-1.5 ${codesLow ? 'text-amber-700' : ''}`}>
                  {codesLow && <AlertTriangle size={14} aria-hidden />}
                  {twoFA.recoveryCodesRemaining} of 10 left · use one if you lose your phone
                </span>}>
                <button onClick={() => setDialog('regenerate')} className={smallBtn}>Create new codes</button>
              </Row>
            )}
          </ul>
        )}
      </Card>

      {/* Devices */}
      <Card title="Devices" description="Where you're signed in. Sign out any you don't recognise, then change your password."
        action={<button onClick={() => setDialog('others')} disabled={!others || busy === 'others'} className={smallBtn}><LogOut size={15} />Log out other devices</button>}>
        {sessionsFailed ? <LoadError what="your devices" retry={loadSessions} /> : !sessions ? (
          <div className="space-y-2 p-6" aria-busy="true">{[0, 1].map(i => <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />)}</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {sessions.map(s => {
              const Icon = s.deviceKind === 'phone' ? Smartphone : Laptop
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-4 px-6 py-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icon size={18} aria-hidden /></span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                      {s.deviceLabel}
                      {s.isCurrent && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">This device</span>}
                      {s.isNewDevice && !s.isCurrent && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">New device</span>}
                    </p>
                    <p className="text-slate-500">{where(s)} · signed in {fmt(s.createdAt)}</p>
                  </div>
                  <span className={`text-xs ${ago(s.lastSeenAt) === 'Active now' ? 'font-medium text-emerald-700' : 'text-slate-500'}`}>{ago(s.lastSeenAt)}</span>
                  <button onClick={() => revoke(s)} disabled={busy === s.id} className={smallBtn}>
                    <LogOut size={15} />{s.isCurrent ? 'Sign out' : 'Log out'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {/* Recent activity */}
      <Card title="Recent sign-in activity" description="Sign-ins to your account over the last 90 days."
        action={<button onClick={loadLogins} className={smallBtn} aria-label="Refresh sign-in activity"><RefreshCw size={15} />Refresh</button>}>
        {loginsFailed ? <LoadError what="your sign-in activity" retry={loadLogins} /> : !logins ? (
          <div className="space-y-2 p-6" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />)}</div>
        ) : logins.length === 0 ? (
          <p className="px-6 py-6 text-sm text-slate-500">No sign-ins recorded in the last 90 days.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr><th className="px-6 py-2.5">Result</th><th className="px-6 py-2.5">Device</th><th className="px-6 py-2.5">Location</th><th className="px-6 py-2.5">When</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleLogins.map(e => (
                    <tr key={e.id}>
                      <td className="px-6 py-3">
                        <span className={`inline-flex items-center gap-1.5 font-medium ${e.success ? 'text-emerald-700' : 'text-red-700'}`}>
                          {e.success ? <CheckCircle2 size={15} aria-hidden /> : <XCircle size={15} aria-hidden />}
                          {e.success ? 'Signed in' : `Failed: ${e.failureReason}`}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-slate-700">
                        {e.deviceLabel}{e.isNewDevice && <span className="ml-2 text-xs font-semibold text-amber-700">New device</span>}
                      </td>
                      <td className="px-6 py-3 text-slate-500">{where(e)}</td>
                      <td className="whitespace-nowrap px-6 py-3 text-slate-500">{fmt(e.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-3">
              <p className="text-xs text-slate-500">Don&apos;t recognise something? Log out other devices and change your password.</p>
              {logins.length > 6 && (
                <button onClick={() => setShowAllLogins(v => !v)} className="text-sm font-medium text-[var(--accent)] hover:underline">
                  {showAllLogins ? 'Show less' : `Show all ${logins.length}`}
                </button>
              )}
            </footer>
          </>
        )}
      </Card>

      {/* Dialogs */}
      {dialog === 'password' && <PasswordDialog onClose={() => { close(); loadSessions(); loadLogins() }} />}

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

      <ConfirmDialog open={dialog === 'others'} onCancel={close} onConfirm={revokeOthers} isDanger
        title="Log out other devices?" confirmText="Log out others"
        message={`${others} other device${others === 1 ? '' : 's'} will be signed out within 30 seconds. You stay signed in here.`} />
    </div>
  )
}
