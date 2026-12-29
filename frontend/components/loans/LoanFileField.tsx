'use client'
import { useRef, useState } from 'react'
import { FileText, Image as ImageIcon, Upload, Eye, X, Loader2 } from 'lucide-react'
import { toast } from '@/store/toastStore'

export const MAX_FILE_BYTES = 5 * 1024 * 1024
const OK_TYPES = ['image/jpeg', 'image/png', 'application/pdf']

export interface LoanDoc { id: string; originalName?: string | null; fileSize: number; mimeType: string }

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/**
 * One clearly labelled document slot (e.g. "Security Deposit Document", "Receiver Document").
 * The browser checks size and type first; the server re-checks both from the real file.
 */
export function LoanFileField({ label, belongsTo, required, doc, disabled, disabledHint, error, upload, remove, onChange, onView }: {
  label: string
  /** whose document this is, so staff can tell the two apart */
  belongsTo: string
  required?: boolean
  doc: LoanDoc | null
  disabled?: boolean
  disabledHint?: string
  error?: string
  upload: (file: File, onProgress: (pct: number) => void) => Promise<LoanDoc>
  remove: (docId: string) => Promise<void>
  onChange: (doc: LoanDoc | null) => void
  onView: (doc: LoanDoc) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (file?: File | null) => {
    if (!file) return
    if (file.size > MAX_FILE_BYTES) { toast.error('File too large', `${label}: the file must be 5 MB or smaller (this one is ${kb(file.size)}).`); return }
    if (!OK_TYPES.includes(file.type)) { toast.error('Wrong file type', `${label}: upload a JPG, PNG or PDF.`); return }
    setBusy(true); setProgress(0)
    try {
      onChange(await upload(file, setProgress))
      toast.success('Uploaded', file.name)
    } catch (e: any) {
      toast.error('Upload failed', e?.message || 'Please try again.')
    } finally {
      setBusy(false); setProgress(null)
      if (input.current) input.current.value = ''
    }
  }

  const drop = async () => {
    if (!doc) return
    setBusy(true)
    try { await remove(doc.id); onChange(null) } catch (e: any) { toast.error('Could not remove', e?.message || 'Please try again.') } finally { setBusy(false) }
  }

  const Icon = doc?.mimeType?.startsWith('image/') ? ImageIcon : FileText

  return (
    <div className="rounded-xl p-3 flex flex-col gap-2 [background:var(--surface)]"
      style={{ border: `1.5px solid ${error ? 'var(--error)' : doc ? 'var(--success)' : 'var(--border)'}` }}>
      <div>
        <p className="text-sm font-semibold [color:var(--text-primary)]">{label}{required && <span className="ml-0.5 [color:var(--error)]">*</span>}</p>
        <p className="text-xs [color:var(--text-secondary)]">{belongsTo}</p>
      </div>

      {doc ? (
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg flex items-center justify-center flex-shrink-0 [background:var(--hover)] [border:1px_solid_var(--border)]">
            <Icon size={20} className="[color:var(--accent)]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate [color:var(--text-primary)]" title={doc.originalName || undefined}>{doc.originalName || 'Document'}</p>
            <p className="text-[11px] [color:var(--text-secondary)]">{kb(doc.fileSize)}</p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button type="button" onClick={() => onView(doc)} disabled={busy} aria-label={`View ${label}`}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold cursor-pointer [color:var(--accent)] hover:[background:var(--accent-tint)] disabled:opacity-50"><Eye size={13} /> View</button>
            <button type="button" onClick={() => input.current?.click()} disabled={busy || disabled} aria-label={`Replace ${label}`}
              className="px-2 py-1.5 rounded-lg text-xs font-semibold cursor-pointer [color:var(--text-secondary)] hover:[background:var(--hover)] disabled:opacity-50">Replace</button>
            <button type="button" onClick={drop} disabled={busy} aria-label={`Remove ${label}`}
              className="p-1.5 rounded-lg cursor-pointer [color:var(--error)] hover:[background:rgba(239,68,68,0.1)] disabled:opacity-50"><X size={14} /></button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={busy || disabled}
          className="flex flex-col items-center justify-center gap-1 rounded-lg py-4 text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 [border:2px_dashed_var(--border)] [color:var(--text-secondary)] hover:[border-color:var(--accent)]">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} className="[color:var(--accent)]" />}
          <span className="font-medium [color:var(--accent)]">{busy ? `Uploading… ${progress ?? 0}%` : 'Click to upload'}</span>
          <span>{disabled && disabledHint ? disabledHint : 'JPG, PNG or PDF · up to 5 MB'}</span>
        </button>
      )}
      {busy && doc && <p className="text-xs [color:var(--text-secondary)]">Working… {progress !== null ? `${progress}%` : ''}</p>}
      {error && <p className="text-xs [color:var(--error)]">{error}</p>}
      <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" aria-label={label}
        onChange={e => pick(e.target.files?.[0])} />
    </div>
  )
}
