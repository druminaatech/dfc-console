'use client'
import React from 'react'
import { Button } from '@/components/ui/Button'
import { Check } from 'lucide-react'

interface PageHeaderProps {
  title: string
  subtitle?: string
  steps?: string[]
  currentStep?: number
  action?: {
    label: string
    onClick: () => void
    icon?: React.ReactNode
  }
}

export function PageHeader({ title, subtitle, steps, currentStep = 0, action }: PageHeaderProps) {
  return (
    <div className="flex items-start justify-between mb-6">
      <div className="flex-1">
        {subtitle && (
          <p className="text-sm [color:var(--text-secondary)]" >{subtitle}</p>
        )}
        {steps && steps.length > 0 && (
          <div className="flex items-center gap-0 mt-3 overflow-x-auto pb-1 [scrollbar-width:none]" >
            {steps.map((s, i) => {
              const done    = i < currentStep
              const active  = i === currentStep
              const pending = i > currentStep
              return (
                <React.Fragment key={i}>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all"
                      style={{
                        background: done ? 'var(--success)' : active ? 'var(--accent-fill)' : 'var(--border)',
                        color: done || active ? '#fff' : 'var(--text-secondary)',
                      }}
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : i + 1}
                    </div>
                    <span
                      className="text-xs hidden sm:inline whitespace-nowrap"
                      style={{
                        color: done ? 'var(--success)' : active ? 'var(--accent)' : 'var(--text-secondary)',
                        fontWeight: active ? 700 : 400,
                      }}
                    >
                      {s}
                    </span>
                  </div>
                  {i < steps.length - 1 && (
                    <div
                      className="h-px w-4 flex-shrink-0 mx-1 transition-all"
                      style={{ background: done ? 'var(--success)' : 'var(--border)' }}
                    />
                  )}
                </React.Fragment>
              )
            })}
          </div>
        )}
      </div>
      {action && (
        action.label === '' && action.icon ? (
          <div
            className="inline-flex items-center justify-center h-9 px-4 rounded-xl font-semibold text-sm text-white cursor-pointer [background:linear-gradient(135deg,_var(--accent-fill),_var(--accent-fill-hover))]"
            
          >
            {action.icon}
          </div>
        ) : (
          <Button onClick={action.onClick} size="sm" className="flex items-center gap-2">
            {action.icon}
            {action.label}
          </Button>
        )
      )}
    </div>
  )
}
