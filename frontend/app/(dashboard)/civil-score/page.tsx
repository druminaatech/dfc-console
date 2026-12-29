'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { creditScoresApi, loansApi, fieldErrors } from '@/lib/apiService'
import { usePermission } from '@/hooks/useAuth'
import { PERMISSIONS } from '@/lib/auth.types'
import { toast } from '@/store/toastStore'
import { format } from 'date-fns'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Search, RefreshCw, X, ShieldCheck, AlertTriangle, TrendingUp, Users, CheckCircle2, PenLine, XCircle, History } from 'lucide-react'

// ── Types ─────────────────────────────────────────────────────────────────────

interface ScoreRow {
  customerId: string
  appNo: string
  name: string
  phone: string
  pan: string | null
  score: number | null
  scoreDate: string | null
  history: { score: number; bureau: string; createdAt: string }[]
}

interface PageData {
  scores: ScoreRow[]
  total: number
  page: number
  limit: number
  totalPages: number
}

interface HistoryRow {
  id: string
  score: number | null
  bureau: string | null
  status: string
  provider: string
  createdAt: string
  nameMismatch: boolean | null
  recheckReason: string | null
  requester: { id: string; name: string } | null
  loan: { id: string; loanNo: string } | null
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getRating(score: number | null) {
  if (score === null) return { label: 'Not Checked', color: 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400', bar: '#94a3b8', pct: 0 }
  if (score >= 800) return { label: 'Excellent', color: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400', bar: '#10B981', pct: (score / 900) * 100 }
  if (score >= 600) return { label: 'Good', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400', bar: '#3B82F6', pct: (score / 900) * 100 }
  if (score >= 400) return { label: 'Average', color: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400', bar: '#F59E0B', pct: (score / 900) * 100 }
  return { label: 'Risky', color: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400', bar: '#EF4444', pct: (score / 900) * 100 }
}

function ScoreMeter({ score }: { score: number | null }) {
  const { bar, pct } = getRating(score)
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 h-2 rounded-full bg-slate-200 dark:bg-slate-600 overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: bar }} />
      </div>
      <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">{score ?? '—'}</span>
    </div>
  )
}

const STATUS_LABEL: Record<string, string> = {
  NO_SCORE: 'No score available', FAILED: 'Check failed', UNKNOWN: 'Result unknown', PENDING: 'Waiting for result',
}
const shortDate = (d: string) => new Date(d).toLocaleDateString('en-IN')

// ── CIBIL check (Surepass) ────────────────────────────────────────────────────

// The server accepts only this version (CIBIL_CONSENT_VERSION in credit-score.service.js). Change both together.
const CIBIL_CONSENT_VERSION = 'cibil-1.0'
const CIBIL_CONSENT_TEXT = 'I confirm the customer has agreed that we may check their CIBIL credit score to assess their loan application. '
  + 'They understand this check is recorded as an inquiry on their CIBIL record and may affect their credit score.'

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const MOBILE = /^[6-9]\d{9}$/

type Gender = '' | 'male' | 'female' | 'declined'
interface CibilFields { name: string; pan: string; mobile: string; gender: Gender; loanId: string }
interface CibilResult { status: string; score: number | null; checkedAt: string; nameMismatch: boolean | null; returnedName: string | null }
interface Recent { status: string; score: number | null; checkedAt: string }

function CibilCheck({ row, onDone, onCancel }: { row: ScoreRow; onDone: (r: CibilResult) => void; onCancel: () => void }) {
  // Always empty: only what staff type for this request is sent, never the customer record, Aadhaar or DigiLocker
  const [fields, setFields] = useState<CibilFields>({ name: '', pan: '', mobile: '', gender: '', loanId: '' })
  const [errors, setErrors] = useState<Partial<Record<keyof CibilFields | 'consent' | 'recheckReason', string>>>({})
  const [consent, setConsent] = useState(false)
  const [step, setStep] = useState<'form' | 'confirm' | 'declined'>('form')
  const [loading, setLoading] = useState(false)
  const [apiError, setApiError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [recent, setRecent] = useState<Recent | null>(null)
  const [reason, setReason] = useState('')
  const [loans, setLoans] = useState<{ id: string; loanNo: string }[]>([])
  const key = useRef('')

  useEffect(() => {
    loansApi.getAll({ customerId: row.customerId, limit: 50 })
      .then((r: any) => setLoans((Array.isArray(r) ? r : r?.loans ?? []).map((l: any) => ({ id: l.id, loanNo: l.loanNo }))))
      .catch(() => setLoans([]))
  }, [row.customerId])

  function set(k: keyof CibilFields, v: string) {
    setFields(f => ({ ...f, [k]: v }))
    setErrors(e => ({ ...e, [k]: '' }))
  }

  function validate() {
    const e: typeof errors = {}
    if (!fields.name.trim()) e.name = 'Name is required'
    else if (fields.name.trim().length > 100) e.name = 'Name is too long'
    if (!PAN.test(fields.pan)) e.pan = 'Enter a valid PAN, like ABCDE1234F'
    if (!MOBILE.test(fields.mobile)) e.mobile = 'Enter a valid 10-digit Indian mobile number'
    if (!fields.gender) e.gender = 'Ask the customer and select one'
    if (!consent && fields.gender !== 'declined') e.consent = 'Customer consent is required'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function review(ev: React.FormEvent) {
    ev.preventDefault()
    setApiError('')
    if (fields.gender === 'declined') { setStep('declined'); return }
    if (!validate()) return
    key.current = crypto.randomUUID()
    setStep('confirm')
  }

  async function send() {
    if (loading || blocked) return
    if (recent && reason.trim().length < 10) { setErrors(e => ({ ...e, recheckReason: 'Give a reason of at least 10 characters' })); return }
    setLoading(true)
    setApiError('')
    try {
      const res = await creditScoresApi.checkCibil(row.customerId, {
        name: fields.name.trim(), pan: fields.pan, mobile: fields.mobile, gender: fields.gender as 'male' | 'female',
        consent: true, consentVersion: CIBIL_CONSENT_VERSION,
        ...(fields.loanId && { loanId: fields.loanId }),
        ...(recent && { recheckReason: reason.trim() }),
      }, key.current)
      onDone(res)
    } catch (err: any) {
      const code = err?.errors?.code
      if (err?.status === 409 && code === 'RECENT_CHECK') {
        setRecent(err.errors.recent)
        key.current = crypto.randomUUID()
      } else if (err?.status === 400 && Array.isArray(err?.errors)) {
        setErrors(fieldErrors(err))
        setStep('form')
      } else {
        // Timeout: the inquiry may have happened, so this screen must not send it again
        if (err?.status === 504) setBlocked(true)
        setApiError(err?.message || 'The check could not be completed')
      }
    } finally {
      setLoading(false)
    }
  }

  if (step === 'declined') {
    return (
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-start gap-3 bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
          <XCircle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">Score not checked</p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">CIBIL needs male or female as on the customer&apos;s bank or PAN records. Nothing was sent.</p>
          </div>
        </div>
        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => { set('gender', ''); setStep('form') }} className="flex-1">Back</Button>
          <Button variant="outline" onClick={onCancel} className="flex-1">Close</Button>
        </div>
      </div>
    )
  }

  if (step === 'confirm') {
    const loanNo = loans.find(l => l.id === fields.loanId)?.loanNo
    return (
      <div className="p-6 flex flex-col gap-5">
        <div>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">Confirm these details with the customer</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            {[
              { label: 'Name (as on PAN)', value: fields.name.trim() },
              { label: 'PAN', value: fields.pan },
              { label: 'Mobile', value: fields.mobile },
              { label: 'Gender', value: fields.gender === 'male' ? 'Male' : 'Female' },
              { label: 'Loan', value: loanNo ?? 'Not linked' },
            ].map(({ label, value }) => (
              <div key={label} className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200 break-all">{value}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">This check is recorded as an inquiry on the customer&apos;s CIBIL record.</p>

        {recent && (
          <div className="flex flex-col gap-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 text-sm">
            <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                Already checked on {shortDate(recent.checkedAt)}: {recent.score ?? STATUS_LABEL[recent.status] ?? recent.status}.
                {' '}Checking again within 30 days may lower the customer&apos;s score.
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="recheck-reason" className="text-xs font-semibold [color:var(--text-secondary)]">
                Reason for checking again <span className="ml-0.5 [color:var(--error)]">*</span>
              </label>
              <textarea
                id="recheck-reason" value={reason} rows={2} maxLength={300}
                onChange={e => { setReason(e.target.value); setErrors(er => ({ ...er, recheckReason: '' })) }}
                className="px-4 py-2.5 text-sm rounded-xl outline-none resize-none w-full [background:var(--form-field)] [color:var(--text-primary)] [border:1.5px_solid_var(--border)]"
              />
              {errors.recheckReason && <p className="text-xs [color:var(--error)]">{errors.recheckReason}</p>}
            </div>
          </div>
        )}

        {apiError && (
          <div role="alert" className="flex items-start gap-2 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-3 text-sm text-red-700 dark:text-red-400">
            <XCircle className="w-4 h-4 mt-0.5 shrink-0" />{apiError}
          </div>
        )}

        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => setStep('form')} disabled={loading || blocked} className="flex-1">Edit</Button>
          {blocked
            ? <Button variant="outline" onClick={onCancel} className="flex-1">Close</Button>
            : <Button variant="primary" onClick={send} loading={loading} disabled={loading} className="flex-1">
                {loading ? 'Fetching CIBIL score…' : recent ? 'Check again anyway' : 'Check CIBIL score'}
              </Button>}
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={review} className="p-6 flex flex-col gap-5" noValidate>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Full name (as on PAN)" required value={fields.name} onChange={e => set('name', e.target.value)} error={errors.name} maxLength={100} autoComplete="off" />
        <Input label="PAN" required value={fields.pan} onChange={e => set('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="ABCDE1234F" error={errors.pan} maxLength={10} autoComplete="off" />
        <Input label="Mobile" required value={fields.mobile} onChange={e => set('mobile', e.target.value.replace(/\D/g, ''))} placeholder="10 digits" error={errors.mobile} maxLength={10} inputMode="numeric" autoComplete="off" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="cibil-gender" className="text-xs font-semibold [color:var(--text-secondary)]">
            Gender (as on bank or PAN records) <span className="ml-0.5 [color:var(--error)]">*</span>
          </label>
          <select
            id="cibil-gender" value={fields.gender} onChange={e => set('gender', e.target.value)}
            className="h-11 px-4 text-sm rounded-xl outline-none w-full [background:var(--form-field)] [color:var(--text-primary)]"
            style={{ border: `1.5px solid ${errors.gender ? 'var(--error)' : 'var(--border)'}` }}
          >
            <option value="">Ask the customer</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="declined">Customer does not want to answer</option>
          </select>
          {errors.gender && <p className="text-xs [color:var(--error)]">{errors.gender}</p>}
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="cibil-loan" className="text-xs font-semibold [color:var(--text-secondary)]">Loan application (optional)</label>
          <select
            id="cibil-loan" value={fields.loanId} onChange={e => set('loanId', e.target.value)}
            className="h-11 px-4 text-sm rounded-xl outline-none w-full [background:var(--form-field)] [color:var(--text-primary)]"
            style={{ border: `1.5px solid ${errors.loanId ? 'var(--error)' : 'var(--border)'}` }}
          >
            <option value="">Not linked to a loan</option>
            {loans.map(l => <option key={l.id} value={l.id}>{l.loanNo}</option>)}
          </select>
          {errors.loanId && <p className="text-xs [color:var(--error)]">{errors.loanId}</p>}
        </div>
      </div>

      {fields.gender !== 'declined' && (
        <div>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox" checked={consent}
              onChange={e => { setConsent(e.target.checked); setErrors(er => ({ ...er, consent: '' })) }}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
            />
            <span className="text-sm text-slate-600 dark:text-slate-400">{CIBIL_CONSENT_TEXT}</span>
          </label>
          {errors.consent && <p className="text-xs mt-1.5 ml-7 [color:var(--error)]">{errors.consent}</p>}
        </div>
      )}

      <div className="flex gap-3 pt-1">
        <Button type="button" variant="ghost" onClick={onCancel} className="flex-1">Cancel</Button>
        <Button type="submit" variant="primary" className="flex-1">{fields.gender === 'declined' ? 'Continue' : 'Review details'}</Button>
      </div>
    </form>
  )
}

function ScoreHistory({ rows }: { rows: HistoryRow[] | null }) {
  if (!rows) return <p className="text-sm text-slate-500 dark:text-slate-400">Loading history…</p>
  if (!rows.length) return <p className="text-sm text-slate-500 dark:text-slate-400">No checks yet.</p>
  return (
    <ul className="flex flex-col gap-2">
      {rows.map(h => (
        <li key={h.id} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
              {h.status === 'SUCCESS' && h.score !== null ? h.score : STATUS_LABEL[h.status] ?? h.status}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{shortDate(h.createdAt)}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {h.provider === 'manual' ? 'Entered' : 'Checked'} by {h.requester?.name ?? '—'}
            {h.bureau ? ` · ${h.bureau}` : ''}{h.loan ? ` · Loan ${h.loan.loanNo}` : ''}
          </p>
          {h.nameMismatch && <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">Name on CIBIL record differed from the name entered</p>}
          {h.recheckReason && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Re-check reason: {h.recheckReason}</p>}
        </li>
      ))}
    </ul>
  )
}

// ── Credit Score Form ─────────────────────────────────────────────────────────

type Mode = 'cibil' | 'manual'

interface ManualFields {
  pan: string
  score: string
  bureau: string
  reportDate: string
  reportId: string
  accounts: string
  activeAccounts: string
  overdueAccounts: string
  remarks: string
}

interface ScoreResult {
  score: number
  bureau: string
  reportDate: string
  reportId?: string
  accounts?: number
  activeAccounts?: number
  overdueAccounts?: number
  remarks?: string
}

function CreditScoreForm({ row, canCheck, onClose, onSuccess }: { row: ScoreRow; canCheck: boolean; onClose: () => void; onSuccess: (updated: ScoreRow) => void }) {
  const [mode, setMode] = useState<Mode>('cibil')
  const [consent, setConsent] = useState(false)
  const [consentError, setConsentError] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ScoreResult | null>(null)
  const [cibil, setCibil] = useState<CibilResult | null>(null)
  const [history, setHistory] = useState<HistoryRow[] | null>(null)
  const [fields, setFields] = useState<ManualFields>({
    pan: row.pan ?? '',
    score: '', bureau: 'CIBIL', reportDate: '', reportId: '', accounts: '', activeAccounts: '', overdueAccounts: '', remarks: '',
  })
  const [errors, setErrors] = useState<Partial<ManualFields>>({})

  const loadHistory = useCallback(() => {
    creditScoresApi.getHistory(row.customerId).then(setHistory).catch(() => setHistory([]))
  }, [row.customerId])
  useEffect(loadHistory, [loadHistory])

  function set(k: keyof ManualFields, v: string) {
    setFields(f => ({ ...f, [k]: v }))
    setErrors(e => ({ ...e, [k]: '' }))
  }

  function validateManual(): boolean {
    const e: Partial<ManualFields> = {}
    const s = Number(fields.score)
    if (!fields.score) e.score = 'Score is required'
    else if (isNaN(s) || s < 300 || s > 900) e.score = 'Score must be between 300–900'
    if (!fields.bureau.trim()) e.bureau = 'Bureau is required'
    if (!fields.reportDate) e.reportDate = 'Report date is required'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function handleCibilDone(r: CibilResult) {
    setCibil(r)
    loadHistory()
    if (r.status === 'SUCCESS' && r.score !== null) onSuccess({ ...row, score: r.score, scoreDate: r.checkedAt })
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!consent) { setConsentError('Customer consent is required as per RBI guidelines'); return }
    setConsentError('')
    if (!validateManual()) return
    setLoading(true)
    try {
      await creditScoresApi.saveManual(row.customerId, {
        score: Number(fields.score),
        bureau: fields.bureau,
        reportId: fields.reportId || undefined,
        reportDate: fields.reportDate || undefined,
        accounts: fields.accounts ? Number(fields.accounts) : undefined,
        activeAccounts: fields.activeAccounts ? Number(fields.activeAccounts) : undefined,
        overdueAccounts: fields.overdueAccounts ? Number(fields.overdueAccounts) : undefined,
        remarks: fields.remarks || undefined,
      })
      const r: ScoreResult = {
        score: Number(fields.score), bureau: fields.bureau,
        reportDate: fields.reportDate, reportId: fields.reportId || undefined,
        accounts: fields.accounts ? Number(fields.accounts) : undefined,
        activeAccounts: fields.activeAccounts ? Number(fields.activeAccounts) : undefined,
        overdueAccounts: fields.overdueAccounts ? Number(fields.overdueAccounts) : undefined,
        remarks: fields.remarks || undefined,
      }
      setResult(r)
      loadHistory()
      onSuccess({ ...row, score: r.score, scoreDate: r.reportDate })
      toast.success('Score saved', `Manual score ${r.score} recorded`)
    } catch (err: any) {
      toast.error('Save failed', err.message)
    } finally {
      setLoading(false)
    }
  }

  const { label: ratingLabel, color: ratingColor, bar: ratingBar } = result ? getRating(result.score) : { label: '', color: '', bar: '' }
  const cibilRating = cibil?.status === 'SUCCESS' ? getRating(cibil.score) : null

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
      <div className="bg-white dark:bg-slate-800 w-full sm:max-w-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col max-h-[95dvh] rounded-t-2xl">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <h2 className="font-semibold text-slate-800 dark:text-slate-100">{canCheck ? 'CIBIL Score Check' : 'CIBIL Score History'}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto flex-1">
          {/* Customer Info */}
          <div className="px-6 pt-6">
            <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-4">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">Customer</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                {[
                  { label: 'Name', value: row.name },
                  { label: 'App No.', value: row.appNo },
                  { label: 'Latest score', value: row.score ?? '—' },
                  { label: 'Last checked', value: row.scoreDate ? shortDate(row.scoreDate) : '—' },
                ].map(({ label, value }) => (
                  <div key={label}>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                    <p className="font-medium text-slate-800 dark:text-slate-200 break-all">{String(value)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {canCheck && cibil ? (
            /* ── CIBIL result ── */
            <div className="p-6 flex flex-col gap-5">
              {cibilRating ? (
                <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-5 flex flex-col items-center gap-3">
                  <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: cibilRating.bar }}>CIBIL Score</p>
                  <div className="text-5xl font-bold tabular-nums" style={{ color: cibilRating.bar }}>{cibil.score}</div>
                  <span className={`px-3 py-1 rounded-full text-sm font-semibold ${cibilRating.color}`}>{cibilRating.label}</span>
                  <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-600 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${cibilRating.pct}%`, background: cibilRating.bar }} />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Checked {shortDate(cibil.checkedAt)} · Range 300 – 900</p>
                </div>
              ) : (
                <div className="flex items-start gap-3 bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                  <XCircle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">No score available</p>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">CIBIL returned no usable score. The check is still recorded as an inquiry.</p>
                  </div>
                </div>
              )}
              {cibil.nameMismatch && (
                <div role="alert" className="flex items-start gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-3 text-sm text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>The name on the CIBIL record ({cibil.returnedName}) differs from the name entered. Make sure this is the right person before using the score.</span>
                </div>
              )}
              <Button variant="outline" onClick={onClose} className="w-full">Close</Button>
            </div>
          ) : canCheck && result ? (
            /* ── Manual result ── */
            <div className="p-6 flex flex-col gap-5">
              <div className="flex items-center gap-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-4">
                <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400 shrink-0" />
                <p className="font-semibold text-green-800 dark:text-green-300">Score Saved Successfully</p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-5 flex flex-col items-center gap-3">
                <div className="text-5xl font-bold tabular-nums" style={{ color: ratingBar }}>{result.score}</div>
                <span className={`px-3 py-1 rounded-full text-sm font-semibold ${ratingColor}`}>{ratingLabel}</span>
                <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-600 overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${(result.score / 900) * 100}%`, background: ratingBar }} />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Score range: 300 – 900</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                {[
                  { label: 'Bureau', value: result.bureau },
                  { label: 'Report Date', value: result.reportDate ? new Date(result.reportDate).toLocaleDateString('en-IN') : '—' },
                  { label: 'Report ID', value: result.reportId ?? '—' },
                  { label: 'Total Accounts', value: result.accounts ?? '—' },
                  { label: 'Active Accounts', value: result.activeAccounts ?? '—' },
                  { label: 'Overdue Accounts', value: result.overdueAccounts ?? '—' },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">{label}</p>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">{String(value)}</p>
                  </div>
                ))}
              </div>

              {result.remarks && (
                <div className="bg-slate-50 dark:bg-slate-700/40 rounded-xl p-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">Remarks</p>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{result.remarks}</p>
                </div>
              )}

              <Button variant="outline" onClick={onClose} className="w-full">Close</Button>
            </div>
          ) : canCheck ? (
            <>
              {/* Mode Toggle */}
              <div className="px-6 pt-5">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-2">Entry Mode</p>
                <div className="grid grid-cols-2 gap-2">
                  {([['cibil', 'Check CIBIL (Surepass)', ShieldCheck], ['manual', 'Manual Entry', PenLine]] as const).map(([m, label, Icon]) => (
                    <button
                      key={m} type="button"
                      onClick={() => setMode(m)}
                      className={`flex items-center gap-2 px-4 py-3 rounded-xl border-2 text-sm font-medium transition-all ${
                        mode === m
                          ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-500'
                      }`}
                    >
                      <Icon className="w-4 h-4" />{label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'cibil' ? (
                <CibilCheck row={row} onDone={handleCibilDone} onCancel={onClose} />
              ) : (
                <form onSubmit={handleManualSubmit} className="p-6 flex flex-col gap-5">
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* The score is saved against the customer, not a PAN, so a typed PAN was checked and then thrown away */}
                      <Input
                        label="PAN on file"
                        value={row.pan || 'Not recorded'}
                        readOnly
                        disabled
                      />
                      <Input
                        label="Credit Score" required type="number"
                        value={fields.score}
                        onChange={e => set('score', e.target.value)}
                        placeholder="300 – 900"
                        error={errors.score}
                        min={300} max={900}
                      />
                      <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-semibold [color:var(--text-secondary)]" >
                          Bureau <span  className="ml-0.5 [color:#F97316]">*</span>
                        </label>
                        <select
                          value={fields.bureau}
                          onChange={e => set('bureau', e.target.value)}
                          className="h-11 px-4 text-sm rounded-xl outline-none transition-all w-full [background:var(--form-field)] [color:var(--text-primary)] [box-shadow:0_1px_2px_rgba(0,0,0,0.04)]"
                          style={{ border: `1.5px solid ${errors.bureau ? 'var(--error)' : 'var(--border)'}` }}
                        >
                          {['CIBIL', 'Experian', 'Equifax', 'CRIF'].map(b => <option key={b}>{b}</option>)}
                        </select>
                        {errors.bureau && <p className="text-xs [color:var(--error)]" >{errors.bureau}</p>}
                      </div>
                      <Input
                        label="Report Date" required type="date"
                        value={fields.reportDate}
                        onChange={e => set('reportDate', e.target.value)}
                        error={errors.reportDate}
                        max={format(new Date(), 'yyyy-MM-dd')}
                      />
                      <Input
                        label="Report ID"
                        value={fields.reportId}
                        onChange={e => set('reportId', e.target.value)}
                        placeholder="Optional"
                      />
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3">Accounts Summary</p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Input label="Total Accounts" type="number" value={fields.accounts} onChange={e => set('accounts', e.target.value)} placeholder="0" min={0} />
                        <Input label="Active Accounts" type="number" value={fields.activeAccounts} onChange={e => set('activeAccounts', e.target.value)} placeholder="0" min={0} />
                        <Input label="Overdue Accounts" type="number" value={fields.overdueAccounts} onChange={e => set('overdueAccounts', e.target.value)} placeholder="0" min={0} />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-semibold [color:var(--text-secondary)]" >Remarks</label>
                      <textarea
                        value={fields.remarks}
                        onChange={e => set('remarks', e.target.value)}
                        placeholder="Optional notes about this score entry…"
                        rows={2}
                        className="px-4 py-2.5 text-sm rounded-xl outline-none transition-all resize-none w-full [background:var(--form-field)] [color:var(--text-primary)] [border:1.5px_solid_var(--border)] [box-shadow:0_1px_2px_rgba(0,0,0,0.04)]"
                      />
                    </div>
                  </div>

                  {/* Consent */}
                  <div>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox" checked={consent}
                        onChange={e => { setConsent(e.target.checked); if (e.target.checked) setConsentError('') }}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                      />
                      <span className="text-sm text-slate-600 dark:text-slate-400">
                        I confirm the customer has given explicit consent to check their CIBIL score as per RBI guidelines.
                      </span>
                    </label>
                    {consentError && <p className="text-xs mt-1.5 ml-7 [color:var(--error)]" >{consentError}</p>}
                  </div>

                  {/* Actions */}
                  <div className="flex gap-3 pt-1">
                    <Button type="button" variant="ghost" onClick={onClose} className="flex-1">Cancel</Button>
                    <Button type="submit" variant="primary" className="flex-1" loading={loading}>
                      {loading ? 'Saving…' : 'Save Score'}
                    </Button>
                  </div>
                </form>
              )}
            </>
          ) : null}

          {/* History */}
          <div className="px-6 pb-6">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" /> History
            </p>
            <ScoreHistory rows={history} />
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function CivilScorePage() {
  const canCheck = usePermission(PERMISSIONS.CREDIT_SCORE_CHECK)
  const [data, setData] = useState<PageData | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selectedRow, setSelectedRow] = useState<ScoreRow | null>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchData = useCallback(async (q: string, p: number) => {
    setLoading(true)
    try {
      const res = await creditScoresApi.getAll({ search: q || undefined, page: p, limit: 20 })
      setData(res)
    } catch (err: any) {
      toast.error('Failed to load CIBIL scores', err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData(search, page) }, [page])

  function handleSearch(val: string) {
    setSearch(val)
    setPage(1)
    if (searchTimer.current) clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => fetchData(val, 1), 400)
  }

  function handleScoreUpdated(updated: ScoreRow) {
    setData(prev => prev ? {
      ...prev,
      scores: prev.scores.map(s => s.customerId === updated.customerId ? updated : s),
    } : prev)
  }

  const scores = data?.scores ?? []

  // Summary counts
  const summary = [
    { label: 'Excellent (800+)', count: scores.filter(s => (s.score ?? 0) >= 800).length, color: 'text-green-600 dark:text-green-400' },
    { label: 'Good (600–799)', count: scores.filter(s => (s.score ?? 0) >= 600 && (s.score ?? 0) < 800).length, color: 'text-blue-600 dark:text-blue-400' },
    { label: 'Average (400–599)', count: scores.filter(s => (s.score ?? 0) >= 400 && (s.score ?? 0) < 600).length, color: 'text-yellow-600 dark:text-yellow-400' },
    { label: 'Risky (<400)', count: scores.filter(s => s.score !== null && (s.score ?? 0) < 400).length, color: 'text-red-600 dark:text-red-400' },
  ]

  return (
    <>
      <PageHeader title="CIBIL Score" />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {summary.map(s => (
          <div key={s.label} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">{s.label}</div>
            <div className={`text-xl md:text-[22px] font-bold tabular-nums ${s.color}`}>{loading ? '…' : s.count}</div>
          </div>
        ))}
      </div>

      {/* Search + Table */}
      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by name, phone, PAN, app no…"
              value={search}
              onChange={e => handleSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-700 text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 ml-auto">
            <Users className="w-4 h-4" />
            {data ? `${data.total} customers` : '—'}
          </div>
          <button
            onClick={() => fetchData(search, page)}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-700/50 border-b border-slate-200 dark:border-slate-700">
                {['App No.', 'Customer', 'Mobile', 'PAN', 'CIBIL Score', 'Rating', 'Last Checked', 'Action'].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="border-b border-slate-100 dark:border-slate-700">
                    {Array.from({ length: 8 }).map((_, j) => (
                      <td key={j} className="px-4 py-3"><div className="h-4 bg-slate-200 dark:bg-slate-700 rounded animate-pulse w-24" /></td>
                    ))}
                  </tr>
                ))
              ) : scores.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">{search ? 'No customers match your search.' : 'No customers found.'}</p>
                  </td>
                </tr>
              ) : scores.map((row, i) => {
                const { label, color } = getRating(row.score)
                return (
                  <tr key={row.customerId} className={`border-b border-slate-100 dark:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-700/30 transition-colors ${i % 2 === 1 ? 'bg-slate-50/40 dark:bg-slate-700/10' : ''}`}>
                    <td className="px-4 py-3 text-xs font-mono text-slate-500 dark:text-slate-400">{row.appNo}</td>
                    <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{row.name}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{row.phone}</td>
                    <td className="px-4 py-3">
                      {row.pan
                        ? <span className="font-mono text-xs text-slate-600 dark:text-slate-400">{row.pan}</span>
                        : <span className="text-xs text-red-400 italic">Missing</span>}
                    </td>
                    <td className="px-4 py-3"><ScoreMeter score={row.score} /></td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{label}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {row.scoreDate ? new Date(row.scoreDate).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setSelectedRow(row)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {canCheck ? <ShieldCheck className="w-3.5 h-3.5" /> : <History className="w-3.5 h-3.5" />}
                        {!canCheck ? 'History' : row.score ? 'Re-check' : 'Check Score'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-700 text-sm">
            <span className="text-slate-500 dark:text-slate-400">
              Page {data.page} of {data.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={data.page <= 1}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-400 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-xs"
              >
                Previous
              </button>
              <button
                onClick={() => setPage(p => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-400 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-xs"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Credit Score Form */}
      {selectedRow && (
        <CreditScoreForm
          row={selectedRow}
          canCheck={canCheck}
          onClose={() => setSelectedRow(null)}
          onSuccess={handleScoreUpdated}
        />
      )}
    </>
  )
}
