'use client'
import { IFSC_RE, IFSC_HINT } from '@/lib/ifsc'
import { MasterLists, LIST_IDS } from '@/components/ui/MasterSuggestions'
import { useState } from 'react'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { PhoneVerifyField } from '@/components/ui/PhoneVerifyField'
import { ID_PROOF_OPTIONS, idNumberError } from '@/lib/idProofs'
import { useCustomerDraftStore, PersonEntry } from '@/store/customerDraftStore'
import { toast } from '@/store/toastStore'
import { adultDobError, latestAdultDob } from '@/lib/age'
import { ChevronLeft, ChevronRight, Users, Building2 } from 'lucide-react'

interface Props {
  onNext: (data: { nominees: [PersonEntry, PersonEntry] }) => Promise<void> | void
  onPrev: () => void
}

const REL_OPTIONS = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', 'Friend', 'Other']
  .map(v => ({ value: v, label: v }))

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wide mb-3 pb-1 text-[var(--accent)] border-b border-[var(--border)]">{title}</p>
      {children}
    </div>
  )
}

function calcAge(dob: string) {
  if (!dob) return ''
  const age = Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000))
  return age > 0 ? String(age) : ''
}

function safe(v: string | undefined): string { return v ?? '' }

/** Every field is required. The server enforces the same list (customer-draft.service.js). */
function firstProblem(n: PersonEntry): string | null {
  if (!n.photoKey) return 'Photo is required'
  if (!n.name.trim()) return 'Full name is required'
  if (!n.relationship) return 'Relationship is required'
  const dobError = adultDobError(n.dob, 'Nominee')
  if (dobError) return dobError
  if (!n.gender) return 'Gender is required'
  if (!/^[6-9]\d{9}$/.test(n.mobile)) return 'Enter a valid 10-digit mobile number'
  if (!n.idProofType) return 'Identity proof is required'
  if (!n.identificationNo.trim()) return 'Identity ID number is required'
  const idError = idNumberError(n.idProofType, n.identificationNo)
  if (idError) return idError
  if (!n.holderName.trim()) return 'Account holder name is required'
  if (!n.accountNo.trim()) return 'Account number is required'
  if (!IFSC_RE.test(n.ifsc)) return IFSC_HINT
  if (!n.bankName.trim()) return 'Bank name is required'
  if (!n.branchName.trim()) return 'Branch name is required'
  return null
}

