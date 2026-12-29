'use client'
import { WifiOff } from 'lucide-react'

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center [background:var(--bg,#fff)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="Dada Finance" width={96} height={96} />
      <WifiOff size={36} className="[color:var(--accent,#462C7D)]" />
      <h1 className="text-xl font-bold">You are offline</h1>
      <p className="text-sm max-w-sm [color:var(--text-secondary,#6b7280)]">
        Dada Finance needs an internet connection to show customer and loan data safely. Check your connection and try again.
      </p>
      <button onClick={() => window.location.reload()}
        className="h-10 px-5 rounded-xl text-sm font-semibold text-white [background:var(--accent-fill,#462C7D)]">
        Try again
      </button>
    </div>
  )
}
