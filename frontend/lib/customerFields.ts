import { format } from 'date-fns'
import { ID_PROOF_OPTIONS } from './idProofs'

// The customer edit page: only the fields the Add Customer form asks for, in the same sections as the details page.
export type OptionsKey = 'cities' | 'areas' | 'branches' | 'employees'
export interface Opt { value: string; label: string }

export interface FieldDef {
  key: string
  label: string
  kind?: 'text' | 'number' | 'date' | 'select' | 'secret' | 'readonly' | 'photo'
  options?: Opt[] | OptionsKey
  wide?: boolean
  maxLength?: number
  placeholder?: string
  /** how a stored value is shown: Aadhaar as XXXX XXXX 1234, secrets as ••••1234 */
  show?: 'aadhaar' | 'tail4' | 'tail5' | 'date' | 'inr'
}

export const GENDER: Opt[] = [{ value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }, { value: 'OTHER', label: 'Other' }]
export const MARITAL: Opt[] = ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'].map(v => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))

export const SECTIONS: { title: string; fields: FieldDef[] }[] = [
  { title: 'Employee Side Information', fields: [
    { key: 'appNo', label: 'Customer ID', kind: 'readonly' },
    { key: 'branchId', label: 'Branch', kind: 'select', options: 'branches' },
    { key: 'employeeId', label: 'Assigned Employee', kind: 'select', options: 'employees' },
    { key: 'createdAt', label: 'Registration Date', kind: 'readonly', show: 'date' },
  ] },
  { title: 'Personal Details', fields: [
    { key: 'name', label: 'Full Name' },
    { key: 'dob', label: 'Date of Birth', kind: 'date', show: 'date' },
    { key: 'age', label: 'Age', kind: 'readonly' },
    { key: 'gender', label: 'Gender', kind: 'select', options: GENDER },
    { key: 'maritalStatus', label: 'Marital Status', kind: 'select', options: MARITAL },
    { key: 'fatherName', label: "Father's Name" },
    { key: 'motherName', label: "Mother's Name" },
    { key: 'bloodGroup', label: 'Blood Group', placeholder: 'e.g. O+' },
  ] },
  { title: 'Contact Details', fields: [
    { key: 'phone', label: 'Mobile Number', maxLength: 10, placeholder: '10-digit mobile' },
    { key: 'altPhone', label: 'Alternate Mobile 1', maxLength: 10 },
    { key: 'altPhone2', label: 'Alternate Mobile 2', maxLength: 10 },
    { key: 'email', label: 'Email Address' },
  ] },
  { title: 'Residential Address', fields: [
    { key: 'street', label: 'House / Street', wide: true },
    { key: 'areaId', label: 'Area / Village' },
    { key: 'cityId', label: 'City / Town' },
    { key: 'pincode', label: 'PIN Code', maxLength: 6 },
    { key: 'landmark', label: 'Landmark' },
    { key: 'address', label: 'Full Address', wide: true },
  ] },
  { title: 'Employment & Income', fields: [
    { key: 'occupation', label: 'Occupation' },
    { key: 'income', label: 'Monthly Income (₹)', kind: 'number' },
    { key: 'jobAddress', label: 'Workplace Address', wide: true },
  ] },
  { title: 'KYC Details', fields: [
    { key: 'pan', label: 'PAN Number', kind: 'secret', show: 'tail5', maxLength: 10, placeholder: 'e.g. ABCDE1234F' },
    // Aadhaar is only ever held masked; it is captured through KYC/DigiLocker, never typed here
    { key: 'aadhaar', label: 'Aadhaar (from KYC)', kind: 'readonly', show: 'aadhaar' },
  ] },
  { title: 'Bank Account Details', fields: [
    { key: 'bankHolderName', label: 'Account Holder Name' },
    { key: 'bankAccountNo', label: 'Account Number', kind: 'secret', show: 'tail4', maxLength: 20 },
    { key: 'bankName', label: 'Bank Name' },
    { key: 'bankBranch', label: 'Bank Branch Name' },
    { key: 'bankIfsc', label: 'IFSC Code', maxLength: 11, placeholder: 'e.g. HDFC0001234' },
  ] },
]

