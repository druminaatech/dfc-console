import API_BASE_URL from './api'

// ── SSRF allowlist — only these origins are permitted for outbound requests ──
const ALLOWED_ORIGINS: string[] = [
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) || '',
  'http://localhost:5000',
  'http://localhost:3000',
].filter(Boolean)

function assertSafeUrl(url: string): void {
  try {
    const parsed = new URL(url)
    // Block private/loopback ranges except explicitly allowed localhost
    const blocked = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|0\.0\.0\.0|169\.254\.|::1|fc00:|fe80:)/
    if (blocked.test(parsed.hostname) && !ALLOWED_ORIGINS.some(o => url.startsWith(o))) {
      throw new Error(`Blocked request to private address: ${parsed.hostname}`)
    }
    const isAllowed = ALLOWED_ORIGINS.some(origin => origin && url.startsWith(origin))
    if (!isAllowed) {
      throw new Error(`Request to disallowed origin blocked: ${parsed.origin}`)
    }
  } catch (e) {
    if (e instanceof TypeError) throw new Error(`Invalid URL: ${url}`)
    throw e
  }
}

interface RequestOptions extends RequestInit {
  token?: string
  skipRefresh?: boolean
}

// Registered by the auth store (avoids a circular import with store/authStore)
interface SessionHandlers {
  getCsrfToken: () => string | null
  onRefreshed: (accessToken: string, csrfToken: string | null) => void
}

class ApiClient {
  private baseURL: string
  private refreshTokenPromise: Promise<string> | null = null
  private session: SessionHandlers | null = null

  constructor(baseURL: string) {
    this.baseURL = baseURL
  }

  setSessionHandlers(handlers: SessionHandlers) {
    this.session = handlers
  }

  private buildURL(endpoint: string): string {
    const url = /^https?:\/\//.test(endpoint)
      ? endpoint
      : `${this.baseURL}${endpoint}`
    assertSafeUrl(url)
    return url
  }

  private getHeaders(token?: string): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    }
    
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
    
    return headers
  }

  /**
   * Single refresh path for the whole app. Concurrent callers share one in-flight
   * request, so the rotating refresh token is never presented twice (reuse detection).
   * A 403 (missing/invalid CSRF token) is treated like any refresh failure → re-login.
   */
  async refreshAccessToken(): Promise<string> {
    if (this.refreshTokenPromise) {
      return this.refreshTokenPromise
    }

    this.refreshTokenPromise = (async () => {
      try {
        // Backend reads refreshToken from httpOnly cookie; X-CSRF-Token proves same-app origin
        const refreshUrl = `${this.baseURL}/auth/refresh`
        assertSafeUrl(refreshUrl)
        const csrfToken = this.session?.getCsrfToken()
        const response = await fetch(refreshUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          },
          credentials: 'include',
        })

        if (!response.ok) throw new Error('Refresh failed')

        const data = await response.json()
        const newAccessToken: string | undefined = data.data?.accessToken
        if (!newAccessToken) throw new Error('Refresh failed')

        this.session?.onRefreshed(newAccessToken, data.data?.csrfToken ?? null)

        return newAccessToken
      } finally {
        this.refreshTokenPromise = null
      }
    })()

    return this.refreshTokenPromise
  }

  async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { token, skipRefresh, ...fetchOptions } = options
    
    const config: RequestInit = {
      ...fetchOptions,
      credentials: 'include',
      headers: {
        ...this.getHeaders(token),
        ...fetchOptions.headers,
      },
    }

    try {
      const response = await fetch(this.buildURL(endpoint), config)
      
      // Signed-in /auth/* routes (sessions, 2FA, profile) refresh like any other; the sign-in flow itself never does
      if (response.status === 401 && !skipRefresh && !/\/auth\/(login|refresh|logout|forgot-password|reset-password)/.test(endpoint)) {
        try {
          const newToken = await this.refreshAccessToken()
          return this.request<T>(endpoint, { ...options, token: newToken, skipRefresh: true })
        } catch (refreshError) {
          if (typeof window !== 'undefined') {
            localStorage.removeItem('dada-auth')
            const isAuthPage = window.location.pathname.includes('/login') || window.location.pathname.includes('/session-expired')
            if (!isAuthPage) {
              window.location.href = '/session-expired'
            }
          }
          throw new Error('Session expired. Please login again.')
        }
      }
      
      if (!response.ok) {
        const error = await response.json().catch(() => ({ message: 'Request failed' }))
        if (response.status === 403 && error?.errors?.code === 'TWO_FACTOR_SETUP_REQUIRED' && typeof window !== 'undefined'
            && !window.location.pathname.startsWith('/setup-2fa')) {
          window.location.href = '/setup-2fa'
        }
        throw Object.assign(new Error(error.message || `HTTP ${response.status}`), { status: response.status, errors: error.errors })
      }

      return await response.json()
    } catch (error) {
      // Only log network-level failures (TypeError = fetch couldn't connect)
      // HTTP errors (4xx/5xx) are intentional and handled by callers
      if (error instanceof TypeError) {
        console.error('Network Error:', error.message)
      }
      throw error
    }
  }

  async get<T>(endpoint: string, token?: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', token })
  }

  async post<T>(endpoint: string, data: unknown, token?: string): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
      token,
    })
  }

  async put<T>(endpoint: string, data: unknown, token?: string): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
      token,
    })
  }

  async delete<T>(endpoint: string, token?: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE', token })
  }

  async uploadFile<T>(endpoint: string, file: File, token?: string): Promise<T> {
    const formData = new FormData()
    formData.append('file', file)

    const headers: HeadersInit = {}
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }

    const uploadUrl = this.buildURL(endpoint) // buildURL already validates
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers,
      body: formData,
    })

    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Upload failed' }))
      throw new Error(error.message || `HTTP ${response.status}`)
    }

    return await response.json()
  }
}

export const apiClient = new ApiClient(API_BASE_URL)
