'use client'
import { useAuthStore } from '@/store/authStore'
import type { Permission } from '@/lib/auth.types'

export function useAuth() {
  const user            = useAuthStore((s) => s.user)
  const token           = useAuthStore((s) => s.token)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const hasHydrated     = useAuthStore((s) => s.hasHydrated)
  const login           = useAuthStore((s) => s.login)
  const logout          = useAuthStore((s) => s.logout)
  const hasPermission   = useAuthStore((s) => s.hasPermission)
  const hasRole         = useAuthStore((s) => s.hasRole)

  return { user, token, isAuthenticated, hasHydrated, login, logout, hasPermission, hasRole }
}

export function usePermission(permission: Permission): boolean {
  return useAuthStore((s) => s.hasPermission(permission))
}
