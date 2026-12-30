'use client'
import { IFSC_RE, IFSC_HINT } from '@/lib/ifsc'
import { useEffect, useState } from 'react'
import { customerDraftsApi } from '@/lib/apiService'
import { format } from 'date-fns'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { PhoneVerifyField } from '@/components/ui/PhoneVerifyField'
import { AadhaarField } from '@/components/ui/AadhaarField'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { useCustomerDraftStore, PersonalData, BankData } from '@/store/customerDraftStore'
import { useStore } from '@/store/appStore'
import { MasterLists, LIST_IDS, useMasterLookup, ifscPrefixHint } from '@/components/ui/MasterSuggestions'
import { toast } from '@/store/toastStore'
import { adultDobError, latestAdultDob } from '@/lib/age'
import { ChevronLeft, ChevronRight, User, Building2, Phone, MapPin, Briefcase, ShieldCheck } from 'lucide-react'

interface Props {
  onNext: (data: { personal: PersonalData; bank: BankData }) => Promise<void> | void
  onPrev: () => void
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
  .map(v => ({ value: v, label: v }))

// Every field is required, in screen order. The server enforces the same list (customer-draft.service.js).
const PERSONAL_REQUIRED: [keyof PersonalData, string][] = [
  ['branchId', 'Branch'], ['employeeId', 'Assigned employee'], ['registrationDate', 'Registration date'], ['photoKey', 'Customer photo'],
  ['name', 'Customer name'], ['gender', 'Gender'], ['maritalStatus', 'Marital status'], ['fatherSpouseName', "Father's name"], ['motherName', "Mother's name"], ['bloodGroup', 'Blood group'],
  ['altMobile', 'Alternate mobile 1'], ['altMobile2', 'Alternate mobile 2'], ['email', 'Email address'],
  ['house', 'House / flat no.'], ['street', 'Street'], ['areaId', 'Area / village'], ['cityId', 'City / town'], ['pincode', 'PIN code'], ['landmark', 'Landmark'], ['address', 'Full address'],
  ['occupation', 'Occupation'], ['income', 'Monthly income'], ['jobAddress', 'Workplace address'], ['pan', 'PAN number'], ['maskedAadhaar', 'Aadhaar (complete KYC first)'],
]
const BANK_REQUIRED: [keyof BankData, string][] = [
  ['holderName', 'Account holder name'], ['accountNo', 'Account number'], ['bankName', 'Bank name'], ['branchName', 'Bank branch name'], ['ifsc', 'IFSC code'],
]

/** One-line address from the individual fields (state comes from Aadhaar when we have it) */
function composeAddress(a: { house: string; street: string; landmark: string; areaId: string; cityId: string; pincode: string }, state?: string | null) {
  return [a.house, a.street, a.landmark, a.areaId, a.cityId, state, a.pincode].map(s => (s ?? '').trim()).filter(Boolean).join(', ')
}

function Section({ icon, title, subtitle, children }: {
  icon: React.ReactNode; title: string; subtitle: string; children: React.ReactNode
}) {
  return (
    <div className="rounded-2xl overflow-hidden [border:1px_solid_var(--border)] [background:var(--surface)]" >
      <div className="flex items-center gap-3 px-5 py-4 [border-bottom:1px_solid_var(--border)] [background:var(--hover)]" >
        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 [background:var(--accent-tint)] [color:var(--accent)]"
        >
          {icon}
        </span>
        <div>
          <p className="text-sm font-bold [color:var(--text-primary)]" >{title}</p>
          <p className="text-xs [color:var(--text-secondary)]" >{subtitle}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </div>
  )
}

export default function Step1PersonalBank({ onNext, onPrev }: Props) {
  const { branches, employees } = useStore()
  const { personal, bank, kyc, draftId, setPersonal, setBank } = useCustomerDraftStore()
  const { findArea, findBank } = useMasterLookup()

  // Address parts: what staff already saved, else what Aadhaar gave us
  const initialAddr = {
    house: personal.house || kyc.house || '',
    street: personal.street || kyc.street || '',
    landmark: personal.landmark || kyc.landmark || '',
    areaId: personal.areaId || kyc.area || '',
    cityId: personal.cityId || kyc.city || '',
    pincode: personal.pincode || kyc.pincode || '',
  }
  const [p, setP] = useState<PersonalData>({
    name: personal.name || kyc.name || '',
    fatherSpouseName: personal.fatherSpouseName || '',
    motherName: personal.motherName || '',
    gender: personal.gender || (kyc.gender ? (kyc.gender === 'MALE' ? 'Male' : kyc.gender === 'FEMALE' ? 'Female' : kyc.gender) : ''),
    dob: personal.dob || kyc.dob || '',
    mobile: personal.mobile || '',
    altMobile: personal.altMobile || '',
    altMobile2: personal.altMobile2 || '',
    email: personal.email || '',
    address: personal.address || composeAddress(initialAddr, kyc.state) || kyc.address || '',
    house: initialAddr.house,
    street: initialAddr.street,
    landmark: initialAddr.landmark,
    stateId: personal.stateId || '',
    cityId: initialAddr.cityId,
    areaId: initialAddr.areaId,
    pincode: initialAddr.pincode,
    occupation: personal.occupation || '',
    jobAddress: personal.jobAddress || '',
    income: personal.income || '',
    pan: personal.pan || '',
    bloodGroup: personal.bloodGroup || '',
    maritalStatus: personal.maritalStatus || '',
    identificationNo: personal.identificationNo || '',
    branchId: personal.branchId || '',
    employeeId: personal.employeeId || '',
    registrationDate: personal.registrationDate || format(new Date(), 'yyyy-MM-dd'), // local date, not UTC
    maskedAadhaar: personal.maskedAadhaar || kyc.maskedAadhaar || '',
    photoKey: personal.photoKey || '',
  })
  const [b, setB] = useState<BankData>({
    holderName: bank.holderName || '',
    accountNo: bank.accountNo || '',
    bankName: bank.bankName || '',
    branchName: bank.branchName || '',
    ifsc: bank.ifsc || '',
  })
  const [saving, setSaving] = useState(false)
  // Once staff type in the Full Address box it stops following the fields above
  const [addrManual, setAddrManual] = useState(!!personal.address && personal.address !== composeAddress(initialAddr, kyc.state))
  // Restored from the saved draft; PhoneVerifyField also asks the server, so Back / resume keeps showing Verified
  const [verifiedMobile, setVerifiedMobile] = useState(personal.verifiedMobile || '')
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 10)

