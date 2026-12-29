'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Search, X, Loader2, FileText, UserCircle, Users, Command, Clock } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { customersApi, loansApi, employeesApi } from '@/lib/apiService'

const RECENT_KEY = 'dada-search-recent'
const MAX_RECENT = 5

type ResultItem = {
  id: string
  label: string
  sub: string
  type: 'Customer' | 'Loan' | 'Employee'
  path: string
}

function getRecent(): ResultItem[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
  } catch {
    return []
  }
}

function saveRecent(item: ResultItem) {
  try {
    const prev = getRecent().filter(r => r.id !== item.id)
    localStorage.setItem(RECENT_KEY, JSON.stringify([item, ...prev].slice(0, MAX_RECENT)))
  } catch {}
}

const TYPE_CONFIG = {
  Customer: { icon: UserCircle, bg: 'var(--accent2-tint)', color: 'var(--accent2)' },
  Loan:     { icon: FileText,   bg: 'var(--accent-tint)',  color: 'var(--accent)'  },
  Employee: { icon: Users,      bg: 'var(--success-tint)', color: 'var(--success)' },
}

export function GlobalSearch() {
  const [isOpen, setIsOpen]             = useState(false)
  const [query, setQuery]               = useState('')
  const [results, setResults]           = useState<ResultItem[]>([])
  const [loading, setLoading]           = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(-1)
  const [recent, setRecent]             = useState<ResultItem[]>([])

  const wrapRef  = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const router   = useRouter()

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Cmd/Ctrl+K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); open() }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus()
      setRecent(getRecent())
    }
  }, [isOpen])

  // Reset selection when results change
  useEffect(() => { setSelectedIndex(-1) }, [results])

  // Debounced search
  useEffect(() => {
    if (!query.trim()) { setResults([]); return }
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const [cd, ld, ed] = await Promise.allSettled([
          customersApi.getAll({ search: query, limit: 4 }),
          loansApi.getAll({ search: query, limit: 4 }),
          employeesApi.getAll({ search: query, limit: 3 }),
        ])

        const customers: ResultItem[] = cd.status === 'fulfilled'
          ? (cd.value?.customers ?? (Array.isArray(cd.value) ? cd.value : [])).map((c: any) => ({
              id: `c-${c.id}`,
              label: c.name || `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || 'Unknown',
              sub: c.phone || c.email || c.appNo || '',
              type: 'Customer' as const,
              path: `/customers/${c.id}/details`,
            }))
          : []

        const loans: ResultItem[] = ld.status === 'fulfilled'
          ? (ld.value?.loans ?? (Array.isArray(ld.value) ? ld.value : [])).map((l: any) => ({
              id: `l-${l.id}`,
              label: `Loan #${l.loanNo || l.id.slice(0, 8)}`,
              sub: l.customer?.name || l.status || '',
              type: 'Loan' as const,
              path: `/loans/list`,
            }))
          : []

        const employees: ResultItem[] = ed.status === 'fulfilled'
          ? (ed.value?.employees ?? (Array.isArray(ed.value) ? ed.value : [])).map((e: any) => ({
              id: `e-${e.id}`,
              label: e.name || 'Unknown',
              sub: e.employeeCode || e.phone || e.email || '',
              type: 'Employee' as const,
              path: `/employees/list`,
            }))
          : []

        setResults([...customers, ...loans, ...employees])
      } catch {
        setResults([])
      } finally {
        setLoading(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [query])

  const open  = () => setIsOpen(true)
  const close = useCallback(() => {
    setIsOpen(false)
    setQuery('')
    setResults([])
    setSelectedIndex(-1)
  }, [])

  const navigate = useCallback((item: ResultItem) => {
    saveRecent(item)
    router.push(item.path)
    close()
  }, [router, close])

  const activeList = query.trim() ? results : recent
  const showDropdown = isOpen && (query.trim() ? true : recent.length > 0)

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex(p => Math.min(p + 1, activeList.length - 1))
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex(p => Math.max(p - 1, -1))
    }
    if (e.key === 'Enter' && selectedIndex >= 0 && activeList[selectedIndex]) {
      navigate(activeList[selectedIndex])
    }
  }

  return (
    <div ref={wrapRef} className="relative flex items-center">

      {/* Trigger button */}
      {!isOpen && (
        <button
          onClick={open}
          className="flex items-center gap-2 rounded-xl px-3 h-9 transition-all cursor-pointer [background:var(--hover)] [border:1px_solid_var(--border)] [color:var(--text-muted)]"
          
          onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--accent)')}
          onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
        >
          <Search size={14} />
          <span className="hidden sm:block text-xs font-medium [color:var(--text-muted)]" >
            Search...
          </span>
          <kbd
            className="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium ml-1 [background:var(--surface)] [border:1px_solid_var(--border)] [color:var(--text-muted)]"
            
          >
            <Command size={9} />K
          </kbd>
        </button>
      )}

      {/* Expanded input */}
      {isOpen && (
        <div
          // Phones: the open search covers the top bar instead of pushing it wider than the screen
          className="fixed inset-x-4 top-3 z-50 sm:static sm:[width:260px] flex items-center gap-2 rounded-xl px-3 h-9 [background:var(--surface)] [border:1.5px_solid_var(--accent)] [box-shadow:0_0_0_3px_var(--accent-tint)]"
          
        >
          <Search size={14} className="[color:var(--accent)] [flex-shrink:0]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Search customers, loans..."
            className="flex-1 bg-transparent border-none outline-none text-sm [color:var(--text-primary)]"
            
          />
          {loading
            ? <Loader2 size={14} className="animate-spin shrink-0 [color:var(--text-muted)]"  />
            : query
              ? <button onClick={() => setQuery('')} className="shrink-0 cursor-pointer [color:var(--text-muted)]" ><X size={14} /></button>
              : <button onClick={close} className="shrink-0 cursor-pointer [color:var(--text-muted)]" ><X size={14} /></button>
          }
        </div>
      )}

      {/* Results / Recent dropdown */}
      {showDropdown && (
        <div
          className="fixed inset-x-4 top-16 sm:absolute sm:inset-x-auto sm:top-11 sm:right-0 sm:[width:320px] rounded-xl overflow-hidden z-50 [background:var(--surface)] [border:1px_solid_var(--border)] [box-shadow:var(--shadow-lg)]"
          
        >
          {/* Section header */}
          {!query.trim() && recent.length > 0 && (
            <div
              className="flex items-center justify-between px-3 pt-2.5 pb-1"
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide [color:var(--text-muted)]" >
                <Clock size={11} /> Recent
              </span>
              <button
                onClick={() => { localStorage.removeItem(RECENT_KEY); setRecent([]) }}
                className="text-[10px] cursor-pointer [color:var(--text-muted)]"
                
              >
                Clear
              </button>
            </div>
          )}

          {query.trim() && (
            <div className="px-3 pt-2.5 pb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide [color:var(--text-muted)]" >
                Results
              </span>
            </div>
          )}

          {/* Loading state */}
          {loading && results.length === 0 ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 size={18} className="animate-spin [color:var(--text-muted)]"  />
            </div>
          ) : activeList.length > 0 ? (
            <ul className="py-1.5">
              {activeList.map((r, i) => {
                const cfg = TYPE_CONFIG[r.type]
                const Icon = cfg.icon
                return (
                  <li
                    key={r.id}
                    onClick={() => navigate(r)}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors"
                    style={{ background: i === selectedIndex ? 'var(--hover)' : 'transparent' }}
                    onMouseEnter={e => {
                      setSelectedIndex(i)
                      ;(e.currentTarget as HTMLElement).style.background = 'var(--hover)'
                    }}
                    onMouseLeave={e => {
                      ;(e.currentTarget as HTMLElement).style.background = i === selectedIndex ? 'var(--hover)' : 'transparent'
                    }}
                  >
                    <div
                      className="flex items-center justify-center rounded-lg shrink-0 [width:32px] [height:32px]"
                      style={{ background: cfg.bg }}
                    >
                      <Icon size={15} style={{ color: cfg.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate [color:var(--text-primary)]" >{r.label}</p>
                      {r.sub && <p className="text-xs truncate [color:var(--text-muted)]" >{r.sub}</p>}
                    </div>
                    <span
                      className="text-[10px] font-medium px-1.5 py-0.5 rounded-md shrink-0 [background:var(--hover)] [color:var(--text-muted)]"
                      
                    >
                      {r.type}
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : query.trim() ? (
            <div className="py-8 text-center">
              <p className="text-sm font-medium [color:var(--text-secondary)]" >No results for "{query}"</p>
              <p className="text-xs mt-1 [color:var(--text-muted)]" >Try customer name, phone, or loan number</p>
            </div>
          ) : null}

          {/* Footer hint */}
          {activeList.length > 0 && (
            <div
              className="flex items-center gap-3 px-3 py-2 border-t [border-color:var(--border)]"
              
            >
              <span className="text-[10px] [color:var(--text-muted)]" >
                ↑↓ navigate &nbsp;·&nbsp; ↵ open &nbsp;·&nbsp; Esc close
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
