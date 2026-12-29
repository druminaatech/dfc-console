'use client'
import React, { useId } from 'react'
import { Calendar } from 'lucide-react'

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  required?: boolean
  /** Leading icon inside the field */
  icon?: React.ReactNode
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, required, icon, className = '', style, type, ...props }, ref) => {
    const isDate = type === 'date'
    const autoId = useId()
    const id = props.id ?? autoId
    const errorId = `${id}-error`

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={id} className="text-xs font-semibold [color:var(--text-secondary)]" >
            {label}
            {required && <span className="ml-0.5 [color:var(--error)]">*</span>}
          </label>
        )}
        <div className="relative">
          {icon && (
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none flex [color:var(--text-secondary)]"  aria-hidden="true">
              {icon}
            </span>
          )}
          <input
            ref={ref}
            type={type}
            {...props}
            id={id}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : props['aria-describedby']}
            // A focused number field changes its value on mouse-wheel scroll (amount, rate, tenure…): let the page scroll instead
            onWheel={e => { if (type === 'number') e.currentTarget.blur(); props.onWheel?.(e) }}
            className={`h-11 px-4 ${icon ? 'pl-10' : ''} ${isDate ? 'pr-10' : ''} text-sm rounded-xl outline-none transition-all w-full ${className} [background:var(--form-field)] [color:var(--text-primary)] [box-shadow:0_1px_2px_rgba(0,0,0,0.04)]`}
            style={{ border:      `1.5px solid ${error ? 'var(--error)' : 'var(--border)'}`, ...style }}
            onFocus={e => {
              e.currentTarget.style.borderColor = 'var(--accent)'
              e.currentTarget.style.boxShadow   = '0 0 0 3px var(--accent-tint), 0 1px 2px rgba(0,0,0,0.04)'
              props.onFocus?.(e)
            }}
            onBlur={e => {
              e.currentTarget.style.borderColor = error ? 'var(--error)' : 'var(--border)'
              e.currentTarget.style.boxShadow   = '0 1px 2px rgba(0,0,0,0.04)'
              props.onBlur?.(e)
            }}
          />
          {isDate && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <Calendar size={16} className="[color:var(--text-secondary)]" />
            </div>
          )}
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-xs [color:var(--error)]" >{error}</p>
        )}
      </div>
    )
  }
)
Input.displayName = 'Input'
