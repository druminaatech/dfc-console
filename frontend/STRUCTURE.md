# Frontend — Structure

Next.js 16 (App Router) + React + TypeScript + Tailwind CSS + Zustand. Port 3000. Installable as a PWA.
Overview of the whole project: [../STRUCTURE.md](../STRUCTURE.md) · Design system: [docs/brandkit.html](docs/brandkit.html)

---

## 1. Folders

```
frontend/
├── app/           PAGES. Folder path = URL. (auth) and (dashboard) are groups and do NOT appear in the URL
├── components/    reusable pieces of screen (ui/ = basic building blocks, others = per feature)
├── lib/           API calls + pure helper logic (no UI)
├── store/         Zustand stores = app-wide state (logged-in user, master lists, customer draft)
├── hooks/         small React hooks (useAuth, table filters, table export)
├── config/        static app config (lender name/address on documents, page titles)
├── public/        logos, icons, manifest.json + sw.js (PWA / offline)
├── docs/          brandkit.html: design-system reference (colours, type, components); open by double-click
├── next.config.ts, tsconfig.json, eslint.config.mjs, postcss.config.mjs
├── Dockerfile
└── AGENTS.md      notes for AI coding agents
```

---

## 2. How the files connect

```
app/layout.tsx                       root: fonts, theme, PWA, toast provider (wraps every page)
 ├─ app/(auth)/…/page.tsx            pages without the sidebar (login, 2FA, password reset)
 └─ app/(dashboard)/layout.tsx       pages WITH the sidebar:
       │  SessionGuard (not logged in → /login), Sidebar, Topbar, Footer
       │  loads branches / employees / master data into store/appStore.ts
       └─ app/(dashboard)/<area>/…/page.tsx     one screen
            ├─ components/<area>/…  and  components/ui/…
            ├─ store/…  (useAuthStore, useStore, useCustomerDraftStore)
            └─ lib/apiService.ts  e.g. emiApi.collect(...)
                  └─ lib/apiClient.ts   fetch + token + auto refresh
                        └─ lib/api.ts   base URL (NEXT_PUBLIC_API_URL) + endpoint names
                              ▼
                        backend /api/v1/...
```

**Login flow:** `login/page.tsx` → `store/authStore.ts` `login()` → `POST /auth/login`.
The access token and CSRF token are kept in the auth store. The refresh token is an httpOnly cookie,
so JavaScript can't read it. When a call gets 401, `apiClient.refreshAccessToken()` calls
`/auth/refresh` once (shared by all waiting calls) and retries. If that fails, the user goes back to login.

---

## 3. `app/` — pages (URL → file)

| URL | Folder | Screen |
|---|---|---|
| `/` | `app/page.tsx` | Entry, sends you to login or dashboard |
| `/login`, `/setup-2fa` | `(auth)/login`, `(auth)/setup-2fa` | Sign in, set up 2-factor |
| `/forgot-password`, `/reset-password` | `(auth)/…` | Password recovery |
| `/dashboard` | `(dashboard)/dashboard` | Home numbers |
| `/customers/list`, `/add`, `/[id]/details`, `/[id]/edit` | `(dashboard)/customers/…` | Customer list, add wizard (uses `customerDraftStore`), view, edit |
| `/kyc/digilocker` | `(dashboard)/kyc/digilocker` | DigiLocker return page |
| `/loans/list`, `/add`, `/approval`, `/approved`, `/disbursed`, `/documents` | `(dashboard)/loans/…` | Loan list, new loan, approve, approved, disbursed, loan documents |
| `/emi/collection`, `/calendar`, `/payment-methods` | `(dashboard)/emi/…` | Collect EMI, due calendar, payment methods |
| `/employees/list`, `/add` | `(dashboard)/employees/…` | Staff |
| `/master/states`, `cities`, `areas`, `banks`, `branches`, `loan-types` | `(dashboard)/master/…` | Master data (all use `components/MasterPages.tsx`) |
| `/reports/…` (6 reports) | `(dashboard)/reports/…` | All use `components/reports/ReportView.tsx` |
| `/credit-reports` | `(dashboard)/credit-reports` | CIBIL score and PDF report |
| `/settings` | `(dashboard)/settings` | Tabs from `components/settings/*` |
| `/tools/emi-calculator`, `/help` | `(dashboard)/…` | EMI calculator, help / support |
| `/403`, `/offline`, `/session-expired` | `app/…` | Error / status pages |

