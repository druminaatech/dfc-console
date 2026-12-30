import { API_ENDPOINTS } from './api'
import API_BASE_URL from './api'
import { useAuthStore } from '@/store/authStore'
import { apiClient } from './apiClient'

// ── SSRF allowlist — only these origins are permitted ──
const ALLOWED_ORIGINS: string[] = [
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) || '',
  'http://localhost:5000',
  'http://localhost:3000',
].filter(Boolean)

function assertSafeUrl(url: string): void {
  try {
    const parsed = new URL(url)
    const blocked = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|0\.0\.0\.0|169\.254\.|::1|fc00:|fe80:)/
    if (blocked.test(parsed.hostname) && !ALLOWED_ORIGINS.some(o => url.startsWith(o))) {
      throw new Error(`Blocked request to private address: ${parsed.hostname}`)
    }
    if (!ALLOWED_ORIGINS.some(origin => origin && url.startsWith(origin))) {
      throw new Error(`Request to disallowed origin blocked: ${parsed.origin}`)
    }
  } catch (e) {
    if (e instanceof TypeError) throw new Error(`Invalid URL: ${url}`)
    throw e
  }
}

const getToken = () => useAuthStore.getState().token || ''

// `full` returns the whole body ({ data, meta }) instead of just `data`
const req = async (url: string, options: RequestInit = {}, full = false) => {
  assertSafeUrl(url)
  const token = getToken()
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })

  if (res.status === 401) {
    let newToken: string | null = null
    try {
      // Shared refresh (sends X-CSRF-Token, dedupes concurrent refreshes, updates the store)
      newToken = await apiClient.refreshAccessToken()
    } catch {
      // refresh failed — redirect to login
    }
    if (newToken) {
      // Retry original request once with the new token
      const retryRes = await fetch(url, {
        ...options,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${newToken}`,
          ...options.headers,
        },
      })
      const retryData = await retryRes.json().catch(() => ({}))
      if (!retryRes.ok) throw apiError(retryRes.status, retryData)
      return full ? retryData : retryData.data
    }
    if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
      window.location.href = '/login'
    }
    throw new Error('Session expired. Please login again.')
  }

  const data = await res.json().catch(() => { throw new Error(`Request failed: ${res.status}`) })
  if (!res.ok) throw apiError(res.status, data)
  return full ? data : data.data
}

/** Error carrying the HTTP status and the API's `errors` (per-field problems or a `code`). */
export type ApiError = Error & { status: number; errors?: any }
export function apiError(status: number, body: any): ApiError {
  if (status === 403 && body?.errors?.code === 'TWO_FACTOR_SETUP_REQUIRED' && typeof window !== 'undefined'
      && !window.location.pathname.startsWith('/setup-2fa')) {
    window.location.href = '/setup-2fa'
  }
  return Object.assign(new Error(body?.message || `Request failed: ${status}`), { status, errors: body?.errors })
}
/** Per-field messages from a 400, keyed by field name. */
export const fieldErrors = (e: any): Record<string, string> =>
  Array.isArray(e?.errors) ? Object.fromEntries(e.errors.map((x: any) => [x.field, x.message])) : {}

const toAbsolute = (url: string): string => {
  const absolute = /^https?:\/\//.test(url) ? url : `${API_BASE_URL}${url}`
  assertSafeUrl(absolute)
  return absolute
}

const queryOf = (params?: Record<string, any>) => params ? '?' + new URLSearchParams(
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
).toString() : ''

const get = (url: string, params?: Record<string, any>) => req(`${toAbsolute(url)}${queryOf(params)}`)

/**
 * Every row of a paginated list. The server sends at most 200 rows per request, so a single
 * `limit: 5000` call silently stopped at 200; this keeps asking until the last page.
 * shortcut: loads the whole list into the browser; move search and paging to the server once lists reach tens of thousands.
 */
export async function getEveryPage(url: string, params: Record<string, any> = {}): Promise<any[]> {
  const all: any[] = []
  for (let page = 1; ; page++) {
    const body: any = await req(`${toAbsolute(url)}${queryOf({ ...params, page, limit: 200 })}`, {}, true)
    const rows: any[] = Array.isArray(body?.data) ? body.data : (body?.data?.loans ?? body?.data?.customers ?? body?.data?.users ?? [])
    all.push(...rows)
    if (!rows.length || !body?.meta?.pagination?.hasNext) return all
  }
}

const post = (url: string, body: any) => req(toAbsolute(url), { method: 'POST', body: JSON.stringify(body) })
const put = (url: string, body: any) => req(toAbsolute(url), { method: 'PUT', body: JSON.stringify(body) })
const patch = (url: string, body?: any) => req(toAbsolute(url), { method: 'PATCH', body: body ? JSON.stringify(body) : undefined })
const del = (url: string) => req(toAbsolute(url), { method: 'DELETE' })

const uploadFile = async (url: string, formData: FormData) => {
  const token = getToken()
  const res = await fetch(toAbsolute(url), {
    method: 'POST',
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.message || 'Upload failed')
  return data.data
}

// ── Client error reports (public; the backend never 401s here) ────────────────
export const clientErrorsApi = {
  reportBrokenLink: (path: string, referrer?: string) =>
    post('/client-errors/broken-link', { path, ...(referrer ? { referrer } : {}) }),
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
export const dashboardApi = {
  getSummary: () => get(API_ENDPOINTS.DASHBOARD),
}

// ── Customers ─────────────────────────────────────────────────────────────────
export const customersApi = {
  getAll: (params?: { search?: string; page?: number; limit?: number; branchId?: string }) =>
    get(API_ENDPOINTS.CUSTOMERS, params),
  /** All customers, every page */
  getEvery: (params?: { search?: string; branchId?: string }) => getEveryPage(API_ENDPOINTS.CUSTOMERS, params),
  getById: (id: string) => get(`${API_ENDPOINTS.CUSTOMERS}/${id}`),
  /** Short-lived link to one of this customer's uploaded files */
  documentUrl: (id: string, docId: string) => get(`${API_ENDPOINTS.CUSTOMERS}/${id}/documents/${docId}/url`),
  uploadDocument: (id: string, formData: FormData) => uploadFile(`${API_ENDPOINTS.CUSTOMERS}/${id}/documents`, formData),
  create: (data: any) => post(API_ENDPOINTS.CUSTOMERS, data),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.CUSTOMERS}/${id}`, data),
  delete: (id: string) => del(`${API_ENDPOINTS.CUSTOMERS}/${id}`),
}

// ── Loans ─────────────────────────────────────────────────────────────────────
export const loansApi = {
  getAll: (params?: { search?: string; status?: string; customerId?: string; branchId?: string; page?: number; limit?: number }) =>
    get(API_ENDPOINTS.LOANS, params),
  /** All loans matching the filters, every page */
  getEvery: (params?: { search?: string; status?: string; customerId?: string; branchId?: string }) => getEveryPage(API_ENDPOINTS.LOANS, params),
  getById: (id: string) => get(`${API_ENDPOINTS.LOANS}/${id}`),
  create: (data: any) => post(API_ENDPOINTS.LOANS, data),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.LOANS}/${id}`, data),
  delete: (id: string) => del(`${API_ENDPOINTS.LOANS}/${id}`),
  submit: (id: string) => post(`${API_ENDPOINTS.LOANS}/${id}/submit`, {}),
  approve: (id: string) => post(`${API_ENDPOINTS.LOANS}/${id}/approve`, {}),
  reject: (id: string, data?: any) => post(`${API_ENDPOINTS.LOANS}/${id}/reject`, data ?? {}),
  /** Suggested next Loan ID, and a live check that a typed one is free (exceptId: the loan being edited) */
  nextId: (): Promise<{ loanNo: string }> => get(`${API_ENDPOINTS.LOANS}/next-id`),  requestChanges: (id: string, reason: string) => post(`${API_ENDPOINTS.LOANS}/${id}/request-changes`, { reason }),
  markDisbursementPending: (id: string) => post(`${API_ENDPOINTS.LOANS}/${id}/disbursement-pending`, {}),
  disburse: (id: string, data: any) => post(`${API_ENDPOINTS.LOANS}/${id}/disburse`, data),
  foreclosureQuote: (id: string) => get(`${API_ENDPOINTS.LOANS}/${id}/foreclosure-quote`),
  foreclose: (id: string, data: { paymentMode: string; expectedTotal: number; transactionId?: string; remarks?: string }) =>
    post(`${API_ENDPOINTS.LOANS}/${id}/foreclose`, data),
  requestWriteOff: (id: string, reason: string) => post(`${API_ENDPOINTS.LOANS}/${id}/write-off/request`, { reason }),
  approveWriteOff: (id: string) => post(`${API_ENDPOINTS.LOANS}/${id}/write-off/approve`, {}),
  rejectWriteOff: (id: string, reason: string) => post(`${API_ENDPOINTS.LOANS}/${id}/write-off/reject`, { reason }),
  releaseCollateral: (id: string, data: { releasedTo: string; note?: string }) =>
    post(`${API_ENDPOINTS.LOANS}/${id}/collateral/release`, data),
}

// ── EMI ───────────────────────────────────────────────────────────────────────
export const emiApi = {
  getByLoan: (loanId: string) => get(`${API_ENDPOINTS.EMI}/loan/${loanId}`),
  /** Make the key once per form and reuse it for retries, so a lost response cannot save the payment twice. */
  collect: (id: string, data: any, idempotencyKey: string) => req(toAbsolute(`${API_ENDPOINTS.EMI}/${id}/collect`), {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'X-Idempotency-Key': idempotencyKey },
  }),
  reversePayment: (paymentId: string, reason: string) => post(`${API_ENDPOINTS.EMI}/payments/${paymentId}/reverse`, { reason }),
  waiveLateFee: (id: string, note: string) => post(`${API_ENDPOINTS.EMI}/${id}/waive-late-fee`, { note }),
  getOverdue: (params?: { page?: number; limit?: number }) =>
    get(`${API_ENDPOINTS.EMI}/overdue`, params),
  getCalendar: (params: { month: number; year: number; loanId?: string }) =>
    get(`${API_ENDPOINTS.EMI}/calendar`, params),
  getReceipt: (paymentId: string) => get(`${API_ENDPOINTS.EMI}/payments/${paymentId}/receipt`),
  resendReceipt: (paymentId: string) => post(`${API_ENDPOINTS.EMI}/payments/${paymentId}/receipt/resend`, {}),
  downloadReceiptUrl: (paymentId: string) => `${API_BASE_URL}${API_ENDPOINTS.EMI}/payments/${paymentId}/receipt/pdf`,
  getToday: () => get(`${API_ENDPOINTS.EMI}/today`),
  listPayments: (params?: { from?: string; to?: string; mode?: string; all?: string }) => get(`${API_ENDPOINTS.EMI}/payments`, params),
  /** Saves the receipt PDF to the user's device. Throws if it cannot be fetched. */
  downloadReceipt: async (paymentId: string) => {
    const res = await fetch(emiApi.downloadReceiptUrl(paymentId), {
      headers: { Authorization: `Bearer ${getToken()}` },
      credentials: 'include',
    })
    if (!res.ok) throw new Error('Could not fetch receipt PDF')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await res.blob())
    a.download = `receipt-${paymentId}.pdf`
    a.click()
    URL.revokeObjectURL(a.href)
  },
}

// ── Employees ─────────────────────────────────────────────────────────────────
const uploadFormData = async (url: string, formData: FormData, method = 'POST') => {
  const token = getToken()
  const res = await fetch(toAbsolute(url), {
    method,
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.message || 'Request failed')
  return data.data
}

export const profileApi = {
  me: () => get('/auth/profile'),
  mine: () => get('/profile-requests/mine'),
  submit: (formData: FormData) => uploadFormData('/profile-requests', formData, 'POST'),
  pending: () => get('/profile-requests'),
  approve: (id: string) => post(`/profile-requests/${id}/approve`, {}),
  reject: (id: string, reason?: string) => post(`/profile-requests/${id}/reject`, { reason }),
  sendPhoneOtp: (phone: string) => post('/profile-requests/phone-otp', { phone }),
  verifyPhoneOtp: (phone: string, otp: string) => post('/profile-requests/phone-otp/verify', { phone, otp }),
  /** Pending photos need the bearer token, so they are fetched as a blob. Revoke the URL when done. */
  photoObjectUrl: async (path: string) => {
    const url = toAbsolute(path)
    const fetchIt = (token: string) => fetch(url, { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {} })
    let res = await fetchIt(getToken())
    if (res.status === 401) res = await fetchIt(await apiClient.refreshAccessToken())
    if (!res.ok) throw new Error('Could not load the photo')
    return URL.createObjectURL(await res.blob())
  },
}

export const employeesApi = {
  getAll: (params?: { search?: string; page?: number; limit?: number }) =>
    get(API_ENDPOINTS.EMPLOYEES, params),
  /** All staff, every page */
  getEvery: (params?: { search?: string }) => getEveryPage(API_ENDPOINTS.EMPLOYEES, params),
  getNextCode: () => get(`${API_ENDPOINTS.EMPLOYEES}/next-code`),
  getById: (id: string) => get(`${API_ENDPOINTS.EMPLOYEES}/${id}`),
  create: (data: any) => post(API_ENDPOINTS.EMPLOYEES, data),
  createWithPhoto: (formData: FormData) => uploadFormData(API_ENDPOINTS.EMPLOYEES, formData, 'POST'),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.EMPLOYEES}/${id}`, data),
  updateWithPhoto: (id: string, formData: FormData) => uploadFormData(`${API_ENDPOINTS.EMPLOYEES}/${id}`, formData, 'PUT'),
  toggleStatus: (id: string) => patch(`${API_ENDPOINTS.EMPLOYEES}/${id}/toggle`),
  revealAadhaar: (id: string) => get(`${API_ENDPOINTS.EMPLOYEES}/${id}/aadhaar`),
  delete: (id: string) => del(`${API_ENDPOINTS.EMPLOYEES}/${id}`),
  resendCredentials: (id: string, channel?: 'email' | 'whatsapp' | 'sms') =>
    post(`${API_ENDPOINTS.EMPLOYEES}/${id}/resend-credentials`, channel ? { channel } : {}),
}

