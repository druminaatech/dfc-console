'use client'
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { loansApi, customersApi, notificationsApi, employeesApi, loanDraftsApi, loanFilesApi, loanDocumentsApi } from '@/lib/apiService'
import { calcLoan, buildSchedule, InterestType, Interval, INTERVAL_OPTIONS, INTERVALS } from '@/lib/loanCalc'
import { maskAadhaar } from '@/lib/validation'
import { AgreementData, AgreementLang, AGREEMENT_VERSION, type LoanCharges } from '@/lib/loanAgreement'
import { LoanAgreement } from '@/components/loan-documents/LoanAgreement'
import { LoanFileField, type LoanDoc } from '@/components/loans/LoanFileField'
import { DocumentViewer, type ViewDoc } from '@/components/customers/DocumentViewer'
import { toast } from '@/store/toastStore'
import { format } from 'date-fns'
import { Search, User, Phone, MapPin, ChevronRight, ChevronLeft, Save, Mail, Share2, Send, AlertTriangle, Pencil, Loader2, CheckCircle, FileText, X, Trash2 } from 'lucide-react'

const STEPS = ['Customer', 'Loan Details', 'Review & Submit']
const OPEN_STATUSES = 'DRAFT,NEW,PENDING_APPROVAL,CHANGES_REQUESTED,APPROVED,DISBURSEMENT_PENDING,DISBURSED,ACTIVE,OVERDUE'
const MOBILE_RE = /^[6-9]\d{9}$/

interface Field { k: string; label: string; type?: 'number' | 'date' | 'select' | 'textarea'; options?: string[]; placeholder?: string; upper?: boolean; step?: string }

const GOLD_FIELDS: Field[] = [
  { k: 'goldDescription', label: 'Gold Item Description', placeholder: 'e.g. Necklace, Bangles' },
  { k: 'grossWeightGrams', label: 'Gross Weight (grams)', type: 'number', step: '0.01' },
  { k: 'netWeightGrams', label: 'Net Weight (grams)', type: 'number', step: '0.01' },
  { k: 'purityKarat', label: 'Purity (Karat)', type: 'select', options: ['24K', '22K', '20K', '18K', '14K'] },
  { k: 'ratePerGram', label: 'Current Gold Rate (₹/gram)', type: 'number', step: '0.01' },
  { k: 'appraisedValue', label: 'Appraised Value (₹)', type: 'number' },
  { k: 'appraiserName', label: 'Appraiser Name' },
  { k: 'itemCount', label: 'Number of Items', type: 'number' },
]
const VEHICLE_FIELDS: Field[] = [
  { k: 'vehicleType', label: 'Vehicle Type', type: 'select', options: ['TWO_WHEELER', 'THREE_WHEELER', 'CAR', 'SUV', 'TRUCK', 'BUS', 'TRACTOR', 'OTHER'] },
  { k: 'vehicleMake', label: 'Make / Brand', placeholder: 'e.g. Honda, Maruti' },
  { k: 'vehicleModel', label: 'Model', placeholder: 'e.g. Activa, Swift' },
  { k: 'vehicleYear', label: 'Year of Manufacture', type: 'number' },
  { k: 'regNumber', label: 'Registration Number', placeholder: 'e.g. MH12AB1234', upper: true },
  { k: 'chassisNo', label: 'Chassis Number', upper: true },
  { k: 'engineNo', label: 'Engine Number', upper: true },
  { k: 'keysProvided', label: 'Number of Keys Provided', type: 'number' },
  { k: 'rcBookSubmitted', label: 'RC Book Submitted', type: 'select', options: ['YES', 'NO'] },
  { k: 'insuranceCompany', label: 'Insurance Company' },
  { k: 'insurancePolicyNo', label: 'Insurance Policy No' },
  { k: 'insuranceExpiry', label: 'Insurance Expiry Date', type: 'date' },
  { k: 'vehicleValue', label: 'Vehicle Market Value (₹)', type: 'number' },
]
const OTHER_FIELDS: Field[] = [
  { k: 'securityType', label: 'Security Type', placeholder: 'e.g. Property, FD' },
  { k: 'securityValue', label: 'Security Value (₹)', type: 'number' },
  { k: 'securityDesc', label: 'Security Description', type: 'textarea', placeholder: 'Describe the security / collateral...' },
]
const FIELD_LABELS: Record<string, string> = Object.fromEntries([...GOLD_FIELDS, ...VEHICLE_FIELDS, ...OTHER_FIELDS].map(f => [f.k, f.label]))
const fieldsFor = (cat: string) => (cat === 'GOLD' ? GOLD_FIELDS : cat === 'VEHICLE' ? VEHICLE_FIELDS : OTHER_FIELDS)
const CATEGORY_LABEL: Record<string, string> = { PERSONAL: 'Personal Loan', GOLD: 'Gold Loan', VEHICLE: 'Vehicle Loan' }

const fmt = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n)
const fmtDate = (d: Date | null) => (d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '')
// Local date: toISOString() is UTC, which in India is still yesterday until 5:30 AM
const today = () => format(new Date(), 'yyyy-MM-dd')

// Charges and the receiver start empty: they are required, and "0" must be typed on purpose
const EMPTY_LOAN = {
  loanNo: '', assignedEmployeeId: '', loanDate: '', loanCategory: 'PERSONAL', amount: '', interestRate: '', interestType: 'FLAT',
  tenureType: 'MONTHLY', tenure: '', repaymentInterval: '', processingFee: '', extraCharges: '', emiStartDate: '', purpose: '', notes: '',
  receiverName: '', receiverMobile: '',
}
type Docs = { SECURITY_DEPOSIT: LoanDoc | null; RECEIVER_ID: LoanDoc | null }
const NO_DOCS: Docs = { SECURITY_DEPOSIT: null, RECEIVER_ID: null }

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'accent' | 'success' }) {
  const bg = tone === 'accent' ? 'var(--accent-tint)' : tone === 'success' ? 'var(--success-tint)' : 'var(--hover)'
  const fg = tone === 'accent' ? 'var(--accent)' : tone === 'success' ? 'var(--success)' : 'var(--text-primary)'
  return (
    <div className="rounded-xl p-3 text-center" style={{ background: bg }}>
      <div className="text-xs mb-1 [color:var(--text-secondary)]">{label}</div>
      <div className="text-base font-bold" style={{ color: fg }}>{value}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs [color:var(--text-secondary)]">{label}</p>
      <p className="text-sm font-semibold [color:var(--text-primary)]">{value || '—'}</p>
    </div>
  )
}

function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="mt-6 mb-3">
      <h3 className="text-sm font-bold uppercase tracking-wide [color:var(--text-secondary)]">{children}</h3>
      {hint && <p className="text-xs mt-0.5 [color:var(--text-secondary)]">{hint}</p>}
    </div>
  )
}

