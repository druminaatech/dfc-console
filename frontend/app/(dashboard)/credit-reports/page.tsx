'use client'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { MaterialIcon } from '@/components/ui/MaterialIcon'
import { customersApi, creditReportsApi, fieldErrors, type CibilReport } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'

// Must match CONSENT_VERSION on the server; change the wording and the version together
const CONSENT_VERSION = 'cibil-pdf-1.0'
const CONSENT_TEXT = 'The customer has been told that we will fetch their TransUnion CIBIL credit report through Surepass to assess this loan, that a PDF of the report will be stored with their file, and that this is recorded as an enquiry on their credit record. They have given explicit consent.'
const RECENT_DAYS = 30

type Customer = { id: string; appNo: string; name: string; phone: string; pan?: string | null; gender?: string | null; email?: string | null }
type Form = { name: string; pan: string; mobile: string; gender: '' | 'male' | 'female'; userEmail: string }

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const MOBILE_RE = /^[6-9]\d{9}$/

function band(score: number) {
  if (score >= 750) return { label: 'Excellent', color: 'var(--success)' }
  if (score >= 700) return { label: 'Good', color: '#22a06b' }
  if (score >= 650) return { label: 'Fair', color: '#d97706' }
  return { label: 'Poor', color: 'var(--error)' }
}

const daysAgo = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

const STATUS_TEXT: Record<CibilReport['status'], string> = {
  SUCCESS: 'Fetched', NOT_FOUND: 'Not found in bureau', FAILED: 'Failed', PENDING: 'In progress',
}

function validate(f: Form) {
  const e: Record<string, string> = {}
  if (!f.name.trim()) e.name = 'Name is required'
  if (!PAN_RE.test(f.pan)) e.pan = 'Enter a valid PAN, like ABCDE1234F'
  if (!MOBILE_RE.test(f.mobile)) e.mobile = 'Enter a valid 10-digit mobile number'
  if (!f.gender) e.gender = 'Select male or female, as on the PAN records'
  if (f.userEmail && !/^\S+@\S+\.\S+$/.test(f.userEmail)) e.userEmail = 'Enter a valid email'
  return e
}

/** Half-circle dial from 300 to 900 */
function ScoreDial({ score }: { score: number }) {
  const b = band(score)
  const pct = (score - 300) / 600
  const r = 80
  const len = Math.PI * r
  return (
    <div className="flex flex-col items-center" role="img" aria-label={`CIBIL score ${score}, ${b.label}`}>
      <svg viewBox="0 0 200 110" className="w-56">
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--border)" strokeWidth="14" strokeLinecap="round" />
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke={b.color} strokeWidth="14" strokeLinecap="round"
          strokeDasharray={len} strokeDashoffset={len * (1 - pct)} style={{ transition: 'stroke-dashoffset 700ms ease' }} />
      </svg>
      <div className="-mt-14 text-center">
        <div className="text-4xl font-bold [color:var(--text-primary)] tabular-nums">{score}</div>
        <div className="text-sm font-semibold" style={{ color: b.color }}>{b.label}</div>
      </div>
      <div className="flex justify-between w-56 mt-2 text-[11px] [color:var(--text-secondary)]"><span>300</span><span>900</span></div>
    </div>
  )
}

