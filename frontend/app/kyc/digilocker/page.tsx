'use client'
import { useEffect } from 'react'
import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'

/**
 * Where DigiLocker sends the customer back to. Outside the staff login on purpose: it often opens in a private
 * window. It shows no data and proves nothing; it only tells the customer form to ask the server for the status.
 */
export default function DigiLockerReturnPage() {
  useEffect(() => {
    const channel = new BroadcastChannel('digilocker')
    channel.postMessage('returned')
    channel.close()
  }, [])

  return (
    <main className="min-h-screen flex items-center justify-center p-6 [background:var(--bg-primary)]">
      <div className="max-w-md rounded-2xl p-8 flex flex-col items-center text-center gap-3 [background:var(--surface)] [border:1px_solid_var(--border)]">
        <ShieldCheck size={40} className="[color:var(--accent)]" aria-hidden="true" />
        <h1 className="text-lg font-bold [color:var(--text-primary)]">Go back to the customer form</h1>
        <p className="text-sm [color:var(--text-secondary)]">
          DigiLocker verification starts and finishes in the customer form. If this is a private window, close every
          private window now.
        </p>
        <Link href="/customers/add" className="text-sm font-semibold underline [color:var(--accent)]">Open the customer form</Link>
      </div>
    </main>
  )
}