# Backend — Structure

Node.js (ES modules) + Express + Prisma + PostgreSQL + Redis. Port 5000. All routes live under `/api/v1`.
Overview of the whole project: [../STRUCTURE.md](../STRUCTURE.md)

---

## 1. Folders

```
backend/
├── prisma/            database: schema, migrations, seed scripts
├── src/
│   ├── server.js      START HERE: connects DB, starts HTTP server + background jobs, clean shutdown
│   ├── app.js         builds the Express app: middleware order + every route mount
│   ├── config/        settings and shared clients (DB, Redis, S3, permissions)
│   ├── middlewares/   code that runs before route handlers (auth, CSRF, validation…)
│   ├── modules/       one folder per feature (loans, emi, customers…)
│   ├── services/      shared services used by many modules (email, receipts, file storage)
│   ├── utils/         small helpers (errors, responses, money math, dates, encryption)
│   └── validators/    zod input schemas shared by routes
├── uploads/           local files when S3 is not set (customers/ and receipts/ are NOT public)
├── docs/              Aadhaar KYC setup, SMS, credit score notes
├── .env / .env.example
└── SECURITY.md
```

---

## 2. How the files connect

```
server.js
  ├─ config/env.js            reads .env ONCE; every other file imports config from here
  ├─ config/database.js       one Prisma client for the whole app
  ├─ app.js
  │    ├─ middlewares (in this order):
  │    │    request id → helmet (security headers) → CORS → compression → logging (pino)
  │    │    → cookies → JSON body (10 KB limit) → verifyOrigin (CSRF) → rate limit
  │    ├─ /health/live, /health/ready   (ready also checks DB + Redis)
  │    ├─ /api-docs                     Swagger, not in production
  │    ├─ /api/v1/<name>  →  modules/<name>/<name>.routes.js
  │    ├─ /uploads                      static files (receipts/ and customers/ blocked)
  │    └─ 404 handler → errorHandler
  └─ background jobs, started after the server listens:
       reminders, receipt worker, SMS worker, draft cleanup, overdue sweep, login-event cleanup
```

Inside one module the chain is always the same:

```
<name>.routes.js      URL + method → authenticateUser → requirePermission(...) → validate(schema) → controller
<name>.controller.js  reads req (params, body, user), calls the service, returns ApiResponse.success(...)
<name>.service.js     the business rules + Prisma queries. Throws AppError for "expected" errors
```

Small modules skip the controller and put handlers straight in the routes file.
Errors thrown anywhere end up in `middlewares/errorHandler.js`, which sends one standard JSON shape.

---

## 3. `prisma/` — database

| File | What | When to touch |
|---|---|---|
| `schema.prisma` | Every table (model), column, enum, relation | Adding/changing data |
| `migrations/` | SQL history (36 migrations) — generated, never edit by hand | Created by `npm run prisma:migrate` |
| `seed.js` | Master data + default users (superadmin, admin, manager, loanofficer, accountant, agent, viewer @dadafinance.com). Passwords from `SEED_*_PASSWORD` | `npm run prisma:seed` |
| `seed-test.js` / `seed-test-cleanup.js` | Bulk fake data (`@test-batch.local`) and its removal | Load testing / demos |
| `seed-sms-templates.js`, `seed-sms-dummy.js` | SMS template rows / sample SMS data | SMS setup |

---

## 4. `src/config/`

| File | Why |
|---|---|
| `env.js` | The only place that reads `process.env`. Validates and exports one `config` object |
| `database.js` | Prisma client (shared) |
| `redis.js` | Redis client (rate limits, OTP limits, idempotency, BullMQ queues) |
| `s3.js` | S3 client for file storage |
| `permissions.js` | List of permissions and which role gets which — used by `requirePermission` |
| `swagger.js` | API docs at `/api-docs` |

## 5. `src/middlewares/`

| File | What it does |
|---|---|
| `auth.js` | `authenticateUser` (checks JWT), `requirePermission`, `requireRole` |
| `csrf.js` | `verifyOrigin` blocks unsafe requests from unknown sites; CSRF token for `/auth/refresh` |
| `security.js` | Helmet + CORS options |
| `validate.js` | Runs a zod schema on body / query / params, returns 400 on bad input |
| `idempotency.js` | Stops a double-click from saving a payment twice (`Idempotency-Key` header) |
| `upload.js` | File upload limits (the real file-type check is `utils/fileType.js`) |
| `contentType.js` | Content-type guard |
| `errorHandler.js` | Turns any error into a safe JSON response |

## 6. `src/services/` (shared by many modules)

| File | Used for |
|---|---|
| `email.service.js` | All emails (welcome, password reset, receipts, alerts) |
| `receipt.service.js` | Payment receipt PDF, queued in Redis and emailed |
| `storage.service.js` | Upload / read files on S3 or local `uploads/`, signed URLs |