  // Checked as soon as the number is complete, before any OTP is sent: a number of another customer must be changed
  const [mobileTaken, setMobileTaken] = useState<{ mobile: string; message: string } | null>(null)
  useEffect(() => {
    if (!/^[6-9]\d{9}$/.test(p.mobile)) return
    let alive = true
    customerDraftsApi.checkMobile(p.mobile)
      .then(r => { if (alive) setMobileTaken(r.taken && r.message ? { mobile: p.mobile, message: r.message } : null) })
      .catch(() => {}) // the save still checks; a failed lookup must not block typing
    return () => { alive = false }
  }, [p.mobile])
  const mobileError = mobileTaken?.mobile === p.mobile ? mobileTaken.message : undefined

  const sp = (k: keyof PersonalData, v: string) => setP(prev => ({ ...prev, [k]: v }))
  const sb = (k: keyof BankData, v: string) => setB(prev => ({ ...prev, [k]: v }))

  const calcAge = (dob: string) => {
    if (!dob) return ''
    const age = Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000))
    return age > 0 ? String(age) : ''
  }

  const age = calcAge(p.dob)
  const spAddr = (k: 'house' | 'street' | 'landmark' | 'areaId' | 'cityId' | 'pincode', v: string) =>
    setP(prev => {
      const next = { ...prev, [k]: v }
      return addrManual ? next : { ...next, address: composeAddress(next, kyc.state) }
    })

  // Shown under the box as soon as a number repeats
  const alt1Error = p.altMobile && p.altMobile === p.mobile ? 'Must be different from the mobile number' : undefined
  const alt2Error = !p.altMobile2 ? undefined
    : p.altMobile2 === p.mobile ? 'Must be different from the mobile number'
    : p.altMobile2 === p.altMobile ? 'Must be different from Alternate Mobile 1' : undefined

  const validate = () => {
    const blank = (v: unknown) => !String(v ?? '').trim()
    for (const [key, label] of PERSONAL_REQUIRED) {
      if (blank(p[key])) { toast.error('Required', `${label} is required`); return false }
    }
    for (const [key, label] of BANK_REQUIRED) {
      if (blank(b[key])) { toast.error('Required', `${label} is required`); return false }
    }
    const dobError = adultDobError(p.dob, 'Customer')
    if (dobError) { toast.error('Date of birth', dobError); return false }
    if (!/^[6-9]\d{9}$/.test(p.mobile)) { toast.error('Invalid mobile', 'Enter a valid 10-digit Indian mobile number'); return false }
    if (mobileError) { toast.error('Mobile number already registered', mobileError); return false }
    if (p.mobile !== verifiedMobile) { toast.error('Verify mobile', 'Verify the primary mobile number with OTP'); return false }
    for (const m of [p.altMobile, p.altMobile2]) {
      if (!/^[6-9]\d{9}$/.test(m)) { toast.error('Invalid alt mobile', 'Enter a valid 10-digit Indian mobile number'); return false }
    }
    if (alt1Error || alt2Error) { toast.error('Repeated mobile number', 'The mobile number and both alternate numbers must all be different'); return false }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) { toast.error('Invalid email', 'Enter a valid email address'); return false }
    if (!/^\d{6}$/.test(p.pincode)) { toast.error('Invalid PIN code', 'Enter the 6-digit PIN code'); return false }
    if (!(parseFloat(p.income) > 0)) { toast.error('Invalid income', 'Monthly income must be more than zero'); return false }
    if (!IFSC_RE.test(b.ifsc)) { toast.error('Invalid IFSC', IFSC_HINT); return false }
    return true
  }

  const handleNext = async () => {
    if (!validate()) return
    setSaving(true)
    const saved = { ...p, verifiedMobile }
    setPersonal(saved)
    setBank(b)
    await onNext({ personal: saved, bank: b })
    setSaving(false)
  }

  return (
    <div className="flex flex-col gap-5 pb-6">

      {/* â”€â”€ EMPLOYEE SIDE INFO â”€â”€ */}
      <Section icon={<Building2 size={16} />} title="Employee Side Information" subtitle="Branch assignment and registration details">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* The real CUST- number only exists after submit; the draft number is not a customer ID */}
          <Input label="Customer ID" readOnly value="Assigned on submit"
            className="[font-weight:600] [color:var(--text-secondary)]" />
          <Select label="Branch" required placeholder="Select Branch"
            value={p.branchId} onChange={e => sp('branchId', e.target.value)}
            options={branches.map(br => ({ value: br.id, label: br.name }))} />
          <Select label="Assigned Employee" required placeholder="Select Employee"
            value={p.employeeId} onChange={e => sp('employeeId', e.target.value)}
            options={employees.map(emp => ({ value: emp.id, label: emp.name }))} />
          <DatePicker label="Registration Date" required placeholder="Select date"
            value={p.registrationDate} onChange={v => sp('registrationDate', v)} />
        </div>
      </Section>

      {/* ── PERSONAL DETAILS ── */}
      <Section icon={<User size={16} />} title="Personal Details" subtitle="Customer identity">
        <div className="grid grid-cols-1 lg:grid-cols-[150px_1fr] gap-6">
          <PhotoCapture
            label="Customer Photo"
            required
            compact
            value={p.photoKey || null}
            onChange={url => sp('photoKey', url || '')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 content-start">
            <Input label="Full Name" required placeholder="Enter full name"
              value={p.name} onChange={e => sp('name', e.target.value)} />

            <div className="grid grid-cols-[1fr_90px] gap-3">
              <DatePicker label="Date of Birth" required placeholder="Select DOB"
                value={p.dob} maxDate={latestAdultDob()}
                onChange={v => sp('dob', v)} />
              <Input label="Age" placeholder="-" readOnly tabIndex={-1} value={age} />
            </div>

            <Select label="Gender" required placeholder="Select Gender"
              value={p.gender} onChange={e => sp('gender', e.target.value)}
              options={['Male', 'Female', 'Other'].map(v => ({ value: v, label: v }))} />

            <Select label="Marital Status" required placeholder="Select Status"
              value={p.maritalStatus} onChange={e => sp('maritalStatus', e.target.value)}
              options={['Single', 'Married', 'Divorced', 'Widowed'].map(v => ({ value: v, label: v }))} />

            <Input label="Father's Name" required placeholder="Enter father's name"
              value={p.fatherSpouseName} onChange={e => sp('fatherSpouseName', e.target.value)} />

            <Input label="Mother's Name" required placeholder="Enter mother's name"
              value={p.motherName} onChange={e => sp('motherName', e.target.value)} />

            <Select label="Blood Group" required placeholder="Select Blood Group"
              value={p.bloodGroup} onChange={e => sp('bloodGroup', e.target.value)}
              options={BLOOD_GROUPS} />
          </div>
        </div>
      </Section>

      {/* ── CONTACT DETAILS ── */}
      <Section icon={<Phone size={16} />} title="Contact Details" subtitle="Primary mobile is verified by OTP">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <PhoneVerifyField required label="Mobile Number"
            phone={p.mobile} verified={!mobileError && !!p.mobile && p.mobile === verifiedMobile} onVerified={setVerifiedMobile}
            error={mobileError} value={p.mobile} onChange={e => sp('mobile', digits(e.target.value))} />
          <Input label="Alternate Mobile 1" required type="tel" inputMode="numeric"
            placeholder="10-digit mobile" maxLength={10} error={alt1Error}
            value={p.altMobile} onChange={e => sp('altMobile', digits(e.target.value))} />
          <Input label="Alternate Mobile 2" required type="tel" inputMode="numeric"
            placeholder="10-digit mobile" maxLength={10} error={alt2Error}
            value={p.altMobile2} onChange={e => sp('altMobile2', digits(e.target.value))} />
          <Input label="Email Address" required type="email" placeholder="email@example.com"
            value={p.email} onChange={e => sp('email', e.target.value)} />
        </div>
      </Section>

      {/* ── RESIDENTIAL ADDRESS ── */}
      <Section icon={<MapPin size={16} />} title="Residential Address" subtitle="Pre-filled from Aadhaar where available. Everything here can be edited">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Input label="House / Flat No." required placeholder="e.g. 12, Flat 4B"
            value={p.house} onChange={e => spAddr('house', e.target.value)} />
          <Input label="Street" required placeholder="Street / road"
            value={p.street} onChange={e => spAddr('street', e.target.value)} />
          <MasterLists stateName={kyc.state ?? undefined} cityName={p.cityId} />
          <Input label="City / Town" required placeholder="City or town" list={LIST_IDS.cities} autoComplete="off"
            value={p.cityId} onChange={e => spAddr('cityId', e.target.value)} />
          <Input label="Area / Village" required placeholder="Area, colony or village" list={LIST_IDS.areas} autoComplete="off"
            value={p.areaId} onChange={e => {
              spAddr('areaId', e.target.value)
              // Picking a listed area fills an empty PIN code from Master Setup
              const pin = findArea(e.target.value, p.cityId)?.pincode
              if (pin && !p.pincode) spAddr('pincode', pin)
            }} />
          <Input label="PIN Code" required placeholder="6-digit PIN code" maxLength={6} inputMode="numeric"
            value={p.pincode} onChange={e => spAddr('pincode', digits(e.target.value).slice(0, 6))} />
          <Input label="Landmark" required placeholder="Near…"
            value={p.landmark} onChange={e => spAddr('landmark', e.target.value)} />
        </div>
        <div className="mt-4">
          <Textarea label="Full Address" required rows={3} placeholder="Complete residential address"
            value={p.address}
            onChange={e => { setAddrManual(true); sp('address', e.target.value) }} />
          {addrManual && (
            <button type="button" className="mt-1 text-xs font-semibold cursor-pointer [color:var(--accent)]"
              onClick={() => { setAddrManual(false); setP(prev => ({ ...prev, address: composeAddress(prev, kyc.state) })) }}>
              Rebuild from the fields above
            </button>
          )}
        </div>
      </Section>

      {/* ── EMPLOYMENT & INCOME ── */}
      <Section icon={<Briefcase size={16} />} title="Employment & Income" subtitle="Occupation and workplace">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Input label="Occupation" required placeholder="e.g. Business, Salaried"
            value={p.occupation} onChange={e => sp('occupation', e.target.value)} />
          <Input label="Monthly Income (₹)" required type="number" placeholder="Enter monthly income"
            value={p.income} onChange={e => sp('income', e.target.value)} />
          <Input label="Workplace Address" required placeholder="Job / office address"
            value={p.jobAddress} onChange={e => sp('jobAddress', e.target.value)} />
        </div>
      </Section>

      {/* ── KYC DETAILS ── */}
      <Section icon={<ShieldCheck size={16} />} title="KYC Details" subtitle="PAN is editable; Aadhaar comes from KYC only">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Input label="PAN Number" required placeholder="ABCDE1234F" maxLength={10}
            value={p.pan} onChange={e => sp('pan', e.target.value.toUpperCase())} />
          <AadhaarField label="Aadhaar (from KYC, not editable)" draftId={draftId}
            masked={p.maskedAadhaar} canReveal={kyc.canReveal} emptyText="Awaiting KYC" />
        </div>
      </Section>

      {/* â”€â”€ BANK DETAILS â”€â”€ */}
      <Section icon={<Building2 size={16} />} title="Bank Account Details" subtitle="Customer bank information">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">

          <Input label="Account Holder Name" required placeholder="As per bank records"
            value={b.holderName} onChange={e => sb('holderName', e.target.value)} />
          <Input label="Account Number" required placeholder="Enter account number"
            value={b.accountNo} onChange={e => sb('accountNo', e.target.value)} />
          <Input label="Bank Name" required placeholder="e.g. State Bank of India" list={LIST_IDS.banks} autoComplete="off"
            value={b.bankName} onChange={e => sb('bankName', e.target.value)} />
          <Input label="Bank Branch Name" required placeholder="Branch name"
            value={b.branchName} onChange={e => sb('branchName', e.target.value)} />
          <Input label="IFSC Code" required placeholder="e.g. HDFC0001234" maxLength={11}
            error={b.ifsc && !IFSC_RE.test(b.ifsc) ? IFSC_HINT : ifscPrefixHint(findBank(b.bankName), b.ifsc)}
            value={b.ifsc} onChange={e => sb('ifsc', e.target.value.toUpperCase())} />
        </div>
      </Section>

      <div className="flex justify-between">
        <Button variant="outline" onClick={onPrev}><ChevronLeft size={15} /> Back</Button>
        <Button onClick={handleNext} loading={saving} disabled={saving}>
          Save & Continue <ChevronRight size={15} />
        </Button>
      </div>
    </div>
  )
}

