'use client'
import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import { Send, CheckCircle, AlertCircle, Clock, X, Plus, ChevronRight, Smartphone, AlertTriangle } from 'lucide-react'
import { apiClient } from '@/lib/apiClient'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field, inputCls, primaryBtnCls, secondaryBtnCls } from './ui'

type TestNumber = { id: string; phone: string; label: string | null; verifiedAt: string | null }
type BlastMessage = { id: string; templateKey: string; status: string; attempts: number; errorCode: string | null }
type Blast = { id: string; phone: string; total: number; messages: BlastMessage[]; done: boolean }

const SAMPLES: Array<{ key: string; label: string; placeholder: string; pattern: RegExp }> = [
  { key: 'name', label: 'Customer name', placeholder: 'Ramesh Kumar', pattern: /^[A-Za-z .'-]*$/ },
  { key: 'loanNo', label: 'Loan number', placeholder: 'LN-2024-001', pattern: /^[A-Za-z0-9/-]*$/ },
  { key: 'amount', label: 'Amount (₹)', placeholder: '50000', pattern: /^\d{0,9}(\.\d{1,2})?$/ },
  { key: 'emiAmount', label: 'EMI amount (₹)', placeholder: '4500', pattern: /^\d{0,9}(\.\d{1,2})?$/ },
  { key: 'dueDate', label: 'Due date', placeholder: '15 Jan 2025', pattern: /^[A-Za-z0-9 /-]*$/ },
  { key: 'receiptNo', label: 'Receipt number', placeholder: 'RCP-2024-001', pattern: /^[A-Za-z0-9/-]*$/ },
]

const STATUS: Record<string, { label: string; cls: string; Icon: typeof Clock }> = {
  QUEUED: { label: 'Queued', cls: 'bg-amber-50 text-amber-800 ring-amber-200', Icon: Clock },
  ACCEPTED: { label: 'Accepted by provider', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Icon: CheckCircle },
  DRY_RUN: { label: 'Test mode (not sent)', cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200', Icon: CheckCircle },
  FAILED: { label: 'Failed', cls: 'bg-red-50 text-red-700 ring-red-200', Icon: AlertCircle },
  SKIPPED: { label: 'Skipped', cls: 'bg-slate-100 text-slate-600 ring-slate-200', Icon: AlertCircle },
}
const pretty = (k: string) => k.toLowerCase().split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

function Step({ n, title, description, done, children }: { n: number; title: string; description: string; done?: boolean; children: ReactNode }) {
  return (
    <section className="relative rounded-xl border border-slate-200 bg-white p-5 sm:pl-16">
      <span className={`mb-3 flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold sm:absolute sm:left-5 sm:top-5 sm:mb-0 ${
        done ? 'bg-emerald-100 text-emerald-700' : 'bg-[var(--accent-tint-md)] text-[var(--accent)]'}`}>{done ? <CheckCircle size={16} aria-label="Done" /> : n}</span>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-0.5 text-sm text-slate-500">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function TestNumbers({ numbers, reload }: { numbers: TestNumber[] | null; reload: () => void }) {
  const token = useAuthStore(s => s.token) ?? undefined
  const [adding, setAdding] = useState(false)
  const [phone, setPhone] = useState('')
  const [label, setLabel] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<TestNumber | null>(null)

  const reset = () => { setAdding(false); setSentTo(''); setPhone(''); setLabel(''); setOtp(''); setError('') }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter a valid 10-digit mobile number'); return }
    setBusy(true); setError('')
    try {
      await apiClient.post('/sms/test-numbers', { phone, ...(label.trim() ? { label: label.trim() } : {}) }, token)
      setSentTo(phone); setOtp('')
      toast.success('Code sent', `Enter the code sent to ${phone}`)
    } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await apiClient.post('/sms/test-numbers/verify', { phone: sentTo, otp }, token)
      toast.success('Test number added', sentTo)
      reset()
      reload()
    } catch (e: any) { setError(e.message); setOtp('') } finally { setBusy(false) }
  }

  const remove = async (n: TestNumber) => {
    try { await apiClient.delete(`/sms/test-numbers/${n.id}`, token); toast.success('Removed', n.phone); reload() }
    catch (e: any) { toast.error('Could not remove', e.message) }
  }

  return (
    <>
      {numbers === null ? (
        <div className="h-9 w-64 animate-pulse rounded-full bg-slate-100" aria-busy="true" />
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label="Test numbers">
          {numbers.map(n => (
            <li key={n.id} className={`inline-flex items-center gap-2 rounded-full border py-1 pl-3 pr-1 text-sm ${n.verifiedAt ? 'border-slate-200 bg-slate-50' : 'border-amber-200 bg-amber-50'}`}>
              <Smartphone size={14} className="text-slate-400" aria-hidden />
              <span className="font-mono text-slate-900">{n.phone}</span>
              {n.label && <span className="text-slate-500">{n.label}</span>}
              {n.verifiedAt
                ? <CheckCircle size={14} className="text-emerald-600" aria-label="Verified" />
                : <span className="text-xs font-semibold text-amber-800">Not verified</span>}
              <button onClick={() => setRemoving(n)} aria-label={`Remove ${n.phone}`} className="rounded-full p-1 text-slate-400 hover:bg-white hover:text-red-600"><X size={14} /></button>
            </li>
          ))}
          {!adding && (
            <li>
              <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-slate-300 px-3 py-1.5 text-sm font-medium text-[var(--accent)] hover:border-[var(--accent)]">
                <Plus size={14} />Add number
              </button>
            </li>
          )}
        </ul>
      )}

      {adding && (
        <div className="mt-4 rounded-lg bg-slate-50 p-4">
          {sentTo ? (
            <form onSubmit={verify} className="flex flex-wrap items-end gap-3">
              <Field id="test-otp" label={`Code sent to ${sentTo}`}>
                <input id="test-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} className={`${inputCls} w-40 tracking-widest`} />
              </Field>
              <button type="submit" disabled={busy || otp.length < 4} className={primaryBtnCls}>Verify</button>
              <button type="button" onClick={reset} className={secondaryBtnCls}>Cancel</button>
            </form>
          ) : (
            <form onSubmit={add} className="flex flex-wrap items-end gap-3">
              <Field id="test-phone" label="Mobile number">
                <input id="test-phone" type="tel" inputMode="numeric" maxLength={10} placeholder="9876543210" value={phone} onChange={e => { setPhone(e.target.value.replace(/\D/g, '')); setError('') }} className={`${inputCls} w-44`} />
              </Field>
              <Field id="test-label" label="Label (optional)">
                <input id="test-label" maxLength={50} placeholder="My phone" value={label} onChange={e => setLabel(e.target.value)} className={`${inputCls} w-44`} />
              </Field>
              <button type="submit" disabled={busy || phone.length !== 10} className={primaryBtnCls}>{busy ? 'Sending…' : 'Send code'}</button>
              <button type="button" onClick={reset} className={secondaryBtnCls}>Cancel</button>
            </form>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        </div>
      )}

      <ConfirmDialog open={!!removing} onCancel={() => setRemoving(null)} onConfirm={() => removing && remove(removing)} isDanger
        title="Remove test number?" confirmText="Remove" message={`Test messages can no longer be sent to ${removing?.phone}.`} />
    </>
  )
}

export default function SmsTestSettings() {
  const token = useAuthStore(s => s.token) ?? undefined
  const [numbers, setNumbers] = useState<TestNumber[] | null>(null)
  const [phone, setPhone] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [blast, setBlast] = useState<Blast | null>(null)
  const [starting, setStarting] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadNumbers = useCallback(() => {
    apiClient.get<{ data: TestNumber[] }>('/sms/test-numbers', token)
      .then(r => setNumbers(r.data))
      .catch((e: any) => { setNumbers([]); toast.error('Could not load test numbers', e.message) })
  }, [token])
  useEffect(loadNumbers, [loadNumbers])

  const verified = (numbers ?? []).filter(n => n.verifiedAt)
  useEffect(() => { if (!verified.some(n => n.phone === phone)) setPhone(verified[0]?.phone ?? '') }, [numbers]) // only when the list changes

  // Poll the server for real per-message status until every message has left the queue
  const poll = useCallback((id: string) => {
    apiClient.get<{ data: Blast }>(`/sms/test-blast/${id}`, token).then(r => {
      setBlast(r.data)
      if (!r.data.done) timer.current = setTimeout(() => poll(id), 3000)
    }).catch(() => { timer.current = setTimeout(() => poll(id), 6000) })
  }, [token])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs = Object.fromEntries(SAMPLES.filter(s => values[s.key] && !s.pattern.test(values[s.key])).map(s => [s.key, 'Contains characters that are not allowed']))
    setErrors(errs)
    if (Object.keys(errs).length || !phone) return
    setStarting(true)
    try {
      const body = { phone, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())) }
      const r = await apiClient.post<{ data: { id: string; total: number } }>('/sms/test-blast', body, token)
      setBlast({ id: r.data.id, phone, total: r.data.total, messages: [], done: false })
      poll(r.data.id)
    } catch (e: any) {
      const f = Array.isArray(e.errors) ? Object.fromEntries(e.errors.map((x: any) => [x.field, x.message])) : {}
      setErrors(Object.keys(f).length ? f : { form: e.message })
    } finally { setStarting(false) }
  }

  const finished = blast?.messages.filter(m => m.status !== 'QUEUED').length ?? 0
  const running = !!blast && !blast.done
  const filled = SAMPLES.filter(s => values[s.key]?.trim()).length
  const sampleErrors = SAMPLES.some(s => errors[s.key])

  return (
    <div className="space-y-4">
      <div role="note" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
        <p>A test sends every active template once, through the normal queue. These are <strong>real SMS messages</strong> when SMS is live, they count towards the daily SMS cap, and tests are limited per day.</p>
      </div>

      <Step n={1} title="Test numbers" done={verified.length > 0}
        description="Tests only go to numbers on this list. Each number is confirmed with a code sent to it.">
        <TestNumbers numbers={numbers} reload={loadNumbers} />
      </Step>

      <form onSubmit={start} className="space-y-4">
        <fieldset disabled={running || starting || verified.length === 0} className="min-w-0 space-y-4">
          <Step n={2} title="Sample values" done={filled > 0}
            description="Optional. Fill in what should appear in the messages; anything left empty uses a default.">
            <details open={sampleErrors || undefined} className="group">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-[var(--accent)]">
                <ChevronRight size={16} className="transition-transform group-open:rotate-90" aria-hidden />
                {filled ? `${filled} of ${SAMPLES.length} filled` : `Show ${SAMPLES.length} fields`}
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {SAMPLES.map(s => (
                  <Field key={s.key} id={`sample-${s.key}`} label={s.label} error={errors[s.key]}>
                    <input id={`sample-${s.key}`} placeholder={s.placeholder} maxLength={40} value={values[s.key] ?? ''}
                      aria-invalid={!!errors[s.key]} aria-describedby={`sample-${s.key}-msg`}
                      onChange={e => { setValues(v => ({ ...v, [s.key]: e.target.value })); setErrors(x => ({ ...x, [s.key]: '', form: '' })) }}
                      className={`${inputCls} ${errors[s.key] ? 'border-red-500!' : ''}`} />
                  </Field>
                ))}
              </div>
            </details>
          </Step>

          <Step n={3} title="Send" description="Pick a verified number and start the test.">
            {verified.length === 0 ? (
              <p className="text-sm text-slate-500">Add and verify a test number in step 1 first.</p>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <Field id="blast-phone" label="Send to">
                  <select id="blast-phone" value={phone} onChange={e => setPhone(e.target.value)} className={`${inputCls} w-64`}>
                    {verified.map(n => <option key={n.id} value={n.phone}>{n.phone}{n.label ? ` (${n.label})` : ''}</option>)}
                  </select>
                </Field>
                <button type="submit" disabled={running || starting || !phone} className={`${primaryBtnCls} h-10 px-6`}>
                  <Send size={16} />{starting ? 'Starting…' : running ? 'Sending…' : 'Send test'}
                </button>
              </div>
            )}
            {errors.form && <p role="alert" className="mt-3 text-sm text-red-600">{errors.form}</p>}
          </Step>
        </fieldset>
      </form>

      {blast && (
        <section aria-label="Test results" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <header className="border-b border-slate-200 px-5 py-4" aria-live="polite">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">{blast.done ? 'Finished' : 'Sending…'} <span className="font-normal text-slate-500">to {blast.phone}</span></h3>
              <div className="flex items-center gap-3">
                <span className="text-sm tabular-nums text-slate-500">{finished} / {blast.total}</span>
                {blast.done && <button type="button" onClick={() => setBlast(null)} className={`${secondaryBtnCls} h-8! px-3!`}>Clear</button>}
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={blast.total} aria-valuenow={finished} aria-label="Test progress">
              <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${blast.total ? (finished / blast.total) * 100 : 0}%` }} />
            </div>
          </header>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {blast.messages.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">Waiting for the queue…</li>}
            {blast.messages.map(m => {
              const s = STATUS[m.status] ?? STATUS.QUEUED
              return (
                <li key={m.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="flex-1 font-medium text-slate-700">{pretty(m.templateKey)}</span>
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${s.cls}`}>
                    <s.Icon size={12} aria-hidden />{s.label}{m.errorCode ? ` · ${m.errorCode}` : ''}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
