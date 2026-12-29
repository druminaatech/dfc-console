'use client'
import React, { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Calendar, X, ChevronsLeft, ChevronsRight } from 'lucide-react'

interface DatePickerProps {
  label?: string
  required?: boolean
  error?: string
  value?: string        // 'YYYY-MM-DD'
  onChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  minDate?: string      // 'YYYY-MM-DD'
  maxDate?: string      // 'YYYY-MM-DD'
  name?: string
}

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']

function parseDate(str?: string): Date | null {
  if (!str) return null
  const d = new Date(str + 'T00:00:00')
  return isNaN(d.getTime()) ? null : d
}

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatDisplay(str: string): string {
  const d = parseDate(str)
  if (!d) return ''
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  ({ label, required, error, value, onChange, placeholder = 'Select date', disabled, minDate, maxDate, name }, ref) => {
    const [open, setOpen] = useState(false)
    // With a past maxDate (date of birth), opening on today's month would show nothing selectable
    const firstView = () => {
      const now = new Date()
      const max = parseDate(maxDate)
      return parseDate(value) ?? (max && max < now ? max : now)
    }
    const [viewYear, setViewYear] = useState(() => firstView().getFullYear())
    const [viewMonth, setViewMonth] = useState(() => firstView().getMonth())
    const [mode, setMode] = useState<'days' | 'months' | 'years'>('days')
    const [dropStyle, setDropStyle] = useState<React.CSSProperties>({})
    const [mounted, setMounted] = useState(false)

    const triggerRef = useRef<HTMLButtonElement>(null)
    const dropId = useRef(`dp-${Math.random().toString(36).slice(2)}`).current
    const rafRef = useRef<number>(0)

    useEffect(() => { setMounted(true) }, [])

    // Sync view when value changes externally
    useEffect(() => {
      const d = parseDate(value)
      if (d) { setViewYear(d.getFullYear()); setViewMonth(d.getMonth()) }
    }, [value])

    // Close on outside click
    useEffect(() => {
      if (!open) return
      const handler = (e: MouseEvent) => {
        const t = e.target as Node
        if (triggerRef.current?.contains(t)) return
        if (document.getElementById(dropId)?.contains(t)) return
        setOpen(false)
      }
      document.addEventListener('mousedown', handler)
      return () => document.removeEventListener('mousedown', handler)
    }, [open, dropId])

    // ── Keep popup anchored to trigger on every frame (fixes scroll drift) ──
    useEffect(() => {
      if (!open) return
      const update = () => {
        if (!triggerRef.current) return
        const rect = triggerRef.current.getBoundingClientRect()
        const popH = 280
        const spaceBelow = window.innerHeight - rect.bottom - 8
        if (spaceBelow >= popH) {
          setDropStyle({ position: 'fixed', top: rect.bottom + 4, left: rect.left, zIndex: 99999 })
        } else {
          setDropStyle({ position: 'fixed', bottom: window.innerHeight - rect.top + 4, left: rect.left, zIndex: 99999 })
        }
        rafRef.current = requestAnimationFrame(update)
      }
      rafRef.current = requestAnimationFrame(update)
      return () => cancelAnimationFrame(rafRef.current)
    }, [open])

    const openPicker = useCallback(() => {
      setMode('days')
      setOpen(true)
    }, [])

    const selected = parseDate(value)
    const minD = parseDate(minDate)
    const maxD = parseDate(maxDate)

    const isDisabledDate = (d: Date) => {
      if (minD && d < minD) return true
      if (maxD && d > maxD) return true
      return false
    }

    // Build calendar grid
    const firstDay = new Date(viewYear, viewMonth, 1).getDay()
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const today = toYMD(new Date())

    const cells: (number | null)[] = [
      ...Array(firstDay).fill(null),
      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
    ]
    // pad to full weeks
    while (cells.length % 7 !== 0) cells.push(null)

    const selectDate = (day: number) => {
      const d = new Date(viewYear, viewMonth, day)
      if (isDisabledDate(d)) return
      onChange?.(toYMD(d))
      setOpen(false)
    }

    const prevMonth = () => {
      if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1) }
      else setViewMonth(m => m - 1)
    }
    const nextMonth = () => {
      if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1) }
      else setViewMonth(m => m + 1)
    }

    // Year range for year picker
    const yearBase = Math.floor(viewYear / 12) * 12
    const years = Array.from({ length: 12 }, (_, i) => yearBase + i)

    const borderColor = error ? 'var(--error)' : open ? 'var(--accent)' : 'var(--border)'
    const shadow = open ? '0 0 0 3px var(--accent-tint), 0 1px 2px rgba(0,0,0,0.04)' : '0 1px 2px rgba(0,0,0,0.04)'

    const popup = (
      <div
        id={dropId}
        className="[width:248px] [background:var(--surface)] [border:1.5px_solid_var(--border)] [border-radius:12px] [box-shadow:0_16px_48px_rgba(0,0,0,0.16),_0_4px_12px_rgba(0,0,0,0.08)] [overflow:hidden] [animation:dpDropIn_0.13s_ease]" style={{ ...dropStyle }}
      >
        <style>{`
          @keyframes dpDropIn {
            from { opacity: 0; transform: translateY(-4px) scale(0.97); }
            to   { opacity: 1; transform: translateY(0) scale(1); }
          }
        `}</style>

        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 [border-bottom:1px_solid_var(--border)] [background:var(--hover)]"
          >
          <button type="button" onClick={() => mode === 'years' ? setViewYear(y => y - 12) : prevMonth()}
            className="w-6 h-6 flex items-center justify-center rounded-md transition-colors [color:var(--text-secondary)]"
            
            onMouseEnter={e => e.currentTarget.style.background = 'var(--border)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
            {mode === 'years' ? <ChevronsLeft size={13} /> : <ChevronLeft size={13} />}
          </button>

          <div className="flex items-center gap-0.5">
            {mode !== 'years' && (
              <button type="button"
                onClick={() => setMode(m => m === 'months' ? 'days' : 'months')}
                className="px-1.5 py-0.5 rounded-md text-xs font-semibold transition-colors [color:var(--text-primary)]"
                
                onMouseEnter={e => e.currentTarget.style.background = 'var(--border)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                {MONTHS[viewMonth]}
              </button>
            )}
            <button type="button"
              onClick={() => setMode(m => m === 'years' ? 'days' : 'years')}
              className="px-1.5 py-0.5 rounded-md text-xs font-semibold transition-colors [color:var(--text-primary)]"
              
              onMouseEnter={e => e.currentTarget.style.background = 'var(--border)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              {mode === 'years' ? `${yearBase}–${yearBase + 11}` : viewYear}
            </button>
          </div>

          <button type="button" onClick={() => mode === 'years' ? setViewYear(y => y + 12) : nextMonth()}
            className="w-6 h-6 flex items-center justify-center rounded-md transition-colors [color:var(--text-secondary)]"
            
            onMouseEnter={e => e.currentTarget.style.background = 'var(--border)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
            {mode === 'years' ? <ChevronsRight size={13} /> : <ChevronRight size={13} />}
          </button>
        </div>

        {/* Days view */}
        {mode === 'days' && (
          <div className="p-2">
            <div className="grid grid-cols-7 mb-0.5">
              {DAYS.map(d => (
                <div key={d} className="text-center text-[10px] font-semibold py-0.5 [color:var(--text-secondary)]"
                  >{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((day, i) => {
                if (!day) return <div key={i} />
                const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                const isSelected = value === dateStr
                const isToday = today === dateStr
                const isOff = isDisabledDate(new Date(viewYear, viewMonth, day))
                return (
                  <button key={i} type="button"
                    disabled={isOff}
                    onClick={() => selectDate(day)}
                    className="h-7 w-full flex items-center justify-center rounded-md text-xs font-medium transition-all"
                    style={{
                      background: isSelected
                        ? 'linear-gradient(135deg, var(--accent-fill), var(--accent-fill-hover))'
                        : isToday ? 'var(--accent-tint)' : 'transparent',
                      color: isSelected ? '#fff' : isOff ? 'var(--border)' : isToday ? 'var(--accent)' : 'var(--text-primary)',
                      fontWeight: isSelected || isToday ? 700 : 400,
                      cursor: isOff ? 'not-allowed' : 'pointer',
                    }}
                    onMouseEnter={e => { if (!isSelected && !isOff) e.currentTarget.style.background = 'var(--hover)' }}
                    onMouseLeave={e => { if (!isSelected && !isOff) e.currentTarget.style.background = isToday ? 'var(--accent-tint)' : 'transparent' }}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Months view */}
        {mode === 'months' && (
          <div className="p-2 grid grid-cols-3 gap-1">
            {MONTHS.map((m, i) => {
              const isActive = i === viewMonth
              return (
                <button key={m} type="button"
                  onClick={() => { setViewMonth(i); setMode('days') }}
                  className="py-2 rounded-lg text-xs font-medium transition-all"
                  style={{
                    background: isActive ? 'linear-gradient(135deg, var(--accent-fill), var(--accent-fill-hover))' : 'var(--hover)',
                    color: isActive ? '#fff' : 'var(--text-primary)',
                  }}
                  onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--border)' }}
                  onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'var(--hover)' }}
                >
                  {m.slice(0, 3)}
                </button>
              )
            })}
          </div>
        )}

        {/* Years view */}
        {mode === 'years' && (
          <div className="p-2 grid grid-cols-3 gap-1">
            {years.map(y => {
              const isActive = y === viewYear
              return (
                <button key={y} type="button"
                  onClick={() => { setViewYear(y); setMode('months') }}
                  className="py-2 rounded-lg text-xs font-medium transition-all"
                  style={{
                    background: isActive ? 'linear-gradient(135deg, var(--accent-fill), var(--accent-fill-hover))' : 'var(--hover)',
                    color: isActive ? '#fff' : 'var(--text-primary)',
                  }}
                  onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--border)' }}
                  onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'var(--hover)' }}
                >
                  {y}
                </button>
              )
            })}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between px-3 py-1.5 [border-top:1px_solid_var(--border)] [background:var(--hover)]"
          >
          <button type="button"
            onClick={() => {
              const t = new Date()
              setViewYear(t.getFullYear()); setViewMonth(t.getMonth()); setMode('days')
              onChange?.(toYMD(t)); setOpen(false)
            }}
            className="text-[11px] font-semibold px-2 py-1 rounded-md transition-colors [color:var(--accent)] [background:var(--accent-tint)]"
            
            onMouseEnter={e => e.currentTarget.style.opacity = '0.8'}
            onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
            Today
          </button>
          {value && (
            <button type="button"
              onClick={() => { onChange?.(''); setOpen(false) }}
              className="text-[11px] font-semibold px-2 py-1 rounded-md flex items-center gap-1 transition-colors [color:var(--error)] [background:var(--error-tint)]"
              
              onMouseEnter={e => e.currentTarget.style.opacity = '0.8'}
              onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
              <X size={10} /> Clear
            </button>
          )}
        </div>
      </div>
    )

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label className="text-xs font-semibold [color:var(--text-secondary)]" >
            {label}{required && <span  className="ml-0.5 [color:var(--error)]">*</span>}
          </label>
        )}

        {/* Hidden native input for form libraries */}
        <input ref={ref} type="hidden" name={name} value={value ?? ''} readOnly />

        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          onClick={() => open ? setOpen(false) : openPicker()}
          className="h-11 px-4 text-sm rounded-xl text-left flex items-center gap-2 transition-all duration-150 w-full outline-none disabled:opacity-50 disabled:cursor-not-allowed [background:var(--form-field)]"
          style={{ border: `1.5px solid ${borderColor}`, boxShadow: shadow, color: value ? 'var(--text-primary)' : 'var(--text-secondary)' }}
        >
          <Calendar size={15} className="[flex-shrink:0]" style={{ color: value ? 'var(--accent)' : 'var(--text-secondary)' }} />
          <span className="flex-1 truncate">{value ? formatDisplay(value) : placeholder}</span>
          {value && (
            <span onClick={e => { e.stopPropagation(); onChange?.('') }}
              className="p-0.5 rounded-full transition-colors [color:var(--text-secondary)]"
              
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--error)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}>
              <X size={13} />
            </span>
          )}
        </button>

        {error && <p role="alert" className="text-xs [color:var(--error)]" >{error}</p>}

        {mounted && open && createPortal(popup, document.body)}
      </div>
    )
  }
)
DatePicker.displayName = 'DatePicker'
