'use client'
import { useState } from 'react'
import { CheckCircle } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { ID_PROOF_OPTIONS, idNumberError } from '@/lib/idProofs'
import { isAdult, latestAdultDob, MIN_AGE } from '@/lib/age'
import { IFSC_RE, IFSC_HINT } from '@/lib/ifsc'

interface Props {
  type: 'nominee' | 'guarantor'
  slot: 1 | 2
  data?: any
  /** The other nominee's share %, so the two cannot add up to more than 100 */
  otherShare?: number
  onSave: (data: any) => Promise<void>
  onClose: () => void
}

type Kind = 'text' | 'date' | 'number' | 'mobile' | 'aadhaar' | 'pan' | 'ifsc' | 'account' | 'select'
interface Field { key: string; label: string; required?: boolean; kind?: Kind; options?: { value: string; label: string }[] }

// Photo is not a typed field any more: it is taken or uploaded with PhotoCapture (a typed "path" broke the photo)
const FIELDS_NOMINEE: Field[] = [
  { key: 'name', label: 'Full Name', required: true },
  { key: 'relationship', label: 'Relationship', required: true },
  { key: 'dob', label: 'Date of Birth', kind: 'date', required: true },
  { key: 'phone', label: 'Mobile', kind: 'mobile' },
  { key: 'aadhaar', label: 'Aadhaar No', kind: 'aadhaar' },
  { key: 'pan', label: 'PAN No', kind: 'pan' },
  { key: 'sharePercent', label: 'Share %', kind: 'number' },
  { key: 'bankAccountNo', label: 'Bank Account No', kind: 'account' },
  { key: 'bankName', label: 'Bank Name' },
  { key: 'bankIfsc', label: 'IFSC Code', kind: 'ifsc' },
]

// A guarantor keeps only name, DOB, mobile, address, photo, identity and bank details
const FIELDS_GUARANTOR: Field[] = [
  { key: 'name', label: 'Full Name', required: true },
  { key: 'dob', label: 'Date of Birth', kind: 'date', required: true },
  { key: 'phone', label: 'Mobile', kind: 'mobile', required: true },
  { key: 'address', label: 'Address' },
  { key: 'idProofType', label: 'Identity Proof', kind: 'select', options: ID_PROOF_OPTIONS },
  { key: 'identificationNo', label: 'Identity ID Number' },
  { key: 'pan', label: 'PAN No', kind: 'pan' },
  { key: 'bankAccountNo', label: 'Bank Account No', kind: 'account' },
  { key: 'bankHolderName', label: 'Bank Holder Name' },
  { key: 'bankName', label: 'Bank Name' },
  { key: 'bankIfsc', label: 'IFSC Code', kind: 'ifsc' },
  { key: 'bankBranch', label: 'Bank Branch' },
]

// Typed values cleaned as they are entered (digits only, capitals), so pasting "1234 5678 9012" works
const clean: Partial<Record<Kind, (v: string) => string>> = {
  mobile: v => v.replace(/\D/g, '').slice(0, 10),
  aadhaar: v => v.replace(/\D/g, '').slice(0, 12),
  account: v => v.replace(/\D/g, '').slice(0, 18),
  pan: v => v.toUpperCase().replace(/\s/g, '').slice(0, 10),
  ifsc: v => v.toUpperCase().replace(/\s/g, '').slice(0, 11),
}

