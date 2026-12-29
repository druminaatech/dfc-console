'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/store/authStore'
import { apiClient } from '@/lib/apiClient'
import { AlertTriangle, RefreshCw } from 'lucide-react'

const WARN_BEFORE_MS = 2 * 60 * 1000 // warn 2 min before expiry

function getTokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload.exp ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

export function SessionGuard() {
  const token = useAuthStore(s => s.token)
  const logout = useAuthStore(s => s.logout)
  const router = useRouter()

  const [showWarning, setShowWarning] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(120)
  const [extending, setExtending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const warnTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const expireTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null)

  const clearAll = () => {
    if (warnTimer.current) clearTimeout(warnTimer.current)
    if (expireTimer.current) clearTimeout(expireTimer.current)
    if (countdownTimer.current) clearInterval(countdownTimer.current)
  }

  const scheduleTimers = (tok: string) => {
    clearAll()
    const expiry = getTokenExpiry(tok)
    if (!expiry) return

    const now = Date.now()
    const msUntilExpiry = expiry - now
    if (msUntilExpiry <= 0) {
      handleExpired()
      return
    }

    const msUntilWarn = msUntilExpiry - WARN_BEFORE_MS

    if (msUntilWarn > 0) {
      warnTimer.current = setTimeout(() => showWarningBanner(expiry), msUntilWarn)
    } else {
      // already inside warning window
      showWarningBanner(expiry)
    }

    expireTimer.current = setTimeout(handleExpired, msUntilExpiry)
  }

  const showWarningBanner = (expiry: number) => {
    setShowWarning(true)
    const tick = () => {
      const secs = Math.max(0, Math.round((expiry - Date.now()) / 1000))
      setSecondsLeft(secs)
    }
    tick()
    countdownTimer.current = setInterval(tick, 1000)
  }

  const handleExpired = () => {
    clearAll()
    setShowWarning(false)
    logout()
    router.replace('/session-expired')
  }

  const handleExtend = async () => {
    setExtending(true)
    setError(null)
    try {
      // Shared refresh path: sends X-CSRF-Token and updates the auth store
      const newToken = await apiClient.refreshAccessToken()
      if (newToken) {
        clearAll()
        setShowWarning(false)
        scheduleTimers(newToken)
      }
    } catch {
      // Stay open so the user can retry; the expiry timer still logs out automatically
      setError('Couldn’t extend your session. Check your connection and try again.')
    } finally {
      setExtending(false)
    }
  }

  useEffect(() => {
    if (token) scheduleTimers(token)
    else clearAll()
    return clearAll
  }, [token])

  // Focus the primary action on open; Escape dismisses; Tab stays inside the dialog.
  useEffect(() => {
    if (!showWarning) return
    const prev = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('button[data-primary]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowWarning(false)
      if (e.key !== 'Tab' || !dialogRef.current) return
      const items = dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.() }
  }, [showWarning])

  if (!showWarning) return null

  const mins = Math.floor(secondsLeft / 60)
  const secs = secondsLeft % 60
  const countdown = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  const urgency = secondsLeft <= 30
  const tone = urgency ? 'var(--error)' : 'var(--warning)'
  const toneTint = urgency ? 'var(--error-tint)' : 'var(--warning-tint)'

  return (
    <div className="session-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <style>{`
        @keyframes session-pop { from { opacity: 0; transform: translateY(12px) scale(.97) } to { opacity: 1; transform: none } }
        @keyframes session-fade { from { opacity: 0 } to { opacity: 1 } }
        .session-backdrop { animation: session-fade .2s ease-out }
        .session-card { animation: session-pop .25s cubic-bezier(.16,1,.3,1) }
        @media (prefers-reduced-motion: reduce) { .session-backdrop, .session-card { animation: none } }
      `}</style>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-expiry-title"
        aria-describedby="session-expiry-desc"
        className="session-card w-full max-w-md rounded-2xl p-5 sm:p-6 shadow-[0_20px_60px_-15px_rgba(0,0,0,.35)] [background:var(--surface)]"
        
      >
        <div className="flex flex-col items-center text-center">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center"
            style={{ background: toneTint }}
          >
            <AlertTriangle size={24} style={{ color: tone }} aria-hidden="true" />
          </div>
          <h2 id="session-expiry-title" className="mt-3 text-lg font-semibold [color:var(--text-primary)]" >
            Session expiring soon
          </h2>
          <p id="session-expiry-desc" className="mt-1 text-sm [color:var(--text-secondary)]" >
            For your security you&apos;ll be signed out automatically. Stay logged in to keep working — your open page and any unsaved changes are kept.
          </p>

          <div
            className="mt-4 text-4xl font-bold tabular-nums tracking-tight"
            style={{ color: tone }}
            role="timer"
            aria-label={`${mins} minutes ${secs} seconds remaining`}
          >
            {countdown}
          </div>
          {/* Announce only at key moments so screen readers aren't flooded every second */}
          <span className="sr-only" aria-live="polite">
            {secondsLeft === 60 || secondsLeft === 30 || secondsLeft === 10 ? `${secondsLeft} seconds until logout` : ''}
          </span>

          <div
            className="mt-3 h-1.5 w-full rounded-full overflow-hidden [background:var(--hover)]"
            
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={WARN_BEFORE_MS / 1000}
            aria-valuenow={secondsLeft}
            aria-label="Time remaining"
          >
            <div
              className="h-full rounded-full transition-[width] duration-1000 ease-linear"
              style={{ width: `${Math.min(100, (secondsLeft / (WARN_BEFORE_MS / 1000)) * 100)}%`, background: tone }}
            />
          </div>

          {error && (
            <p role="alert" className="mt-3 text-sm [color:var(--error)]" >
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2">
          <button
            onClick={handleExpired}
            disabled={extending}
            className="sm:flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 [color:var(--text-secondary)] [background:var(--hover)] [outline-color:var(--accent)]"
            
          >
            Log out
          </button>
          <button
            data-primary
            onClick={handleExtend}
            disabled={extending}
            className="sm:flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold text-white transition-all hover:brightness-110 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70 [background:linear-gradient(135deg,_var(--accent-fill),_var(--accent-fill-hover))] [outline-color:var(--accent)]"
            
          >
            <RefreshCw size={14} className={extending ? 'animate-spin' : ''} aria-hidden="true" />
            {extending ? 'Extending…' : error ? 'Try again' : 'Stay logged in'}
          </button>
        </div>
      </div>
    </div>
  )
}
