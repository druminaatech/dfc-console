import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { apiClient } from '@/lib/apiClient'
import { API_ENDPOINTS } from '@/lib/api'
import type { AuthUser } from '@/lib/auth.types'

interface AuthStore {
  user: AuthUser | null
  token: string | null
  // Session-bound CSRF token for POST /auth/refresh (rotates with the refresh cookie)
  csrfToken: string | null
  isAuthenticated: boolean
  hasHydrated: boolean
  setHasHydrated: (value: boolean) => void
  /** 'ok', '2fa' (send again with a code) or false */
  login: (email: string, password: string, second?: { totpCode?: string; recoveryCode?: string }) => Promise<'ok' | '2fa' | false>
  /** Called after 2FA is turned on so the forced-setup redirect stops */
  markTwoFactorDone: () => void
  logout: () => void
  hasPermission: (permission: string) => boolean
  hasRole: (...roles: string[]) => boolean
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      csrfToken: null,
      isAuthenticated: false,
      hasHydrated: false,
      setHasHydrated: (value) => set({ hasHydrated: value }),

      login: async (email, password, second) => {
        try {
          const response = await apiClient.post<{
            success: boolean
            data: { user: AuthUser; accessToken: string; csrfToken?: string; twoFactorRequired?: boolean }
          }>(API_ENDPOINTS.LOGIN, { email, password, ...second })

          if (response.success && response.data?.twoFactorRequired) return '2fa'
          if (response.success && response.data) {
            const newState = {
              user: response.data.user,
              token: response.data.accessToken,
              csrfToken: response.data.csrfToken ?? null,
              isAuthenticated: true,
              hasHydrated: true,
            }
            set(newState)
            // Persist immediately so rehydration cannot overwrite a fresh login
            try {
              const stored = localStorage.getItem('dada-auth')
              const parsed = stored ? JSON.parse(stored) : { state: {}, version: 0 }
              parsed.state = { ...parsed.state, ...newState }
              localStorage.setItem('dada-auth', JSON.stringify(parsed))
            } catch {}
            return 'ok'
          }
          return false
        } catch (err: any) {
          throw err
        }
      },

      markTwoFactorDone: () => {
        const user = get().user
        if (user) set({ user: { ...user, twoFactorSetupRequired: false } })
      },

      logout: () => {
        const token = get().token
        if (token) {
          apiClient.post(API_ENDPOINTS.LOGOUT, {}, token).catch(() => {})
        }
        set({ user: null, token: null, csrfToken: null, isAuthenticated: false })
        // Customer details must not stay on a shared device: drop the saved form drafts
        for (const k of ['loan-add-draft', 'dada-customer-draft', 'dada-loan-draft']) localStorage.removeItem(k)
      },

      hasPermission: (permission: string) => {
        const { user } = get()
        if (!user) return false
        if (user.role === 'SUPER_ADMIN') return true
        return user.permissions.includes(permission)
      },

      hasRole: (...roles: string[]) => {
        const { user } = get()
        if (!user) return false
        return roles.includes(user.role)
      },
    }),
    {
      name: 'dada-auth',
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true)
      },
    }
  )
)

// Keep the in-memory store (and its persisted copy) in sync with token refreshes
apiClient.setSessionHandlers({
  getCsrfToken: () => useAuthStore.getState().csrfToken,
  onRefreshed: (token, csrfToken) => useAuthStore.setState({ token, csrfToken }),
})
