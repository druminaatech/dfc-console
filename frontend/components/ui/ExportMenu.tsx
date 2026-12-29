'use client'
import React, { useState, useRef, useEffect } from 'react'
import { Download, FileText, FileSpreadsheet, FileIcon, Printer, ChevronDown, ChevronRight, Loader2, ArrowLeft } from 'lucide-react'

interface ExportMenuProps {
  onExport: (format: 'pdf' | 'csv' | 'excel' | 'print', scope: 'current' | 'all') => void
  isExporting?: boolean
}

const FORMATS = [
  { id: 'csv'   as const, label: 'CSV File',       icon: FileIcon,        color: '#3B82F6', desc: 'Comma-separated values'   },
  { id: 'excel' as const, label: 'Excel (.xlsx)',   icon: FileSpreadsheet, color: '#16A34A', desc: 'Microsoft Excel format'    },
  { id: 'pdf'   as const, label: 'PDF Document',    icon: FileText,        color: '#EF4444', desc: 'Portable document format'  },
  { id: 'print' as const, label: 'Print',           icon: Printer,         color: 'var(--text-secondary)', desc: 'Send to printer' },
]

export function ExportMenu({ onExport, isExporting }: ExportMenuProps) {
  const [open, setOpen]           = useState(false)
  const [active, setActive]       = useState<typeof FORMATS[0] | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setActive(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const close = () => { setOpen(false); setActive(null) }

  const handleFormat = (fmt: typeof FORMATS[0]) => {
    if (fmt.id === 'print') { close(); onExport('print', 'all'); return }
    setActive(fmt)
  }

  const handleScope = (scope: 'current' | 'all') => {
    if (!active) return
    close()
    onExport(active.id, scope)
  }

  return (
    <div className="relative inline-block" ref={ref}>
      <button
        onClick={() => { setOpen(o => !o); setActive(null) }}
        disabled={isExporting}
        className="flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-xl border transition-all disabled:opacity-50 disabled:cursor-not-allowed no-print [background:var(--card)] [border-color:var(--border)] [color:var(--text-primary)] [box-shadow:0_1px_4px_rgba(70,44,125,0.08)]"
        
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'var(--card)')}
      >
        {isExporting
          ? <Loader2 size={15} className="animate-spin [color:var(--accent)]"  />
          : <Download size={15} className="[color:var(--accent)]" />
        }
        <span>Export</span>
        <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''} [color:var(--text-secondary)]`}  />
      </button>

      {open && (
        <div
          className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border shadow-2xl overflow-hidden [background:var(--card)] [border-color:var(--border)] [box-shadow:0_20px_60px_rgba(70,44,125,0.18)]"
          
        >
          {/* Header */}
          <div className="flex items-center gap-2 px-4 py-3 border-b [border-color:var(--border)] [background:var(--hover)]" >
            {active && (
              <button onClick={() => setActive(null)} className="p-0.5 rounded-lg transition-colors [color:var(--text-secondary)]"
                
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--border)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                <ArrowLeft size={14} />
              </button>
            )}
            <p className="text-xs font-bold uppercase tracking-widest [color:var(--accent)]" >
              {active ? `Export as ${active.label}` : 'Export Data'}
            </p>
          </div>

          {/* Format list */}
          {!active && (
            <div className="p-2 space-y-0.5">
              {FORMATS.map(fmt => (
                <button
                  key={fmt.id}
                  onClick={() => handleFormat(fmt)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-left [color:var(--text-primary)]"
                  
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: `${fmt.color}18` }}>
                    <fmt.icon size={16} style={{ color: fmt.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold">{fmt.label}</div>
                    <div className="text-xs [color:var(--text-secondary)]" >{fmt.desc}</div>
                  </div>
                  {fmt.id !== 'print' && <ChevronRight size={13} className="[color:var(--text-secondary)]" />}
                </button>
              ))}
            </div>
          )}

          {/* Scope selection */}
          {active && (
            <div className="p-2 space-y-0.5">
              {[
                { scope: 'current' as const, label: 'Current Page', sub: 'Visible rows only' },
                { scope: 'all'     as const, label: 'All Records',  sub: 'Full filtered dataset' },
              ].map(s => (
                <button
                  key={s.scope}
                  onClick={() => handleScope(s.scope)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-xl transition-all text-left [color:var(--text-primary)]"
                  
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: `${active.color}18` }}>
                    <active.icon size={16} style={{ color: active.color }} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">{s.label}</div>
                    <div className="text-xs [color:var(--text-secondary)]" >{s.sub}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