export const smsOtpApi = {
  send: (phone: string) => post('/sms/otp/send', { phone }),
  verify: (phone: string, otp: string) => post('/sms/otp/verify', { phone, otp }),
  /** Has this staff user already verified this number in the last hour? */
  status: (phone: string): Promise<{ verified: boolean }> => get('/sms/otp/status', { phone }),
}

// ── Branches ──────────────────────────────────────────────────────────────────
export const branchesApi = {
  getAll: (params?: { search?: string }) => get(API_ENDPOINTS.BRANCHES, params),
  getById: (id: string) => get(`${API_ENDPOINTS.BRANCHES}/${id}`),
  create: (data: any) => post(API_ENDPOINTS.BRANCHES, data),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.BRANCHES}/${id}`, data),
  delete: (id: string) => del(`${API_ENDPOINTS.BRANCHES}/${id}`),
}

// ── Master Data ───────────────────────────────────────────────────────────────
export const masterApi = {
  getStates: () => get(`${API_ENDPOINTS.MASTER}/states`),
  createState: (data: any) => post(`${API_ENDPOINTS.MASTER}/states`, data),
  updateState: (id: string, data: any) => put(`${API_ENDPOINTS.MASTER}/states/${id}`, data),
  deleteState: (id: string) => del(`${API_ENDPOINTS.MASTER}/states/${id}`),

  getCities: (params?: { stateId?: string }) => get(`${API_ENDPOINTS.MASTER}/cities`, params),
  createCity: (data: any) => post(`${API_ENDPOINTS.MASTER}/cities`, data),
  updateCity: (id: string, data: any) => put(`${API_ENDPOINTS.MASTER}/cities/${id}`, data),
  deleteCity: (id: string) => del(`${API_ENDPOINTS.MASTER}/cities/${id}`),

  getAreas: (params?: { cityId?: string }) => get(`${API_ENDPOINTS.MASTER}/areas`, params),
  createArea: (data: any) => post(`${API_ENDPOINTS.MASTER}/areas`, data),
  updateArea: (id: string, data: any) => put(`${API_ENDPOINTS.MASTER}/areas/${id}`, data),
  deleteArea: (id: string) => del(`${API_ENDPOINTS.MASTER}/areas/${id}`),

  getBanks: () => get(`${API_ENDPOINTS.MASTER}/banks`),
  createBank: (data: any) => post(`${API_ENDPOINTS.MASTER}/banks`, data),
  updateBank: (id: string, data: any) => put(`${API_ENDPOINTS.MASTER}/banks/${id}`, data),
  deleteBank: (id: string) => del(`${API_ENDPOINTS.MASTER}/banks/${id}`),

  getLoanTypes: () => get(`${API_ENDPOINTS.MASTER}/loan-types`),
  createLoanType: (data: any) => post(`${API_ENDPOINTS.MASTER}/loan-types`, data),
  updateLoanType: (id: string, data: any) => put(`${API_ENDPOINTS.MASTER}/loan-types/${id}`, data),
  deleteLoanType: (id: string) => del(`${API_ENDPOINTS.MASTER}/loan-types/${id}`),
}

// ── Guarantors ────────────────────────────────────────────────────────────────
export const guarantorsApi = {
  getByCustomer: (customerId: string) => get(`${API_ENDPOINTS.GUARANTORS}/customer/${customerId}`),
  getByLoan: (loanId: string) => get(`${API_ENDPOINTS.GUARANTORS}/loan/${loanId}`),
  create: (data: any) => post(API_ENDPOINTS.GUARANTORS, data),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.GUARANTORS}/${id}`, data),
  delete: (id: string) => del(`${API_ENDPOINTS.GUARANTORS}/${id}`),
}

