'use client'
import { useState } from 'react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { customerDraftsApi } from '@/lib/apiService'
import { useCustomerDraftStore, UploadedDoc } from '@/store/customerDraftStore'
import { toast } from '@/store/toastStore'
import { customerDocDefs, isSalaried, type DocDef } from '@/lib/customerDocs'
import { CheckCircle, Upload, X, ChevronLeft, ChevronRight, FileText, Users, Shield } from 'lucide-react'

// The identity slot is typed by the proof chosen in the nominee / guarantor form; the file itself is stored as AADHAAR (the identity type the backend accepts)
const identityDoc = (id: string, who: string, owner: string, proof: string | undefined, required: boolean): DocDef =>
  ({ id, label: `${who} — Identity Proof${proof ? ` (${proof})` : ''}`, typeLabel: proof || 'Identity Proof', documentType: 'AADHAAR', entityOwner: owner, required })

// Backend magic-byte check only allows JPEG, PNG, PDF — no WebP for documents
const ACCEPTED = 'image/jpeg,image/png,application/pdf'

interface Props {
  draftId: string
  onNext: () => void
  onPrev: () => void
}

function SectionHeader({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-2 px-4 py-3 -mx-5 -mt-5 mb-4 [border-bottom:1px_solid_var(--border)] [background:var(--hover)]"
      >
      <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 [background:var(--accent-tint)] [color:var(--accent)]"
        >
        {icon}
      </span>
      <p className="text-xs font-bold uppercase tracking-wide [color:var(--text-secondary)]" >{title}</p>
    </div>
  )
}

