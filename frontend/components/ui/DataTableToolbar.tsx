'use client'
import React, { useState, useRef, useEffect } from 'react'
import { Search, RefreshCw, Plus, SlidersHorizontal, X, ChevronDown } from 'lucide-react'
import { ExportMenu } from './ExportMenu'

interface DataTableToolbarProps {
  searchValue: string
  onSearchChange: (value: string) => void
  activeFilterCount: number
  onClearFilters: () => void
  onRefresh?: () => void
  isRefreshing?: boolean
  onExport?: (format: 'pdf' | 'csv' | 'excel' | 'print', scope: 'current' | 'all') => void
  isExporting?: boolean
  primaryActionLabel?: string
  onPrimaryAction?: () => void
  filterContent?: React.ReactNode
  searchPlaceholder?: string
  subtitle?: string
}

export function DataTableToolbar({
  searchValue, onSearchChange, activeFilterCount, onClearFilters,
  onRefresh, isRefreshing, onExport, isExporting,
  primaryActionLabel, onPrimaryAction, filterContent,
  searchPlaceholder = 'Search records...', subtitle,
}: DataTableToolbarProps) {
  const [filterOpen, setFilterOpen] = useState(false)
  const filterRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      // Select/DatePicker render their popups in a body portal; clicks there are still "inside" the panel
      if (target.closest?.('[role="listbox"], [id^="dp-"]')) return
      if (filterRef.current && !filterRef.current.contains(target)) setFilterOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div className="flex flex-col gap-3 mb-5 no-print">
      {subtitle && (
        <p className="text-sm [color:var(--text-secondary)]" >{subtitle}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none [color:var(--text-secondary)]"  />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={e => onSearchChange(e.target.value)}
            className="w-full h-10 pl-9 pr-4 text-sm rounded-xl border outline-none transition-all [background:var(--card)] [border-color:var(--border)] [color:var(--text-primary)]"
            
            onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent)'; e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-tint)' }}
            onBlur={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.boxShadow = 'none' }}
          />
          {searchValue && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 transition-opacity [color:var(--text-secondary)]"
              
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Filter dropdown */}
        {filterContent && (
          <div className="relative" ref={filterRef}>
            <button
              onClick={() => setFilterOpen(o => !o)}
              className="flex items-center gap-2 h-10 px-3 text-sm font-semibold rounded-xl border transition-all"
              style={{
                background: activeFilterCount > 0 ? 'var(--accent-tint)' : 'var(--card)',
                borderColor: activeFilterCount > 0 ? 'var(--accent)' : 'var(--border)',
                color: activeFilterCount > 0 ? 'var(--accent)' : 'var(--text-primary)',
              }}
            >
              <SlidersHorizontal size={15} />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span
                  className="w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center [background:var(--accent-fill)] [color:#fff]"
                  
                >
                  {activeFilterCount}
                </span>
              )}
              <ChevronDown size={13} className={`transition-transform ${filterOpen ? 'rotate-180' : ''}`} />
            </button>

            {filterOpen && (
              <div
                className="absolute left-0 top-full mt-2 z-40 w-72 rounded-2xl border shadow-2xl overflow-hidden [background:var(--card)] [border-color:var(--border)] [box-shadow:0_20px_60px_rgba(70,44,125,0.18)]"
                
              >
                <div className="flex items-center justify-between px-4 py-3 border-b [border-color:var(--border)] [background:var(--hover)]" >
                  <span className="text-xs font-bold uppercase tracking-widest [color:var(--accent)]" >Filters</span>
                  {activeFilterCount > 0 && (
                    <button
                      onClick={() => { onClearFilters(); setFilterOpen(false) }}
                      className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg transition-all [color:var(--error)] [background:var(--error-tint)]"
                      
                    >
                      <X size={11} /> Clear all
                    </button>
                  )}
                </div>
                <div className="p-4 space-y-4">{filterContent}</div>
              </div>
            )}
          </div>
        )}

        {/* Active filter chips */}
        {activeFilterCount > 0 && (
          <button
            onClick={onClearFilters}
            className="flex items-center gap-1.5 h-10 px-3 text-xs font-semibold rounded-xl border transition-all [border-color:var(--error)] [color:var(--error)] [background:var(--error-tint)]"
            
          >
            <X size={12} /> Clear filters
          </button>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Refresh */}
        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh"
            className="h-10 w-10 flex items-center justify-center rounded-xl border transition-all disabled:opacity-50 [background:var(--card)] [border-color:var(--border)] [color:var(--text-secondary)]"
            
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--hover)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'var(--card)')}
          >
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        )}

        {/* Export */}
        {onExport && (
          <ExportMenu onExport={onExport} isExporting={isExporting} />
        )}

        {/* Primary action */}
        {primaryActionLabel && onPrimaryAction && (
          <button
            onClick={onPrimaryAction}
            className="flex items-center gap-2 h-10 px-4 text-sm font-semibold rounded-xl text-white transition-all shadow-sm [background:linear-gradient(135deg,_var(--accent-fill-hover),_var(--accent-fill))] [box-shadow:0_4px_14px_var(--accent-tint)]"
            
            onMouseEnter={e => (e.currentTarget.style.opacity = '0.9')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
          >
            <Plus size={16} />
            <span className="hidden sm:inline">{primaryActionLabel}</span>
          </button>
        )}
      </div>
    </div>
  )
}
