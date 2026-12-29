'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Clock, LogIn } from 'lucide-react'

const REDIRECT_SECS = 10
const RING_R = 44
const RING_LEN = 2 * Math.PI * RING_R

export default function SessionExpiredPage() {
  const router = useRouter()
  const [secs, setSecs] = useState(REDIRECT_SECS)

  useEffect(() => {
    const id = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000)
    return () => clearInterval(id)
  }, [])

  // Navigate from an effect, not inside the state updater (updaters must stay pure)
  useEffect(() => {
    if (secs === 0) router.replace('/login')
  }, [secs, router])

  return (
    <main
      className="relative min-h-screen flex items-center justify-center overflow-hidden px-4 py-10 [background:radial-gradient(ellipse_80%_60%_at_50%_0%,_var(--warning-tint),_transparent_70%),_radial-gradient(ellipse_70%_50%_at_50%_100%,_var(--accent-tint,_var(--hover)),_transparent_70%),_var(--bg)]"
      
    >
      <section
        role="alertdialog"
        aria-labelledby="session-expired-title"
        aria-describedby="session-expired-desc"
        className="relative w-full max-w-md rounded-3xl px-8 py-10 text-center shadow-2xl [background:var(--surface)] [border:1px_solid_var(--border)]"
        
      >
        {/* Icon with circular countdown ring */}
        <div className="relative w-24 h-24 mx-auto mb-6">
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
            <circle cx="48" cy="48" r={RING_R} fill="none" stroke="var(--border)" strokeWidth="4" />
            <circle
              cx="48" cy="48" r={RING_R} fill="none"
              stroke="var(--warning)" strokeWidth="4" strokeLinecap="round"
              strokeDasharray={RING_LEN}
              strokeDashoffset={RING_LEN * (1 - secs / REDIRECT_SECS)}
              className="[transition:stroke-dashoffset_1s_linear]"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center [background:var(--warning-tint)]" >
              <Clock size={28} className="[color:var(--warning)]" />
            </div>
          </div>
        </div>

        <h1 id="session-expired-title" className="text-2xl font-bold mb-2 [color:var(--text-primary)]" >
          Session Expired
        </h1>
        <p id="session-expired-desc" className="text-sm mb-1 [color:var(--text-secondary)]" >
          Your session has expired for security reasons. Please sign in again to continue.
        </p>
        <p className="text-sm mb-8 [color:var(--text-secondary)]" >
          Redirecting to login in{' '}
          <span className="font-bold tabular-nums [color:var(--warning)]" >{secs}s</span>
        </p>

        <button
          onClick={() => router.replace('/login')}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-8 py-3 rounded-xl text-sm font-semibold text-white cursor-pointer transition hover:opacity-90 active:scale-[0.98] [background:linear-gradient(135deg,_var(--accent-fill),_var(--accent-fill-hover))]"
          
        >
          <LogIn size={16} />
          Sign In Now
        </button>
      </section>
    </main>
  )
}