const RELATIONSHIP: Opt[] = ['Father', 'Mother', 'Spouse', 'Son', 'Daughter', 'Brother', 'Sister', 'Friend', 'Other'].map(v => ({ value: v, label: v }))

/** Nominee / guarantor on the edit page: the Add Customer form's fields, with the same labels. */
export const personSections = (kind: 'nominee' | 'guarantor'): { title: string; fields: FieldDef[] }[] => [
  { title: 'Personal Details', fields: [
    { key: 'photoPath', label: 'Photo', kind: 'photo', wide: true },
    { key: 'name', label: 'Full Name' },
    ...(kind === 'nominee' ? [{ key: 'relationship', label: 'Relationship to applicant', kind: 'select', options: RELATIONSHIP } as FieldDef] : []),
    { key: 'dob', label: 'Date of Birth', kind: 'date', show: 'date' },
    { key: 'age', label: 'Age', kind: 'readonly' },
    { key: 'phone', label: 'Mobile Number', maxLength: 10, placeholder: '10-digit mobile' },
    ...(kind === 'guarantor' ? [{ key: 'address', label: 'Address', wide: true, maxLength: 300 } as FieldDef] : []),
  ] },
  { title: 'Identity Details', fields: [
    { key: 'idProofType', label: 'Identity Proof', kind: 'select', options: ID_PROOF_OPTIONS },
    // Can be a full Aadhaar number, so it stays masked until staff choose to change it
    { key: 'identificationNo', label: 'Identity ID Number', kind: 'secret', show: 'tail4', maxLength: 50 },
    ...(kind === 'guarantor' ? [{ key: 'pan', label: 'PAN Number', maxLength: 10, placeholder: 'e.g. ABCDE1234F' } as FieldDef] : []),
  ] },
  { title: 'Bank Details', fields: [
    { key: 'bankHolderName', label: 'Account Holder Name' },
    { key: 'bankAccountNo', label: 'Account Number', kind: 'secret', show: 'tail4', maxLength: 30 },
    { key: 'bankIfsc', label: 'IFSC Code', maxLength: 11, placeholder: 'e.g. HDFC0001234' },
    { key: 'bankName', label: 'Bank Name' },
    { key: 'bankBranch', label: 'Branch Name' },
  ] },
]

export const isEditable = (f: FieldDef) => f.kind !== 'readonly'

/** XXXX XXXX 1234 from any stored form (XXXX-XXXX-1234, XXXXXXXX1234, 1234); never more than the last four digits */
export const fmtAadhaar = (v?: string | null) => {
  const last4 = String(v ?? '').replace(/\D/g, '').slice(-4)
  return last4.length === 4 ? `XXXX XXXX ${last4}` : '—'
}

/** ••••••1234; leaves already-masked values alone */
export const maskTail = (v: string | null | undefined, keep: number) => {
  if (!v) return '—'
  const s = String(v)
  return s.includes('•') ? s : '•'.repeat(Math.max(s.length - keep, 0)) + s.slice(-keep)
}

/**
 * How one stored value reads on screen. `optionsFor` resolves dynamic lists (states, branches, ...); an id that
 * cannot be resolved shows a dash, never a raw uuid.
 */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function displayField(f: FieldDef, c: any, optionsFor: (f: FieldDef) => Opt[]): string {
  const v = c?.[f.key]
  if (f.show === 'aadhaar') return fmtAadhaar(v)
  if (v === null || v === undefined || v === '') return '—'
  if (f.show === 'tail4') return maskTail(v, 4)
  if (f.show === 'tail5') return maskTail(v, 5)
  if (f.show === 'date') return format(new Date(v), 'dd MMM yyyy')
  if (f.show === 'inr') return '₹' + Number(v).toLocaleString('en-IN')
  if (f.kind === 'select') {
    const hit = optionsFor(f).find(o => o.value === String(v))?.label
    if (hit) return hit
    // City / Area are typed as text at registration; only a master-list id that cannot be resolved reads as a dash
    return typeof f.options === 'string' && UUID.test(String(v)) ? '—' : String(v)
  }
  return String(v)
}