// ── Nominees ──────────────────────────────────────────────────────────────────
export const nomineesApi = {
  getByCustomer: (customerId: string) => get(`${API_ENDPOINTS.NOMINEES}/customer/${customerId}`),
  getByLoan: (loanId: string) => get(`${API_ENDPOINTS.NOMINEES}/loan/${loanId}`),
  create: (data: any) => post(API_ENDPOINTS.NOMINEES, data),
  update: (id: string, data: any) => put(`${API_ENDPOINTS.NOMINEES}/${id}`, data),
  delete: (id: string) => del(`${API_ENDPOINTS.NOMINEES}/${id}`),
}

// Security deposit / receiver documents (5 MB, JPEG/PNG/PDF), for a loan draft or for an existing loan
const uploadLoanFile = (url: string, kind: string, file: File, onProgress?: (pct: number) => void): Promise<any> =>
  new Promise((resolve, reject) => {
    const fd = new FormData()
    fd.append('kind', kind)
    fd.append('file', file)
    const token = getToken()
    const xhr = new XMLHttpRequest()
    xhr.open('POST', toAbsolute(url))
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    if (onProgress) xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)) }
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) resolve(data.data)
        else reject(new Error(data.message || 'Upload failed'))
      } catch { reject(new Error('Upload failed')) }
    }
    xhr.onerror = () => reject(new Error('Network error during upload'))
    xhr.send(fd)
  })

