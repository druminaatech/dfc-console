'use client'
import React from 'react'
import { COLORS } from '@/lib/colors'

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string; error?: string; required?: boolean
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, required, className = '', style, ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label className="text-xs font-semibold [color:var(--text-secondary)]" >
          {label}{required && <span style={{ color: COLORS.orange }} className="ml-0.5">*</span>}
        </label>
      )}
      <textarea ref={ref} {...props} rows={props.rows ?? 3}
        className={`px-4 py-3 text-sm rounded-xl outline-none transition-all resize-none ${className} [background:var(--form-field)] [color:var(--text-primary)] [box-shadow:0_1px_2px_rgba(0,0,0,0.04)]`}
        style={{ border: `1.5px solid ${error ? 'var(--error)' : 'var(--border)'}`, ...style }}
        onFocus={e => {
          e.currentTarget.style.borderColor = 'var(--accent)'
          e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-tint), 0 1px 2px rgba(0,0,0,0.04)'
        }}
        onBlur={e => {
          e.currentTarget.style.borderColor = error ? 'var(--error)' : 'var(--border)'
          e.currentTarget.style.boxShadow = '0 1px 2px rgba(0,0,0,0.04)'
        }}
      />
      {error && <p className="text-xs [color:var(--error)]" >{error}</p>}
    </div>
  )
)
Textarea.displayName = 'Textarea'
