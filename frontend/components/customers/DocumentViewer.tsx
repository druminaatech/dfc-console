'use client'
import { useEffect, useState } from 'react'
import { Download, ExternalLink, Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { customersApi } from '@/lib/apiService'

export interface ViewDoc { id: string; originalName?: string | null; mimeType: string }

/** Opens one of the customer's own uploaded files through a short-lived, customer-scoped link. */
export function DocumentViewer({ customerId, doc, onClose, getUrl }: {
  customerId: string; doc: ViewDoc | null; onClose: () => void
  /** Where the link comes from; defaults to the customer-scoped endpoint (the review page passes the draft's) */
  getUrl?: (docId: string) => Promise<any>
}) {
  const [state, setState] = useState<{ url?: string; error?: string }>({})

  useEffect(() => {
    if (!doc) return
    let alive = true
    setState({})
    const link = getUrl ? getUrl(doc.id) : customersApi.documentUrl(customerId, doc.id)
    link
      .then((r: any) => alive && setState({ url: r?.url }))
      .catch((e: any) => alive && setState({ error: e?.message || 'Preview unavailable' }))
    return () => { alive = false }
  }, [customerId, doc?.id, getUrl])

  const isImage = doc?.mimeType?.startsWith('image/')
  const isPdf = doc?.mimeType === 'application/pdf'

  return (
    <Modal open={!!doc} onClose={onClose} title={doc?.originalName || 'Document'} size="lg">
      {!state.url && !state.error && (
        <div className="py-16 flex justify-center [color:var(--text-secondary)]"><Loader2 className="animate-spin" /></div>
      )}
      {state.error && (
        <div className="py-12 text-center text-sm [color:var(--error)]">
          Preview unavailable. {state.error}
        </div>
      )}
      {state.url && (
        <div className="space-y-3">
          <div className="rounded-xl overflow-hidden border [border-color:var(--border)] [background:var(--hover)] flex justify-center">
            {isImage ? (
              <img src={state.url} alt={doc?.originalName || 'Document'} className="max-h-[70vh] object-contain" />
            ) : isPdf ? (
              <iframe src={state.url} title={doc?.originalName || 'Document'} className="w-full [height:70vh] [border:none]" />
            ) : (
              <p className="py-12 text-sm [color:var(--text-secondary)]">This file type cannot be previewed. Use Open or Download.</p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <a href={state.url} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border [border-color:var(--border)] [color:var(--text-primary)]">
              <ExternalLink size={13} /> Open
            </a>
            <a href={state.url} download={doc?.originalName || undefined}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white [background:var(--accent-fill)]">
              <Download size={13} /> Download
            </a>
          </div>
        </div>
      )}
    </Modal>
  )
}