Special files: `layout.tsx` (wraps child pages), `loading.tsx` (shown while loading), `error.tsx` (shown on crash), `not-found.tsx` (404).

---

## 4. `components/`

| Folder | What |
|---|---|
| `ui/` | Basic building blocks: Button, Input, Select, Modal, ConfirmDialog, StandardTable, DatePicker, Badge, Card, AadhaarField, PhoneVerifyField, PhotoCapture, ExportMenu… **Use these before making new ones.** |
| `layout/` | Sidebar, Topbar, Footer, GlobalSearch, NotificationMenu, AssistantDrawer (chat), PageHeader, profile menu |
| `auth/` | SessionGuard (protects dashboard pages), CodeInput (OTP / 2FA boxes) |
| `customers/` | Customer detail tabs, documents tab and viewer, edit sections, photos |
| `loans/` | LoanFileField (file upload on loan form) |
| `loan-documents/` | Loan agreement + document templates, translations, print modals |
| `emi/` | CollectEmiModal, ReversePaymentModal, TodayEmiList, LoanSearchPicker, LoanSchedule (installment table + phone cards) |
| `reports/` | ReportView (shared by every report page) |
| `settings/` | One component per Settings tab: profile, security, 2FA, login activity, loan policy, SMS, notifications, approvals |
| `feedback/` | Toast messages (`useToast`) |
| `pwa/` | Service worker registration, cookie notice |
| `LoanListView.tsx`, `MasterPages.tsx`, `NotFoundView.tsx` | Shared full-page views |

## 5. `lib/` — logic without UI

| File | What |
|---|---|
| `api.ts` | API base URL + endpoint path names |
| `apiClient.ts` | Low-level fetch: adds token, refreshes on 401, blocks unsafe URLs |
| `apiService.ts` | **One object per backend module** (`loansApi`, `emiApi`, `customersApi`…). Pages call these |
| `auth.types.ts` | User / role / permission types |
| `loanCalc.ts`, `emiCollect.ts`, `disbursement.ts` | Loan and EMI math shown on screen |
| `loanDocuments.ts`, `loanAgreement.ts`, `printDocument.ts`, `paperSize.ts` | Building and printing documents |
| `customerFields.ts`, `customerDetailFields.ts`, `customerDocs.ts`, `idProofs.ts` | Customer form fields and required docs |
| `validation.ts`, `age.ts`, `ifsc.ts`, `codeInput.ts` | Input checks |
| `exportUtils.ts`, `reportHelpers.ts` | Export tables (Excel/PDF), report formatting |
| `storageUtils.ts`, `colors.ts`, `fonts.ts`, `designations.ts` | Misc helpers |
| `*.test.mjs` | Unit tests for the file with the same name |

## 6. `store/` (Zustand)

| File | Holds | Saved in browser? |
|---|---|---|
| `authStore.ts` | Logged-in user, access token, CSRF token, `login/logout/hasPermission` | Yes (persist) |
| `appStore.ts` | Master lists (states, cities, branches, banks, loan types, employees) | No |
| `customerDraftStore.ts` | The "add customer" wizard data, including KYC result | Yes (persist) |
| `toastStore.ts` | Toast messages | No |

`hooks/useAuth.ts` is a short wrapper around `authStore`; use it in components.

---

## 7. Adding a new screen (checklist)

1. Backend endpoint exists? Add a function to the right object in `lib/apiService.ts` (and path in `lib/api.ts` if new).
2. Create `app/(dashboard)/<area>/<name>/page.tsx` — it gets the sidebar and login guard automatically.
3. Build it from `components/ui/*`.
4. Add the link in `components/layout/Sidebar.tsx` and the title in `config/pageTitles.ts`.
5. Hide buttons the user may not use with `useAuth().hasPermission(...)` (the backend checks again).
