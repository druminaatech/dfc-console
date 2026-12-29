'use client'
import { useState, useRef, useEffect } from 'react'
import { Search, X, User2 } from 'lucide-react'
import { loansApi } from '@/lib/apiService'
import { useAuthStore } from '@/store/authStore'

interface LoanSearchPickerProps {
  label: string
  /** The chosen loan, with its customer */
  loan: any | null
  onChange: (loan: any | null) => void
  /** Comma-separated loan statuses to offer */
  status?: string
  placeholder?: string
}

const RESULTS = 12

export function LoanSearchPicker({
  label,
  loan,
  onChange,
  status,
  placeholder = 'Search by loan no, customer name or mobile…',
}: LoanSearchPickerProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<any[]>([])
  const [searching, setSearching] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const user = useAuthStore(s => s.user)
  // Only a convenience: the EMI API already refuses loans from another branch
  const branchId = user && !['SUPER_ADMIN', 'ADMIN'].includes(user.role) ? user.branchId ?? undefined : undefined

  // The server searches, so a loan is found however many loans there are
  useEffect(() => {
    if (!open) return
    let current = true
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await loansApi.getAll({ search: query.trim() || undefined, status, branchId, limit: RESULTS })
        if (current) setResults(res?.loans ?? res ?? [])
      } catch {
        if (current) setResults([])
      } finally {
        if (current) setSearching(false)
      }
    }, 250)
    return () => { current = false; clearTimeout(timer) }
  }, [open, query, status, branchId])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node))
        setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50)
  }, [open])

  const initials = (name?: string) =>
    name ? name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase() : '?'

  const select = (chosen: any) => { onChange(chosen); setQuery(''); setOpen(false) }
  const clear = () => { onChange(null); setQuery(''); setOpen(false) }

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5 [color:var(--text-secondary)]"
          >
          {label}
        </label>
      )}

      {/* ── Selected state ── */}
      {loan ? (
        <div className="flex items-center gap-3 rounded-xl border px-4 py-3 [background:var(--surface)] [border-color:var(--accent)] [box-shadow:0_0_0_3px_var(--accent-tint)]"
          >
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-sm font-black text-white [background:var(--accent-fill)]"
            >
            {initials(loan.customer?.name)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold truncate [color:var(--text-primary)]" >
              {loan.customer?.name ?? 'Unknown'}
            </p>
            <p className="text-xs truncate [color:var(--text-secondary)]" >
              {loan.loanNo} &nbsp;·&nbsp; ₹{(loan.amount ?? 0).toLocaleString('en-IN')}
              &nbsp;·&nbsp; {loan.customer?.phone ?? '—'}
            </p>
          </div>
          <button type="button" onClick={clear} aria-label="Clear the chosen loan"
            className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-all hover:opacity-70 [background:var(--border)]"
            >
            <X size={13} className="[color:var(--text-secondary)]" />
          </button>
        </div>
      ) : (
        /* ── Search input ── */
        <>
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none [color:var(--text-muted)]"
               />
            <input
              ref={inputRef}
              value={query}
              onChange={e => { setQuery(e.target.value); setOpen(true) }}
              onFocus={() => setOpen(true)}
              placeholder={placeholder}
              aria-label={label || 'Search loans'}
              className="w-full h-11 rounded-xl border pl-10 pr-4 text-sm outline-none transition-all [background:var(--surface)] [color:var(--text-primary)]"
              style={{ borderColor: open ? 'var(--accent)' : 'var(--border)', boxShadow: open ? '0 0 0 3px var(--accent-tint)' : 'none' }}
            />
          </div>

          {/* ── Dropdown ── */}
          {open && (
            <div className="absolute top-full left-0 right-0 z-50 mt-1.5 rounded-xl border overflow-hidden [background:var(--card)] [border-color:var(--border)] [box-shadow:var(--shadow-lg)]"
              >
              <div className="max-h-64 overflow-y-auto">
                {results.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-8">
                    <User2 size={22} className="[color:var(--text-muted)]" />
                    <p className="text-sm [color:var(--text-secondary)]" >{searching ? 'Searching…' : 'No loans found'}</p>
                  </div>
                ) : (
                  results.map((result, i) => (
                    <button
                      key={result.id}
                      type="button"
                      onClick={() => select(result)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors"
                      style={{ borderBottom: i < results.length - 1 ? '1px solid var(--border-light)' : 'none' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-xs font-black text-white [background:var(--accent-fill)]"
                        >
                        {initials(result.customer?.name)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate [color:var(--text-primary)]" >
                          {result.customer?.name ?? 'Unknown'}
                          <span className="font-normal ml-1.5 [color:var(--text-muted)]" >
                            {result.loanNo}
                          </span>
                        </p>
                        <p className="text-xs truncate [color:var(--text-secondary)]" >
                          {result.customer?.phone ?? '—'} &nbsp;·&nbsp; ₹{(result.amount ?? 0).toLocaleString('en-IN')}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase [background:var(--accent-tint)] [color:var(--accent)]"
                        >
                        {result.status}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