function Panel({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border [border-color:var(--border)] [background:var(--card)]">
      <header className="flex items-center justify-between gap-3 px-5 py-3 border-b [border-color:var(--border)]">
        <h2 className="text-sm font-bold [color:var(--text-primary)]">{title}</h2>
        {aside}
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

export default function CreditReportsPage() {
  const { hasPermission } = useAuthStore()
  const canCheck = hasPermission('credit_report.check')

  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Customer[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState('') // the query the current matches belong to
  const [customer, setCustomer] = useState<Customer | null>(null)

  const [form, setForm] = useState<Form>({ name: '', pan: '', mobile: '', gender: '', userEmail: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CibilReport | null>(null)
  const [history, setHistory] = useState<CibilReport[]>([])
  const [recent, setRecent] = useState<CibilReport[]>([])
  const idemKey = useRef<string | null>(null)

  useEffect(() => { creditReportsApi.recent().then(setRecent).catch(() => setRecent([])) }, [])

  // Debounced customer search
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2 || customer) { setMatches([]); setSearched(''); return }
    const t = setTimeout(async () => {
      setSearching(true)
      try {
        const r: any = await customersApi.getAll({ search: q, limit: 8 })
        setMatches(Array.isArray(r) ? r : (r?.customers ?? []))
      } catch (e: any) {
        setMatches([])
        toast.error('Search failed', e.message)
      } finally { setSearching(false); setSearched(q) }
    }, 300)
    return () => clearTimeout(t)
  }, [query, customer])

  const pick = (c: Customer) => {
    setCustomer(c)
    setQuery('')
    setMatches([])
    setResult(null)
    setConsent(false)
    setErrors({})
    idemKey.current = null
    const g = c.gender?.toLowerCase()
    setForm({ name: c.name ?? '', pan: '', mobile: c.phone ?? '', gender: g === 'male' || g === 'female' ? g : '', userEmail: c.email ?? '' })
    creditReportsApi.forCustomer(c.id).then(setHistory).catch(() => setHistory([]))
  }

  const reset = () => { setCustomer(null); setHistory([]); setResult(null) }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm(f => ({ ...f, [k]: v }))
    setErrors(e => ({ ...e, [k]: '' }))
    idemKey.current = null // changed details are a new request
  }

  const lastSuccess = history.find(h => h.status === 'SUCCESS')
  const recentWarning = lastSuccess && daysAgo(lastSuccess.createdAt) < RECENT_DAYS ? lastSuccess : null

  const submit = async () => {
    if (!customer) return
    const e = validate(form)
    setErrors(e)
    if (Object.keys(e).length || !consent || form.gender === '') return
    idemKey.current ??= crypto.randomUUID()
    setBusy(true)
    try {
      const report = await creditReportsApi.fetch(customer.id, {
        name: form.name.trim(), pan: form.pan, mobile: form.mobile, gender: form.gender,
        userEmail: form.userEmail.trim() || undefined, consent: 'Y', consentVersion: CONSENT_VERSION,
      }, idemKey.current)
      setResult(report)
      setConsent(false)
      if (!report.hasPdf) toast.warning('Score fetched', 'The PDF could not be saved. Do not fetch again just for the PDF: contact your administrator.')
      else toast.success('Credit report fetched')
    } catch (err: any) {
      const fe = fieldErrors(err)
      if (Object.keys(fe).length) setErrors(fe)
      toast.error('Could not fetch the report', err.message)
    } finally {
      idemKey.current = null
      setBusy(false)
      creditReportsApi.forCustomer(customer.id).then(setHistory).catch(() => {})
      creditReportsApi.recent().then(setRecent).catch(() => {})
    }
  }

  const openPdf = async (id: string) => {
    // Opened before the await so pop-up blockers allow it
    const w = window.open('', '_blank')
    try {
      const { url } = await creditReportsApi.pdfLink(id)
      if (w) { w.opener = null; w.location.href = url } else window.location.href = url
    } catch (err: any) {
      w?.close()
      toast.error('Could not open the PDF', err.message)
    }
  }

  const ReportRow = ({ r, showCustomer }: { r: CibilReport; showCustomer?: boolean }) => (
    <li className="flex items-center gap-3 py-3">
      <div className="w-12 text-center">
        {r.score != null
          ? <span className="text-lg font-bold tabular-nums" style={{ color: band(r.score).color }}>{r.score}</span>
          : <MaterialIcon name={r.status === 'SUCCESS' ? 'help' : 'error'} size={20} className="[color:var(--text-secondary)]" />}
      </div>
      <div className="flex-1 min-w-0">
        {showCustomer && r.customer && (
          <button className="block text-sm font-semibold truncate [color:var(--text-primary)] hover:underline cursor-pointer text-left"
            onClick={() => customersApi.getById(r.customer!.id).then((c: any) => pick(c?.customer ?? c)).catch((e: any) => toast.error('Could not open customer', e.message))}>
            {r.customer.name} <span className="font-normal [color:var(--text-secondary)]">· {r.customer.appNo}</span>
          </button>
        )}
        <div className="text-xs [color:var(--text-secondary)]">
          {STATUS_TEXT[r.status]}{r.status === 'SUCCESS' && r.score == null ? ' (no score)' : ''} · {when(r.createdAt)} · {r.requester.name}
        </div>
      </div>
      {r.hasPdf && (
        <Button size="sm" variant="ghost" onClick={() => openPdf(r.id)} aria-label="Open PDF report">
          <MaterialIcon name="picture_as_pdf" size={18} /> PDF
        </Button>
      )}
    </li>
  )

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold [color:var(--text-primary)]">CIBIL Report</h1>
        <p className="text-sm [color:var(--text-secondary)]">TransUnion CIBIL score and PDF report through Surepass. Each fetch is an enquiry on the customer&apos;s credit record.</p>
      </div>

      {/* Customer picker */}
      <Panel title="1. Customer">
        {customer ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full grid place-items-center font-bold [background:var(--accent-fill)] text-white shrink-0">
                {customer.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-semibold truncate [color:var(--text-primary)]">{customer.name}</div>
                <div className="text-xs [color:var(--text-secondary)]">{customer.appNo}{customer.phone ? ` · ${customer.phone}` : ''}</div>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={reset}>Change</Button>
          </div>
        ) : (
          <div className="relative">
            <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by name, mobile, PAN or application no."
              aria-label="Search customer" autoFocus />
            {!searching && searched && searched === query.trim() && matches.length === 0 && (
              <p className="mt-2 text-sm [color:var(--text-secondary)]">No customer found for &ldquo;{searched}&rdquo;.</p>
            )}
            {(matches.length > 0 || searching) && (
              <ul className="absolute z-20 mt-1 w-full rounded-xl border [border-color:var(--border)] [background:var(--card)] shadow-lg overflow-hidden" role="listbox">
                {searching && <li className="px-4 py-3 text-sm [color:var(--text-secondary)]">Searching…</li>}
                {matches.map(c => (
                  <li key={c.id}>
                    <button role="option" aria-selected={false} onClick={() => pick(c)}
                      className="w-full text-left px-4 py-2.5 hover:[background:var(--surface)] cursor-pointer">
                      <div className="text-sm font-semibold [color:var(--text-primary)]">{c.name}</div>
                      <div className="text-xs [color:var(--text-secondary)]">{c.appNo} · {c.phone}{c.pan ? ` · PAN ${c.pan}` : ''}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Panel>

      {customer ? (
        <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
          <div className="space-y-5">
            {result ? (
              <Panel title="Result" aside={<Button size="sm" variant="ghost" onClick={() => setResult(null)}>Done</Button>}>
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  {result.score != null
                    ? <ScoreDial score={result.score} />
                    : <p className="text-sm [color:var(--text-secondary)]">The bureau returned the report without a valid score.</p>}
                  <div className="flex-1 space-y-3 text-sm">
                    <p className="[color:var(--text-secondary)]">Fetched {when(result.createdAt)} by {result.requester.name}.</p>
                    {result.hasPdf
                      ? <Button onClick={() => openPdf(result.id)}><MaterialIcon name="picture_as_pdf" size={18} /> Open full PDF report</Button>
                      : <p className="[color:var(--error)]">The PDF could not be saved.</p>}
                  </div>
                </div>
              </Panel>
            ) : canCheck ? (
              <Panel title="2. Confirm details with the customer">
                {recentWarning && (
                  <div className="mb-4 flex gap-2 rounded-xl px-4 py-3 text-sm [background:var(--surface)] [color:var(--text-primary)] border [border-color:var(--border)]">
                    <MaterialIcon name="info" size={20} className="[color:#d97706] shrink-0" />
                    <span>A report was fetched {daysAgo(recentWarning.createdAt) === 0 ? 'today' : `${daysAgo(recentWarning.createdAt)} days ago`}
                      {recentWarning.score != null ? ` (score ${recentWarning.score})` : ''}. Another enquiry may lower the customer&apos;s score; open that one instead unless a new report is needed.</span>
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Full name as on PAN" required value={form.name} error={errors.name} maxLength={100}
                    onChange={e => set('name', e.target.value)} />
                  <Input label="PAN" required value={form.pan} error={errors.pan} maxLength={10} autoComplete="off"
                    placeholder={customer.pan ? `Ends ${String(customer.pan).slice(-5)}` : 'ABCDE1234F'}
                    onChange={e => set('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
                  <Input label="Mobile" required inputMode="numeric" value={form.mobile} error={errors.mobile} maxLength={10}
                    onChange={e => set('mobile', e.target.value.replace(/\D/g, ''))} />
                  <Input label="Email (optional)" type="email" value={form.userEmail} error={errors.userEmail}
                    onChange={e => set('userEmail', e.target.value)} />
                  <fieldset className="sm:col-span-2">
                    <legend className="text-xs font-semibold mb-1.5 [color:var(--text-secondary)]">Gender <span className="[color:var(--error)]">*</span></legend>
                    <div className="inline-flex rounded-xl border [border-color:var(--border)] p-1 gap-1">
                      {(['male', 'female'] as const).map(g => (
                        <button key={g} type="button" aria-pressed={form.gender === g} onClick={() => set('gender', g)}
                          className={`px-4 py-1.5 rounded-lg text-sm font-semibold capitalize cursor-pointer transition-colors ${form.gender === g ? '[background:var(--accent-fill)] text-white' : '[color:var(--text-secondary)]'}`}>
                          {g}
                        </button>
                      ))}
                    </div>
                    {errors.gender && <p className="mt-1 text-xs [color:var(--error)]">{errors.gender}</p>}
                  </fieldset>
                </div>

                <h3 className="mt-6 mb-2 text-sm font-bold [color:var(--text-primary)]">3. Consent</h3>
                <label className="flex gap-3 items-start rounded-xl border [border-color:var(--border)] p-4 cursor-pointer">
                  <input type="checkbox" className="mt-1 w-4 h-4 accent-[var(--accent)]" checked={consent} onChange={e => setConsent(e.target.checked)} />
                  <span className="text-sm [color:var(--text-primary)]">{CONSENT_TEXT}</span>
                </label>

                <div className="mt-5 flex items-center justify-end gap-3">
                  <span className="text-xs [color:var(--text-secondary)]">This can take up to a minute.</span>
                  <Button onClick={submit} loading={busy} disabled={!consent || busy}>
                    <MaterialIcon name="speed" size={18} /> Fetch CIBIL report
                  </Button>
                </div>
              </Panel>
            ) : (
              <Panel title="Fetch a report"><p className="text-sm [color:var(--text-secondary)]">You can view reports, but your role cannot fetch new ones.</p></Panel>
            )}
          </div>

          <Panel title="History">
            {history.length
              ? <ul className="divide-y [border-color:var(--border)]">{history.map(r => <ReportRow key={r.id} r={r} />)}</ul>
              : <p className="text-sm [color:var(--text-secondary)]">No reports yet for this customer.</p>}
          </Panel>
        </div>
      ) : (
        <Panel title="Recent reports">
          {recent.length
            ? <ul className="divide-y [border-color:var(--border)]">{recent.map(r => <ReportRow key={r.id} r={r} showCustomer />)}</ul>
            : <p className="text-sm [color:var(--text-secondary)]">No reports have been fetched yet. Search for a customer to start.</p>}
        </Panel>
      )}
    </div>
  )
}
