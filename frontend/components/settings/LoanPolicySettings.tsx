'use client'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Save, Clock, Check, X, IndianRupee, Percent, Lightbulb, CalendarClock, ArrowRight, Layers } from 'lucide-react'
import { settingsApi, fieldErrors } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { Modal } from '@/components/ui/Modal'
import { Field, inputCls, primaryBtnCls, secondaryBtnCls } from './ui'

const EMPTY = { type: 'FIXED', value: '0', graceDays: '0', startDate: '', foreclosureCharge: '0' }
type Form = typeof EMPTY
const KEY: Record<keyof Form, string> = {
  type: 'lateFee.type', value: 'lateFee.value', graceDays: 'lateFee.graceDays', startDate: 'lateFee.startDate', foreclosureCharge: 'foreclosure.chargePercent',
}
const LABEL: Record<string, string> = {
  'lateFee.type': 'Late fee type', 'lateFee.value': 'Late fee', 'lateFee.graceDays': 'Grace period (days)',
  'lateFee.startDate': 'Fees start from', 'foreclosure.chargePercent': 'Foreclosure charge (%)',
}
// A loan type's own late fee (the LoanCategory enum). All three empty: it uses the default late fee.
const LOAN_TYPES = [['GOLD', 'Gold'], ['PERSONAL', 'Personal'], ['VEHICLE', 'Vehicle'], ['BUSINESS', 'Business'], ['EDUCATION', 'Education'], ['HOME', 'Home'], ['AGRICULTURE', 'Agriculture']] as const
type LoanType = typeof LOAN_TYPES[number][0]
const ownKey = (c: LoanType, f: 'type' | 'value' | 'graceDays') => `lateFee.${c}.${f}`
const OWN_KEYS = LOAN_TYPES.flatMap(([c]) => (['type', 'value', 'graceDays'] as const).map(f => ownKey(c, f)))
type Own = Record<string, string>
const ownFromSettings = (s: Record<string, string>): Own => Object.fromEntries(OWN_KEYS.map(k => [k, s[k] ?? '']))
// Turned on in the form (its type is set when switched on), even while the fee box is being retyped
const hasOwn = (o: Own, c: LoanType) => o[ownKey(c, 'value')] !== '' || o[ownKey(c, 'type')] !== ''
for (const [c, name] of LOAN_TYPES) {
  LABEL[ownKey(c, 'type')] = `${name} loans: late fee type`
  LABEL[ownKey(c, 'value')] = `${name} loans: late fee`
  LABEL[ownKey(c, 'graceDays')] = `${name} loans: grace period (days)`
}

const FIELD_OF = Object.fromEntries(Object.entries(KEY).map(([f, k]) => [k, f])) as Record<string, keyof Form>
const show = (key: string, v: string | null) =>
  v === null || v === '' ? (OWN_KEYS.includes(key) ? 'Default' : '—') : key.endsWith('.type') ? (v === 'PERCENTAGE' ? 'Percentage of the EMI' : 'Fixed amount') : v

/** Same rules as the server for the loan types' own late fees. Keyed by setting key. */
function ownProblems(o: Own): Record<string, string> {
  const p: Record<string, string> = {}
  for (const [c] of LOAN_TYPES) {
    if (!hasOwn(o, c)) continue
    const raw = o[ownKey(c, 'value')], v = Number(raw), g = o[ownKey(c, 'graceDays')]
    if (raw === '') p[ownKey(c, 'value')] = 'Enter the fee (0 for none), or untick "Own late fee"'
    else if (!(v >= 0)) p[ownKey(c, 'value')] = 'Enter 0 or more'
    else if (v > 0 && o[ownKey(c, 'type')] === 'PERCENTAGE' && v > 100) p[ownKey(c, 'value')] = 'A percentage cannot be more than 100'
    if (v > 0 && (g === '' || !Number.isInteger(Number(g)) || Number(g) < 0)) p[ownKey(c, 'graceDays')] = 'Enter a whole number of days'
  }
  return p
}
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const SAMPLE_EMI = 5000

type Change = { key: string; oldValue: string | null; newValue: string }
type Request = { id: string; changes: Change[]; proposedBy: string; proposer: { name: string } | null; createdAt: string }