function NomineeForm({ index, data, onChange }: {
  index: number
  data: PersonEntry
  onChange: (d: PersonEntry) => void
}) {
  const s = (k: keyof PersonEntry, v: string) => onChange({ ...data, [k]: v })
  const req = index === 0

  return (
    <div className="rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--surface)]">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 py-4 border-b border-[var(--border)] bg-[var(--hover)]">
        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-[var(--accent-tint)] text-[var(--accent)]">
          <Users size={16} />
        </span>
        <div>
          <p className="text-sm font-bold text-[var(--text-primary)]">
            Nominee {index + 1}
            <span className={`ml-2 text-xs font-normal px-2 py-0.5 rounded-full ${req ? 'bg-red-500/10 text-[var(--error)]' : 'bg-[var(--accent-tint)] text-[var(--accent)]'}`}>
              {req ? 'Required' : 'Optional'}
            </span>
          </p>
          <p className="text-xs text-[var(--text-secondary)]">Fields marked * are required</p>
        </div>
      </div>

      <div className="p-5 flex flex-col gap-6">

        {/* Personal details + identity */}
        <div className="rounded-xl overflow-hidden border border-[var(--border)]">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border)] bg-[var(--hover)]">
            <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-[var(--accent-tint)] text-[var(--accent)]">
              <Users size={13} />
            </span>
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">Personal details</p>
          </div>
          <div className="p-4 flex flex-col gap-5">

            {/* Photo + fields grid */}
            <div className="grid grid-cols-1 lg:grid-cols-[180px_1fr] gap-6">
              <div className="flex justify-center lg:justify-start lg:pr-8 lg:border-r lg:border-[var(--border)]">
                <PhotoCapture compact="lg" required={req} value={safe(data.photoKey) || null} onChange={url => s('photoKey', url || '')} />
              </div>
              <div className="flex flex-col gap-5">

                <SubSection title="Personal details">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
                    <Input label="Full Name" required={req} placeholder="Enter full name" autoComplete="off"
                      value={safe(data.name)} onChange={e => s('name', e.target.value)} />
                    <Select label="Relationship to applicant" required={req} options={REL_OPTIONS} placeholder="Select relationship"
                      value={safe(data.relationship)} onChange={e => s('relationship', e.target.value)} />
                    <div className="grid grid-cols-[1fr_90px] gap-3">
                      <DatePicker label="Date of Birth" required={req} placeholder="Select DOB"
                        value={safe(data.dob)} maxDate={latestAdultDob()}
                        onChange={v => s('dob', v)} />
                      <Input label="Age" placeholder="-" readOnly tabIndex={-1} value={calcAge(safe(data.dob))} />
                    </div>
                    <Select label="Gender" required={req} placeholder="Select Gender"
                      value={safe(data.gender)} onChange={e => s('gender', e.target.value)}
                      options={['Male', 'Female', 'Other'].map(v => ({ value: v, label: v }))} />
                  </div>
                </SubSection>

                <SubSection title="Contact">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
                    <PhoneVerifyField noVerify required={req} label="Mobile Number" phone={safe(data.mobile)}
                      value={safe(data.mobile)} onChange={e => s('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} />
                  </div>
                </SubSection>

                <SubSection title="Identity details">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
                    <Select label="Identity Proof" required={req} placeholder="Select identity proof" options={ID_PROOF_OPTIONS}
                      value={safe(data.idProofType)} onChange={e => onChange({ ...data, idProofType: e.target.value, identificationNo: '' })} />
                    <Input label="Identity ID Number" required={req} placeholder="Enter identity ID number" autoComplete="off"
                      disabled={!data.idProofType}
                      error={idNumberError(data.idProofType, data.identificationNo)}
                      value={safe(data.identificationNo)} onChange={e => s('identificationNo', e.target.value.toUpperCase())} />
                  </div>
                </SubSection>

              </div>
            </div>
          </div>
        </div>

        {/* Bank details */}
        <div className="rounded-xl overflow-hidden border border-[var(--border)]">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border)] bg-[var(--hover)]">
            <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-[var(--accent-tint)] text-[var(--accent)]">
              <Building2 size={13} />
            </span>
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">Bank Details</p>
          </div>
          <div className="p-4">
            {/* autoComplete="off": browser autofill was filling these with unrelated values */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-5">
              <Input label="Account Holder Name" required={req} placeholder="As per bank records" autoComplete="off"
                error={data.holderName && /\d/.test(data.holderName) ? "Enter the account holder's name, not a number or code" : undefined}
                value={safe(data.holderName)} onChange={e => s('holderName', e.target.value)} />
              <Input label="Account Number" required={req} placeholder="Enter account number" inputMode="numeric" autoComplete="off"
                value={safe(data.accountNo)} onChange={e => s('accountNo', e.target.value.replace(/\D/g, ''))} />
              <Input label="IFSC Code" required={req} placeholder="e.g. HDFC0001234" maxLength={11} autoComplete="off"
                error={data.ifsc && !IFSC_RE.test(data.ifsc) ? IFSC_HINT : undefined}
                value={safe(data.ifsc)} onChange={e => s('ifsc', e.target.value.toUpperCase())} />
              <Input label="Bank Name" required={req} placeholder="e.g. State Bank of India" autoComplete="off" list={LIST_IDS.banks}
                value={safe(data.bankName)} onChange={e => s('bankName', e.target.value)} />
              <Input label="Branch Name" required={req} placeholder="Branch name" autoComplete="off"
                value={safe(data.branchName)} onChange={e => s('branchName', e.target.value)} />
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}

export default function Step2Nominees({ onNext, onPrev }: Props) {
  const { nominees, setNominee } = useCustomerDraftStore()
  const [n, setN] = useState<[PersonEntry, PersonEntry]>([
    { ...{ name: '', relationship: '', dob: '', mobile: '', gender: '', aadhaar: '', pan: '', identificationNo: '', holderName: '', bankName: '', branchName: '', accountNo: '', ifsc: '', photoKey: '' }, ...nominees[0] },
    { ...{ name: '', relationship: '', dob: '', mobile: '', gender: '', aadhaar: '', pan: '', identificationNo: '', holderName: '', bankName: '', branchName: '', accountNo: '', ifsc: '', photoKey: '' }, ...nominees[1] },
  ])
  const [saving, setSaving] = useState(false)

  const update = (i: 0 | 1, data: PersonEntry) => {
    const next = [...n] as [PersonEntry, PersonEntry]
    next[i] = data
    setN(next)
  }

  const handleNext = async () => {
    const first = firstProblem(n[0])
    if (first) { toast.error('Nominee', first); return }
    setSaving(true)
    setNominee(0, n[0])
    setNominee(1, n[1])
    await onNext({ nominees: n })
    setSaving(false)
  }

  return (
    <div className="flex flex-col gap-5 pb-6">
      <MasterLists />
      <NomineeForm index={0} data={n[0]} onChange={d => update(0, d)} />
      <div className="flex justify-between">
        <Button variant="outline" onClick={onPrev}><ChevronLeft size={15} /> Back</Button>
        <Button onClick={handleNext} loading={saving} disabled={saving}>
          Save & Continue <ChevronRight size={15} />
        </Button>
      </div>
    </div>
  )
}
