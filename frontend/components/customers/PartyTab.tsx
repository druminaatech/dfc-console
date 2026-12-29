'use client'
import { ID_PROOF_OPTIONS } from '@/lib/idProofs'
import { maskTail } from '@/lib/customerFields'
import { PersonPhoto } from './PersonPhoto'
import { DocCard, CARD_GRID, type CustomerDoc } from './DocumentsTab'
import type { ViewDoc } from './DocumentViewer'

const DOC_TITLE: Record<string, string> = { AADHAAR: 'Identity Proof', BANK_PROOF: 'Bank Proof (Passbook / Cancelled Cheque)' }
const when = (d?: string) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid mb-4 rounded-2xl overflow-hidden [border:1px_solid_var(--border)]">
      <h3 className="px-4 py-2.5 text-xs font-bold uppercase tracking-wide [background:var(--hover)] [color:var(--text-secondary)] [border-bottom:1px_solid_var(--border)]">{title}</h3>
      {children}
    </section>
  )
}
const Row = ({ label, value }: { label: string; value?: string | number | null }) => (
  <div className="flex justify-between gap-4 py-1.5 text-sm border-b last:border-0 [border-color:var(--border)]">
    <dt className="font-medium [color:var(--text-secondary)]">{label}</dt>
    <dd className="font-semibold text-right break-words [color:var(--text-primary)]">{value === null || value === undefined || value === '' ? '—' : value}</dd>
  </div>
)

/** Nominee / guarantor: photo, details and their own uploaded documents (read-only). */
export function PartyTab({ person, kind, label, owner, documents, canView, onOpen }: {
  person: any | null; kind: 'nominee' | 'guarantor'; label: string; owner: string
  documents: CustomerDoc[]; canView: boolean
  onOpen: (d: ViewDoc) => void
}) {
  const mine = documents.filter(d => (d.category || 'CUSTOMER') === owner)

  if (!person) {
    return <div className="py-14 text-center text-sm [color:var(--text-secondary)]">No {label.toLowerCase()} added.</div>
  }

  const idLabel = ID_PROOF_OPTIONS.find(o => o.value === person.idProofType)?.label ?? person.idProofType

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <PersonPhoto url={person.photoUrl} storageKey={person.photoPath} name={person.name} size={112} />
        <div>
          <div className="text-lg font-bold [color:var(--text-primary)]">{person.name}</div>
          {kind === 'nominee' && person.relationship && <div className="text-sm [color:var(--text-secondary)]">{person.relationship}</div>}
          <div className="text-sm font-mono [color:var(--text-secondary)]">{person.phone ?? '—'}</div>
        </div>
      </div>

      <div className="columns-1 lg:columns-2 gap-4">
        <Section title="Personal">
          <dl className="px-4 py-1">
            <Row label="Full Name" value={person.name} />
            {kind === 'nominee' && <Row label="Relationship to applicant" value={person.relationship} />}
            <Row label="Date of Birth" value={when(person.dob)} />
            <Row label="Age" value={person.age} />
            <Row label="Mobile Number" value={person.phone} />
            {kind === 'guarantor' && <Row label="Address" value={person.address} />}
          </dl>
        </Section>
        <Section title="Identity">
          <dl className="px-4 py-1">
            <Row label="Identity Proof" value={idLabel} />
            <Row label="Identity ID Number" value={person.identificationNo} />
            {kind === 'guarantor' && <Row label="PAN Number" value={person.pan} />}
          </dl>
        </Section>
        <Section title="Bank Details">
          <dl className="px-4 py-1">
            <Row label="Account Holder Name" value={person.bankHolderName} />
            <Row label="Account Number" value={person.bankAccountNo ? maskTail(person.bankAccountNo, 4) : null} />
            <Row label="IFSC Code" value={person.bankIfsc} />
            <Row label="Bank Name" value={person.bankName} />
            <Row label="Branch Name" value={person.bankBranch} />
          </dl>
        </Section>
      </div>

      <section>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]">Documents</h3>
        {mine.length ? (
          <div className={CARD_GRID}>
            {mine.map(d => (
              <DocCard key={d.id} title={DOC_TITLE[d.documentType] ?? 'Document'} status="uploaded" files={[d]} canView={canView} onOpen={onOpen} />
            ))}
          </div>
        ) : (
          <p className="text-sm [color:var(--text-secondary)]">No documents uploaded for {label.toLowerCase()}.</p>
        )}
      </section>
    </div>
  )
}