function fromSettings(s: Record<string, string>): Form {
  return {
    type: s['lateFee.type'] || EMPTY.type,
    value: s['lateFee.value'] ?? EMPTY.value,
    graceDays: s['lateFee.graceDays'] ?? EMPTY.graceDays,
    startDate: s['lateFee.startDate'] ?? EMPTY.startDate,
    foreclosureCharge: s['foreclosure.chargePercent'] ?? EMPTY.foreclosureCharge,
  }
}

// Same rules as the server, so most mistakes show before sending
function problems(f: Form): Partial<Record<keyof Form, string>> {
  const p: Partial<Record<keyof Form, string>> = {}
  const value = Number(f.value), grace = Number(f.graceDays), charge = Number(f.foreclosureCharge)
  if (f.value === '' || !(value >= 0)) p.value = 'Enter 0 or more'
  else if (f.type === 'PERCENTAGE' && value > 100) p.value = 'A percentage cannot be more than 100'
  if (f.graceDays === '' || !Number.isInteger(grace) || grace < 0) p.graceDays = 'Enter a whole number of days'
  if (value > 0 && !f.startDate) p.startDate = 'Choose the date late fees start from'
  if (f.foreclosureCharge === '' || !(charge >= 0 && charge <= 100)) p.foreclosureCharge = 'Enter a number from 0 to 100'
  return p
}

function RuleCard({ icon: Icon, title, description, children }: { icon: typeof Percent; title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex items-start gap-3 border-b border-slate-200 px-6 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-tint)] text-[var(--accent)]"><Icon size={18} aria-hidden /></span>
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{description}</p>
        </div>
      </header>
      <div className="px-6 py-5">{children}</div>
    </section>
  )
}

// Number input with a fixed unit on the right (₹, %, days)
function UnitInput({ id, unit, invalid, ...rest }: { id: string; unit: string; invalid: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative">
      <input id={id} aria-invalid={invalid} aria-describedby={`${id}-msg`} {...rest}
        className={`${inputCls} pr-14 ${invalid ? 'border-red-500!' : ''}`} />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{unit}</span>
    </div>
  )
}

