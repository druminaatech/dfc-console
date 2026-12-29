'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, Save, BadgeCheck, Phone, Mail, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { branchesApi, employeesApi, customerDraftsApi } from '@/lib/apiService'
import { useCustomerDraftStore, type PersonEntry } from '@/store/customerDraftStore'
import { expectedSlots, isSalaried } from '@/lib/customerDocs'
import type { FieldDef, Opt } from '@/lib/customerFields'
import { PersonPhoto } from '@/components/customers/PersonPhoto'
import { CustomerTab } from '@/components/customers/CustomerTab'
import { PartyTab } from '@/components/customers/PartyTab'
import { DocumentsTab } from '@/components/customers/DocumentsTab'
import { DocumentViewer, type ViewDoc } from '@/components/customers/DocumentViewer'
import { TabBar } from '@/components/customers/TabBar'

interface Props {
  onSubmit: () => Promise<void>
  onPrev: () => void
}

const ageOf = (dob: string) => {
  if (!dob) return undefined
  const a = Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000))
  return a > 0 ? a : undefined
}

// The form keeps its own field names; the details components read the saved record's names
const toPerson = (p: PersonEntry) => ({
  name: p.name, relationship: p.relationship, phone: p.mobile, dob: p.dob, age: ageOf(p.dob),
  idProofType: p.idProofType, identificationNo: p.identificationNo,
  bankHolderName: p.holderName, bankAccountNo: p.accountNo, bankName: p.bankName, bankBranch: p.branchName, bankIfsc: p.ifsc,
  photoPath: p.photoKey,
})

