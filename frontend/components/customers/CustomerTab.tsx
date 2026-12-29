'use client'
import { BadgeCheck } from 'lucide-react'
import { displayField, type FieldDef, type Opt } from '@/lib/customerFields'
import { DETAIL_SECTIONS } from '@/lib/customerDetailFields'

/** The creation form's fields, read-only, in the same sections and wording. */
export function CustomerTab({ customer, optionsFor }: {
  customer: any; optionsFor: (f: FieldDef) => Opt[]
}) {
  return (
    <div className="columns-1 lg:columns-2 gap-4">
      {DETAIL_SECTIONS.map(s => (
        <section key={s.title} className="break-inside-avoid mb-4 rounded-2xl overflow-hidden [border:1px_solid_var(--border)]">
          <h3 className="px-4 py-2.5 text-xs font-bold uppercase tracking-wide [background:var(--hover)] [color:var(--text-secondary)] [border-bottom:1px_solid_var(--border)]">{s.title}</h3>
          <dl className="px-4 py-1">
            {s.fields.map(f => (
              <div key={f.key} className="flex justify-between gap-4 py-1.5 text-sm border-b last:border-0 [border-color:var(--border)]">
                <dt className="font-medium [color:var(--text-secondary)]">{f.label}</dt>
                <dd className="font-semibold text-right max-w-[62%] break-words [color:var(--text-primary)]">
                  {displayField(f, customer, optionsFor)}
                  {f.key === 'aadhaar' && customer.kycVerified && (
                    <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full align-middle [background:rgba(16,185,129,0.12)] [color:var(--success)]">
                      <BadgeCheck size={11} /> KYC verified
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