export default function LoanPolicySettings() {
  const me = useAuthStore(s => s.user?.id)
  const [saved, setSaved] = useState<Form>(EMPTY)
  const [form, setForm] = useState<Form>(EMPTY)
  const [savedOwn, setSavedOwn] = useState<Own>(() => ownFromSettings({}))
  const [own, setOwn] = useState<Own>(() => ownFromSettings({}))
  const [pending, setPending] = useState<Request | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  // Keyed by form field (default rules) or by setting key (a loan type's own rule)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<{ affected: number; oldStartDate: string | null; newStartDate: string } | null>(null)
  const [decide, setDecide] = useState<'' | 'approve' | 'reject'>('')

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(false)
    try {
      const [s, reqs] = await Promise.all([settingsApi.get(), settingsApi.changeRequests('PENDING')])
      const f = fromSettings(s)
      setSaved(f)
      setForm(f)
      setSavedOwn(ownFromSettings(s))
      setOwn(ownFromSettings(s))
      setPending(reqs?.[0] ?? null)
    } catch { setFailed(true) } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const set = (k: keyof Form, v: string) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: '', form: '' })) }
  const setOwnField = (k: string, v: string) => { setOwn(o => ({ ...o, [k]: v })); setErrors(e => ({ ...e, [k]: '', form: '' })) }
  // Turning a loan type's own rule on starts from the default rule; off clears it back to the default
  const toggleOwn = (c: LoanType, on: boolean) => {
    setOwn(o => ({ ...o, [ownKey(c, 'type')]: on ? form.type || 'FIXED' : '', [ownKey(c, 'value')]: on ? form.value : '', [ownKey(c, 'graceDays')]: on ? form.graceDays : '' }))
    setErrors(e => ({ ...e, [ownKey(c, 'value')]: '', [ownKey(c, 'graceDays')]: '', form: '' }))
  }
  const changedDefault = (Object.keys(KEY) as (keyof Form)[]).filter(k => form[k] !== saved[k])
  const changedOwn = OWN_KEYS.filter(k => own[k] !== savedOwn[k])
  const changed = [...changedDefault.map(k => ({ key: KEY[k], value: form[k] })), ...changedOwn.map(k => ({ key: k, value: own[k] }))]

  const send = async () => {
    setPreview(null)
    setSaving(true)
    try {
      await settingsApi.saveMany(changed)
      toast.success('Sent for approval', 'Another administrator must approve this before it applies')
      await load()
    } catch (e: any) {
      const f = fieldErrors(e)
      const mapped = Object.fromEntries(Object.entries(f).map(([k, m]) => [FIELD_OF[k] ?? (OWN_KEYS.includes(k) ? k : 'form'), m]))
      setErrors(Object.keys(mapped).length ? mapped : { form: e.message || 'Could not send' })
    } finally { setSaving(false) }
  }

  const ownCharges = LOAN_TYPES.some(([c]) => Number(own[ownKey(c, 'value')]) > 0)
  const handleSave = async () => {
    const p: Record<string, string> = { ...problems(form), ...ownProblems(own) }
    // A loan type's own fee needs the shared start date too
    if (ownCharges && !form.startDate) p.startDate = 'Choose the date late fees start from'
    setErrors(p)
    if (Object.keys(p).length || !changed.length) return
    // Moving the start date earlier can start charging EMIs that were never charged: show how many first
    if (form.startDate && form.startDate !== saved.startDate && (Number(form.value) > 0 || ownCharges)) {
      setSaving(true)
      try {
        const r = await settingsApi.previewStartDate(form.startDate, form.graceDays)
        if (r.affected > 0) { setPreview(r); return }
      } catch (e: any) { setErrors({ form: e.message }); return } finally { setSaving(false) }
    }
    await send()
  }

  if (failed) {
    return (
      <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-6">
        <p className="text-sm text-red-700">Couldn&apos;t load the loan rules.</p>
        <button onClick={load} className={secondaryBtnCls}>Retry</button>
      </div>
    )
  }

  const mine = pending?.proposedBy === me
  const err = (k: string) => errors[k]
  const locked = loading || !!pending || saving
  const pct = form.type === 'PERCENTAGE'

  // Live example so the numbers are easy to sanity-check
  const value = Number(form.value), grace = Number(form.graceDays), charge = Number(form.foreclosureCharge)
  const fee = pct ? (SAMPLE_EMI * value) / 100 : value
  const example = !(value > 0) ? 'No late fee will be charged.'
    : Number.isFinite(fee) && Number.isInteger(grace)
      ? `An EMI of ${rupees(SAMPLE_EMI)} still unpaid ${grace + 1} day${grace + 1 === 1 ? '' : 's'} after its due date is charged a one-time late fee of ${rupees(fee)}.`
      : ''
  const closeExample = charge > 0 && charge <= 100 ? `Closing a loan early with ${rupees(100000)} unpaid principal costs ${rupees((100000 * charge) / 100)}.` : 'No charge for closing a loan early.'

  return (
    <div className="space-y-6">
      {/* Pending change */}
      {pending && (
        <section aria-labelledby="pending-title" className="overflow-hidden rounded-xl border border-amber-200 bg-white">
          <header className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 px-6 py-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700"><Clock size={18} aria-hidden /></span>
              <div className="text-sm">
                <h3 id="pending-title" className="font-semibold text-amber-900">Change waiting for approval</h3>
                <p className="text-amber-800">
                  Proposed by {mine ? 'you' : pending.proposer?.name ?? 'an administrator'} · {new Date(pending.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {mine ? ' · another administrator must approve it' : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {mine ? (
                <button onClick={async () => {
                  try { await settingsApi.cancelChange(pending.id); toast.success('Change cancelled', ''); load() } catch (e: any) { toast.error('Could not cancel', e.message) }
                }} className={secondaryBtnCls}>Cancel my change</button>
              ) : (
                <>
                  <button onClick={() => setDecide('reject')} className={secondaryBtnCls}><X size={16} className="mr-1.5" />Reject</button>
                  <button onClick={() => setDecide('approve')} className={primaryBtnCls}><Check size={16} />Approve</button>
                </>
              )}
            </div>
          </header>
          <ul className="divide-y divide-slate-100">
            {pending.changes.map(c => (
              <li key={c.key} className="grid gap-1 px-6 py-3 text-sm sm:grid-cols-[200px_1fr] sm:items-center">
                <span className="font-medium text-slate-700">{LABEL[c.key] ?? c.key}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-500 line-through">{show(c.key, c.oldValue)}</span>
                  <ArrowRight size={14} className="text-slate-400" aria-label="changes to" />
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">{show(c.key, c.newValue)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <fieldset disabled={locked} className="min-w-0 space-y-6">
        <legend className="sr-only">Loan rules</legend>

        <RuleCard icon={CalendarClock} title="Late fee" description="Charged once per EMI that stays unpaid after the grace period. This is the default for every loan type without its own late fee below.">
          <div className="space-y-5">
            <div>
              <p id="late-fee-type-label" className="mb-1.5 block text-sm font-medium text-slate-700">How the fee is worked out</p>
              <div role="radiogroup" aria-labelledby="late-fee-type-label" className="inline-flex rounded-lg bg-slate-100 p-1">
                {([['FIXED', 'Fixed amount', IndianRupee], ['PERCENTAGE', '% of the EMI', Percent]] as const).map(([v, label, Icon]) => (
                  <button key={v} type="button" role="radio" aria-checked={form.type === v} onClick={() => set('type', v)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] ${
                      form.type === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                    <Icon size={15} aria-hidden />{label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <Field id="late-fee-value" label={pct ? 'Fee (% of EMI)' : 'Fee amount'} hint="0 means no late fees" error={err('value')}>
                <UnitInput id="late-fee-value" unit={pct ? '%' : '₹'} invalid={!!err('value')} type="number" min="0" step="any"
                  value={form.value} onChange={e => set('value', e.target.value)} />
              </Field>
              <Field id="late-fee-grace" label="Grace period" hint="Days after the due date" error={err('graceDays')}>
                <UnitInput id="late-fee-grace" unit="days" invalid={!!err('graceDays')} type="number" min="0" step="1"
                  value={form.graceDays} onChange={e => set('graceDays', e.target.value)} />
              </Field>
              <Field id="late-fee-start" label="Fees start from" hint="EMIs due on or after this date" error={err('startDate')}>
                <input id="late-fee-start" type="date" aria-invalid={!!err('startDate')} aria-describedby="late-fee-start-msg"
                  className={`${inputCls} ${err('startDate') ? 'border-red-500!' : ''}`} value={form.startDate} onChange={e => set('startDate', e.target.value)} />
              </Field>
            </div>

            {example && (
              <p className="flex items-start gap-2 rounded-lg bg-[var(--accent-tint)] px-4 py-3 text-sm text-slate-700" aria-live="polite">
                <Lightbulb size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden />{example}
              </p>
            )}
          </div>
        </RuleCard>

        <RuleCard icon={Layers} title="Late fee by loan type" description="Give a loan type its own late fee instead of the default. Fees start from the same date for every loan type.">
          <ul className="divide-y divide-slate-100">
            {LOAN_TYPES.map(([c, name]) => {
              const on = hasOwn(own, c)
              const t = own[ownKey(c, 'type')] === 'PERCENTAGE'
              return (
                <li key={c} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-800">{name} loans</span>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                      <input type="checkbox" checked={on} onChange={e => toggleOwn(c, e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                      Own late fee
                    </label>
                  </div>
                  {!on ? (
                    <p className="mt-1 text-sm text-slate-500">Uses the default late fee.</p>
                  ) : (
                    <div className="mt-3 grid gap-4 sm:grid-cols-3">
                      <Field id={`${c}-type`} label="Worked out as">
                        <select id={`${c}-type`} className={inputCls} value={own[ownKey(c, 'type')] || 'FIXED'} onChange={e => setOwnField(ownKey(c, 'type'), e.target.value)}>
                          <option value="FIXED">Fixed amount</option>
                          <option value="PERCENTAGE">% of the EMI</option>
                        </select>
                      </Field>
                      <Field id={`${c}-value`} label={t ? 'Fee (% of EMI)' : 'Fee amount'} hint="0 means no late fee" error={err(ownKey(c, 'value'))}>
                        <UnitInput id={`${c}-value`} unit={t ? '%' : '₹'} invalid={!!err(ownKey(c, 'value'))} type="number" min="0" step="any"
                          value={own[ownKey(c, 'value')]} onChange={e => setOwnField(ownKey(c, 'value'), e.target.value)} />
                      </Field>
                      <Field id={`${c}-grace`} label="Grace period" hint="Days after the due date" error={err(ownKey(c, 'graceDays'))}>
                        <UnitInput id={`${c}-grace`} unit="days" invalid={!!err(ownKey(c, 'graceDays'))} type="number" min="0" step="1"
                          value={own[ownKey(c, 'graceDays')]} onChange={e => setOwnField(ownKey(c, 'graceDays'), e.target.value)} />
                      </Field>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </RuleCard>

        <RuleCard icon={Percent} title="Foreclosure" description="Charged when a customer closes a loan before its last EMI.">
          <div className="space-y-5">
            <div className="max-w-xs">
              <Field id="foreclosure-charge" label="Charge" hint="Percent of the unpaid principal" error={err('foreclosureCharge')}>
                <UnitInput id="foreclosure-charge" unit="%" invalid={!!err('foreclosureCharge')} type="number" min="0" max="100" step="any"
                  value={form.foreclosureCharge} onChange={e => set('foreclosureCharge', e.target.value)} />
              </Field>
            </div>
            <p className="flex items-start gap-2 rounded-lg bg-[var(--accent-tint)] px-4 py-3 text-sm text-slate-700" aria-live="polite">
              <Lightbulb size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden />{closeExample}
            </p>
          </div>
        </RuleCard>
      </fieldset>

      {errors.form && <p role="alert" className="text-sm text-red-600">{errors.form}</p>}

      {/* Save bar */}
      <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-5 py-3 shadow-sm backdrop-blur">
        <p className="text-sm text-slate-600">
          {pending ? 'Editing is locked until the waiting change is approved, rejected or cancelled.'
            : changed.length ? `${changed.length} change${changed.length === 1 ? '' : 's'} · a second administrator must approve`
              : 'Changes apply only after a second administrator approves them.'}
        </p>
        <div className="flex gap-2">
          {changed.length > 0 && !pending && <button onClick={() => { setForm(saved); setOwn(savedOwn); setErrors({}) }} disabled={saving} className={secondaryBtnCls}>Discard</button>}
          <button onClick={handleSave} disabled={saving || loading || !!pending || !changed.length} className={primaryBtnCls}>
            <Save size={16} /> {saving ? 'Sending…' : 'Send for approval'}
          </button>
        </div>
      </div>

      <Modal open={!!preview} onClose={() => setPreview(null)} title="Check before sending" size="sm"
        footer={<><button onClick={() => setPreview(null)} className={secondaryBtnCls}>Go back</button><button onClick={send} className={primaryBtnCls}>Send for approval</button></>}>
        {preview && (
          <p className="text-sm text-slate-700">
            Moving the start date {preview.oldStartDate ? `from ${preview.oldStartDate} ` : ''}to {preview.newStartDate} means{' '}
            <strong>{preview.affected} unpaid EMI{preview.affected === 1 ? '' : 's'}</strong> on running loans will be charged a late fee at the next hourly check, once approved.
          </p>
        )}
      </Modal>

      {decide === 'approve' && pending && <ApproveDialog id={pending.id} onClose={() => setDecide('')} onDone={load} />}
      {decide === 'reject' && pending && <RejectDialog id={pending.id} onClose={() => setDecide('')} onDone={load} />}
    </div>
  )
}

function ApproveDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await settingsApi.approveChange(id, password)
      toast.success('Approved', 'The new rules apply from the next hourly check')
      onClose()
      onDone()
    } catch (e: any) { setError(e.message || 'Could not approve') } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Approve loan rules change" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-600">Enter your password to confirm. This changes the fees charged to customers.</p>
        <Field id="approve-pw" label="Your password">
          <input id="approve-pw" type="password" autoComplete="current-password" required value={password} onChange={e => { setPassword(e.target.value); setError('') }} className={inputCls} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={busy || !password} className={primaryBtnCls}>{busy ? 'Approving…' : 'Approve'}</button>
        </div>
      </form>
    </Modal>
  )
}

function RejectDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await settingsApi.rejectChange(id, reason.trim() || undefined)
      toast.success('Change rejected', '')
      onClose()
      onDone()
    } catch (e: any) { toast.error('Could not reject', e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Reject loan rules change" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Field id="reject-reason" label="Reason (optional)">
          <textarea id="reject-reason" maxLength={300} rows={3} value={reason} onChange={e => setReason(e.target.value)} className={`${inputCls} h-auto py-2`} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtnCls}>{busy ? 'Rejecting…' : 'Reject'}</button>
        </div>
      </form>
    </Modal>
  )
}