/** Review & Submit: the same layout as the customer details page, filled from the draft before it is saved. */
export default function Step5Submit({ onSubmit, onPrev }: Props) {
  const { draftId, personal, bank, nominees, guarantors, kyc, documents } = useCustomerDraftStore()
  const [agreed, setAgreed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [active, setActive] = useState(0)
  const [viewing, setViewing] = useState<ViewDoc | null>(null)
  const [branches, setBranches] = useState<any[]>([])
  const [employees, setEmployees] = useState<any[]>([])

  useEffect(() => {
    branchesApi.getAll().then((r: any) => setBranches(r?.branches || r || [])).catch(() => {})
    employeesApi.getEvery().then(setEmployees).catch(() => {})
  }, [])

  const optionsFor = (f: FieldDef): Opt[] => {
    if (Array.isArray(f.options)) return f.options
    const rows = f.options === 'branches' ? branches : f.options === 'employees' ? employees : []
    return rows.map((r: any) => ({ value: String(r.id), label: r.name }))
  }

  const filledNominees = nominees.filter(n => n.name.trim())
  const filledGuarantors = guarantors.filter(g => g.name.trim())

  const customer = useMemo(() => ({
    appNo: 'Assigned on submit',
    branchId: personal.branchId, employeeId: personal.employeeId, createdAt: personal.registrationDate,
    name: personal.name, dob: personal.dob, age: ageOf(personal.dob), gender: personal.gender, maritalStatus: personal.maritalStatus,
    fatherName: personal.fatherSpouseName, motherName: personal.motherName, bloodGroup: personal.bloodGroup,
    phone: personal.mobile, altPhone: personal.altMobile, altPhone2: personal.altMobile2, email: personal.email,
    street: [personal.house, personal.street].map(s => s?.trim()).filter(Boolean).join(', '),
    areaId: personal.areaId, cityId: personal.cityId, pincode: personal.pincode, landmark: personal.landmark, address: personal.address,
    occupation: personal.occupation, income: personal.income, jobAddress: personal.jobAddress,
    pan: personal.pan, aadhaar: kyc.maskedAadhaar || personal.maskedAadhaar,
    bankAccountNo: bank.accountNo, bankHolderName: bank.holderName, bankName: bank.bankName, bankBranch: bank.branchName, bankIfsc: bank.ifsc,
    kycVerified: kyc.verified,
  }), [personal, bank, kyc])

  // Same rule the form and the server use: a required document that is not uploaded blocks the submit
  const missing = useMemo(() => {
    const owners = ['CUSTOMER', ...(filledNominees[0] ? ['NOMINEE_1'] : []), ...filledGuarantors.slice(0, 2).map((_, i) => `GUARANTOR_${i + 1}`)]
    return owners.flatMap(o => expectedSlots(o, isSalaried(personal.occupation))
      .filter(s => s.required && !documents.some(d => d.category === o && d.documentType === s.documentType))
      .map(s => `${o === 'CUSTOMER' ? 'Customer' : o.replace('_', ' ').toLowerCase()} — ${s.label}`))
  }, [documents, personal.occupation, filledNominees.length, filledGuarantors.length])

  const tabs = ['Customer', 'Nominee', ...(filledNominees[1] ? ['Nominee 2'] : []), 'Guarantor 1', 'Guarantor 2', 'Documents'] as const
  const tab = tabs[active]
  const counts = tabs.map(t => (t === 'Documents' ? documents.length : null))

  const getUrl = useCallback((docId: string) => customerDraftsApi.documentUrl(draftId!, docId), [draftId])

  const handleSubmit = async () => {
    if (!agreed || missing.length) return
    setSubmitting(true)
    await onSubmit()
    setSubmitting(false)
  }

  const party = (p: PersonEntry | undefined, kind: 'nominee' | 'guarantor', label: string, owner: string) => (
    <PartyTab key={owner} person={p ? toPerson(p) : null} kind={kind} label={label} owner={owner}
      documents={documents as any[]} canView onOpen={setViewing} />
  )

  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="rounded-2xl p-4 flex flex-col sm:flex-row gap-5 items-start sm:items-center [background:var(--surface)] [border:1px_solid_var(--border)]">
        <PersonPhoto storageKey={personal.photoKey} name={personal.name} size={96} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold truncate [color:var(--text-primary)]">{personal.name || 'New customer'}</h2>
            {kyc.verified && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full [background:rgba(16,185,129,0.12)] [color:var(--success)]">
                <BadgeCheck size={12} /> KYC verified
              </span>
            )}
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full [background:rgba(245,158,11,0.14)] [color:#b45309]">Not registered yet</span>
          </div>
          <p className="text-sm mt-0.5 [color:var(--text-secondary)]">Check every tab, then confirm to register this customer.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-sm [color:var(--text-primary)]">
            {personal.mobile && <span className="inline-flex items-center gap-1.5"><Phone size={13} className="[color:var(--accent)]" />{personal.mobile}</span>}
            {personal.email && <span className="inline-flex items-center gap-1.5"><Mail size={13} className="[color:var(--accent)]" />{personal.email}</span>}
          </div>
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden [background:var(--surface)] [border:1px_solid_var(--border)]">
        <TabBar tabs={tabs} active={active} counts={counts} onSelect={setActive} />
        <div className="p-4 sm:p-5">
          {tab === 'Customer' && <CustomerTab customer={customer} optionsFor={optionsFor} />}
          {tab === 'Nominee' && party(filledNominees[0], 'nominee', 'Nominee', 'NOMINEE_1')}
          {tab === 'Nominee 2' && party(filledNominees[1], 'nominee', 'Nominee 2', 'NOMINEE_2')}
          {tab === 'Guarantor 1' && party(filledGuarantors[0], 'guarantor', 'Guarantor 1', 'GUARANTOR_1')}
          {tab === 'Guarantor 2' && party(filledGuarantors[1], 'guarantor', 'Guarantor 2', 'GUARANTOR_2')}
          {tab === 'Documents' && (
            <DocumentsTab customer={{ documents, nominees: filledNominees, guarantors: filledGuarantors, occupation: personal.occupation }}
              canView onOpen={setViewing} />
          )}
        </div>
      </div>

      <DocumentViewer customerId={draftId ?? ''} doc={viewing} onClose={() => setViewing(null)} getUrl={getUrl} />

      {missing.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl p-4 text-sm [background:rgba(239,68,68,0.08)] [border:1px_solid_var(--error)] [color:var(--error)]">
          <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
          <div>
            <p className="font-semibold">{missing.length} required document{missing.length === 1 ? ' is' : 's are'} missing</p>
            <p className="text-xs mt-0.5">{missing.join(' · ')}. Go back to the Documents step to upload {missing.length === 1 ? 'it' : 'them'}.</p>
          </div>
        </div>
      )}

      <div className="p-4 rounded-2xl [background:var(--surface)] [border:1px_solid_var(--border)]">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)}
            className="mt-1 w-5 h-5 rounded cursor-pointer [accent-color:var(--accent)]" />
          <div className="text-sm">
            <p className="font-semibold mb-1 [color:var(--text-primary)]">I confirm all details are accurate</p>
            <p className="text-xs leading-relaxed [color:var(--text-secondary)]">
              I confirm that all information provided above is accurate and complete. I understand that
              providing false information may result in rejection of the application or legal action.
            </p>
          </div>
        </label>
      </div>

      <div className="flex justify-between">
        <Button variant="outline" onClick={onPrev} disabled={submitting}>
          <ChevronLeft size={15} /> Back
        </Button>
        <Button onClick={handleSubmit} loading={submitting} disabled={!agreed || submitting || missing.length > 0}>
          <Save size={15} /> Confirm & Register
        </Button>
      </div>
    </div>
  )
}