export const loanDraftsApi = {
  create: (customerId: string) => post(API_ENDPOINTS.LOAN_DRAFTS, { customerId }),
  list: (customerId?: string) => get(API_ENDPOINTS.LOAN_DRAFTS, customerId ? { customerId } : undefined),
  get: (id: string) => get(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}`),
  save: (id: string, values: Record<string, any>) => put(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}`, { values }),
  remove: (id: string) => del(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}`),
  submit: (id: string, terms: { termsLanguage: string; termsVersion?: string }) => post(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}/submit`, { termsAccepted: true, ...terms }),
  uploadFile: (id: string, kind: string, file: File, onProgress?: (pct: number) => void) => uploadLoanFile(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}/documents`, kind, file, onProgress),
  deleteFile: (id: string, docId: string) => del(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}/documents/${docId}`),
  fileUrl: (id: string, docId: string) => get(`${API_ENDPOINTS.LOAN_DRAFTS}/${id}/documents/${docId}/url`),
}

export const loanFilesApi = {
  upload: (loanId: string, kind: string, file: File, onProgress?: (pct: number) => void) => uploadLoanFile(`${API_ENDPOINTS.LOANS}/${loanId}/documents`, kind, file, onProgress),
  remove: (loanId: string, docId: string) => del(`${API_ENDPOINTS.LOANS}/${loanId}/documents/${docId}`),
  url: (loanId: string, docId: string) => get(`${API_ENDPOINTS.LOANS}/${loanId}/documents/${docId}/url`),
}

