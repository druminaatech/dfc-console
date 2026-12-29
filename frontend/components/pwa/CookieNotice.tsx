'use client'
import { useEffect, useState } from 'react'
import { Cookie } from 'lucide-react'

const ACK_KEY = 'cookie-notice-ack'

/**
 * One-time notice. The app sets only essential cookies (sign-in session, CSRF protection) and keeps form drafts
 * in browser storage; there is no tracking, so there is nothing to opt out of: the notice informs, it does not ask.
 */
export function CookieNotice() {
  const [show, setShow] = useState(false)

  // Read after mount: localStorage does not exist during server rendering
  useEffect(() => { setShow(!localStorage.getItem(ACK_KEY)) }, [])

  if (!show) return null
  const accept = () => { localStorage.setItem(ACK_KEY, '1'); setShow(false) }

  return (
    // bottom-20 keeps it clear of the install / new-version bar, which sits at bottom-4
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-2rem)] max-w-xl flex items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl [background:var(--card,#fff)] [color:var(--text-primary,#111)] [border:1px_solid_var(--border,#e5e7eb)]"
    >
      <Cookie size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
      <p className="flex-1">
        We use only essential cookies and browser storage to keep you signed in, protect your account and save
        unfinished forms. We do not use tracking or advertising cookies.
      </p>
      <button
        onClick={accept}
        className="h-8 px-4 rounded-lg text-xs font-semibold text-white shrink-0 [background:var(--accent-fill,#462C7D)]"
      >
        OK
      </button>
    </div>
  )
}
