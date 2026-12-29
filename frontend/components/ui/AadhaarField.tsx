'use client'
import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { customerDraftsApi } from '@/lib/apiService'
import { toast } from '@/store/toastStore'

const AUTO_HIDE_MS = 30_000

interface Props {
  label?: string
  draftId: string | null
  masked: string | null | undefined
  /** Reveal is offered only when the server holds the full number */
  canReveal?: boolean
  emptyText?: string
}

/** Read-only Aadhaar display. Masked by default; the eye button fetches the full number (audited) and re-hides after 30s. */
export function AadhaarField({ label = 'Aadhaar', draftId, masked, canReveal, emptyText = '—' }: Props) {
  const [full, setFull] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const hide = () => { setFull(null); if (timer.current) clearTimeout(timer.current) }

  const toggle = async () => {
    if (full) return hide()
    if (!draftId) return
    setBusy(true)
    try {
      const { aadhaar } = await customerDraftsApi.revealAadhaar(draftId)
      setFull(aadhaar.replace(/(\d{4})(?=\d)/g, '$1 '))
      timer.current = setTimeout(hide, AUTO_HIDE_MS)
    } catch (e: any) {
      toast.error('Cannot reveal Aadhaar', e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold [color:var(--text-secondary)]">{label}</span>
      <div className="h-11 flex items-center justify-between gap-2 rounded-xl px-4 text-sm [background:var(--hover)] [border:1.5px_solid_var(--border)] [color:var(--text-primary)]">
        <span className="font-medium tracking-wide">{full ?? (masked || emptyText)}</span>
        {canReveal && masked && (
          <button type="button" onClick={toggle} disabled={busy}
            aria-label={full ? 'Hide Aadhaar number' : 'Reveal Aadhaar number'}
            className="p-1 rounded-md cursor-pointer disabled:opacity-50 [color:var(--accent)]">
            {full ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
    </div>
  )
}