function SchedulePreview({ rows }: { rows: ReturnType<typeof buildSchedule> }) {
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  return (
    <div className="mt-4">
      <button type="button" onClick={() => setOpen(o => !o)} className="text-xs font-semibold cursor-pointer [color:var(--accent)]">
        {open ? 'Hide' : 'View'} repayment schedule ({rows.length} installments)
      </button>
      {open && (
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border [border-color:var(--border)]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 [background:var(--hover)] [color:var(--text-secondary)]">
              <tr>{['#', 'Due date', 'EMI', 'Principal', 'Interest', 'Balance'].map(h => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.no} className="border-t [border-color:var(--border)] [color:var(--text-primary)]">
                  <td className="px-3 py-1.5">{r.no}</td>
                  <td className="px-3 py-1.5">{r.due ? fmtDate(r.due) : `Installment ${r.no}`}</td>
                  <td className="px-3 py-1.5">{fmt(r.emi)}</td>
                  <td className="px-3 py-1.5">{fmt(r.principal)}</td>
                  <td className="px-3 py-1.5">{fmt(r.interest)}</td>
                  <td className="px-3 py-1.5">{fmt(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function AddLoanPage() {
  const router = useRouter()
  const [step, setStep] = useState(0)

  // ── customer ──
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<any[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null)
  const formCustomerId = useRef<string | null>(null) // whose loan the form currently holds
  const [openLoans, setOpenLoans] = useState<any[]>([])
  const searchSeq = useRef(0)

  // ── saved drafts (server side: values and uploads come back when reopened) ──
  const [drafts, setDrafts] = useState<any[]>([])
  const [draftId, setDraftId] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const creatingDraft = useRef(false)

  // ── loan ──
  const [employees, setEmployees] = useState<any[]>([])
  const [loanData, setLoanData] = useState(EMPTY_LOAN)
  // The late fee (for this loan type) and foreclosure charge printed in the agreement the customer accepts; blanks if they cannot be loaded
  const [charges, setCharges] = useState<LoanCharges | null>(null)
  useEffect(() => {
    let current = true // a slow answer for the previous loan type must not overwrite this one
    setCharges(null)
    loanDocumentsApi.getCharges(loanData.loanCategory).then(c => { if (current) setCharges(c) }).catch(() => {})
    return () => { current = false }
  }, [loanData.loanCategory])
  const [docs, setDocs] = useState<Docs>(NO_DOCS)
  const [viewing, setViewing] = useState<ViewDoc | null>(null)
  // ?loanId=... : editing a saved loan (changes requested, or approved) instead of creating one
  const [editing, setEditing] = useState<null | { id: string; loanNo: string; status: string; reason?: string }>(null)
  const [securityData, setSecurityData] = useState<Record<string, string>>({})
  const [showErrors, setShowErrors] = useState(false)
  const setLoan = (patch: Partial<typeof EMPTY_LOAN>) => setLoanData(d => ({ ...d, ...patch }))
  const setSec = (k: string, v: string) => setSecurityData(d => ({ ...d, [k]: v }))

  // ── submit ──
  const [agreed, setAgreed] = useState(false)
  const [agreementOpen, setAgreementOpen] = useState(false)
  const [agreementLang, setAgreementLang] = useState<AgreementLang>('en')
  const [agreementRead, setAgreementRead] = useState(false) // true once the agreement was scrolled to the end
  const [submitting, setSubmitting] = useState<null | 'draft' | 'submit'>(null)
  const submittingRef = useRef(false)
  const [done, setDone] = useState<null | { loanNo: string; loanId?: string; submitted: boolean; draftOnly?: boolean }>(null)
  const hydrated = useRef(false)

  const months = (parseInt(loanData.tenure) || 0) * (loanData.tenureType === 'YEARLY' ? 12 : 1)
  const amount = parseFloat(loanData.amount) || 0
  const rate = parseFloat(loanData.interestRate) || 0
  const interval = (loanData.repaymentInterval || 'MONTHLY') as Interval
  const fileCharges = parseFloat(loanData.processingFee) || 0
  const extraCharges = parseFloat(loanData.extraCharges) || 0
  const calc = useMemo(() => calcLoan(amount, rate, months, loanData.interestType as InterestType, interval), [amount, rate, months, loanData.interestType, interval])
  const schedule = useMemo(
    () => buildSchedule(amount, rate, months, loanData.interestType as InterestType, loanData.emiStartDate || undefined, interval),
    [amount, rate, months, loanData.interestType, loanData.emiStartDate, interval],
  )

  const errors = useMemo(() => {
    const e: Record<string, string> = {}
    if (!loanData.assignedEmployeeId) e.assignedEmployeeId = 'Choose the assigned employee'
    if (!loanData.loanDate) e.loanDate = 'Choose the loan date'
    if (!loanData.repaymentInterval) e.repaymentInterval = 'Choose how often installments fall due'
    if (!(amount > 0)) e.amount = 'Enter the loan amount'
    if (!(rate > 0)) e.interestRate = 'Enter the interest rate'
    else if (rate > 100) e.interestRate = 'Rate cannot be more than 100%'
    if (!(months > 0)) e.tenure = 'Enter the tenure'
    else if (months > 600) e.tenure = 'Tenure is too long'
    for (const [k, label] of [['processingFee', 'File Charges'], ['extraCharges', 'Extra Charges']] as const) {
      const raw = loanData[k].trim()
      if (raw === '') e[k] = `Enter ${label} (0 if none)`
      else if (!(Number(raw) >= 0)) e[k] = 'Cannot be negative'
    }
    if (!editing && loanData.emiStartDate && loanData.emiStartDate < today()) e.emiStartDate = 'First installment date cannot be in the past'
    if (loanData.loanCategory === 'GOLD' && parseFloat(securityData.netWeightGrams) > parseFloat(securityData.grossWeightGrams)) {
      e.netWeightGrams = 'Net weight cannot be more than gross weight'
    }
    if (loanData.receiverName.trim().length < 2) e.receiverName = 'Enter the receiver name'
    if (!MOBILE_RE.test(loanData.receiverMobile)) e.receiverMobile = 'Enter a valid 10-digit mobile number'
    if (!docs.SECURITY_DEPOSIT) e.securityDepositDoc = 'Upload the security deposit document'
    if (!docs.RECEIVER_ID) e.receiverDoc = 'Upload the receiver document'
    return e
  }, [loanData, amount, rate, months, securityData.netWeightGrams, securityData.grossWeightGrams, docs, editing])
  const err = (k: string) => (showErrors ? errors[k] : undefined)

  // Employees (the assigned employee is required)
  useEffect(() => {
    employeesApi.getEvery()
      .then(setEmployees)
      .catch(() => toast.error('Could not load staff list', 'Refresh the page to choose the assigned employee.'))
  }, [])

  const collateral = useMemo(() => {
    const filled = Object.fromEntries(Object.entries(securityData).filter(([, v]) => v !== undefined && String(v).trim() !== '').map(([k, v]) => [k, String(v).slice(0, 300)]))
    const keys = new Set(fieldsFor(loanData.loanCategory).map(f => f.k)) // ignore leftovers from another category
    return Object.fromEntries(Object.entries(filled).filter(([k]) => keys.has(k)))
  }, [securityData, loanData.loanCategory])

  /** The loan as the server stores it. Blank stays blank (a draft may be incomplete). */
  const values = useMemo(() => {
    const c = collateral
    const cat = loanData.loanCategory
    const num = (s: string) => (s.trim() === '' ? undefined : Number(s))
    return {
      assignedEmployeeId: loanData.assignedEmployeeId || undefined,
      loanDate: loanData.loanDate || undefined,
      loanCategory: cat,
      amount: num(loanData.amount),
      interestRate: num(loanData.interestRate),
      interestType: loanData.interestType,
      tenure: months || undefined,
      repaymentInterval: loanData.repaymentInterval || undefined,
      processingFee: num(loanData.processingFee),
      extraCharges: num(loanData.extraCharges),
      emiStartDate: loanData.emiStartDate || undefined,
      purpose: loanData.purpose || undefined,
      notes: loanData.notes || undefined,
      securityData: Object.keys(c).length ? c : undefined,
      securityType: cat === 'GOLD' ? 'Gold' : cat === 'VEHICLE' ? 'Vehicle' : c.securityType,
      securityDesc: cat === 'GOLD' ? c.goldDescription : cat === 'VEHICLE' ? [c.vehicleMake, c.vehicleModel, c.regNumber].filter(Boolean).join(' ') || undefined : c.securityDesc,
      securityValue: parseFloat(cat === 'GOLD' ? c.appraisedValue : cat === 'VEHICLE' ? c.vehicleValue : c.securityValue) || undefined,
      receiverName: loanData.receiverName.trim() || undefined,
      receiverMobile: loanData.receiverMobile || undefined,
    }
  }, [loanData, collateral, months])

  /** Put a saved draft's values (and uploads) back into the form */
  const applyValues = (v: any, d?: Docs) => {
    setLoanData({
      ...EMPTY_LOAN,
      loanNo: v.loanNo ?? '', assignedEmployeeId: v.assignedEmployeeId ?? v.createdBy ?? '',
      loanDate: v.loanDate ? String(v.loanDate).slice(0, 10) : '',
      loanCategory: v.loanCategory ?? 'PERSONAL', amount: v.amount != null ? String(v.amount) : '', interestRate: v.interestRate != null ? String(v.interestRate) : '',
      interestType: v.interestType ?? 'FLAT', tenureType: 'MONTHLY', tenure: v.tenure != null ? String(v.tenure) : '',
      repaymentInterval: v.repaymentInterval ?? '', processingFee: v.processingFee != null ? String(v.processingFee) : '',
      extraCharges: v.extraCharges != null ? String(v.extraCharges) : '', emiStartDate: v.emiStartDate ? String(v.emiStartDate).slice(0, 10) : '',
      purpose: v.purpose ?? '', notes: v.notes ?? '', receiverName: v.receiverName ?? '', receiverMobile: v.receiverMobile ?? '',
    })
    setSecurityData(v.securityData ?? {})
    setDocs(d ?? NO_DOCS)
  }
  const docsFrom = (list: any[] = []): Docs => ({
    SECURITY_DEPOSIT: list.find(x => (x.kind ?? x.category) === 'SECURITY_DEPOSIT') ?? null,
    RECEIVER_ID: list.find(x => (x.kind ?? x.category) === 'RECEIVER_ID') ?? null,
  })

  const refreshDrafts = useCallback((customerId?: string) => {
    loanDraftsApi.list(customerId).then((r: any) => setDrafts(Array.isArray(r) ? r : [])).catch(() => setDrafts([]))
  }, [])

  const openDraft = useCallback(async (id: string) => {
    try {
      const d: any = await loanDraftsApi.get(id)
      hydrated.current = false
      setDraftId(d.id)
      setSelectedCustomer(toCustomer(d.customer ?? { id: d.customerId }))
      formCustomerId.current = d.customer?.id ?? d.customerId
      applyValues(d.values ?? {}, docsFrom(d.documents))
      setStep(1)
      setTimeout(() => { hydrated.current = true }, 0)
    } catch (e: any) {
      toast.error('Could not open the draft', e?.message)
    }
  }, [])

  // Start from ?loanId=… (edit a loan), ?draftId=… (resume), ?customerId=… (from the customer page), or the start screen
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search)
    const cid = qs.get('customerId')
    const editId = qs.get('loanId')
    const resumeId = qs.get('draftId')
    const finish = () => { hydrated.current = true }
    if (editId) {
      loansApi.getById(editId)
        .then((res: any) => {
          const l = res?.loan ?? res
          if (!l?.id) throw new Error('Loan not found')
          if (!['DRAFT', 'NEW', 'CHANGES_REQUESTED', 'APPROVED', 'PENDING_APPROVAL'].includes(l.status)) throw new Error('This loan can no longer be edited')
          setSelectedCustomer(toCustomer(l.customer))
          formCustomerId.current = l.customer?.id ?? l.customerId
          applyValues({
            loanNo: l.loanNo, createdBy: l.createdBy, loanDate: l.loanDate ?? l.createdAt, loanCategory: l.loanCategory, amount: l.amount, interestRate: l.interestRate,
            interestType: l.interestType, tenure: l.tenure, repaymentInterval: l.repaymentInterval, processingFee: l.processingFee ?? 0, extraCharges: l.extraCharges ?? 0,
            emiStartDate: l.emiStartDate, purpose: l.purpose, notes: l.notes, securityData: l.securityData, receiverName: l.receiverName, receiverMobile: l.receiverMobile,
          }, docsFrom(l.documents))
          setEditing({ id: l.id, loanNo: l.loanNo, status: l.status, reason: l.changesRequestedReason || undefined })
          setStep(1)
        })
        .catch((e: any) => { toast.error('Could not open the loan', e?.message); router.push('/loans/list') })
        .finally(finish)
      return
    }
    if (resumeId) { openDraft(resumeId).finally(finish); return }
    refreshDrafts()
    if (cid) {
      customersApi.getById(cid)
        .then((res: any) => { const c = res?.customer ?? res; if (c?.id) { setSelectedCustomer(toCustomer(c)); formCustomerId.current = c.id; refreshDrafts(c.id) } })
        .catch((e: any) => toast.error('Could not load the customer', e?.message))
        .finally(finish)
      return
    }
    finish()
  }, [])

  // Keep the draft on the server as the form changes (incomplete is fine)
  const lastSaved = useRef('')
  useEffect(() => {
    if (!hydrated.current || done || editing || !draftId) return
    const snapshot = JSON.stringify(values)
    if (snapshot === lastSaved.current) return
    setSaveState('saving')
    const t = setTimeout(() => {
      loanDraftsApi.save(draftId, values)
        .then(() => { lastSaved.current = snapshot; setSaveState('saved') })
        .catch(() => setSaveState('error'))
    }, 800)
    return () => clearTimeout(t)
  }, [values, draftId, done, editing])

  // A new loan gets its number from the system when it is saved (like customer numbers); show the expected one
  useEffect(() => {
    if (step !== 1 || editing) return
    loansApi.nextId().then((r: any) => { if (r?.loanNo) setLoan({ loanNo: r.loanNo }) }).catch(() => {})
  }, [step, editing])

  // The agreement text depends on these, so a change means it must be read and accepted again
  useEffect(() => {
    setAgreementRead(false); setAgreed(false)
  }, [amount, rate, months, loanData.interestType, loanData.processingFee, loanData.extraCharges, loanData.repaymentInterval, loanData.loanNo, loanData.emiStartDate, loanData.purpose, loanData.loanCategory, selectedCustomer?.id])

  // Live customer search
  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 2) { setSearchResults([]); setSearched(false); setSearching(false); return }
    const seq = ++searchSeq.current
    setSearching(true)
    const t = setTimeout(async () => {
      try {
        const data: any = await customersApi.getAll({ search: q, limit: 8 })
        if (seq !== searchSeq.current) return
        setSearchResults((data?.customers ?? data ?? []).map(toCustomer))
        setSearched(true)
      } catch (e: any) {
        if (seq === searchSeq.current) toast.error('Search failed', e.message)
      } finally {
        if (seq === searchSeq.current) setSearching(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [searchQuery])

  // Other open loans of the selected customer
  useEffect(() => {
    setOpenLoans([])
    if (!selectedCustomer?.id) return
    loansApi.getAll({ customerId: selectedCustomer.id, status: OPEN_STATUSES, limit: 10 })
      .then((r: any) => setOpenLoans((Array.isArray(r) ? r : r?.loans ?? []).filter((x: any) => x.id !== editing?.id)))
      .catch(() => {})
  }, [selectedCustomer?.id, editing?.id])

  const goTo = (s: number) => { setStep(s); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const selectCustomer = (c: any) => {
    // A draft belongs to one customer: picking someone else starts a new, empty one.
    // The form is cleared too, so the last customer's amount, collateral and receiver never carry over.
    // Compared with the customer the form was filled for ("Change" empties selectedCustomer first)
    if (formCustomerId.current && c.id !== formCustomerId.current) {
      setDraftId(null); setDocs(NO_DOCS); lastSaved.current = ''
      setLoanData(EMPTY_LOAN); setSecurityData({}); setShowErrors(false)
    }
    formCustomerId.current = c.id
    setSelectedCustomer(c); setSearchResults([]); setSearchQuery(''); setSearched(false)
    refreshDrafts(c.id)
  }

  /** Make sure the draft exists (uploads need somewhere to go), suggest a Loan ID, then open the loan form */
  const continueFromCustomer = async () => {
    if (!selectedCustomer) return
    if (!editing && !draftId && !creatingDraft.current) {
      creatingDraft.current = true
      try {
        const d: any = await loanDraftsApi.create(selectedCustomer.id)
        hydrated.current = true
        setDraftId(d.id)
        if (!loanData.loanDate) setLoan({ loanDate: today() })
      } catch (e: any) {
        toast.error('Could not start the loan', e?.message)
        return
      } finally {
        creatingDraft.current = false
      }
    }
    goTo(1)
  }

  const discardDraft = async (id: string) => {
    try {
      await loanDraftsApi.remove(id)
      if (id === draftId) { setDraftId(null); setDocs(NO_DOCS); setLoanData(EMPTY_LOAN); setSecurityData({}); lastSaved.current = '' }
      refreshDrafts(selectedCustomer?.id)
    } catch (e: any) { toast.error('Could not discard the draft', e?.message) }
  }

  const continueFromLoan = () => {
    if (Object.keys(errors).length) {
      setShowErrors(true)
      toast.error('Please complete the highlighted fields', Object.values(errors).slice(0, 3).join(' · '))
      return
    }
    goTo(2)
  }

  // Uploads go to the draft before the loan exists, and straight to the loan once it does
  const uploadTo = (kind: 'SECURITY_DEPOSIT' | 'RECEIVER_ID') => (file: File, onProgress: (p: number) => void): Promise<LoanDoc> =>
    editing ? loanFilesApi.upload(editing.id, kind, file, onProgress) : loanDraftsApi.uploadFile(draftId!, kind, file, onProgress)
  const removeFrom = (docId: string) => (editing ? loanFilesApi.remove(editing.id, docId) : loanDraftsApi.deleteFile(draftId!, docId))
  const viewerUrl = useCallback((docId: string) => (editing ? loanFilesApi.url(editing.id, docId) : loanDraftsApi.fileUrl(draftId!, docId)), [editing, draftId])
  // On an approved loan a document change already sent it back for review on the server
  const afterDocChange = (kind: 'SECURITY_DEPOSIT' | 'RECEIVER_ID') => (doc: LoanDoc | null) => {
    setDocs(d => ({ ...d, [kind]: doc }))
    if (editing?.status === 'APPROVED') { setEditing(e => (e ? { ...e, status: 'PENDING_APPROVAL' } : e)); toast.info?.('Sent back for re-approval', 'Changing a document on an approved loan sends it back to the reviewer.') }
  }

  const submit = async (andSubmit: boolean) => {
    if (submittingRef.current) return
    if (andSubmit && (!agreed || !agreementRead)) { toast.error('Please read and accept the loan agreement'); return }
    submittingRef.current = true
    setSubmitting(andSubmit ? 'submit' : 'draft')
    try {
      // 1. Saving a draft: incomplete is fine, nothing more to do
      if (!andSubmit && !editing && draftId) {
        await loanDraftsApi.save(draftId, values)
        setDone({ loanNo: loanData.loanNo || '—', submitted: false, draftOnly: true })
        return
      }

      let loan: any
      if (editing) {
        // 2. Editing an existing loan
        const body = { ...values, createdBy: values.assignedEmployeeId, assignedEmployeeId: undefined, termsAccepted: undefined }
        loan = await loansApi.update(editing.id, body)
        loan = loan?.loan ?? loan
      } else {
        // 3. New loan: the server re-checks every required field and moves the uploads to the loan, all or nothing
        await loanDraftsApi.save(draftId!, values)
        loan = await loanDraftsApi.submit(draftId!, { termsLanguage: agreementLang, termsVersion: AGREEMENT_VERSION })
        loan = loan?.loan ?? loan
      }
      // Editing an approved loan already put it back in the approval queue on the server
      let submitted = loan?.status === 'PENDING_APPROVAL'
      if (andSubmit && !submitted && loan?.id) {
        try { await loansApi.submit(loan.id); submitted = true }
        catch (e: any) { toast.warning('Saved as draft', `Could not send for approval: ${e?.message || 'try again from the Loans list'}`) }
      }
      setDone({ loanNo: loan?.loanNo ?? 'N/A', loanId: loan?.id, submitted })
    } catch (e: any) {
      toast.error('Could not save the loan', e.message)
    } finally {
      submittingRef.current = false
      setSubmitting(null)
    }
  }

  // What the agreement shows for this (not yet created) loan
  const agreementData: AgreementData = useMemo(() => {
    const cat = loanData.loanCategory
    const c = collateral
    const security = cat === 'GOLD' ? ['Gold', c.goldDescription] : cat === 'VEHICLE' ? ['Vehicle', [c.vehicleMake, c.vehicleModel, c.regNumber].filter(Boolean).join(' ')] : [c.securityType, c.securityDesc]
    return {
      loanNo: loanData.loanNo.trim() || undefined,
      date: loanData.loanDate || undefined,
      customer: selectedCustomer ?? {},
      purpose: loanData.purpose || undefined,
      amount, rate, months, interestType: loanData.interestType,
      emi: calc?.emi ?? 0, total: calc?.total ?? 0, processingFee: fileCharges, extraCharges, repaymentInterval: interval,
      firstDue: loanData.emiStartDate || null,
      security: security.filter(Boolean).join(' – ') || undefined,
      schedule,
      charges,
    }
  }, [selectedCustomer, loanData, collateral, amount, rate, months, calc, schedule, fileCharges, extraCharges, interval, charges])

  const tenureText = `${loanData.tenure} ${loanData.tenureType === 'MONTHLY' ? 'Months' : 'Years'}`

  const shareText = (loanNo: string) =>
    `*Loan Application ${done?.submitted ? 'Submitted' : 'Created'}*\n\nDear ${selectedCustomer?.name},\n\nYour loan application has been recorded.\n\n*Loan Details:*\n• Loan Number: ${loanNo}\n• Amount: ${fmt(amount)}\n• Interest Rate: ${loanData.interestRate}%\n• Tenure: ${tenureText}\n• Repayment: ${INTERVALS[interval].label}\n• Installment: ${fmt(calc?.emi ?? 0)}\n\nThank you for choosing Dada Finance.`

  const handleShareWhatsApp = (loanNo: string) => {
    const digits = String(selectedCustomer?.phone || '').replace(/\D/g, '')
    if (!digits) { toast.warning('No Mobile', 'This customer has no mobile number on record.'); return }
    const to = digits.length === 10 ? `91${digits}` : digits
    window.open(`https://wa.me/${to}?text=${encodeURIComponent(shareText(loanNo))}`, '_blank', 'noopener')
  }

  const handleShareEmail = async (loanId: string) => {
    if (!selectedCustomer?.email) { toast.warning('No Email', 'This customer does not have an email address on record.'); return }
    try {
      // The server picks the address and wording from the loan itself
      await notificationsApi.sendEmail({ loanId })
      toast.success('Email Sent!', `Loan details sent to ${selectedCustomer.email}`)
    } catch (e: any) {
      toast.error('Email Failed', e?.message || 'Could not send email.')
    }
  }

  const renderField = (f: Field) => {
    const value = securityData[f.k] || ''
    const common = { label: f.label, value, error: err(f.k) }
    if (f.type === 'select') {
      return <Select key={f.k} {...common} placeholder="Select" onChange={e => setSec(f.k, e.target.value)}
        options={f.options!.map(v => ({ value: v, label: v.replace('_', ' ') }))} />
    }
    if (f.type === 'date') return <DatePicker key={f.k} label={f.label} value={value} onChange={v => setSec(f.k, v)} />
    if (f.type === 'textarea') {
      return <div key={f.k} className="sm:col-span-2"><Textarea label={f.label} rows={2} value={value} placeholder={f.placeholder} onChange={e => setSec(f.k, e.target.value)} /></div>
    }
    return <Input key={f.k} {...common} type={f.type === 'number' ? 'number' : 'text'} step={f.step} min={f.type === 'number' ? 0 : undefined}
      placeholder={f.placeholder} onChange={e => setSec(f.k, f.upper ? e.target.value.toUpperCase() : e.target.value)} />
  }

  const needsDraft = !editing && !draftId
  const employeeName = employees.find((e: any) => e.id === loanData.assignedEmployeeId)?.name

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <PageHeader title="Add Loan Application" subtitle={`Step ${step + 1} of ${STEPS.length} — ${STEPS[step]}`} steps={STEPS} currentStep={step} />

      <div className="flex flex-col gap-4 pb-8">
        {editing && (
          <div className="flex flex-col gap-1 rounded-xl px-4 py-3 text-sm [background:var(--accent-tint)] [border:1px_solid_var(--border)]">
            <span className="font-semibold [color:var(--text-primary)]">Editing {editing.loanNo}</span>
            {editing.reason && <span className="[color:var(--text-primary)]">Reviewer asked for: {editing.reason}</span>}
            {editing.status === 'APPROVED' && <span className="[color:var(--text-secondary)]">This loan is approved. Saving your changes sends it back to the reviewer for approval again.</span>}
            {editing.status === 'PENDING_APPROVAL' && <span className="[color:var(--text-secondary)]">This loan is back with the reviewer. You can keep correcting it until they act on it.</span>}
          </div>
        )}

        {/* ───────── STEP 1: CUSTOMER ───────── */}
        {step === 0 && (
          <Card title="Search & Select Customer">
            <div className="space-y-4">
              <div className="relative">
                <Input
                  label="Customer"
                  placeholder="Type name, mobile, Aadhaar or customer ID (min. 2 characters)"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  autoFocus
                />
                {searching && <Loader2 size={16} className="absolute right-3 top-[38px] animate-spin [color:var(--text-muted)]" />}
                <p className="text-xs mt-1 [color:var(--text-secondary)]"><Search size={11} className="inline mr-1" />Results appear as you type.</p>
              </div>

              {searching && searchResults.length === 0 && (
                <div className="space-y-2">
                  {[0, 1, 2].map(i => <div key={i} className="h-16 rounded-lg animate-pulse [background:var(--hover)]" />)}
                </div>
              )}

              {!searching && searched && searchResults.length === 0 && (
                <div className="rounded-xl border border-dashed p-5 text-center [border-color:var(--border)]">
                  <p className="text-sm font-semibold [color:var(--text-primary)]">No customer found</p>
                  <p className="text-xs mt-1 mb-3 [color:var(--text-secondary)]">Check the spelling, or register the customer first.</p>
                  <Button variant="outline" size="sm" onClick={() => router.push('/customers/add')}>Register new customer</Button>
                </div>
              )}

              {searchResults.length > 0 && (
                <div className="space-y-2">
                  {searchResults.map(c => (
                    <button type="button" key={c.id} onClick={() => selectCustomer(c)}
                      className="w-full text-left p-4 rounded-lg border cursor-pointer hover:bg-[var(--hover)] transition [border-color:var(--border)]">
                      <div className="flex items-center gap-3">
                        <User size={20} className="[color:var(--accent)]" />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold truncate [color:var(--text-primary)]">{c.name} {c.appNo && <span className="font-normal text-xs [color:var(--text-secondary)]">· {c.appNo}</span>}</p>
                          <div className="flex flex-wrap gap-x-4 text-sm [color:var(--text-secondary)]">
                            <span className="flex items-center gap-1"><Phone size={14} /> {c.phone}</span>
                            {c.aadhaar && <span>Aadhaar: {maskAadhaar(c.aadhaar)}</span>}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {selectedCustomer && (
                <div className="p-4 rounded-xl [background:var(--accent-tint)] [border:1px_solid_var(--border)]">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-lg flex items-center gap-2 [color:var(--accent)]"><CheckCircle size={18} /> {selectedCustomer.name}</p>
                      <div className="flex flex-wrap gap-x-4 text-sm mt-1 [color:var(--text-secondary)]">
                        <span className="flex items-center gap-1"><Phone size={14} /> {selectedCustomer.phone}</span>
                        <span className="flex items-center gap-1"><MapPin size={14} /> {selectedCustomer.address}</span>
                      </div>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setSelectedCustomer(null)}>Change</Button>
                  </div>
                </div>
              )}

              {/* Unfinished loans: resume exactly where they were left (values and uploads included) */}
              {drafts.length > 0 && (
                <div className="rounded-xl border p-4 [border-color:var(--border)] [background:var(--surface)]">
                  <p className="text-sm font-semibold mb-2 [color:var(--text-primary)]">
                    {selectedCustomer ? `Saved drafts for ${selectedCustomer.name}` : 'Your saved drafts'}
                  </p>
                  <ul className="divide-y divide-[var(--border)]">
                    {drafts.map(d => (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold [color:var(--text-primary)]">{d.customer?.name ?? 'Customer'} <span className="font-normal text-xs [color:var(--text-secondary)]">· {d.draftNo}</span></p>
                          <p className="text-xs [color:var(--text-secondary)]">
                            {d.loanNo ? `Loan ID ${d.loanNo} · ` : ''}{d.amount ? `${fmt(Number(d.amount))} · ` : ''}saved {new Date(d.updatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => openDraft(d.id)}>Resume</Button>
                          <Button size="sm" variant="outline" onClick={() => discardDraft(d.id)} aria-label={`Discard draft ${d.draftNo}`}><Trash2 size={13} /></Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedCustomer && openLoans.length > 0 && (
                <div className="flex gap-3 rounded-xl p-4 text-sm [background:var(--warning-tint,var(--hover))] [border:1px_solid_var(--warning,var(--border))]">
                  <AlertTriangle size={18} className="shrink-0 [color:var(--warning)]" />
                  <div>
                    <p className="font-semibold [color:var(--text-primary)]">This customer already has {openLoans.length} open loan{openLoans.length > 1 ? 's' : ''}</p>
                    <ul className="mt-1 [color:var(--text-secondary)]">
                      {openLoans.slice(0, 3).map(l => <li key={l.id}>{l.loanNo} · {fmt(l.amount)} · {String(l.status).replace(/_/g, ' ')}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end mt-6">
              <Button size="lg" disabled={!selectedCustomer} onClick={continueFromCustomer}>Continue <ChevronRight size={16} /></Button>
            </div>
          </Card>
        )}

        {/* ───────── STEP 2: LOAN DETAILS ───────── */}
        {step === 1 && selectedCustomer && (
          <Card title="Loan Details">
            <div className="flex items-center justify-between gap-3 mb-2 rounded-xl px-4 py-3 [background:var(--hover)]">
              <p className="text-sm [color:var(--text-primary)]">Applying for <b>{selectedCustomer.name}</b> <span className="[color:var(--text-secondary)]">· {selectedCustomer.phone}</span></p>
              <div className="flex items-center gap-3">
                {!editing && (
                  <span className="text-xs [color:var(--text-secondary)]" aria-live="polite">
                    {saveState === 'saving' ? 'Saving draft…' : saveState === 'saved' ? 'Draft saved' : saveState === 'error' ? 'Could not save draft' : ''}
                  </span>
                )}
                {/* A saved loan keeps its customer: saving never changes it, so offering a change would only mislead */}
                {!editing && <button type="button" onClick={() => goTo(0)} className="text-xs font-semibold cursor-pointer [color:var(--accent)]">Change customer</button>}
              </div>
            </div>

            <SectionTitle>Loan information</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="flex flex-col gap-1">
                <Input label="Loan ID" value={loanData.loanNo || 'Assigned automatically'} readOnly aria-readonly="true" className="cursor-not-allowed opacity-80" />
                <p className="text-xs [color:var(--text-secondary)]">
                  {editing ? 'A loan keeps its number.' : 'Assigned by the system when the loan is saved.'}
                </p>
              </div>
              <Select label="Assigned Employee" required value={loanData.assignedEmployeeId} error={err('assignedEmployeeId')} onChange={e => setLoan({ assignedEmployeeId: e.target.value })}
                options={employees.map((emp: any) => ({ value: emp.id, label: `${emp.name} (${emp.employeeCode || emp.designation || emp.role || 'Staff'})` }))}
                placeholder="Select employee" />
              <DatePicker label="Loan Date" required value={loanData.loanDate} error={err('loanDate')} onChange={v => setLoan({ loanDate: v })} />
              <Select label="Loan Category" required value={loanData.loanCategory}
                onChange={e => { setLoan({ loanCategory: e.target.value }); setSecurityData({}) }}
                options={Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
              <Input label="Loan Amount (₹)" required type="number" min={0} value={loanData.amount} error={err('amount')}
                onChange={e => setLoan({ amount: e.target.value })} placeholder="e.g. 100000" />
              <Input label="Interest Rate (% per year)" required type="number" step="0.1" min={0} value={loanData.interestRate} error={err('interestRate')}
                onChange={e => setLoan({ interestRate: e.target.value })} placeholder="e.g. 12" />
              <Select label="Interest Type" required value={loanData.interestType} onChange={e => setLoan({ interestType: e.target.value })}
                options={[{ value: 'FLAT', label: 'Flat Rate' }, { value: 'REDUCING', label: 'Reducing Balance' }]} />
              <Select label="Tenure Type" required value={loanData.tenureType} onChange={e => setLoan({ tenureType: e.target.value })}
                options={[{ value: 'MONTHLY', label: 'Monthly' }, { value: 'YEARLY', label: 'Yearly' }]} />
              <Input label={`Tenure (${loanData.tenureType === 'MONTHLY' ? 'Months' : 'Years'})`} required type="number" min={1} value={loanData.tenure} error={err('tenure')}
                onChange={e => setLoan({ tenure: e.target.value })} placeholder={loanData.tenureType === 'MONTHLY' ? 'e.g. 12' : 'e.g. 1'} />
              <div className="flex flex-col gap-1">
                <Select label="Repayment Interval" required value={loanData.repaymentInterval} error={err('repaymentInterval')} onChange={e => setLoan({ repaymentInterval: e.target.value })}
                  options={INTERVAL_OPTIONS} placeholder="How often is an installment due?" />
                {calc && <p className="text-xs [color:var(--text-secondary)]">{calc.n} installments of {fmt(calc.emi)}</p>}
              </div>
              <div className="flex flex-col gap-1">
                <DatePicker label="First Installment Due Date" value={loanData.emiStartDate} error={err('emiStartDate')}
                  onChange={v => setLoan({ emiStartDate: v })} minDate={editing ? undefined : today()} />
                <p className="text-xs [color:var(--text-secondary)]">Optional. If blank, the first installment is one interval after disbursement.</p>
              </div>
              <Input label="Purpose of Loan" value={loanData.purpose} maxLength={200}
                onChange={e => setLoan({ purpose: e.target.value })} placeholder="e.g. Business, medical, education" />
            </div>

            <SectionTitle hint="Enter 0 if there is no charge. These are kept separate from interest.">Charges</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Input label="File Charges (₹)" required type="number" min={0} value={loanData.processingFee} error={err('processingFee')}
                onChange={e => setLoan({ processingFee: e.target.value })} placeholder="0" />
              <Input label="Extra Charges (₹)" required type="number" min={0} value={loanData.extraCharges} error={err('extraCharges')}
                onChange={e => setLoan({ extraCharges: e.target.value })} placeholder="0" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
              <Tile label="Principal" value={fmt(amount)} />
              <Tile label={`Installment (${INTERVALS[interval].label.toLowerCase()})`} value={calc ? fmt(calc.emi) : '—'} tone="accent" />
              <Tile label="Total Interest" value={calc ? fmt(calc.interest) : '—'} />
              <Tile label="Total Payable" value={calc ? fmt(calc.total + fileCharges + extraCharges) : '—'} tone="success" />
            </div>
            {!calc && <p className="text-xs mt-2 [color:var(--text-secondary)]">Enter amount, rate and tenure to see the installment.</p>}
            <SchedulePreview rows={schedule} />

            <div className="mt-4">
              <Textarea label="Notes" rows={2} value={loanData.notes} onChange={e => setLoan({ notes: e.target.value })} placeholder="Additional notes..." />
            </div>

            <SectionTitle>Security</SectionTitle>
            <div className="rounded-xl border p-4 flex flex-col gap-4 [border-color:var(--border)] [background:var(--surface)]">
              <p className="text-sm font-bold [color:var(--text-primary)]">
                {loanData.loanCategory === 'GOLD' ? 'Gold Loan — Collateral Details' : loanData.loanCategory === 'VEHICLE' ? 'Vehicle Loan — Collateral Details' : 'Security / Collateral Details (Optional)'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{fieldsFor(loanData.loanCategory).map(renderField)}</div>
              <div className="max-w-xl">
                <LoanFileField label="Security Deposit Document" belongsTo="The document received as security deposit for this loan" required
                  doc={docs.SECURITY_DEPOSIT} error={err('securityDepositDoc')} disabled={needsDraft} disabledHint="Continue from the Customer step first"
                  upload={uploadTo('SECURITY_DEPOSIT')} remove={removeFrom} onChange={afterDocChange('SECURITY_DEPOSIT')} onView={d => setViewing({ id: d.id, originalName: d.originalName, mimeType: d.mimeType })} />
              </div>
            </div>

            <SectionTitle hint="The person who receives the loan amount.">Receiver details</SectionTitle>
            <div className="rounded-xl border p-4 flex flex-col gap-4 [border-color:var(--border)] [background:var(--surface)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input label="Receiver Name" required value={loanData.receiverName} error={err('receiverName')} maxLength={100}
                  onChange={e => setLoan({ receiverName: e.target.value })} placeholder="Name of the person receiving the money" />
                <Input label="Receiver Mobile Number" required type="tel" inputMode="numeric" maxLength={10} value={loanData.receiverMobile} error={err('receiverMobile')}
                  onChange={e => setLoan({ receiverMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })} placeholder="10-digit mobile" />
              </div>
              <div className="max-w-xl">
                <LoanFileField label="Receiver Document" belongsTo="Identity document of the receiver (not the customer's)" required
                  doc={docs.RECEIVER_ID} error={err('receiverDoc')} disabled={needsDraft} disabledHint="Continue from the Customer step first"
                  upload={uploadTo('RECEIVER_ID')} remove={removeFrom} onChange={afterDocChange('RECEIVER_ID')} onView={d => setViewing({ id: d.id, originalName: d.originalName, mimeType: d.mimeType })} />
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-3 mt-6">
              <Button variant="outline" size="lg" onClick={() => (editing ? router.push('/loans/list') : goTo(0))}><ChevronLeft size={16} /> {editing ? 'Back to loans' : 'Back'}</Button>
              <div className="flex flex-wrap gap-3">
                {!editing && (
                  <Button variant="outline" size="lg" disabled={!!submitting || !draftId} loading={submitting === 'draft'} onClick={() => submit(false)}>
                    <Save size={16} /> Save Draft
                  </Button>
                )}
                <Button size="lg" onClick={continueFromLoan}>Review <ChevronRight size={16} /></Button>
              </div>
            </div>
          </Card>
        )}

        {/* ───────── STEP 3: REVIEW ───────── */}
        {step === 2 && selectedCustomer && (
          <Card title="Review & Submit">
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Tile label="Loan Amount" value={fmt(amount)} tone="accent" />
                <Tile label="Interest Rate" value={`${loanData.interestRate}% (${loanData.interestType === 'FLAT' ? 'Flat' : 'Reducing'})`} />
                <Tile label={`Installment (${INTERVALS[interval].label.toLowerCase()})`} value={calc ? fmt(calc.emi) : '—'} />
                <Tile label="Total Payable" value={calc ? fmt(calc.total + fileCharges + extraCharges) : '—'} tone="success" />
              </div>

              <div className="p-4 rounded-xl [background:var(--hover)]">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold [color:var(--text-primary)]">Customer</h3>
                  {!editing && <button type="button" onClick={() => goTo(0)} className="flex items-center gap-1 text-xs font-semibold cursor-pointer [color:var(--accent)]"><Pencil size={12} /> Edit</button>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Row label="Name" value={selectedCustomer.name} />
                  <Row label="Mobile" value={selectedCustomer.phone} />
                  <Row label="Aadhaar" value={selectedCustomer.aadhaar ? maskAadhaar(selectedCustomer.aadhaar) : ''} />
                </div>
              </div>

              <div className="p-4 rounded-xl [background:var(--hover)]">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold [color:var(--text-primary)]">Loan</h3>
                  <button type="button" onClick={() => goTo(1)} className="flex items-center gap-1 text-xs font-semibold cursor-pointer [color:var(--accent)]"><Pencil size={12} /> Edit</button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Row label="Loan ID" value={loanData.loanNo} />
                  <Row label="Assigned Employee" value={employeeName} />
                  <Row label="Loan Date" value={loanData.loanDate ? fmtDate(new Date(loanData.loanDate)) : ''} />
                  <Row label="Loan Type" value={CATEGORY_LABEL[loanData.loanCategory]} />
                  <Row label="Tenure" value={tenureText} />
                  <Row label="Repayment" value={`${INTERVALS[interval].label} · ${calc?.n ?? 0} installments`} />
                  <Row label="First Installment Due" value={loanData.emiStartDate ? fmtDate(new Date(loanData.emiStartDate)) : '1 interval after disbursement'} />
                  <Row label="Total Interest" value={calc ? fmt(calc.interest) : ''} />
                  <Row label="File Charges" value={fmt(fileCharges)} />
                  <Row label="Extra Charges" value={fmt(extraCharges)} />
                  {loanData.notes && <div className="col-span-2"><Row label="Notes" value={loanData.notes} /></div>}
                </div>
                <SchedulePreview rows={schedule} />
              </div>

              {Object.keys(collateral).length > 0 && (
                <div className="p-4 rounded-xl [background:var(--hover)]">
                  <h3 className="text-base font-semibold mb-3 [color:var(--text-primary)]">Collateral</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {Object.entries(collateral).map(([k, v]) => <Row key={k} label={FIELD_LABELS[k] || k} value={v} />)}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-xl [background:var(--hover)]">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold [color:var(--text-primary)]">Security deposit &amp; receiver</h3>
                  <button type="button" onClick={() => goTo(1)} className="flex items-center gap-1 text-xs font-semibold cursor-pointer [color:var(--accent)]"><Pencil size={12} /> Edit</button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Row label="Receiver Name" value={loanData.receiverName} />
                  <Row label="Receiver Mobile" value={loanData.receiverMobile} />
                  <Row label="Security Deposit Document" value={docs.SECURITY_DEPOSIT?.originalName ?? 'Not uploaded'} />
                  <Row label="Receiver Document" value={docs.RECEIVER_ID?.originalName ?? 'Not uploaded'} />
                </div>
              </div>

              <div className="p-4 rounded-xl border [background:var(--surface)] [border-color:var(--border)]">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <p className="text-sm font-semibold [color:var(--text-primary)]">Loan Agreement</p>
                  <Button variant="outline" size="sm" onClick={() => setAgreementOpen(true)}><FileText size={14} /> Read agreement</Button>
                </div>
                <label className={`flex items-start gap-3 ${agreementRead ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                  <input type="checkbox" className="mt-1 w-5 h-5 rounded [accent-color:var(--accent)]" disabled={!agreementRead}
                    checked={agreed} onChange={e => setAgreed(e.target.checked)} />
                  <span className="text-sm">
                    <b className="block mb-1 [color:var(--text-primary)]">I have read and agree to the Loan Agreement and its terms and conditions</b>
                    <span className="text-xs leading-relaxed [color:var(--text-secondary)]">
                      {agreementRead
                        ? 'I confirm that the information provided is accurate and complete. False information may result in rejection of the loan application.'
                        : 'Open the agreement and scroll to the end to enable this box.'}
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-3 mt-6">
              <Button variant="outline" size="lg" onClick={() => goTo(1)} disabled={!!submitting}><ChevronLeft size={16} /> Back</Button>
              <div className="flex flex-wrap gap-3">
                <Button variant="outline" size="lg" disabled={!!submitting} loading={submitting === 'draft'} onClick={() => submit(false)}>
                  <Save size={16} /> {editing ? 'Save Changes' : 'Save Draft'}
                </Button>
                <Button size="lg" disabled={!agreed || !!submitting} loading={submitting === 'submit'} onClick={() => submit(true)}>
                  <Send size={16} /> Submit for Approval
                </Button>
              </div>
            </div>
            {!agreed && <p className="text-xs text-right mt-2 [color:var(--text-secondary)]">Read and accept the loan agreement above to enable Submit for Approval.</p>}
          </Card>
        )}
      </div>

      <DocumentViewer customerId={selectedCustomer?.id ?? ''} doc={viewing} onClose={() => setViewing(null)} getUrl={viewerUrl} />

      {/* ───────── LOAN AGREEMENT POPUP ───────── */}
      {agreementOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Loan agreement">
          <div className="flex flex-col w-full max-w-3xl max-h-[92vh] rounded-2xl overflow-hidden [background:var(--surface)]">
            <div className="flex items-center justify-between gap-3 px-4 py-3 [border-bottom:1px_solid_var(--border)]">
              <p className="text-sm font-bold [color:var(--text-primary)]">Loan Agreement</p>
              <div className="flex items-center gap-2">
                {(['en', 'gu'] as const).map(l => (
                  <button key={l} type="button" onClick={() => setAgreementLang(l)}
                    className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer"
                    style={{ background: agreementLang === l ? 'var(--accent-fill)' : 'var(--hover)', color: agreementLang === l ? '#fff' : 'var(--text-secondary)' }}>
                    {l === 'en' ? 'English' : 'ગુજરાતી'}
                  </button>
                ))}
                <button type="button" onClick={() => setAgreementOpen(false)} aria-label="Close" className="p-1.5 rounded-lg cursor-pointer [color:var(--text-secondary)]"><X size={18} /></button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto"
              onScroll={e => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) setAgreementRead(true) }}
              ref={el => { if (el && el.scrollHeight <= el.clientHeight + 40) setAgreementRead(true) }}>
              <LoanAgreement data={agreementData} lang={agreementLang} />
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 [border-top:1px_solid_var(--border)]">
              <p className="text-xs [color:var(--text-secondary)]">
                {agreementRead ? 'You have reached the end. Close this window and tick the box.' : 'Scroll to the end to continue. A printable copy for signature is in Loan Documents after the loan is created.'}
              </p>
              <Button size="sm" onClick={() => setAgreementOpen(false)}>Close</Button>
            </div>
          </div>
        </div>
      )}

      {/* ───────── SUCCESS MODAL ───────── */}
      {done && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="rounded-2xl p-6 max-w-md w-full [background:var(--surface)]">
            <div className="text-center mb-6">
              <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center [background:var(--success-tint)]">
                <CheckCircle size={32} className="[color:var(--success)]" />
              </div>
              <h2 className="text-2xl font-bold mb-2 [color:var(--text-primary)]">{done.draftOnly ? 'Draft Saved' : done.submitted ? 'Sent for Approval' : 'Saved as Draft'}</h2>
              {!done.draftOnly && <p className="text-lg font-semibold [color:var(--accent)]">Loan Number: {done.loanNo}</p>}
              <p className="text-sm mt-2 [color:var(--text-secondary)]">
                {done.draftOnly ? 'Your values and uploads are saved. Resume it from Add Loan whenever you are ready.' : done.submitted ? 'A manager can now approve or reject it.' : 'Submit it for approval from the Loans list when ready.'}
              </p>
            </div>
            <div className="space-y-3">
              {!done.draftOnly && (
                <>
                  <Button onClick={() => handleShareWhatsApp(done.loanNo)} size="lg" className="w-full [background:#25D366] [box-shadow:0_4px_14px_rgba(37,_211,_102,_0.3)]">
                    <Share2 size={20} /> Share via WhatsApp
                  </Button>
                  {done.submitted && done.loanId && <Button onClick={() => handleShareEmail(done.loanId!)} variant="outline" size="lg" className="w-full"><Mail size={20} /> Share via Email</Button>}
                </>
              )}
              <Button onClick={() => router.push('/loans/list')} variant="ghost" size="lg" className="w-full">Go to Loans List</Button>
              <Button onClick={() => { window.location.href = '/loans/add' }} variant="ghost" size="lg" className="w-full">{done.draftOnly ? 'Back to Add Loan' : 'Add Another Loan'}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function toCustomer(c: any) {
  return {
    id: c.id, appNo: c.appNo, name: c.name, phone: c.phone, aadhaar: c.aadhaar ?? c.aadhaarNumber, address: c.address ?? c.jobAddress ?? 'N/A', email: c.email,
    // used to fill in the loan agreement
    fatherName: c.fatherName, spouseName: c.spouseName, gender: c.gender, age: c.age, pan: c.pan,
  }
}
