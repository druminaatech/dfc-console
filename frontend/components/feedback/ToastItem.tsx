'use client'

import React, { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, Loader2, X, AlertTriangle } from 'lucide-react'
import { Toast, useToastStore } from '@/store/toastStore'
import { COLORS } from '@/lib/colors'

const TOAST_ICONS = {
  success: <CheckCircle2 className="w-5 h-5 text-green-500" />,
  error: <AlertCircle className="w-5 h-5 text-red-500" />,
  warning: <AlertTriangle className="w-5 h-5 text-amber-500" />,
  info: <Info className="w-5 h-5 text-blue-500" />,
  loading: <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />,
}

interface ToastItemProps {
  toast: Toast
}

export function ToastItem({ toast }: ToastItemProps) {
  const { remove } = useToastStore()
  const [isClosing, setIsClosing] = useState(false)
  const [progress, setProgress] = useState(100)
  const [isPaused, setIsPaused] = useState(false)
  const duration = toast.duration ?? (toast.type === 'loading' ? 0 : 4000)

  useEffect(() => {
    if (duration <= 0) return

    const intervalTime = 10
    const step = (intervalTime / duration) * 100
    let interval: NodeJS.Timeout

    if (!isPaused && !isClosing) {
      interval = setInterval(() => {
        setProgress((prev) => {
          if (prev - step <= 0) {
            clearInterval(interval)
            handleClose()
            return 0
          }
          return prev - step
        })
      }, intervalTime)
    }

    return () => clearInterval(interval)
  }, [duration, isPaused, isClosing])

  const handleClose = () => {
    setIsClosing(true)
    setTimeout(() => {
      remove(toast.id)
    }, 300) // matches the transition duration
  }

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={`relative flex items-start w-full max-w-sm p-4 bg-white dark:bg-slate-800 rounded-lg shadow-lg pointer-events-auto border border-slate-100 dark:border-slate-700 transition-all duration-300 transform ${
        isClosing ? 'opacity-0 scale-95 translate-x-8' : 'opacity-100 scale-100 translate-x-0'
      }`}
      role="alert"
      aria-live="assertive"
    >
      <div className="shrink-0 mr-3">{TOAST_ICONS[toast.type]}</div>
      <div className="flex-1 min-w-0 mr-2">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          {toast.title}
        </p>
        {toast.description && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {toast.description}
          </p>
        )}
        {toast.action && (
          <button
            onClick={toast.action.onClick}
            className="mt-2 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        onClick={handleClose}
        className="shrink-0 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
      >
        <X className="w-4 h-4" />
      </button>

      {/* Progress Bar */}
      {duration > 0 && (
        <div className="absolute bottom-0 left-0 w-full h-1 bg-slate-100 dark:bg-slate-700 rounded-b-lg overflow-hidden">
          <div
            className="h-full transition-all duration-100 ease-linear [background:var(--accent)]"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  )
}
