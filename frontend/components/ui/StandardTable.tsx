'use client'
import { useState, useMemo, useCallback, useEffect } from 'react'
import {
  ChevronUp, ChevronDown, ChevronsUpDown,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Rows3, AlignJustify, LayoutList,
} from 'lucide-react'
import React from 'react'

export interface Column<T = any> {
  key: string
  header: string
  accessor?: (row: T) => React.ReactNode
  sortable?: boolean
  width?: string
  exportValue?: (row: T) => string
}

interface StandardTableProps<T = any> {
  data: T[]
  columns: Column<T>[]
  searchPlaceholder?: string
  searchValue?: string
  onSearchChange?: (val: string) => void
  pageSize?: number
  onDownload?: () => void
  filters?: React.ReactNode
  loading?: boolean
  hideToolbar?: boolean
  selectedIds?: Set<string>
  onSelectChange?: (ids: Set<string>) => void
  rowId?: (row: T) => string
}

type Density = 'compact' | 'normal' | 'comfortable'

const DENSITY: Record<Density, string> = {
  compact: 'px-3 py-1.5',
  normal: 'px-4 py-3',
  comfortable: 'px-4 py-4',
}

export function StandardTable<T extends Record<string, any>>({
  data, columns, searchPlaceholder = 'Search...', searchValue: externalSearch,
  onSearchChange, pageSize = 10, onDownload, filters, loading, hideToolbar = false,
  selectedIds, onSelectChange, rowId,
}: StandardTableProps<T>) {
  const [internalSearch, setInternalSearch] = useState('')
  const [sortKey, setSortKey] = useState('')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(1)
  const [density, setDensity] = useState<Density>('normal')

  const search = externalSearch !== undefined ? externalSearch : internalSearch

  // Otherwise a search typed outside the table can leave it on a page that no longer exists
  useEffect(() => { setPage(1) }, [externalSearch])

  const handleSearch = (val: string) => {
    if (onSearchChange) onSearchChange(val)
    else setInternalSearch(val)
    setPage(1)
  }

  const filtered = useMemo(() => {
    if (!search) return data
    const q = search.toLowerCase()
    return data.filter(row => Object.values(row).some(v => String(v ?? '').toLowerCase().includes(q)))
  }, [data, search])

  const sorted = useMemo(() => {
    if (!sortKey) return filtered
    return [...filtered].sort((a, b) => {
      const av = String(a[sortKey] ?? ''), bv = String(b[sortKey] ?? '')
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
    })
  }, [filtered, sortKey, sortDir])

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const paginated = sorted.slice((page - 1) * pageSize, page * pageSize)

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('asc') }
    setPage(1)
  }

  const allPageIds = rowId ? paginated.map(rowId) : []
  const allSelected = allPageIds.length > 0 && allPageIds.every(id => selectedIds?.has(id))
  const someSelected = allPageIds.some(id => selectedIds?.has(id))

  const toggleAll = useCallback(() => {
    if (!onSelectChange || !rowId) return
    const next = new Set(selectedIds)
    if (allSelected) allPageIds.forEach(id => next.delete(id))
    else allPageIds.forEach(id => next.add(id))
    onSelectChange(next)
  }, [allSelected, allPageIds, selectedIds, onSelectChange, rowId])

  const toggleRow = useCallback((id: string) => {
    if (!onSelectChange) return
    const next = new Set(selectedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onSelectChange(next)
  }, [selectedIds, onSelectChange])

  const SortIcon = ({ col }: { col: string }) => {
    if (sortKey !== col) return <ChevronsUpDown size={12} className="opacity-40" />
    return sortDir === 'asc'
      ? <ChevronUp size={12} className="[color:var(--accent)]" />
      : <ChevronDown size={12} className="[color:var(--accent)]" />
  }

  const cellPad = DENSITY[density]
  const headPad = density === 'compact' ? 'px-3 py-2' : density === 'comfortable' ? 'px-4 py-3.5' : 'px-4 py-3'

  const densityIcons = [
    { key: 'compact' as Density, Icon: Rows3, title: 'Compact' },
    { key: 'normal' as Density, Icon: AlignJustify, title: 'Normal' },
    { key: 'comfortable' as Density, Icon: LayoutList, title: 'Comfortable' },
  ]

  return (
    <div
      className="rounded-2xl overflow-hidden shadow-sm border [background:var(--card)] [border-color:var(--border)]"
      
    >
      <style>{`
        @keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
        @media print{.no-print{display:none!important}.print-only{display:block!important}}
      `}</style>

      {/* Filter bar */}
      {filters && (
        <div
          className="px-4 py-3 border-b [border-color:var(--border)] [background:var(--hover)]"
          
        >
          <div className="flex flex-wrap items-center gap-3">{filters}</div>
        </div>
      )}

      {/* Toolbar */}
      {!hideToolbar && (
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 flex-wrap [border-color:var(--border)]"
          
        >
          <div className="flex items-center gap-2">
            {selectedIds && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full [background:var(--accent-tint)] [color:var(--accent)]"
                >
                {selectedIds.size} selected
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {/* Density toggle */}
            <div className="flex items-center gap-0.5 p-1 rounded-lg border [border-color:var(--border)] [background:var(--hover)]" >
              {densityIcons.map(({ key, Icon, title }) => (
                <button
                  key={key}
                  title={title}
                  onClick={() => setDensity(key)}
                  className="p-1.5 rounded-md transition-all"
                  style={{
                    background: density === key ? 'var(--accent-fill)' : 'transparent',
                    color: density === key ? '#fff' : 'var(--text-secondary)',
                  }}
                >
                  <Icon size={13} />
                </button>
              ))}
            </div>
            {onDownload && (
              <button
                onClick={onDownload}
                className="p-2 rounded-lg border transition-colors no-print [border-color:var(--border)] [color:var(--text-secondary)] [background:var(--hover)]"
                
                title="Download"
              >
                <ChevronDown size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="[background:var(--hover)] [border-bottom:1px_solid_var(--border)]">
              {onSelectChange && rowId && (
                <th className={`${headPad} w-10`}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={el => { if (el) el.indeterminate = someSelected && !allSelected }}
                    onChange={toggleAll}
                    className="w-4 h-4 rounded cursor-pointer accent-[var(--accent)]"
                  />
                </th>
              )}
              {columns.map(col => (
                <th
                  key={col.key}
                  className={`${headPad} text-left text-xs font-bold uppercase tracking-wide select-none ${col.width ?? ''} ${col.sortable !== false ? 'cursor-pointer' : ''} [color:var(--text-secondary)]`}
                  
                  onClick={() => col.sortable !== false && toggleSort(col.key)}
                >
                  <div className="flex items-center gap-1.5">
                    {col.header}
                    {col.sortable !== false && <SortIcon col={col.key} />}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: Math.min(pageSize, 6) }).map((_, i) => (
                <tr key={i} className="[border-bottom:1px_solid_var(--border)]">
                  {onSelectChange && <td className={cellPad}><div className="w-4 h-4 rounded [background:var(--hover)]"  /></td>}
                  {columns.map(col => (
                    <td key={col.key} className={cellPad}>
                      <div
                        className="h-4 rounded-md [background:linear-gradient(90deg,_var(--hover)_25%,_var(--border)_50%,_var(--hover)_75%)] [background-size:200%_100%] [animation:shimmer_1.4s_infinite]"
                        style={{ width: col.key === 'actions' ? '80px' : `${55 + ((i * 13 + col.key.length * 7) % 35)}%` }}
                      />
                    </td>
                  ))}
                </tr>
              ))
            ) : paginated.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (onSelectChange ? 1 : 0)}
                  className="px-4 py-16 text-center text-sm [color:var(--text-secondary)]"
                  
                >
                  <div className="flex flex-col items-center gap-2">
                    <span>No records found</span>
                  </div>
                </td>
              </tr>
            ) : (
              paginated.map((row, i) => {
                const id = rowId ? rowId(row) : String(i)
                const isSelected = selectedIds?.has(id)
                return (
                  <tr
                    key={i}
                    className="[border-bottom:1px_solid_var(--border)] [transition:background_0.15s]" style={{ background: isSelected
                        ? 'var(--accent-tint)'
                        : i % 2 === 1 ? 'var(--hover)' : 'transparent' }}
                    onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = 'var(--hover)' }}
                    onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.background = i % 2 === 1 ? 'var(--hover)' : 'transparent' }}
                  >
                    {onSelectChange && rowId && (
                      <td className={cellPad}>
                        <input
                          type="checkbox"
                          checked={!!isSelected}
                          onChange={() => toggleRow(id)}
                          className="w-4 h-4 rounded cursor-pointer accent-[var(--accent)]"
                        />
                      </td>
                    )}
                    {columns.map(col => (
                      <td key={col.key} className={`${cellPad} [color:var(--text-primary)]`} >
                        {col.accessor ? col.accessor(row) : String(row[col.key] ?? '')}
                      </td>
                    ))}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div
        className="px-4 py-3 border-t flex items-center justify-between text-xs flex-wrap gap-2 [border-color:var(--border)] [background:var(--hover)] [color:var(--text-secondary)]"
        
      >
        <span className="font-medium">
          {sorted.length === 0 ? 'No records' : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, sorted.length)} of ${sorted.length}`}
        </span>
        <div className="flex items-center gap-1">
          <PagBtn onClick={() => setPage(1)} disabled={page === 1} title="First"><ChevronsLeft size={14} /></PagBtn>
          <PagBtn onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} title="Prev"><ChevronLeft size={14} /></PagBtn>
          {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
            const p = totalPages <= 5 ? i + 1 : Math.max(1, Math.min(page - 2, totalPages - 4)) + i
            return (
              <button
                key={p}
                onClick={() => setPage(p)}
                className="min-w-8 h-8 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all"
                style={
                  page === p
                    ? { background: 'linear-gradient(135deg, var(--accent-fill-hover), var(--accent-fill))', color: '#fff', boxShadow: '0 2px 8px var(--accent-tint)' }
                    : { color: 'var(--text-secondary)' }
                }
              >{p}</button>
            )
          })}
          <PagBtn onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} title="Next"><ChevronRight size={14} /></PagBtn>
          <PagBtn onClick={() => setPage(totalPages)} disabled={page === totalPages} title="Last"><ChevronsRight size={14} /></PagBtn>
        </div>
      </div>
    </div>
  )
}

function PagBtn({ onClick, disabled, title, children }: { onClick: () => void; disabled: boolean; title: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="p-1.5 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer [color:var(--text-secondary)]"
      
      onMouseEnter={e => { if (!disabled) (e.currentTarget as HTMLElement).style.background = 'var(--border)' }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
    >
      {children}
    </button>
  )
}
