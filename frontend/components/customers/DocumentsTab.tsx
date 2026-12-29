'use client'
import { CheckCircle, AlertCircle, Eye, FileText, Image as ImageIcon, Upload } from 'lucide-react'
import { expectedSlots, isSalaried } from '@/lib/customerDocs'
import type { ViewDoc } from './DocumentViewer'

export interface CustomerDoc {
  id: string; documentType: string; category?: string | null; originalName?: string | null
  fileSize: number; mimeType: string; isVerified?: boolean; uploadedAt: string; uploadedByName?: string | null
}

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const when = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })

type Status = 'uploaded' | 'missing' | 'optional'
const CHIP: Record<Status, { text: string; cls: string }> = {
  uploaded: { text: 'Uploaded', cls: '[background:rgba(16,185,129,0.12)] [color:var(--success)]' },
  missing: { text: 'Missing', cls: '[background:rgba(239,68,68,0.1)] [color:var(--error)]' },
  optional: { text: 'Not provided', cls: '[background:var(--hover)] [color:var(--text-secondary)]' },
}

/** One document slot as a card: what it is, whether it was uploaded, and the file(s) with a View button. */
export function DocCard({ title, status, files, canView, onOpen, onUpload, uploading }: {
  title: string; status: Status; files: CustomerDoc[]; canView: boolean; onOpen: (d: ViewDoc) => void
  /** Edit page only: adds an Upload / Replace button */
  onUpload?: (file: File) => void; uploading?: boolean
}) {
  return (
    <div className="rounded-2xl overflow-hidden [background:var(--surface)]"
      style={{ border: `1.5px solid ${status === 'uploaded' ? 'var(--success)' : status === 'missing' ? 'var(--error)' : 'var(--border)'}` }}>
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 [background:var(--hover)] [border-bottom:1px_solid_var(--border)]">
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={14} className="flex-shrink-0 [color:var(--accent)]" />
          <span className="text-xs font-semibold truncate [color:var(--text-primary)]" title={title}>{title}</span>
        </div>
        <span className={`flex-shrink-0 text-[10px] px-2 py-0.5 rounded-full font-semibold ${CHIP[status].cls}`}>{CHIP[status].text}</span>
      </div>

      <div className="p-3 flex flex-col gap-2">
        {files.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-1 rounded-xl py-5 text-xs [border:2px_dashed_var(--border)] [color:var(--text-secondary)]">
            <Upload size={18} /> Not uploaded
          </div>
        )}
        {files.map(f => {
          const Icon = f.mimeType?.startsWith('image/') ? ImageIcon : FileText
          return (
            <div key={f.id} className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl flex-shrink-0 flex items-center justify-center [background:var(--hover)] [border:1px_solid_var(--border)]">
                <Icon size={22} className="[color:var(--accent)]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate [color:var(--text-primary)]" title={f.originalName || undefined}>{f.originalName || 'Document'}</p>
                <p className="text-[11px] [color:var(--text-secondary)]">{kb(f.fileSize)} · {when(f.uploadedAt)}</p>
                <p className="text-[11px] truncate [color:var(--text-secondary)]">
                  {f.uploadedByName ? `by ${f.uploadedByName}` : ''}
                  {f.isVerified && <span className="ml-1.5 font-semibold [color:var(--success)]">Verified</span>}
                </p>
              </div>
              {canView && (
                <button type="button" onClick={() => onOpen({ id: f.id, originalName: f.originalName, mimeType: f.mimeType })}
                  className="flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer text-white [background:var(--accent-fill)]"
                  aria-label={`View ${f.originalName || 'document'}`}>
                  <Eye size={13} /> View
                </button>
              )}
            </div>
          )
        })}
        {onUpload && (
          <label className={`self-end inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold [color:var(--accent)] [border:1px_solid_var(--border)] ${uploading ? 'opacity-60' : 'cursor-pointer'}`}>
            <input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" disabled={uploading}
              onChange={e => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = '' }} />
            <Upload size={13} /> {uploading ? 'Uploading…' : files.length ? 'Replace file' : 'Upload file'}
          </label>
        )}
      </div>
    </div>
  )
}

export const CARD_GRID = 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start'

/** Everything uploaded for this customer, grouped like the creation form: customer, nominee, guarantors. */
export function DocumentsTab({ customer, canView, onOpen, onUpload, uploadingSlot }: {
  customer: any; canView: boolean; onOpen: (d: ViewDoc) => void
  onUpload?: (owner: string, documentType: string, file: File) => void; uploadingSlot?: string | null
}) {
  const docs: CustomerDoc[] = customer.documents ?? []
  const ownerOf = (d: CustomerDoc) => d.category || 'CUSTOMER' // older uploads carry no owner: they were the customer's
  const nominees: any[] = customer.nominees ?? []
  const guarantors: any[] = customer.guarantors ?? []

  // Income proof is asked of salaried customers; anyone who already has one on file keeps the slot
  const salaried = isSalaried(customer.occupation) || docs.some(d => ownerOf(d) === 'CUSTOMER' && d.documentType === 'INCOME_PROOF')

  const groups = [
    { owner: 'CUSTOMER', title: 'Customer', show: true },
    { owner: 'NOMINEE_1', title: 'Nominee', show: !!nominees[0] },
    { owner: 'NOMINEE_2', title: 'Nominee 2', show: !!nominees[1] },
    { owner: 'GUARANTOR_1', title: 'Guarantor 1', show: !!guarantors[0] },
    { owner: 'GUARANTOR_2', title: 'Guarantor 2', show: !!guarantors[1] },
  ].filter(g => g.show || docs.some(d => ownerOf(d) === g.owner))

  const required = groups.flatMap(g => expectedSlots(g.owner, salaried).filter(s => s.required).map(s => ({ owner: g.owner, ...s })))
  const have = required.filter(r => docs.some(d => ownerOf(d) === r.owner && d.documentType === r.documentType)).length

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2 text-sm font-semibold [color:var(--text-primary)]">
        {have === required.length
          ? <CheckCircle size={16} className="[color:var(--success)]" />
          : <AlertCircle size={16} className="[color:#d97706]" />}
        {have} of {required.length} required documents uploaded
        <span className="font-normal [color:var(--text-secondary)]">· {docs.length} file{docs.length === 1 ? '' : 's'} in total</span>
      </div>

      {groups.map(g => {
        const slots = expectedSlots(g.owner, salaried)
        const mine = docs.filter(d => ownerOf(d) === g.owner)
        const extra = mine.filter(d => !slots.some(s => s.documentType === d.documentType))
        return (
          <section key={g.owner}>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]">{g.title}</h3>
            <div className={CARD_GRID}>
              {slots.map(s => {
                const files = mine.filter(d => d.documentType === s.documentType)
                return <DocCard key={s.documentType} title={s.label} files={files} canView={canView} onOpen={onOpen}
                  status={files.length ? 'uploaded' : s.required ? 'missing' : 'optional'}
                  onUpload={onUpload && (f => onUpload(g.owner, s.documentType, f))}
                  uploading={uploadingSlot === `${g.owner}:${s.documentType}`} />
              })}
              {extra.length > 0 && <DocCard title="Other documents" files={extra} canView={canView} onOpen={onOpen} status="uploaded" />}
            </div>
          </section>
        )
      })}
    </div>
  )
}
