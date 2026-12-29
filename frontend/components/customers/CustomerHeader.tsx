'use client'
import { BadgeCheck, Phone, Mail } from 'lucide-react'
import { PersonPhoto } from './PersonPhoto'

/** The customer card at the top of the details and edit pages. `children` are the buttons on the right. */
export function CustomerHeader({ customer, children }: { customer: any; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-4 mb-4 flex flex-col sm:flex-row gap-5 items-start sm:items-center [background:var(--surface)] [border:1px_solid_var(--border)]">
      <PersonPhoto url={customer.photoUrl} name={customer.name} size={96} />
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold truncate [color:var(--text-primary)]">{customer.name}</h1>
          {customer.kycVerified && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full [background:rgba(16,185,129,0.12)] [color:var(--success)]">
              <BadgeCheck size={12} /> KYC verified
            </span>
          )}
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${customer.isActive ? '[background:rgba(16,185,129,0.12)] [color:var(--success)]' : '[background:rgba(239,68,68,0.1)] [color:var(--error)]'}`}>
            {customer.isActive ? 'Active' : 'Inactive'}
          </span>
        </div>
        <p className="text-sm mt-0.5 [color:var(--text-secondary)]">App No: {customer.appNo ?? '—'} · {customer.loans?.length ?? 0} loan{customer.loans?.length === 1 ? '' : 's'}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-sm [color:var(--text-primary)]">
          <span className="inline-flex items-center gap-1.5"><Phone size={13} className="[color:var(--accent)]" />{customer.phone}</span>
          {customer.email && <span className="inline-flex items-center gap-1.5"><Mail size={13} className="[color:var(--accent)]" />{customer.email}</span>}
        </div>
      </div>
      {children}
    </div>
  )
}
