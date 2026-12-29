import type { ReactNode } from 'react'

export const inputCls =
  'w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 ' +
  'outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-tint-md)] ' +
  'disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed'

export const primaryBtnCls =
  'inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[var(--accent-fill)] text-sm font-semibold text-white ' +
  'transition hover:bg-[var(--accent-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] focus-visible:ring-offset-2 ' +
  'disabled:opacity-60 disabled:cursor-not-allowed'

export const secondaryBtnCls =
  'inline-flex items-center justify-center h-10 px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 ' +
  'transition hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed'

export function Field({
  id, label, hint, error, children,
}: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
      {children}
      {/* Inputs point at this with aria-describedby={`${id}-msg`} */}
      {error ? <p id={`${id}-msg`} className="mt-1.5 text-xs text-red-600">{error}</p>
        : hint && <p id={`${id}-msg`} className="mt-1.5 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export function Toggle({
  checked, onChange, label,
}: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-tint-md)] focus-visible:ring-offset-2 ${checked ? 'bg-[var(--accent)]' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}

