'use client'

import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { COLORS } from '@/lib/colors'

export function Footer() {
  const [date, setDate] = useState<Date | null>(null)

  useEffect(() => {
    const updateDate = () => setDate(new Date())

    const initialTimer = setTimeout(updateDate, 0)
    const timer = setInterval(updateDate, 1000)

    return () => {
      clearTimeout(initialTimer)
      clearInterval(timer)
    }
  }, [])

  return (
    <footer className="shrink-0 border-t flex items-center justify-between px-3 sm:px-4 py-2 gap-2 flex-wrap [border-top-color:var(--border)] [background:var(--surface)] [min-height:36px]"
      >
      <span className="text-xs [color:var(--text-muted)]" >
        Copyright &copy; 2025 Dada Finance &amp; Corporation. All rights reserved.
      </span>
      <span className="text-xs hidden sm:block [color:var(--text-muted)]" >
        {date ? `Date: ${format(date, 'dd-M-yyyy')} | Time: ${format(date, 'h:mm:ss aa')}` : ''}
      </span>
    </footer>
  )
}
