'use client'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useForm, type FieldPath, type RegisterOptions } from 'react-hook-form'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useStore } from '@/store/appStore'
import { MasterLists, LIST_IDS, useMasterLookup } from '@/components/ui/MasterSuggestions'
import { employeesApi, branchesApi } from '@/lib/apiService'
import { PhoneVerifyField } from '@/components/ui/PhoneVerifyField'
import { DESIGNATIONS } from '@/lib/designations'
import { rolesFor } from '@/lib/roles'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/store/toastStore'
import { adultDobError, latestAdultDob } from '@/lib/age'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import {
  ArrowLeft, Hash, User, MapPin, CreditCard, Mail, Phone, Briefcase,
  Building2, BadgeCheck, Info, Landmark, ShieldCheck
} from 'lucide-react'
import { DatePicker } from '@/components/ui/DatePicker'

interface EmployeeForm {
  branchId: string
  name: string
  phone: string
  designation: string
  role: string
  dob: string
  email: string
  joiningDate: string
  refPhone: string
  stateId: string
  cityId: string
  areaId: string
  address: string
  pincode: string
  bankAccountNo: string
  confirmBankAccountNo: string
  bankHolderName: string
  bankName: string
  bankBranch: string
  bankIfsc: string
  pan: string
  aadhaar: string
}

const FIELDS: (keyof EmployeeForm)[] = [
  'branchId', 'name', 'phone', 'designation', 'role', 'dob', 'email',
  'joiningDate', 'refPhone', 'stateId', 'cityId', 'areaId', 'address', 'pincode',
  'bankAccountNo', 'confirmBankAccountNo', 'bankHolderName', 'bankName', 'bankBranch',
  'bankIfsc', 'pan', 'aadhaar',
]

const INDIAN_MOBILE = /^[6-9]\d{9}$/
const digits = (max: number) => (v: string) => v.replace(/\D/g, '').slice(0, max)
const upper = (v: string) => v.toUpperCase()

