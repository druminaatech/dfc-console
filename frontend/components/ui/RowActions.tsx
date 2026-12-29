'use client'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Eye, Pencil, MoreVertical } from 'lucide-react'

export interface RowMenuItem {
  label: string
  icon?: ReactNode
  onClick: () => void
  danger?: boolean
  hidden?: boolean
  disabled?: boolean
}

interface Props {
  /** Omit for just the three-dots menu */
  onView?: () => void
  /** Omit to hide Edit entirely (no permission); pass editDisabledReason to show it greyed out */
  onEdit?: () => void
  editDisabledReason?: string
  viewTitle?: string
  editTitle?: string
  items?: RowMenuItem[]
}

const MENU_W = 220
const ROW_H = 36

const iconBtn = 'p-1.5 rounded-lg cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed'

/** View, Edit and a three-dots menu: the same three controls on every list. */
export function RowActions({ onView, onEdit, editDisabledReason, viewTitle = 'View', editTitle = 'Edit', items = [] }: Props) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const visible = items.filter(i => !i.hidden)

  const close = useCallback(() => setPos(null), [])

  const toggle = () => {
    if (pos) return close()
    const r = btnRef.current!.getBoundingClientRect()
    const h = visible.length * ROW_H + 12
    const top = r.bottom + 4 + h > window.innerHeight ? Math.max(r.top - h - 4, 8) : r.bottom + 4
    setPos({ top, left: Math.max(Math.min(r.right - MENU_W, window.innerWidth - MENU_W - 8), 8) })
  }

  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); btnRef.current?.focus() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const els = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
        const i = els.indexOf(document.activeElement as HTMLButtonElement)
        els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [pos, close])

  return (
    <div className="flex gap-1 items-center" onClick={e => e.stopPropagation()}>
      {onView && (
        <button type="button" className={`${iconBtn} [color:#6366f1] hover:[background:rgba(99,102,241,0.1)]`}
          title={viewTitle} aria-label={viewTitle} onClick={onView}>
          <Eye size={15} />
        </button>
      )}

      {(onEdit || editDisabledReason) && (
        <button type="button" className={`${iconBtn} [color:var(--accent)] hover:[background:var(--accent-tint)]`}
          title={editDisabledReason || editTitle} aria-label={editTitle}
          disabled={!onEdit || !!editDisabledReason} onClick={onEdit}>
          <Pencil size={15} />
        </button>
      )}

      {visible.length > 0 && (
        <>
          <button ref={btnRef} type="button" className={`${iconBtn} [color:var(--text-secondary)] hover:[background:var(--hover)]`}
            title="More actions" aria-label="More actions" aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}>
            <MoreVertical size={15} />
          </button>
          {pos && createPortal(
            <div ref={menuRef} role="menu" aria-label="More actions"
              className="fixed z-[1000] rounded-xl border py-1.5 shadow-lg [background:var(--card)] [border-color:var(--border)]"
              style={{ top: pos.top, left: pos.left, width: MENU_W }}>
              {visible.map(it => (
                <button key={it.label} role="menuitem" type="button" disabled={it.disabled}
                  onClick={() => { close(); it.onClick() }}
                  className={`w-full flex items-center gap-2.5 px-3 text-left text-xs font-medium transition-colors hover:[background:var(--hover)] disabled:opacity-40 disabled:cursor-not-allowed ${it.danger ? '[color:var(--error)]' : '[color:var(--text-primary)]'}`}
                  style={{ height: ROW_H }}>
                  {it.icon}
                  {it.label}
                </button>
              ))}
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  )
}
