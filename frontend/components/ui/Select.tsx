'use client'
import React, { useState, useRef, useEffect, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'size'> {
  label?: string
  error?: string
  required?: boolean
  /** Leading icon inside the trigger */
  icon?: React.ReactNode
  options: { value: string | number; label: string }[]
  placeholder?: string
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, required, icon, options, placeholder, value, onChange, disabled, className = '', ...props }, ref) => {
    const uid = useId()
    const portalId = `select-portal-${uid.replace(/:/g, '')}`

    const [open, setOpen]                   = useState(false)
    const [internalValue, setInternalValue] = useState<string>(String(value ?? ''))
    const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})
    const [mounted, setMounted]             = useState(false)
    const [focusedIndex, setFocusedIndex]   = useState(-1)

    const containerRef    = useRef<HTMLDivElement>(null)
    const triggerRef      = useRef<HTMLButtonElement>(null)
    const listRef         = useRef<HTMLDivElement>(null)
    const nativeSelectRef = useRef<HTMLSelectElement | null>(null)

    useEffect(() => { setMounted(true) }, [])
    useEffect(() => { setInternalValue(String(value ?? '')) }, [value])

    // Sync from react-hook-form reset/setValue
    useEffect(() => {
      const el = nativeSelectRef.current
      if (!el) return
      const handler = () => setInternalValue(el.value)
      el.addEventListener('change', handler)
      return () => el.removeEventListener('change', handler)
    }, [])

    // Close on outside click
    useEffect(() => {
      if (!open) return
      const handler = (e: MouseEvent) => {
        const target = e.target as Node
        if (containerRef.current?.contains(target)) return
        const portal = document.getElementById(portalId)
        if (portal?.contains(target)) return
        setOpen(false)
      }
      document.addEventListener('mousedown', handler)
      return () => document.removeEventListener('mousedown', handler)
    }, [open, portalId])

    // Close on Escape / scroll
    useEffect(() => {
      if (!open) return
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus() }
        if (e.key === 'ArrowDown') { e.preventDefault(); setFocusedIndex(i => Math.min(i + 1, options.length - 1)) }
        if (e.key === 'ArrowUp')   { e.preventDefault(); setFocusedIndex(i => Math.max(i - 1, 0)) }
        if (e.key === 'Enter' && focusedIndex >= 0) { e.preventDefault(); handleSelect(options[focusedIndex]) }
      }
      const onScroll = (e: Event) => {
        const portal = document.getElementById(portalId)
        if (portal?.contains(e.target as Node)) return
        setOpen(false)
      }
      document.addEventListener('keydown', onKey)
      window.addEventListener('scroll', onScroll, true)
      return () => {
        document.removeEventListener('keydown', onKey)
        window.removeEventListener('scroll', onScroll, true)
      }
    }, [open, focusedIndex, options, portalId])

    // Scroll focused item into view
    useEffect(() => {
      if (!open || focusedIndex < 0) return
      const list = listRef.current
      const item = list?.children[focusedIndex] as HTMLElement
      item?.scrollIntoView({ block: 'nearest' })
    }, [focusedIndex, open])

    const openDropdown = useCallback(() => {
      if (!triggerRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      const dropHeight = Math.min(280, options.length * 44 + 16)
      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8

      if (spaceBelow >= dropHeight || spaceBelow >= spaceAbove) {
        setDropdownStyle({ position: 'fixed', top: rect.bottom + 4, left: rect.left, width: rect.width, zIndex: 99999 })
      } else {
        setDropdownStyle({ position: 'fixed', bottom: window.innerHeight - rect.top + 4, left: rect.left, width: rect.width, zIndex: 99999 })
      }
      // pre-focus the currently selected item
      const idx = options.findIndex(o => String(o.value) === internalValue)
      setFocusedIndex(idx)
      setOpen(true)
    }, [options, internalValue])

    const selected = options.find(o => String(o.value) === internalValue)

    const handleSelect = (opt: { value: string | number; label: string }) => {
      const strVal = String(opt.value)
      setInternalValue(strVal)
      const el = nativeSelectRef.current
      if (el) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set
        setter?.call(el, strVal)
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }
      onChange?.({ target: { value: strVal } } as React.ChangeEvent<HTMLSelectElement>)
      setOpen(false)
      triggerRef.current?.focus()
    }

    const borderColor = error ? 'var(--error)' : open ? 'var(--accent)' : 'var(--border)'
    const boxShadow   = open
      ? '0 0 0 3px var(--accent-tint), 0 1px 2px rgba(0,0,0,0.04)'
      : '0 1px 2px rgba(0,0,0,0.04)'

    // All options including placeholder
    const allItems = placeholder
      ? [{ value: '', label: placeholder, isPlaceholder: true }, ...options.map(o => ({ ...o, isPlaceholder: false }))]
      : options.map(o => ({ ...o, isPlaceholder: false }))

    const dropdown = (
      <div
        id={portalId}
        role="listbox"
        aria-label={label}
        className="[background:var(--card)] [border:1.5px_solid_var(--border)] [border-radius:14px] [overflow:hidden] [box-shadow:0_16px_48px_rgba(0,0,0,0.18),_0_4px_12px_rgba(0,0,0,0.1)]" style={{ ...dropdownStyle }}
      >
        <style>{`
          @keyframes selectDropIn {
            from { opacity: 0; transform: translateY(-6px) scale(0.98); }
            to   { opacity: 1; transform: translateY(0) scale(1); }
          }
        `}</style>
        <div
          ref={listRef}
          className="py-1.5 overflow-y-auto [max-height:280px] [animation:selectDropIn_0.15s_ease]"
          
        >
          {allItems.map((opt, idx) => {
            const isSelected = !opt.isPlaceholder && String(opt.value) === internalValue
            const isFocused  = idx === focusedIndex
            const isPlaceholder = opt.isPlaceholder

            return (
              <button
                key={`${String(opt.value)}-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(opt)}
                onMouseEnter={() => setFocusedIndex(idx)}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm text-left cursor-pointer transition-colors duration-100"
                style={{
                  color: isPlaceholder
                    ? 'var(--text-secondary)'
                    : isSelected
                      ? 'var(--accent)'
                      : 'var(--text-primary)',
                  background: isSelected
                    ? 'var(--accent-tint)'
                    : isFocused
                      ? 'var(--hover)'
                      : 'transparent',
                  fontWeight: isSelected ? 600 : isPlaceholder ? 400 : 400,
                  fontStyle: isPlaceholder ? 'italic' : 'normal',
                }}
              >
                <span className="flex-1 truncate">{opt.label}</span>
                {isSelected && (
                  <Check size={14} className="[color:var(--accent)] [flex-shrink:0]" />
                )}
              </button>
            )
          })}
        </div>
      </div>
    )

    return (
      <div className={`flex flex-col gap-1.5 ${className}`} ref={containerRef}>
        {label && (
          <label className="text-xs font-semibold [color:var(--text-secondary)]" >
            {label}
            {required && <span className="ml-0.5 [color:var(--error)]">*</span>}
          </label>
        )}

        {/* Hidden native select for react-hook-form */}
        <select
          ref={el => {
            nativeSelectRef.current = el
            if (typeof ref === 'function') ref(el)
            else if (ref) (ref as React.MutableRefObject<HTMLSelectElement | null>).current = el
          }}
          value={internalValue}
          onChange={e => { setInternalValue(e.target.value); onChange?.(e) }}
          disabled={disabled}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          {...props}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map(o => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
        </select>

        {/* Trigger button */}
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          onClick={() => open ? setOpen(false) : openDropdown()}
          aria-haspopup="listbox"
          aria-expanded={open}
          className="w-full h-11 px-4 text-sm rounded-xl text-left flex items-center transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed relative outline-none [background:var(--form-field)] [padding-right:2.5rem]"
          style={{ border:      `1.5px solid ${borderColor}`, boxShadow, color:       selected ? 'var(--text-primary)' : 'var(--text-secondary)', ...(icon && { paddingLeft: '2.5rem' }) }}
        >
          {icon && (
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 flex [color:var(--text-secondary)]"  aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="flex-1 truncate" style={{ fontStyle: selected ? 'normal' : 'normal' }}>
            {selected?.label ?? placeholder ?? 'Select…'}
          </span>
          <ChevronDown
            size={16}
            className="absolute right-3 top-1/2 pointer-events-none transition-transform duration-200 [color:var(--text-secondary)]"
            style={{ transform: open ? 'translateY(-50%) rotate(180deg)' : 'translateY(-50%) rotate(0deg)' }}
          />
        </button>

        {/* Portal dropdown */}
        {mounted && open && createPortal(dropdown, document.body)}

        {error && (
          <p role="alert" className="text-xs flex items-center gap-1 [color:var(--error)]" >
            {error}
          </p>
        )}
      </div>
    )
  }
)
Select.displayName = 'Select'