// ── Reports ───────────────────────────────────────────────────────────────────
export const reportsApi = {
  getTransactionHistory: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/transaction-history`, params),
  getCashReconciliation: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/cash-reconciliation`, params),
  getOutstanding: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/outstanding`, params),
  getPortfolioAtRisk: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/portfolio-at-risk`, params),
  getIncome: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/income`, params),
  getDisbursements: (params?: any) => get(`${API_ENDPOINTS.REPORTS}/disbursements`, params),
}

// ── CIBIL credit reports ──────────────────────────────────────────────────────
export type CibilReport = {
  id: string; status: 'PENDING' | 'SUCCESS' | 'NOT_FOUND' | 'FAILED'; score: number | null; errorCode: string | null
  createdAt: string; hasPdf: boolean; requester: { name: string }; customer?: { id: string; name: string; appNo: string }
}
export const creditReportsApi = {
  recent: (): Promise<CibilReport[]> => get(API_ENDPOINTS.CREDIT_REPORTS),
  forCustomer: (customerId: string): Promise<CibilReport[]> => get(`${API_ENDPOINTS.CREDIT_REPORTS}/customer/${customerId}`),
  // A bureau enquiry: a double click repeats the key, so the server answers once
  fetch: (customerId: string, data: {
    name: string; pan: string; mobile: string; gender: 'male' | 'female'; userEmail?: string; consent: 'Y'; consentVersion: string
  }, idempotencyKey: string): Promise<CibilReport> => req(toAbsolute(`${API_ENDPOINTS.CREDIT_REPORTS}/customer/${customerId}`), {
    method: 'POST', body: JSON.stringify(data), headers: { 'X-Idempotency-Key': idempotencyKey },
  }),
  pdfLink: (id: string): Promise<{ url: string; expiresIn: number }> => get(`${API_ENDPOINTS.CREDIT_REPORTS}/${id}/pdf`),
}

// ── Notifications ─────────────────────────────────────────────────────────────
export const notificationsApi = {
  getMyNotifications: (params?: any) => get(`${API_ENDPOINTS.NOTIFICATIONS}/me`, params),
  markRead: (id: string) => patch(`${API_ENDPOINTS.NOTIFICATIONS}/me/${id}/read`),
  markAllRead: () => patch(`${API_ENDPOINTS.NOTIFICATIONS}/me/read-all`),
  sendEmail: (data: any) => post(`${API_ENDPOINTS.NOTIFICATIONS}/send-email`, data),
}

// ── Settings ──────────────────────────────────────────────────────────────────
export const settingsApi = {
  get: () => get(API_ENDPOINTS.SETTINGS),
  update: (data: any) => put(API_ENDPOINTS.SETTINGS, data),
  /** Creates a change request; another admin must approve it */
  saveMany: (settings: { key: string; value: string; description?: string }[]) =>
    post(`${API_ENDPOINTS.SETTINGS}/bulk`, { settings }),
  changeRequests: (status?: string) => get(`${API_ENDPOINTS.SETTINGS}/change-requests`, { status }),
  approveChange: (id: string, password: string) => post(`${API_ENDPOINTS.SETTINGS}/change-requests/${id}/approve`, { password }),
  rejectChange: (id: string, reason?: string) => post(`${API_ENDPOINTS.SETTINGS}/change-requests/${id}/reject`, { reason }),
  cancelChange: (id: string) => post(`${API_ENDPOINTS.SETTINGS}/change-requests/${id}/cancel`, {}),
  previewStartDate: (startDate: string, graceDays: string) => get(`${API_ENDPOINTS.SETTINGS}/late-fee/preview`, { startDate, graceDays }),
}

// ── My account security (sessions, sign-ins, 2FA) ───────────────────────────
export const accountSecurityApi = {
  sessions: () => get('/auth/sessions/mine'),
  revokeSession: (id: string) => del(`/auth/sessions/${id}`),
  revokeOthers: () => post('/auth/sessions/revoke-others', {}),
  logins: (limit = 20) => get('/auth/logins/mine', { limit }),
  changePassword: (currentPassword: string, newPassword: string) => post('/auth/change-password', { currentPassword, newPassword }),
  twoFactorStatus: () => get('/auth/2fa/status'),
  twoFactorSetup: () => post('/auth/2fa/setup', {}),
  twoFactorEnable: (code: string) => post('/auth/2fa/enable', { code }),
  regenerateRecoveryCodes: (password: string, code: string) => post('/auth/2fa/recovery-codes/regenerate', { password, code }),
  twoFactorDisable: (password: string, code: string) => post('/auth/2fa/disable', { password, code }),
  notificationPrefs: () => get('/me/notification-prefs'),
  saveNotificationPrefs: (prefs: Record<string, boolean>) => put('/me/notification-prefs', prefs),
}

// ── Login activity (security.view / security.manage) ────────────────────────
export const securityAdminApi = {
  summary: () => get('/admin/summary'),
  /** Returns { data, meta } because the list is paginated */
  logins: (params: { page?: number; success?: string; from?: string; to?: string }) =>
    req(`${toAbsolute('/admin/logins')}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`, {}, true),
  login: (id: string) => get(`/admin/logins/${id}`),
  suspicious: () => get('/admin/logins/suspicious'),
  activeSessions: () => get('/admin/sessions/active'),
  forceLogout: (userId: string) => post(`/admin/users/${userId}/force-logout`, {}),
}

// ── Support ──────────────────────────────────────────────────────────────────
export const supportApi = {
  submitTicket: (data: any) => post(API_ENDPOINTS.SUPPORT, data),
  getMyTickets: (params?: { status?: string; priority?: string; page?: number; limit?: number }) =>
    get(`${API_ENDPOINTS.SUPPORT}/my`, params),
  sendTechTeamChat: (data: { name: string; email: string; issue: string; screenshot?: string; messages: { from: string; text: string }[] }) =>
    post(`${API_ENDPOINTS.SUPPORT}/tech-team`, data),
}

// ── Chat ─────────────────────────────────────────────────────────────────────
export const chatApi = {
  getHistory: () => get(`${API_ENDPOINTS.CHAT}/history`),
  sendMessage: (content: string) => post(`${API_ENDPOINTS.CHAT}/message`, { content }),
  clearHistory: () => del(`${API_ENDPOINTS.CHAT}/history`),
}

// ── Audit Logs ────────────────────────────────────────────────────────────────
export const auditApi = {
  getAll: (params?: any) => get(API_ENDPOINTS.AUDIT_LOGS, params),
}

// ── Loan Documents ────────────────────────────────────────────────────────────
export const loanDocumentsApi = {
  getLoanData: (loanId: string) => get(`${API_ENDPOINTS.LOAN_DOCUMENTS}/${loanId}/data`),
  getCharges: (category?: string) => get(`${API_ENDPOINTS.LOAN_DOCUMENTS}/charges${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  logAction: (loanId: string, data: { docType: string; language: string; action: string; customerId?: string }) =>
    post(`${API_ENDPOINTS.LOAN_DOCUMENTS}/${loanId}/log`, data),
  getHistory: (loanId: string) => get(`${API_ENDPOINTS.LOAN_DOCUMENTS}/${loanId}/history`),
  saveToVault: (loanId: string, data: { docType: string; language: string; version?: string; docNo?: string; customerId?: string }) =>
    post(`${API_ENDPOINTS.LOAN_DOCUMENTS}/${loanId}/vault`, data),
  saveVerification: (loanId: string, data: Record<string, unknown>) =>
    put(`${API_ENDPOINTS.LOAN_DOCUMENTS}/${loanId}/verification`, data),
}

