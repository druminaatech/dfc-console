'use client'
import { useEffect } from 'react'
import { Button } from '@/components/ui/Button'

// The raw error message is never shown: it can contain internals. Only the digest id is shown for support.
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error) }, [error])

  return (
    <div role="alert" className="flex flex-col items-center justify-center py-20 gap-3 text-center">
      <h2 className="text-lg font-semibold [color:var(--text-primary)]" >Something went wrong</h2>
      <p className="text-sm max-w-sm [color:var(--text-secondary)]" >
        This page could not be loaded. Try again, and contact support if it keeps happening.
        {error.digest && <span className="block mt-1 [color:var(--text-muted)]" >Reference: {error.digest}</span>}
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  )
}
