'use client'

import React from 'react'
import { useToastStore } from '@/store/toastStore'
import { ToastItem } from './ToastItem'

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const toasts = useToastStore((state) => state.toasts)

  return (
    <>
      {children}
      <div
        className="fixed z-[9999] top-4 right-4 flex flex-col gap-3 pointer-events-none w-full sm:w-auto max-w-sm"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} />
        ))}
      </div>
    </>
  )
}