// ── Customer Drafts ───────────────────────────────────────────────────────────
export const digilockerApi = {
  createSession: (data: { draftId: string; redirectUrl: string; consentVersion: string; newUser: boolean }) =>
    post('/digilocker/sessions', data),
  status: (sessionId: string) => get(`/digilocker/sessions/${sessionId}/status`),
  review: (sessionId: string) => get(`/digilocker/sessions/${sessionId}/review`),
  /** Staff checked the details: the server saves them and marks KYC verified */
  confirm: (sessionId: string, mismatchChecked: boolean) =>
    post(`/digilocker/sessions/${sessionId}/confirm`, { mismatchChecked }),
}

export const customerDraftsApi = {
  create: () => post(API_ENDPOINTS.CUSTOMER_DRAFTS, {}),
  list: () => get(API_ENDPOINTS.CUSTOMER_DRAFTS),
  checkMobile: (mobile: string): Promise<{ taken: boolean; message: string | null }> =>
    get(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/check-mobile`, { mobile }),
  remove: (draftId: string) => del(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}`),
  get: (draftId: string) => get(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}`),
  revealAadhaar: (draftId: string): Promise<{ aadhaar: string }> => get(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/aadhaar`),
  saveStep: (draftId: string, step: number, data: any) =>
    req(toAbsolute(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/step/${step}`), { method: 'PUT', body: JSON.stringify(data) }),
  uploadPhoto: (draftId: string, formData: FormData): Promise<any> => {
    return new Promise((resolve, reject) => {
      const token = getToken()
      const xhr = new XMLHttpRequest()
      xhr.open('POST', toAbsolute(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/photo`))
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText)
          if (xhr.status >= 200 && xhr.status < 300) resolve(data.data)
          else reject(new Error(data.message || 'Upload failed'))
        } catch { reject(new Error('Upload failed')) }
      }
      xhr.onerror = () => reject(new Error('Network error'))
      xhr.send(formData)
    })
  },
  uploadDocument: (draftId: string, formData: FormData, onProgress?: (pct: number) => void): Promise<any> => {
    return new Promise((resolve, reject) => {
      const token = getToken()
      const xhr = new XMLHttpRequest()
      xhr.open('POST', toAbsolute(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/documents`))
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      if (onProgress) {
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
        }
      }
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText)
          if (xhr.status >= 200 && xhr.status < 300) resolve(data.data)
          else reject(new Error(data.message || 'Upload failed'))
        } catch { reject(new Error('Upload failed')) }
      }
      xhr.onerror = () => reject(new Error('Network error'))
      xhr.send(formData)
    })
  },
  deleteDocument: (draftId: string, documentId: string) =>
    del(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/documents/${documentId}`),
  /** Short-lived link to a file uploaded to this draft (for the review page preview) */
  documentUrl: (draftId: string, documentId: string) => get(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/documents/${documentId}/url`),
  getPreview: (draftId: string) => get(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/preview`),
  submit: (draftId: string) => req(toAbsolute(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}/submit`), {
    method: 'POST',
    body: JSON.stringify({}),
    headers: { 'X-Idempotency-Key': `submit-${draftId}` },
  }),
  cancel: (draftId: string) => del(`${API_ENDPOINTS.CUSTOMER_DRAFTS}/${draftId}`),
}