## 7. `src/utils/` (small helpers)

| File | Used for |
|---|---|
| `apiResponse.js`, `appError.js`, `asyncHandler.js` | Standard success/error responses |
| `emiCalculator.js`, `repayment.js` | EMI schedule and payment-allocation math |
| `branchScope.js` | Limits what a user sees to their own branch |
| `encryption.js` | Encrypts sensitive fields (Aadhaar etc.) |
| `verhoeff.js` | Aadhaar checksum |
| `age.js`, `ist.js` | Age rules, India time zone dates |
| `fileType.js` | Checks a file's real type from its bytes, not its name |
| `idGenerator.js` | Loan / customer numbers |
| `pagination.js`, `customerPhones.js`, `logger.js` | Paging, phone helpers, logging |

---

## 8. `src/modules/` — features

URL = `/api/v1/<url>`. Tests for a module sit in its `__tests__/` folder.

### Login and security
| Module | URL | What it does |
|---|---|---|
| `auth` | `/auth` | Login, logout, refresh token, password reset, sessions, 2FA (TOTP), sign-in history, breached-password check (`hibp.js`) |
| `security-admin` | `/admin` | Admins see who is online, login events, suspicious sign-ins |
| `me` | `/me` | My notification preferences |
| `users`, `roles` | `/users`, `/roles` | User accounts and roles |
| `employees`, `profile-requests` | `/employees`, `/profile-requests` | Staff records; staff ask to change their profile (phone OTP), a manager approves |
| `audit-logs` | `/audit-logs` | Who changed what |

### Customers and KYC
| Module | URL | What it does |
|---|---|---|
| `customer-drafts` | `/customer-drafts` | Step-by-step "add customer" form saved as a draft; required docs; duplicate check; old drafts cleaned by a scheduler |
| `customers` | `/customers` | Final customer records (masked Aadhaar/PAN in lists), active loans |
| `kyc` | `/kyc` | Aadhaar OTP eKYC via a provider (`kyc-provider.factory.js` picks sandbox / internal_mock / DigiLocker), and Aadhaar offline XML |
| `digilocker` | `/digilocker` | Fetch documents from DigiLocker |
| `guarantors`, `nominees` | `/guarantors`, `/nominees` | People linked to a customer/loan |
| `documents`, `photos` | `/documents`, `/photos` | Customer files and photos |
| `credit-scores` | `/credit-scores`, `/webhooks/cibil` | CIBIL score requests and the webhook that returns results |

### Loans and money
| Module | URL | What it does |
|---|---|---|
| `loan-drafts` | `/loan-drafts` | "New loan" form saved as a draft, with files |
| `loans` | `/loans` | Loan records, disburse, close/settle, foreclosure quote, write-off, overdue sweep + late fees |
| `emi` | `/emi` | EMI schedule, collect payment, reverse payment, waive late fee, receipts |
| `loan-documents` | `/loan-documents` | Loan agreement and other printable documents, print history |
| `renewals` | `/renewals` | Check if a loan can be renewed, renew it, renewal history |
| `reminders` | (no URL) | Scheduler that sends EMI due reminders |

### Admin, reports, messages
| Module | URL | What it does |
|---|---|---|
| `dashboard`, `reports` | `/dashboard`, `/reports` | Numbers for the home page; reports: transactions, cash reconciliation, outstanding, portfolio at risk, income, disbursements |
| `settings` | `/settings` | App settings and loan rules; some changes need a second person to approve |
| `master`, `branches` | `/master`, `/branches` | States, cities, areas, banks, loan types; branches |
| `notifications` | `/notifications` | In-app notifications + email queue |
| `sms`, `sms-templates` | `/sms`, `/sms-templates` | Send SMS / OTP through Fast2SMS (DLT templates), with a queue |
| `support`, `chat` | `/support`, `/chat` | Help requests to the tech team; in-app assistant answers |
| `client-errors` | `/client-errors` | Frontend reports its own errors / broken links here |

---

## 9. Tests

```bash
npm test                                   # all tests (jest, ESM)
npm test -- src/modules/emi                # one folder
```

Most tests mock Prisma/Redis. `kyc.integration.test.js` uses the real DB and logs in as the seeded
`loanofficer@dadafinance.com` (override with `TEST_EMPLOYEE_EMAIL` / `TEST_EMPLOYEE_PASSWORD`).

## 10. Adding a new feature (checklist)

1. Table? → edit `prisma/schema.prisma`, run `npm run prisma:migrate`.
2. Create `src/modules/<name>/` with `routes`, `controller`, `service` (copy `emi/` as the pattern).
3. Permission? → add it in `config/permissions.js`, use `requirePermission(...)` in routes.
4. Mount it in `app.js`: `v1.use('/<name>', <name>Routes)`.
5. Add a test in `src/modules/<name>/__tests__/`.
6. Frontend: add the call in `frontend/lib/apiService.ts`.