export default function NomineeGuarantorModal({ type, slot, data, otherShare = 0, onSave, onClose }: Props) {
  const fields = type === 'nominee' ? FIELDS_NOMINEE : FIELDS_GUARANTOR
  const [form, setForm] = useState<Record<string, any>>(() => {
    const init: Record<string, any> = { photoPath: data?.photoPath ?? '' }
    fields.forEach(f => { init[f.key] = data?.[f.key] ?? '' })
    return init
  })
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Masked values from the server (XXXX…) are left alone unless retyped; only a changed value is checked
  const changed = (k: string) => String(form[k] ?? '') !== String(data?.[k] ?? '')

  const validate = () => {
    const errs: Record<string, string> = {}
    fields.filter(f => f.required).forEach(f => {
      if (!form[f.key]?.toString().trim()) errs[f.key] = 'Required'
    })
    const v = (k: string) => String(form[k] ?? '').trim()
    if (v('dob') && !isAdult(v('dob'))) errs.dob = `Must be at least ${MIN_AGE} years old`
    if (v('phone') && !/^[6-9]\d{9}$/.test(v('phone'))) errs.phone = 'Enter a valid 10-digit mobile number'
    if (v('aadhaar') && changed('aadhaar') && !/^\d{12}$/.test(v('aadhaar'))) errs.aadhaar = 'Aadhaar must be 12 digits'
    if (v('pan') && changed('pan') && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v('pan'))) errs.pan = 'PAN must look like ABCDE1234F'
    if (v('bankIfsc') && changed('bankIfsc') && !IFSC_RE.test(v('bankIfsc'))) errs.bankIfsc = IFSC_HINT
    if (v('bankAccountNo') && changed('bankAccountNo') && !/^\d{9,18}$/.test(v('bankAccountNo'))) errs.bankAccountNo = 'Account number must be 9 to 18 digits'
    if (v('identificationNo') && changed('identificationNo')) {
      const idError = idNumberError(form.idProofType, v('identificationNo').toUpperCase())
      if (idError) errs.identificationNo = idError
    }
    if (type === 'nominee' && v('sharePercent')) {
      const share = Number(v('sharePercent'))
      if (!(share > 0 && share <= 100)) errs.sharePercent = 'Share must be between 1 and 100'
      else if (share + otherShare > 100) errs.sharePercent = `The other nominee has ${otherShare}%: the two cannot add up to more than 100%`
    }
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const handleSubmit = async () => {
    if (!validate()) return
    setSaving(true)
    try {
      await onSave(form)
    } finally {
      setSaving(false)
    }
  }

  const set = (f: Field, value: string) => {
    setForm(p => ({ ...p, [f.key]: clean[f.kind as Kind]?.(value) ?? value }))
    setErrors(p => (p[f.key] ? { ...p, [f.key]: '' } : p))
  }

  const title = `${data ? 'Edit' : 'Add'} ${type === 'nominee' ? 'Nominee' : 'Guarantor'} ${slot}`

  return (
    <Modal open onClose={onClose} size="lg" title={title}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" loading={saving} onClick={handleSubmit}><CheckCircle size={14} /> Save</Button>
        </div>
      )}>
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="flex justify-center sm:block shrink-0">
          {/* keepStored: removing the photo here must not delete the saved file until Save is pressed */}
          <PhotoCapture compact keepStored label="Photo" value={form.photoPath || null}
            onChange={key => setForm(p => ({ ...p, photoPath: key ?? '' }))} />
        </div>
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          {fields.map(f => f.kind === 'select' ? (
            <Select key={f.key} label={f.label} required={f.required} placeholder="Select" value={form[f.key] ?? ''}
              onChange={e => set(f, e.target.value)} options={f.options ?? []} error={errors[f.key] || undefined} />
          ) : (
            <Input key={f.key} label={f.label} required={f.required} autoComplete="off" value={form[f.key] ?? ''}
              type={f.kind === 'date' ? 'date' : f.kind === 'number' ? 'number' : 'text'}
              inputMode={['mobile', 'aadhaar', 'account'].includes(f.kind ?? '') ? 'numeric' : undefined}
              max={f.kind === 'date' ? latestAdultDob() : f.key === 'sharePercent' ? 100 : undefined}
              min={f.key === 'sharePercent' ? 1 : undefined}
              onChange={e => set(f, e.target.value)} error={errors[f.key] || undefined} />
          ))}
        </div>
      </div>
    </Modal>
  )
}
