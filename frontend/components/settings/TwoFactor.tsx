'use client'
import { useRef, useState, type ReactNode } from 'react'
import { AlertCircle, AlertTriangle, Check, Copy, Download, ShieldCheck, Smartphone } from 'lucide-react'
import { accountSecurityApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'
import { CodeInput, type CodeInputHandle } from '@/components/auth/CodeInput'
import { primaryBtnCls, secondaryBtnCls } from './ui'

/** Recovery codes are shown once; the user must confirm they saved them before continuing. */
export function RecoveryCodesView({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  const text = `Dada Finance recovery codes\nEach code works once.\n\n${codes.join('\n')}\n`
  const copy = () => navigator.clipboard?.writeText(text).then(() => toast.success('Copied', 'Store them somewhere safe')).catch(() => {})
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    a.download = 'recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900 ring-1 ring-amber-200">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
        <p>Save these now. If you lose your phone, each code lets you sign in once. <strong>They won&apos;t be shown again.</strong></p>
      </div>
      <ol aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm text-slate-900">
        {codes.map((c, i) => (
          <li key={c} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
            <span className="w-4 text-right text-xs text-slate-400" aria-hidden>{i + 1}</span>{c}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={secondaryBtnCls}><Copy size={16} className="mr-1.5" />Copy all</button>
        <button type="button" onClick={download} className={secondaryBtnCls}><Download size={16} className="mr-1.5" />Download .txt</button>
      </div>
      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 p-3 text-sm text-slate-700 has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--accent-tint)]">
        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        I saved these codes somewhere safe
      </label>
      <button type="button" disabled={!saved} onClick={onDone} className={`${primaryBtnCls} w-full sm:w-auto`}>Done</button>
    </div>
  )
}

function Step({ n, title, done, last, children }: { n: number; title: string; done?: boolean; last?: boolean; children?: ReactNode }) {
  return (
    <li className={`relative flex gap-4 ${last ? '' : 'pb-6'}`}>
      {/* line to the next step */}
      {!last && <span aria-hidden className="absolute left-[15px] top-9 bottom-1 w-px bg-slate-200" />}
      <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${done ? 'bg-emerald-500 text-white' : 'bg-[var(--accent-tint)] text-[var(--accent)]'}`}>
        {done ? <Check size={16} aria-label="Done" /> : n}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {children && <div className="mt-2 text-sm text-slate-600">{children}</div>}
      </div>
    </li>
  )
}

/** Setup: scan the QR, confirm with a code, then save the recovery codes. */
export function TwoFactorSetup({ onEnabled, onCancel }: { onEnabled: () => void; onCancel?: () => void }) {
  const [setup, setSetup] = useState<{ qrDataUrl: string; secret: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const codeRef = useRef<CodeInputHandle>(null)

  const start = async () => {
    setBusy(true)
    try { setSetup(await accountSecurityApi.twoFactorSetup()) }
    catch (e: any) { toast.error('Could not start setup', e.message) }
    finally { setBusy(false) }
  }

  const enable = async (value: string) => {
    if (busy) return
    if (!/^\d{6}$/.test(value)) { setError('Enter all 6 digits from the app'); codeRef.current?.shake(); return }
    setBusy(true)
    setError('')
    try {
      const res = await accountSecurityApi.twoFactorEnable(value)
      setCodes(res.recoveryCodes)
    } catch (e: any) {
      setError(e.message || 'That code didn’t work. Enter the newest code from your app.')
      setCode('')
      codeRef.current?.shake()
      setTimeout(() => codeRef.current?.focus(), 0)
    } finally { setBusy(false) }
  }

  const copyKey = () => setup && navigator.clipboard?.writeText(setup.secret).then(() => toast.success('Key copied')).catch(() => {})

  if (codes) return <RecoveryCodesView codes={codes} onDone={onEnabled} />

  if (!setup) {
    return (
      <div className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-[var(--accent)] ring-1 ring-slate-200"><Smartphone size={20} aria-hidden /></span>
          <p className="text-sm text-slate-600">
            You&apos;ll need an authenticator app on your phone, such as <strong className="font-medium text-slate-800">Google Authenticator</strong> or <strong className="font-medium text-slate-800">Microsoft Authenticator</strong>. It takes about a minute.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={start} disabled={busy} className={primaryBtnCls}>
            <ShieldCheck size={16} /> {busy ? 'Starting…' : 'Start setup'}
          </button>
          {onCancel && <button type="button" onClick={onCancel} className={secondaryBtnCls}>Cancel</button>}
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={e => { e.preventDefault(); enable(code) }} className="space-y-6">
      <ol aria-label="Setup steps">
        <Step n={1} title="Install an authenticator app" done>
          Google Authenticator, Microsoft Authenticator or any app that supports time-based codes.
        </Step>
        <Step n={2} title="Scan this QR code with the app">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={168} height={168} className="rounded-xl border border-slate-200 bg-white p-2" />
            <details className="min-w-0 flex-1 rounded-xl border border-slate-200 p-3 open:bg-slate-50">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Can&apos;t scan? Type a key instead</summary>
              <div className="mt-2 flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2.5 py-2 font-mono text-[13px] text-slate-900 ring-1 ring-slate-200">{setup.secret}</code>
                <button type="button" onClick={copyKey} aria-label="Copy key" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-500 ring-1 ring-slate-200 hover:bg-white hover:text-slate-800"><Copy size={15} /></button>
              </div>
            </details>
          </div>
        </Step>
        <Step n={3} last title="Enter the 6-digit code the app shows">
          <div className="space-y-2 sm:max-w-sm">
            <p id="totp-enable-hint" className="sr-only">6-digit code from your authenticator app</p>
            <CodeInput ref={codeRef} value={code} disabled={busy} invalid={!!error} labelledBy="totp-enable-hint" describedBy={error ? 'totp-enable-msg' : undefined}
              onChange={v => { setCode(v); setError('') }} onComplete={enable} />
            <p id="totp-enable-msg" role="alert" className={`flex items-center gap-1.5 text-sm text-red-600 min-h-5 ${error ? '' : 'invisible'}`}>
              {error && <><AlertCircle size={15} aria-hidden className="shrink-0" />{error}</>}
            </p>
          </div>
        </Step>
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || code.length !== 6} className={primaryBtnCls}>{busy ? 'Checking…' : 'Turn on two-step verification'}</button>
        {onCancel && <button type="button" onClick={onCancel} className={secondaryBtnCls}>Cancel</button>}
      </div>
    </form>
  )
}