export default function Step4Documents({ draftId, onNext, onPrev }: Props) {
  const { documents, addDocument, removeDocument, nominees, guarantors, personal } = useCustomerDraftStore()
  const [progress, setProgress] = useState<Record<string, number>>({})

  const who = (kind: string, i: number, name?: string) => `${kind} ${i + 1}${name?.trim() ? ` (${name.trim()})` : ''}`
  const DOC_LIST: DocDef[] = [
    ...customerDocDefs(isSalaried(personal.occupation)),
    ...(nominees[0]?.name?.trim() ? [identityDoc('nom1_identity', who('Nominee', 0, nominees[0].name), 'NOMINEE_1', nominees[0].idProofType, true)] : []),
    ...([0, 1] as const).map(i =>
      identityDoc(`guar${i + 1}_identity`, who('Guarantor', i, guarantors[i]?.name), `GUARANTOR_${i + 1}`, guarantors[i]?.idProofType, true)),
  ]

  // Match by documentType + category (entityOwner) combo
  const uploadedFor = (id: string) => {
    const def = DOC_LIST.find(d => d.id === id)!
    return documents.find(d => d.documentType === def.documentType && d.category === def.entityOwner)
  }

  const handleUpload = async (docDef: DocDef, file: File) => {
    if (file.size > 10 * 1024 * 1024) { toast.error('File Too Large', 'Maximum file size is 10 MB'); return }

    const fd = new FormData()
    fd.append('file', file)
    fd.append('documentType', docDef.documentType)
    fd.append('entityOwner', docDef.entityOwner)

    try {
      const doc: UploadedDoc = await customerDraftsApi.uploadDocument(
        draftId, fd,
        pct => setProgress(p => ({ ...p, [docDef.id]: pct }))
      )
      addDocument(doc)
      setProgress(p => { const n = { ...p }; delete n[docDef.id]; return n })
      toast.success('Uploaded', file.name)
    } catch (err: any) {
      setProgress(p => { const n = { ...p }; delete n[docDef.id]; return n })
      toast.error('Upload failed', err.message)
    }
  }

  const handleRemove = async (doc: UploadedDoc, id: string) => {
    try {
      await customerDraftsApi.deleteDocument(draftId, doc.id)
      removeDocument(doc.id)
    } catch (err: any) {
      toast.error('Remove failed', err.message)
    }
  }

  const handleNext = () => {
    const missing = DOC_LIST.filter(d => d.required && !uploadedFor(d.id))
    if (missing.length) {
      toast.error('Documents Missing', `Please upload: ${missing.map(d => d.label).join(', ')}`)
      return
    }
    onNext()
  }

  const customerDocs  = DOC_LIST.filter(d => d.entityOwner === 'CUSTOMER')
  const nomineeDocs   = DOC_LIST.filter(d => d.entityOwner.startsWith('NOMINEE'))
  const guarantorDocs = DOC_LIST.filter(d => d.entityOwner.startsWith('GUARANTOR'))

  const DocSlot = ({ doc }: { doc: DocDef }) => {
    const uploaded = uploadedFor(doc.id)
    const pct = progress[doc.id]
    return (
      <div>
        <label className="text-xs font-semibold flex items-center gap-2 mb-2 [color:var(--text-primary)]"
          >
          {doc.label}
          {doc.required && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] [background:rgba(184,58,58,0.1)] [color:var(--error)]"
              >Required</span>
          )}
        </label>

        {uploaded ? (
          <div className="flex items-center justify-between p-3 rounded-xl [background:var(--accent-tint)] [border:1px_solid_var(--border)]"
            >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle size={16} className="[color:var(--accent)] [flex-shrink:0]" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate [color:var(--text-primary)]" >
                  {uploaded.originalName}
                </p>
                <p className="text-[10px] [color:var(--text-secondary)]" >
                  <span className="px-1.5 py-0.5 rounded-full mr-1.5 font-semibold [background:var(--surface)] [color:var(--accent)]">{doc.typeLabel}</span>
                  {(uploaded.fileSize / 1024).toFixed(1)} KB
                </p>
              </div>
            </div>
            <button onClick={() => handleRemove(uploaded, doc.id)}
              className="p-1.5 rounded-lg ml-2 [color:var(--error)]" >
              <X size={14} />
            </button>
          </div>
        ) : pct !== undefined ? (
          <div className="flex flex-col gap-3 p-5 rounded-xl border [border-color:var(--border)]" >
            <div className="flex justify-between text-xs font-semibold [color:var(--text-secondary)]" >
              <span>Uploading…</span><span>{pct}%</span>
            </div>
            <div className="w-full rounded-full h-2 overflow-hidden [background:var(--hover)]" >
              <div className="h-full rounded-full transition-all duration-200 [background:var(--accent)]"
                style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : (
          <label className="block cursor-pointer">
            <input type="file" accept={ACCEPTED} className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(doc, f); e.target.value = '' }} />
            <div className="flex flex-col items-center gap-2 p-5 rounded-xl transition-all [border:2px_dashed_var(--border)] [background:var(--hover)]"
              
              onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--accent)')}
              onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}>
              <Upload size={20} className="[color:var(--accent)]" />
              <span className="text-xs font-semibold [color:var(--accent)]" >Click to upload</span>
              <span className="text-[10px] [color:var(--text-secondary)]" >JPEG · PNG · PDF · max 10 MB</span>
            </div>
          </label>
        )}
      </div>
    )
  }

  const uploaded = DOC_LIST.filter(d => uploadedFor(d.id)).length
  const total    = DOC_LIST.length

  return (
    <div className="flex flex-col gap-4 pb-6">

      {/* Customer Documents */}
      <Card title="">
        <SectionHeader icon={<FileText size={13} />} title="Customer Documents" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {customerDocs.map(doc => <DocSlot key={doc.id} doc={doc} />)}
        </div>
      </Card>

      {/* Nominee Documents */}
      {nomineeDocs.length > 0 && (
        <Card title="">
          <SectionHeader icon={<Users size={13} />} title="Nominee Documents" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {nomineeDocs.map(doc => <DocSlot key={doc.id} doc={doc} />)}
          </div>
        </Card>
      )}

      {/* Guarantor Documents */}
      <Card title="">
        <SectionHeader icon={<Shield size={13} />} title="Guarantor Documents" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {guarantorDocs.map(doc => <DocSlot key={doc.id} doc={doc} />)}
        </div>
      </Card>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl p-4 text-center [background:var(--surface)] [border:1px_solid_var(--border)]" >
          <div className="text-xl md:text-[22px] font-bold tabular-nums [color:var(--accent)]" >{uploaded}</div>
          <div className="text-xs mt-1 [color:var(--text-secondary)]" >Uploaded</div>
        </div>
        <div className="rounded-xl p-4 text-center [background:var(--surface)] [border:1px_solid_var(--border)]" >
          <div className="text-xl md:text-[22px] font-bold tabular-nums [color:var(--text-secondary)]" >{total - uploaded}</div>
          <div className="text-xs mt-1 [color:var(--text-secondary)]" >Remaining</div>
        </div>
      </div>

      <div className="flex justify-between">
        <Button variant="outline" onClick={onPrev}><ChevronLeft size={15} /> Back</Button>
        <Button onClick={handleNext}>Save & Preview <ChevronRight size={15} /></Button>
      </div>
    </div>
  )
}