function Section({ icon, title, subtitle, children }: {
  icon: React.ReactNode
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-2xl overflow-hidden [border:1px_solid_var(--border)] [background:var(--surface)]" >
      <div className="flex items-center gap-3 px-5 py-4 [border-bottom:1px_solid_var(--border)] [background:var(--surface)]" >
        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 [background:var(--accent-tint)] [color:var(--accent)]">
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

export default function AddEmployeePage() {
  const { branches, setBranches } = useStore()
  const { findArea } = useMasterLookup()
  const router = useRouter()
  const { register, handleSubmit, setValue, watch, trigger, formState: { errors, isDirty }, setError, clearErrors } = useForm<EmployeeForm>({
    defaultValues: { branchId: '', designation: '', role: '', dob: '', joiningDate: '', stateId: '', cityId: '', areaId: '' },
    shouldFocusError: false, // onInvalid scrolls to and focuses the first error, custom pickers included
  })

  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [previewCode, setPreviewCode] = useState('')
  const [verifiedPhone, setVerifiedPhone] = useState('')
  const [confirmLeave, setConfirmLeave] = useState(false)

  const phone = watch('phone') ?? ''
  const phoneVerified = !!phone && phone === verifiedPhone

  // Fields drawn by custom pickers: registered here so they are checked in the same pass as every other field
  register('branchId', { required: 'Select a branch' })
  register('designation', { required: 'Select a designation' })
  // No default: what the person may do in the app should be a deliberate choice
  register('role', { required: 'Select a role' })
  const actorRole = useAuthStore(s => s.user?.role)
  register('dob', { validate: v => adultDobError(v, 'Employee') ?? true })
  register('joiningDate', {
    validate: (v, all) => !v || !all.dob || v > all.dob || 'Joining date must be after the date of birth',
  })

  /** register() for typed fields that need cleaning: the value is fixed before the form stores it, keeping the caret in place. */
  const cleaned = (name: FieldPath<EmployeeForm>, fix: (v: string) => string, rules?: RegisterOptions<EmployeeForm, FieldPath<EmployeeForm>>) => {
    const r = register(name, rules)
    return {
      ...r,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const el = e.target
        const before = el.value
        const after = fix(before)
        if (after !== before) {
          const caret = Math.max(0, (el.selectionStart ?? after.length) - (before.length - after.length))
          el.value = after
          el.setSelectionRange(caret, caret)
        }
        return r.onChange(e)
      },
    }
  }

  // Custom pickers: once a field shows an error, re-check it on every change so the message clears when fixed
  const pick = (name: 'branchId' | 'designation' | 'role' | 'dob' | 'joiningDate', v: string) =>
    setValue(name, v, { shouldValidate: !!errors[name], shouldDirty: true })

  const confirmAccount = cleaned('confirmBankAccountNo', digits(18), {
    validate: (v, all) => (v ?? '') === (all.bankAccountNo ?? '') || (all.bankAccountNo ? 'Account numbers do not match' : 'Enter the account number above first'),
  })

  useEffect(() => {
    if (branches.length === 0) {
      branchesApi.getAll().then(res => {
        setBranches(res?.items ?? res?.data ?? (Array.isArray(res) ? res : []))
      }).catch(() => toast.error('Could not load branches', 'Refresh the page to try again.'))
    }
    employeesApi.getNextCode().then((res: any) => setPreviewCode(res?.code ?? '')).catch(() => { })
  }, [])

  // Re-check joining date when the date of birth it depends on changes
  const dob = watch('dob')
  useEffect(() => { if (errors.joiningDate) trigger('joiningDate') }, [dob])

  const onInvalid = () => requestAnimationFrame(() => {
    const alert = document.querySelector<HTMLElement>('#add-employee-form [role="alert"]')
    if (!alert) return
    alert.scrollIntoView({ behavior: 'smooth', block: 'center' })
    alert.parentElement?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, button')?.focus({ preventScroll: true })
  })

  const onSubmit = async (data: EmployeeForm) => {
    setSaving(true)
    try {
      const fd = new FormData()
      FIELDS.forEach(k => { if (data[k]) fd.append(k, data[k]) })
      if (photoUrl) fd.append('photoUrl', photoUrl)
      const result = await employeesApi.createWithPhoto(fd)
      const to = result?.generatedEmail ?? result?.email ?? data.email
      if (result?.credentialEmailSent === false && !result?.credentialSmsSent) {
        toast.warning(`${result?.name ?? data.name} registered`, 'Login details could not be sent. Use "Resend credentials" in the employee list.', 8000)
      } else {
        toast.success(
          `${result?.name ?? data.name} registered`,
          `Login details sent by ${[result?.credentialEmailSent !== false && `email (${to})`, result?.credentialSmsSent && 'SMS'].filter(Boolean).join(' and ')}`,
          6000,
        )
      }
      router.push('/employees/list')
    } catch (e: any) {
      const msg: string = e?.message ?? ''
      // Validation errors come back as "field: message; field: message"
      let shown = false
      for (const part of msg.split(';')) {
        const m = part.trim().match(/^(\w+): (.+)$/)
        if (m && FIELDS.includes(m[1] as keyof EmployeeForm)) {
          setError(m[1] as keyof EmployeeForm, { type: 'server', message: m[2] })
          shown = true
        }
      }
      // Duplicate / OTP errors name the field in plain words
      if (!shown) {
        const lower = msg.toLowerCase()
        const field: keyof EmployeeForm | null =
          /otp|mobile number is already/.test(lower) ? 'phone'
          : lower.includes('email address is already') ? 'email'
          : lower.includes('pan number is already') ? 'pan'
          : lower.includes('aadhaar number is already') ? 'aadhaar'
          : null
        if (field) { setError(field, { type: 'server', message: msg }); shown = true }
      }
      if (shown) onInvalid()
      else toast.error('Failed to register employee', msg || 'Something went wrong.')
    } finally {
      setSaving(false)
    }
  }

  const cancel = () => (isDirty || photoUrl ? setConfirmLeave(true) : router.push('/employees/list'))

  return (
    <form id="add-employee-form" noValidate onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">

      {/* ── PHOTO + BASIC INFO ─────────────────────────────────────────── */}
      <Section icon={<User size={16} />} title="Employee Information" subtitle="Basic details and profile photo. Fields marked * are required.">
        <div className="grid grid-cols-1 lg:grid-cols-[171px_1fr] items-start">

          {/* Left: Photo (above the fields on smaller screens), light divider on the right/bottom */}
          <div className="flex flex-col items-center lg:items-start pb-5 mb-5 border-b lg:border-b-0 lg:mb-0 lg:pb-0 lg:pr-5 lg:border-r lg:self-stretch [border-color:var(--border)]">
            <PhotoCapture
              compact
              label="Profile Photo"
              value={photoUrl}
              onChange={url => setPhotoUrl(url)}
            />
          </div>

          {/* Right: Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start lg:pl-5">

            <Input
              label="Full Name"
              required
              icon={<User size={15} />}
              placeholder="Enter full name"
              autoComplete="off"
              error={errors.name?.message}
              {...register('name', { required: 'Name is required', minLength: { value: 2, message: 'Min 2 characters' } })}
            />

            <PhoneVerifyField
              required
              phone={phone}
              verified={phoneVerified}
              onVerified={p => { setVerifiedPhone(p); clearErrors('phone') }}
              error={errors.phone?.message}
              {...register('phone', {
                required: 'Mobile number is required',
                pattern: { value: INDIAN_MOBILE, message: 'Enter a valid Indian mobile number' },
                validate: v => v === verifiedPhone || 'Verify the mobile number with OTP',
              })}
            />

            <Input
              label="Email Address"
              type="email"
              required
              icon={<Mail size={15} />}
              placeholder="Enter email address"
              autoComplete="off"
              error={errors.email?.message}
              {...register('email', {
                required: 'Email is required',
                pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Invalid email format' },
              })}
            />

            {/* Auto-generated code: shown as read-only text, not a field */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold [color:var(--text-secondary)]">Employee Code</span>
              <div className="h-11 px-4 flex items-center gap-2 rounded-xl text-sm font-mono [background:var(--hover)] [color:var(--text-primary)]">
                <Hash size={15} className="[color:var(--text-secondary)]" aria-hidden />
                {previewCode || <span className="font-sans [color:var(--text-secondary)]">Assigned on save</span>}
              </div>
              <p className="text-xs [color:var(--text-secondary)]">
                {previewCode ? 'Expected code. The final code is assigned when you save.' : 'Generated automatically.'}
              </p>
            </div>

            <Select
              label="Branch"
              required
              icon={<Building2 size={15} />}
              placeholder="Select Branch"
              value={watch('branchId')}
              onChange={e => pick('branchId', e.target.value)}
              error={errors.branchId?.message}
              options={branches.map(b => ({ value: b.id, label: b.name }))}
            />

            <Select
              label="Designation"
              required
              icon={<Briefcase size={15} />}
              placeholder="Select Designation"
              value={watch('designation')}
              onChange={e => pick('designation', e.target.value)}
              options={DESIGNATIONS.map(d => ({ value: d, label: d }))}
              error={errors.designation?.message}
            />

            <Select
              label="Role"
              required
              icon={<ShieldCheck size={15} />}
              placeholder="Select Role"
              value={watch('role')}
              onChange={e => pick('role', e.target.value)}
              options={rolesFor(actorRole)}
              error={errors.role?.message}
            />

            <DatePicker
              label="Date of Birth"
              required
              value={watch('dob')}
              onChange={v => pick('dob', v)}
              maxDate={latestAdultDob()}
              error={errors.dob?.message}
            />

            <DatePicker
              label="Joining Date"
              value={watch('joiningDate')}
              onChange={v => pick('joiningDate', v)}
              minDate={dob || undefined}
              error={errors.joiningDate?.message}
            />

            <Input
              label="Emergency Contact Number"
              type="tel"
              inputMode="numeric"
              icon={<Phone size={15} />}
              placeholder="Family member or friend's mobile number"
              autoComplete="off"
              error={errors.refPhone?.message}
              {...cleaned('refPhone', digits(10), {
                pattern: { value: INDIAN_MOBILE, message: 'Enter a valid 10-digit mobile number (starts with 6-9)' },
                validate: (v, all) => !v || v !== all.phone || 'Use a different number from the employee\'s own mobile',
              })}
            />
          </div>
        </div>
      </Section>

      {/* -- ADDRESS ------------------------------------------------------ */}
      <Section icon={<MapPin size={16} />} title="Address Details" subtitle="Optional. Street address, state, city, area and PIN code">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-1.5">
            <label htmlFor="employee-address" className="text-xs font-semibold [color:var(--text-secondary)]" >Street Address</label>
            <textarea
              id="employee-address"
              placeholder="House / flat no., street, landmark"
              rows={3}
              className="w-full px-4 py-3 rounded-xl text-sm resize-none outline-none transition-colors [background:var(--hover)] [border:1.5px_solid_var(--border)] [color:var(--text-primary)] focus:[border-color:var(--accent)] focus:[box-shadow:0_0_0_3px_var(--accent-tint)]"
              {...register('address')}
            />
          </div>
          <MasterLists stateName={watch('stateId')} cityName={watch('cityId')} />
          {/* State → City → Area: each list narrows the next, and the area fills the PIN code */}
          <Input
            label="State"
            placeholder="Enter state"
            list={LIST_IDS.states}
            autoComplete="off"
            error={errors.stateId?.message}
            {...register('stateId')}
          />
          <Input
            label="City"
            placeholder="Enter city"
            list={LIST_IDS.cities}
            autoComplete="off"
            error={errors.cityId?.message}
            {...register('cityId')}
          />
          <Input
            label="Area / Locality"
            placeholder="Enter area or locality"
            list={LIST_IDS.areas}
            autoComplete="off"
            error={errors.areaId?.message}
            {...register('areaId', {
              // Picking a listed area fills an empty PIN code from Master Setup
              onChange: e => {
                const pin = findArea(e.target.value, watch('cityId'))?.pincode
                if (pin && !watch('pincode')) setValue('pincode', pin, { shouldValidate: !!errors.pincode })
              },
            })}
          />
          <Input
            label="PIN Code"
            placeholder="6-digit PIN code"
            inputMode="numeric"
            autoComplete="off"
            error={errors.pincode?.message}
            {...cleaned('pincode', digits(6), { pattern: { value: /^[1-9]\d{5}$/, message: 'Enter a valid 6-digit PIN code' } })}
          />
        </div>
      </Section>

      {/* -- KYC DOCUMENTS ------------------------------------------------ */}
      <Section icon={<CreditCard size={16} />} title="KYC Details" subtitle="Optional. PAN and Aadhaar information">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <div className="flex flex-col gap-1.5">
            <Input
              label="PAN Number"
              placeholder="e.g. ABCDE1234F"
              autoComplete="off"
              error={errors.pan?.message}
              {...cleaned('pan', v => upper(v).replace(/\s/g, '').slice(0, 10), { pattern: { value: /^[A-Z]{5}[0-9]{4}[A-Z]$/, message: 'Invalid PAN format (e.g. ABCDE1234F)' } })}
            />
            <p className="text-xs [color:var(--text-secondary)]" >Collected for tax (TDS) and salary records.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Input
              label="Aadhaar Number"
              placeholder="12-digit Aadhaar"
              inputMode="numeric"
              autoComplete="off"
              error={errors.aadhaar?.message}
              {...cleaned('aadhaar', digits(12), { pattern: { value: /^\d{12}$/, message: 'Must be exactly 12 digits' } })}
            />
            <p className="text-xs [color:var(--text-secondary)]" >Collected for identity verification.</p>
          </div>
        </div>
        <div className="mt-3 flex items-start gap-2 p-3 rounded-xl text-xs [background:var(--accent-tint)] [color:var(--text-secondary)]">
          <Info size={13} className="[color:var(--accent)] [margin-top:1px] [flex-shrink:0]" />
          Aadhaar is stored encrypted. Only last 4 digits are shown after saving.
        </div>
      </Section>

      {/* -- BANK DETAILS ------------------------------------------------- */}
      <Section icon={<Landmark size={16} />} title="Bank Account Details" subtitle="Optional. Employee bank information for salary">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          <Input
            label="Account Holder Name"
            placeholder="As per bank records"
            autoComplete="off"
            error={errors.bankHolderName?.message}
            {...register('bankHolderName')}
          />
          <Input
            label="Account Number"
            placeholder="Enter account number"
            inputMode="numeric"
            autoComplete="off"
            error={errors.bankAccountNo?.message}
            {...cleaned('bankAccountNo', digits(18), { pattern: { value: /^\d{9,18}$/, message: 'Account number must be 9 to 18 digits' } })}
          />
          <Input
            label="Confirm Account Number"
            placeholder="Re-enter account number"
            inputMode="numeric"
            autoComplete="off"
            error={errors.confirmBankAccountNo?.message}
            {...confirmAccount}
            // Catch a mismatch as soon as the field is left, not only on Register
            onBlur={e => { confirmAccount.onBlur(e); if (e.target.value) trigger('confirmBankAccountNo') }}
          />
          <Input
            label="IFSC Code"
            placeholder="e.g. SBIN0001234"
            autoComplete="off"
            error={errors.bankIfsc?.message}
            {...cleaned('bankIfsc', v => upper(v).replace(/\s/g, '').slice(0, 11), { pattern: { value: /^[A-Z]{4}0[A-Z0-9]{6}$/, message: 'Invalid IFSC (e.g. SBIN0001234)' } })}
          />
          <Input
            label="Bank Name"
            placeholder="e.g. State Bank of India"
            list={LIST_IDS.banks}
            autoComplete="off"
            error={errors.bankName?.message}
            {...register('bankName')}
          />
          <Input
            label="Bank Branch"
            placeholder="Branch name"
            autoComplete="off"
            error={errors.bankBranch?.message}
            {...register('bankBranch')}
          />
        </div>
      </Section>

      {/* ── CREDENTIALS INFO ───────────────────────────────────────────── */}
      <div className="flex items-start gap-3 p-4 rounded-2xl [background:var(--accent-tint)] [border:1px_solid_var(--border)]">
        <BadgeCheck size={16} className="[color:var(--accent)] [margin-top:1px] [flex-shrink:0]" />
        <div className="text-xs [color:var(--text-secondary)]" >
          <p className="font-semibold mb-1 [color:var(--text-primary)]" >What happens when you save</p>
          <ul className="space-y-0.5 list-disc list-inside">
            <li>A unique <strong>Employee Code</strong> is assigned</li>
            <li>The employee signs in with the email address above</li>
            <li>A temporary password is sent by email and by SMS to the verified mobile</li>
            <li>The employee must change the password on first sign-in</li>
          </ul>
        </div>
      </div>

      {/* ── ACTIONS (stay visible while scrolling) ─────────────────────── */}
      <div className="sticky bottom-3 z-20 flex gap-3 justify-end p-3 rounded-2xl [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-lg)]">
        <Button type="button" variant="outline" size="lg" className="flex-1 sm:flex-none" onClick={cancel}>
          <ArrowLeft size={14} /> Cancel
        </Button>
        <Button type="submit" size="lg" className="flex-1 sm:flex-none" loading={saving}>
          Register Employee
        </Button>
      </div>

      <ConfirmDialog
        open={confirmLeave}
        title="Discard this employee?"
        message="The details you entered will be lost."
        confirmText="Discard"
        cancelText="Keep editing"
        isDanger
        onConfirm={() => router.push('/employees/list')}
        onCancel={() => setConfirmLeave(false)}
      />
    </form>
  )
}
