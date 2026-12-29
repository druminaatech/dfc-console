import { create } from 'zustand'
import { ReactNode } from 'react'
import React from 'react'

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading'

export interface ToastOptions {
  duration?: number
  description?: ReactNode
  action?: {
    label: string
    onClick: () => void
  }
}

export interface Toast {
  id: string
  type: ToastType
  title: string
  description?: ReactNode
  duration?: number
  action?: {
    label: string
    onClick: () => void
  }
}

interface ToastStore {
  toasts: Toast[]
  add: (toast: Omit<Toast, 'id'> & { id?: string }) => string
  update: (id: string, toast: Partial<Toast>) => void
  remove: (id: string) => void
  clear: () => void
}

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  add: (toast) => {
    const id = toast.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`
    // Prevent duplicate exact toasts
    if (get().toasts.some((t) => t.title === toast.title && t.type === toast.type)) {
      return id
    }

    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }))
    return id
  },
  update: (id, updatedToast) => {
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, ...updatedToast } : t)),
    }))
  },
  remove: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}))

function parseOptions(messageOrOptions?: ReactNode | ToastOptions, duration?: number): ToastOptions {
  if (typeof messageOrOptions === 'string' || React.isValidElement(messageOrOptions)) {
    return { description: messageOrOptions as ReactNode, duration }
  }
  return (messageOrOptions as ToastOptions) || {}
}

export const toast = {
  success: (title: string, messageOrOptions?: ReactNode | ToastOptions, duration?: number) =>
    useToastStore.getState().add({ type: 'success', title, ...parseOptions(messageOrOptions, duration) }),
  error: (title: string, messageOrOptions?: ReactNode | ToastOptions, duration?: number) =>
    useToastStore.getState().add({ type: 'error', title, ...parseOptions(messageOrOptions, duration) }),
  warning: (title: string, messageOrOptions?: ReactNode | ToastOptions, duration?: number) =>
    useToastStore.getState().add({ type: 'warning', title, ...parseOptions(messageOrOptions, duration) }),
  info: (title: string, messageOrOptions?: ReactNode | ToastOptions, duration?: number) =>
    useToastStore.getState().add({ type: 'info', title, ...parseOptions(messageOrOptions, duration) }),
  loading: (title: string, messageOrOptions?: ReactNode | ToastOptions) =>
    useToastStore.getState().add({ type: 'loading', title, duration: 0, ...parseOptions(messageOrOptions) }), // 0 means no auto-dismiss
  dismiss: (id: string) => useToastStore.getState().remove(id),
  clearAll: () => useToastStore.getState().clear(),
  update: (id: string, options: Partial<Toast>) =>
    useToastStore.getState().update(id, options),
  promise: async <T>(
    promise: Promise<T>,
    messages: {
      loading: string
      success: string | ((data: T) => string)
      error: string | ((err: any) => string)
    }
  ) => {
    const id = toast.loading(messages.loading)
    try {
      const data = await promise
      const successMessage =
        typeof messages.success === 'function' ? messages.success(data) : messages.success
      toast.update(id, { type: 'success', title: successMessage, duration: 4000 })
      return data
    } catch (error) {
      const errorMessage =
        typeof messages.error === 'function' ? messages.error(error) : messages.error
      toast.update(id, { type: 'error', title: errorMessage, duration: 5000 })
      throw error
    }
  },
}
