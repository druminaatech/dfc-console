'use client'
import { differenceInYears, format } from 'date-fns'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { DatePicker } from '@/components/ui/DatePicker'
import { PhotoCapture } from '@/components/ui/PhotoCapture'
import { latestAdultDob } from '@/lib/age'
import { displayField, type FieldDef, type Opt } from '@/lib/customerFields'

/** Editable version of the details page's section cards. Used for the customer, the nominee and each guarantor. */
export function EditSections({ sections, record, form, onField, changing, onChanging, optionsFor }: {
  sections: { title: string; fields: FieldDef[] }[]
  record: any
  form: Record<string, string>
  onField: (key: string, value: string) => void
  changing: Record<string, boolean>
  onChanging: (key: string, on: boolean) => void
  optionsFor: (f: FieldDef) => Opt[]
}) {
  const display = (f: FieldDef) => displayField(f, record, optionsFor)

  const renderField = (f: FieldDef) => {
    const v = form[f.key] ?? ''
    if (f.kind === 'photo') {
      return <PhotoCapture compact keepStored label={f.label} value={v || null} onChange={key => onField(f.key, key || '')} />
    }
    if (f.kind === 'readonly') {
      return (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold [color:var(--text-secondary)]">{f.label}</label>
          <div className="h-11 px-4 flex items-center rounded-xl text-sm font-mono font-semibold [background:var(--hover)] [border:1.5px_solid_var(--border)] [color:var(--text-secondary)]">
            {f.key === 'age' ? (form.dob ? differenceInYears(new Date(), new Date(form.dob)) : '—') : display(f)}
          </div>
          {f.key === 'aadhaar' && <span className="text-[11px] [color:var(--text-muted)]">Captured through KYC. It cannot be edited here.</span>}
        </div>
      )
    }
    if (f.kind === 'secret') {
      // Nothing stored yet (a guarantor being added): there is nothing to protect, so show the box straight away
      return changing[f.key] || !record?.[f.key] ? (
        <div className="flex flex-col gap-1">
          <Input label={f.label} value={v} maxLength={f.maxLength} placeholder={f.placeholder} autoComplete="off"
            onChange={e => { onChanging(f.key, true); onField(f.key, e.target.value) }} />
          {record?.[f.key] && (
            <button type="button" className="self-start text-xs font-semibold cursor-pointer [color:var(--accent)]"
              onClick={() => { onChanging(f.key, false); onField(f.key, '') }}>Keep existing</button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold [color:var(--text-secondary)]">{f.label}</label>
          <div className="h-11 px-4 flex items-center justify-between rounded-xl text-sm font-mono [background:var(--hover)] [border:1.5px_solid_var(--border)] [color:var(--text-primary)]">
            <span>{display(f)}</span>
            <button type="button" className="text-xs font-semibold cursor-pointer font-sans [color:var(--accent)]"
              onClick={() => onChanging(f.key, true)}>Change</button>
          </div>
        </div>
      )
    }
    if (f.kind === 'select') {
      return <Select label={f.label} value={v} options={optionsFor(f)} placeholder="Select"
        onChange={e => {
          onField(f.key, e.target.value)
          // A different proof means a different number: ask for it, as the Add Customer form does
          if (f.key === 'idProofType') { onChanging('identificationNo', true); onField('identificationNo', '') }
        }} />
    }
    if (f.kind === 'date') {
      return <DatePicker label={f.label} value={v} onChange={val => onField(f.key, val)} maxDate={f.key === 'dob' ? latestAdultDob() : format(new Date(), 'yyyy-MM-dd')} />
    }
    return (
      <Input label={f.label} type={f.kind === 'number' ? 'number' : 'text'} value={v} maxLength={f.maxLength} placeholder={f.placeholder}
        required={f.key === 'name' || f.key === 'phone'} autoComplete="off" onChange={e => onField(f.key, e.target.value)} />
    )
  }

  return (
    <div className="columns-1 lg:columns-2 gap-4">
      {sections.map(s => (
        <section key={s.title} className="break-inside-avoid mb-4 rounded-2xl overflow-hidden [border:1px_solid_var(--border)]">
          <h3 className="px-4 py-2.5 text-xs font-bold uppercase tracking-wide [background:var(--hover)] [color:var(--text-secondary)] [border-bottom:1px_solid_var(--border)]">{s.title}</h3>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {s.fields.map(f => (
              <div key={f.key} className={f.wide ? 'sm:col-span-2' : ''}>{renderField(f)}</div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
