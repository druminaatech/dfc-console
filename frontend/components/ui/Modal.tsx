'use client'
import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

interface ModalProps {
  open: boolean; onClose: () => void; title: string
  children: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl'
  /** Secondary line under the title */
  subtitle?: string
  /** Fixed row below the header, outside the scrolling body */
  tabs?: React.ReactNode
  /** Sticky action bar below the scrolling body */
  footer?: React.ReactNode
  /** Full-screen on mobile, 85vh max on desktop */
  fullScreenMobile?: boolean
  /** No header bar: only a corner close button; the title stays as a screen-reader label */
  bare?: boolean
  /** Below 768px, slides up from the bottom edge instead of floating in the middle */
  sheetOnMobile?: boolean
}
const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-[720px]', '2xl': 'max-w-[900px]' }
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export function Modal({ open, onClose, title, children, size = 'md', subtitle, tabs, footer, fullScreenMobile, bare, sheetOnMobile }: ModalProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  // Keep the latest onClose without re-running the focus effect on every parent render
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const dialog = dialogRef.current
    // Prefer the first control in the body (a field or action) over the Close button
    const target = bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog?.querySelector<HTMLElement>(FOCUSABLE)
    if (!dialog?.contains(document.activeElement)) target?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onCloseRef.current()
      if (e.key !== 'Tab' || !dialog) return
      const items = dialog.querySelectorAll<HTMLElement>(FOCUSABLE)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); opener?.focus() }
  }, [open])

  if (!open) return null
  return (
    <div className={`fixed inset-0 z-50 flex justify-center ${sheetOnMobile ? 'items-end md:items-center md:p-4' : `items-center ${fullScreenMobile ? 'sm:p-4' : 'p-4'}`}`}>
      <div className="absolute inset-0 bg-black/50 dark:bg-black/70" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative shadow-xl w-full ${sizes[size]} flex flex-col ${
          fullScreenMobile ? 'h-full sm:h-auto max-h-full sm:max-h-[90dvh] rounded-none sm:rounded-xl'
            : sheetOnMobile ? 'max-h-[90dvh] rounded-t-2xl md:rounded-xl'
            : 'max-h-[90dvh] rounded-xl'
        } [background:var(--surface)] [border:1px_solid_var(--border)]`}
        
      >
        {bare ? (
          <>
            <h2 id={titleId} className="sr-only">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="absolute right-4 top-4 p-1 rounded cursor-pointer [color:var(--text-muted)]"
              
            ><X size={18} /></button>
          </>
        ) : (
        <div className={`flex items-center justify-between px-6 ${size === '2xl' ? 'py-5' : 'py-4'} [border-bottom:1px_solid_var(--border)]`} >
          <div className="min-w-0">
            <h2 id={titleId} className={`${size === '2xl' ? 'text-xl' : 'text-base'} font-semibold [color:var(--text-primary)]`} >{title}</h2>
            {subtitle && <p className="text-sm truncate [color:var(--text-secondary)]" >{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className={`rounded cursor-pointer ${fullScreenMobile ? 'p-2' : 'p-1'} [color:var(--text-muted)]`}
            
          ><X size={18} /></button>
        </div>
        )}
        {tabs}
        <div ref={bodyRef} className={`overflow-y-auto overflow-x-hidden flex-1 min-h-0 ${size === '2xl' ? 'p-4 md:p-6' : 'p-6'}`}>{children}</div>
        {footer && (
          <div className="flex gap-3 justify-end px-6 py-4 [border-top:1px_solid_var(--border)]" >{footer}</div>
        )}
      </div>
    </div>
  )
}
