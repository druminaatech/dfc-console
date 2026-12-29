# Drumina Loan Finance: system map

How the loan management app is laid out, how a request flows through it, and how it runs in production.
For engineers working on the code or the server. The code is the source of truth; mismatches with other docs are listed under Known issues.
Last verified: 2026-12-29, against commit `78ee201` (branch `feat/security-hardening`) plus uncommitted working-tree changes.

---

## 1. Overview

- Staff web app for an Indian lending business: customers, KYC, CIBIL checks, loans, EMI collection, documents, reports, settings.
- Used by staff only. Customers do not log in.
- Parts:
  - **frontend**: Next.js app, installable as a PWA ([frontend/public/sw.js](../frontend/public/sw.js)).
  - **backend**: Express REST API under `/api/v1`. It also runs the background jobs started in [backend/src/server.js](../backend/src/server.js): EMI reminders, receipt worker, SMS worker, customer-draft cleanup, hourly overdue sweep, login-event cleanup.
  - **PostgreSQL**: all business data; 46 Prisma models in [backend/prisma/schema.prisma](../backend/prisma/schema.prisma).
  - **Redis**: session cache, idempotency keys, settings cache, KYC sessions, BullMQ queues for SMS and receipts.
  - **Caddy**: HTTPS and routing in production ([deploy/Caddyfile](../deploy/Caddyfile)).

```text
                    Staff browser (PWA)
                            |
                       HTTPS :443
                            v
               +--------------------------+
               |  Caddy  (deploy/Caddyfile)|
               +--------------------------+
          /api/*, /uploads/*  |        | everything else
                              v        v
   +---------------------------+    +---------------------------+
   | backend :5000             |    | frontend :3000            |
   | Express + Prisma          |    | Next.js (next start)      |
   | + background jobs         |    |                           |
   +---------------------------+    +---------------------------+
       |            |        |
       v            v        v
  PostgreSQL 16   Redis 7   Third-party APIs (outbound HTTPS)
  (volume pgdata) (redisdata)  - AWS S3: documents and photos
                               - SMTP: email (nodemailer)
                               - Fast2SMS: SMS on DLT templates
                               - Surepass: DigiLocker, CIBIL score (sandbox only)
                               - Sandbox.co.in: Aadhaar OKYC
                               - Have I Been Pwned: breached-password check
```

- Third-party sources:
  - S3: [backend/src/services/storage.service.js](../backend/src/services/storage.service.js)
  - SMTP: [backend/src/services/email.service.js](../backend/src/services/email.service.js)
  - Fast2SMS: [backend/src/modules/sms/fast2sms.client.js](../backend/src/modules/sms/fast2sms.client.js)
  - Surepass CIBIL: [backend/src/modules/credit-scores/surepass-cibil.js](../backend/src/modules/credit-scores/surepass-cibil.js)
  - Sandbox.co.in OKYC: [backend/src/modules/kyc/providers/sandbox-aadhaar-okyc.provider.js](../backend/src/modules/kyc/providers/sandbox-aadhaar-okyc.provider.js)
  - Have I Been Pwned: [backend/src/modules/auth/hibp.js](../backend/src/modules/auth/hibp.js)
- CIBIL checks run only when `SUREPASS_API_URL` is the Surepass sandbox URL ([surepass-cibil.js:10](../backend/src/modules/credit-scores/surepass-cibil.js)).
- Existing docs on specific parts:
  - security model: [backend/SECURITY.md](../backend/SECURITY.md) and [SECURITY_CHANGES.md](../SECURITY_CHANGES.md)
  - settings: [SETTINGS_GUIDE.md](../SETTINGS_GUIDE.md)
  - SMS: [backend/docs/SMS.md](../backend/docs/SMS.md)
  - KYC: [backend/docs/aadhaar-kyc-setup.md](../backend/docs/aadhaar-kyc-setup.md)
  - credit score: [backend/docs/score.md](../backend/docs/score.md)

---

## 2. Repository layout

```text
DFC/
├── backend/                 Express API (Node.js, ES modules)
│   ├── docs/                SMS, KYC and credit-score notes
│   ├── prisma/              schema.prisma, 40 migrations, seed scripts
│   ├── scripts/             one-off admin and database scripts
│   └── src/                 application code (see section 3)
├── frontend/                Next.js staff app (TypeScript)
│   ├── app/                 App Router pages and layouts
│   ├── components/          UI, layout, loan-document and feature components
│   ├── config/              lender profile and page titles
│   ├── hooks/               React hooks (auth, table filters, export)
│   ├── lib/                 API client, calculations, helpers, node tests
│   ├── public/              logos, icons, PWA manifest, service worker
│   └── store/               Zustand stores (auth, app data, toasts)
├── deploy/                  production Docker Compose, Caddyfile, backup script, deploy guide
├── docs/                    this file + DPDP compliance checklist
├── digilocker/              DigiLocker API notes (Markdown)
├── surepass-docs/           Surepass API reference notes (text)
├── .claude/                 Claude Code settings + security-audit skill, not app code
└── *.md                     project notes: STRUCTURE.md, FOLDER_STRUCTURE.md, prd.md and others
```

- Folder-by-folder detail:
  - whole repo: [STRUCTURE.md](../STRUCTURE.md), [FOLDER_STRUCTURE.md](../FOLDER_STRUCTURE.md)
  - one part: [backend/STRUCTURE.md](../backend/STRUCTURE.md), [frontend/STRUCTURE.md](../frontend/STRUCTURE.md)

---

## 3. Backend and frontend

**Backend source**: [backend/src/](../backend/src/)
- `server.js`: connects the database, checks email and the KYC provider, starts HTTP and the background jobs.
- `app.js`: middleware chain, health endpoints, `/api/v1` route mounting, `/uploads` static files.
- `config/`: env loading and checks (`env.js`), Prisma client (`database.js`), Redis with in-memory fallback (`redis.js`), S3, Swagger, roles and permissions (`permissions.js`).
- `middlewares/`: auth and permissions, CSRF origin check, security headers and limiters, idempotency, upload, validation, error handler.
- `modules/`: 34 feature modules, each with routes, service and tests (for example `loans`, `emi`, `customers`, `customer-drafts`, `kyc`, `credit-scores`, `reports`, `settings`, `sms`, `employees`).
- `services/`: shared services for email, storage (S3) and receipts (PDF plus BullMQ).
- `utils/`: helpers for branch scope, encryption, pagination, IST dates, EMI maths, logging.
- `validators/`: shared zod schemas for loans and payments.

**Frontend source**: [frontend/](../frontend/)
- `app/(auth)/`: login and 2FA setup.
- `app/(dashboard)/`: signed-in screens: dashboard, customers, loans, emi, employees, reports, settings, master, tools, help, civil-score.
- `app/kyc/`, `app/offline/`, `app/session-expired/`, `app/403/`: standalone pages.
- `lib/apiService.ts`: every API call; `lib/api.ts` holds the base URL and endpoint paths.
- `store/authStore.ts`: token, user and permission checks (UI only; the server enforces).

**One request traced: loading the dashboard**
1. [frontend/app/(dashboard)/dashboard/page.tsx](../frontend/app/%28dashboard%29/dashboard/page.tsx): a `useEffect` calls `dashboardApi.getSummary()`.
2. [frontend/lib/apiService.ts](../frontend/lib/apiService.ts): `get()` → `req()`.
   - Builds the URL: base URL from [frontend/lib/api.ts](../frontend/lib/api.ts), plus `/dashboard`.
   - Checks the URL against an origin allowlist.
   - Sends `Authorization: Bearer <access token>` with cookies included.
3. Production: Caddy sends `/api/*` to `backend:5000` ([deploy/Caddyfile](../deploy/Caddyfile)).
4. [backend/src/app.js](../backend/src/app.js): the request passes, in order:
   - request ID
   - helmet, CORS, compression
   - pino request log
   - cookie parser, 10 KB JSON parser
   - `verifyOrigin` ([middlewares/csrf.js](../backend/src/middlewares/csrf.js))
   - global rate limiter (production only)
   - mount at `/api/v1/dashboard`
5. [backend/src/modules/dashboard/dashboard.routes.js](../backend/src/modules/dashboard/dashboard.routes.js):
   - `authenticateUser` ([middlewares/auth.js](../backend/src/middlewares/auth.js)):
     - verifies the JWT
     - checks the session is still active ([modules/auth/session.service.js](../backend/src/modules/auth/session.service.js), cached in Redis)
     - reloads the user from the database
     - builds permissions as role defaults plus extra grants
   - `requirePermission('dashboard.view')`
   - `branchOf(user)` ([utils/branchScope.js](../backend/src/utils/branchScope.js)): admins see all branches, others only their own.
6. [backend/src/modules/reports/report.service.js](../backend/src/modules/reports/report.service.js), `getDashboard()`:
   - Prisma counts, aggregates, a `groupBy` on loan status and two raw SQL month queries in IST
   - all through [config/database.js](../backend/src/config/database.js) (Prisma with the `pg` adapter) to PostgreSQL
7. [backend/src/utils/apiResponse.js](../backend/src/utils/apiResponse.js): replies `{ success, message, data, requestId }`.
8. `req()` returns `data`; the page stores it in state and renders the cards and charts.

---

## 4. Tech stack

| Part | Language | Framework | Main libraries | Runtime |
|---|---|---|---|---|
| Backend | JavaScript (ES modules) | Express 5.3.0 | Prisma 7.10.1 + `@prisma/adapter-pg`, ioredis 6.2.0, BullMQ 6.7.16, zod 4.6.7, pino, helmet, argon2, jsonwebtoken, multer, pdfkit, nodemailer, AWS SDK v3 | Node 24 (`node:24-alpine`, [backend/Dockerfile](../backend/Dockerfile)); `engines` allows >= 20 |
| Frontend | TypeScript 6 | Next.js 16 (App Router), React 19.3.1 | Tailwind CSS 4, Zustand 5, react-hook-form, zod, recharts, jspdf, date-fns, lucide-react | Node 24 (`node:24-alpine`, [frontend/Dockerfile](../frontend/Dockerfile)) |
| Database | SQL | PostgreSQL 16 | Prisma migrations ([backend/prisma/migrations/](../backend/prisma/migrations/)) | `postgres:16-alpine` |
| Cache and queues | n/a | Redis 7 | used through ioredis and BullMQ | `redis:7-alpine`, append-only file on |
| Reverse proxy | n/a | Caddy 2 | automatic HTTPS | `caddy:2-alpine` |
| Tests | JS / TS | Jest 30 + supertest (backend), `node:test` (frontend) | run with `npm test` in each part | Node 24 |

- Versions: [backend/package.json](../backend/package.json), [frontend/package.json](../frontend/package.json) and [deploy/docker-compose.yml](../deploy/docker-compose.yml).

---

## 5. Production deployment

- One Docker Compose project named `dfc` on one server: [deploy/docker-compose.yml](../deploy/docker-compose.yml).
- Target host per [deploy/DEPLOY.md](../deploy/DEPLOY.md): AWS Lightsail, Mumbai, Ubuntu, 4 GB. Unverified: whether production actually runs there.

| Service | Host | Build command | Start command | Config file |
|---|---|---|---|---|
| caddy | `caddy:2-alpine`, ports 80 and 443 | none (image) | image default | [deploy/Caddyfile](../deploy/Caddyfile), env `DOMAIN` |
| frontend | built from `../frontend`, port 3000 (internal) | `npm ci && npm run build` with build arg `NEXT_PUBLIC_API_URL` ([frontend/Dockerfile](../frontend/Dockerfile)) | `npm start` (`next start`) | [frontend/next.config.ts](../frontend/next.config.ts) |
| backend | built from `../backend`, port 5000 (internal) | `npm ci` then `npx prisma generate` ([backend/Dockerfile](../backend/Dockerfile)) | `node src/server.js` | `deploy/.env.production` (from [deploy/.env.production.example](../deploy/.env.production.example)) plus `environment:` in compose |
| postgres | `postgres:16-alpine`, volume `pgdata` | none (image) | image default | compose `environment:` |
| redis | `redis:7-alpine`, volume `redisdata` | none (image) | `redis-server --requirepass ... --appendonly yes` | compose `command:` |
| tools | backend `builder` stage, profile `tools` | same as backend, build stage | one-off, e.g. `npx prisma migrate deploy`, `node prisma/seed.js` | `deploy/.env.production` |

- Health checks:
  - postgres: `pg_isready`
  - redis: `redis-cli ping`
  - backend image: `wget /health/live` ([backend/Dockerfile](../backend/Dockerfile))
- `/health/ready` checks the database and Redis. It returns 503 when Redis is on the in-memory fallback ([backend/src/app.js](../backend/src/app.js)).
- The backend volume `uploads` is mounted at `/app/uploads` and served at `/uploads`. Receipt PDFs and `customers/` files there are blocked from public access ([backend/src/app.js](../backend/src/app.js)).
- Unverified: what writes to the `uploads` volume in production when S3 is configured.

> Production refuses to start without strong JWT and CSRF secrets, S3 keys and a valid `TOTP_ENC_KEY` and `ENCRYPTION_KEY` ([backend/src/config/env.js](../backend/src/config/env.js)).

---

## 6. Configuration

- Backend values are read in [backend/src/config/env.js](../backend/src/config/env.js) unless another file is named.
- Example files:
  - backend: [backend/.env.example](../backend/.env.example)
  - production: [deploy/.env.production.example](../deploy/.env.production.example)
  - frontend: none; its two variables are build arguments.

| Name | Read by | Required | Purpose |
|---|---|---|---|
| `NODE_ENV` | backend, seeds, frontend `components/pwa/PwaProvider.tsx` | optional (development) | `production` turns on the strict start-up checks |
| `PORT` | backend | optional (5000) | API port |
| `APP_URL` | backend, `services/email.service.js` | optional | base URL in emails |
| `TRUST_PROXY` | backend | optional (1 in production, else 0) | proxy hops trusted for client IP |
| `DATABASE_URL` | backend, `prisma.config.js`, seed scripts | required | PostgreSQL connection |
| `POSTGRES_PASSWORD` | compose only | required in production | database password; compose builds `DATABASE_URL` from it |
| `REDIS_URL` | backend | optional (localhost) | Redis address |
| `REDIS_PASSWORD` | backend, compose redis | required in production compose | Redis password |
| `DOMAIN` | compose, Caddyfile | required in production | site name and frontend `NEXT_PUBLIC_API_URL` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | backend | required (32+ chars in production) | sign access and refresh tokens |
| `JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY` | backend | optional (15m, 7d) | token lifetimes |
| `CSRF_SECRET` | backend | required in production (32+ chars) | CSRF token key; derived in development |
| `ENCRYPTION_KEY` | `utils/encryption.js`, KYC services | required, every environment | AES-256-GCM key for Aadhaar and bank numbers, 64 hex |
| `TOTP_ENC_KEY` | backend, `modules/auth/totp.js` | required, every environment | encrypts 2FA secrets, 64 hex |
| `CORS_ORIGINS` (`CORS_ORIGIN` legacy alias) | backend | optional (`http://localhost:3000`) | allowed browser origins |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX` | backend | optional | API and login rate limits |
| `LOGIN_IP_RATE_LIMIT_MAX` | `middlewares/security.js` | optional (30) | sign-in attempts per IP per 15 minutes |
| `MAX_LOGIN_ATTEMPTS`, `LOCKOUT_DURATION_MINUTES` | backend | optional (5, 15) | account lockout |
| `MAX_FILE_SIZE_MB`, `ALLOWED_MIME_TYPES` | backend | optional | upload limits |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | backend | required in production | object storage credentials |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_PRESIGN_EXPIRY_SECONDS` | backend | optional | storage location and link lifetime |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | backend | optional | email; skipped when user or password is empty |
| `FAST2SMS_ENABLED`, `FAST2SMS_DRY_RUN`, `FAST2SMS_API_KEY`, `FAST2SMS_SENDER_ID`, `FAST2SMS_BASE_URL`, `FAST2SMS_OTP_ID`, `FAST2SMS_TIMEOUT_MS`, `FAST2SMS_MAX_ATTEMPTS` | backend | optional | SMS; nothing is sent unless enabled and dry run is off |
| `FAST2SMS_MSG_<TEMPLATE_KEY>` | `modules/sms/sms.templates.js` | optional, one per template | DLT message ID per SMS template |
| `SMS_SCHEDULER_ENABLED`, `SMS_SCHEDULER_INTERVAL_MINUTES`, `SMS_REMINDER_DAYS_BEFORE`, `SMS_PER_NUMBER_DAILY_MAX`, `SMS_DAILY_MAX_MESSAGES`, `TEST_SMS_DAILY_MAX` | backend | optional | SMS reminders and caps |
| `KYC_PROVIDER` | backend, `modules/kyc/kyc-provider.factory.js` | optional (`internal_mock`, refused in production) | Aadhaar KYC provider |
| `KYC_SESSION_TTL_MINUTES` | backend, `modules/kyc/kyc.service.js` | optional (15) | KYC session lifetime |
| `SANDBOX_API_URL`, `SANDBOX_API_KEY`, `SANDBOX_API_SECRET`, `SANDBOX_API_VERSION` | backend, KYC provider | key and secret required for `sandbox_aadhaar_okyc` | Sandbox.co.in Aadhaar OKYC |
| `SUREPASS_API_URL`, `SUREPASS_TOKEN` | backend | required when `CREDIT_SCORE_PROVIDER=surepass` | DigiLocker and CIBIL score |
| `CREDIT_SCORE_PROVIDER`, `CREDIT_SCORE_API_URL`, `CREDIT_SCORE_API_KEY`, `CREDIT_SCORE_API_SECRET`, `DECENTRO_CLIENT_ID`, `DECENTRO_CLIENT_SECRET`, `DECENTRO_API_URL` | backend | optional | old credit-score providers; the methods using them are never called |
| `AADHAAR_CLEANUP_ENABLED` | `modules/customer-drafts/customer-draft.scheduler.js` | optional (off) | `true` permanently clears Aadhaar data of closed drafts |
| `COMPANY_EMAIL_DOMAIN` | `modules/employees/employee.routes.js` | optional | domain for generated staff login emails |
| `SEED_SUPER_ADMIN_PASSWORD`, `SEED_ADMIN_PASSWORD`, `SEED_MANAGER_PASSWORD`, `SEED_EMPLOYEE_PASSWORD` | `prisma/seed.js` | all four required when `NODE_ENV=production` | first user accounts |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | `scripts/create-admin.js` | optional (built-in defaults) | create one admin account |
| `ALLOW_TEST_DATA_SEED`, `ALLOW_TEST_DATA_CLEANUP`, `APP_ENV`, `TEST_SEED_BATCH`, `TEST_USER_PASSWORD` | `prisma/seed-test.js`, `prisma/seed-test-cleanup.js` | needed only for test data | guards and values for test data |
| `TEST_DATABASE_URL` | backend tests | optional | database-backed tests are skipped without it; must end in `_test` |
| `TEST_EMPLOYEE_EMAIL`, `TEST_EMPLOYEE_PASSWORD` | `modules/kyc/__tests__/kyc.integration.test.js` | tests only | integration-test login |
| `NEXT_PUBLIC_API_URL` | frontend `lib/api.ts`, `lib/apiClient.ts`, `lib/apiService.ts` | build time (default `http://localhost:5000/api/v1`) | API base URL baked into the build |
| `BACKEND_URL` | frontend `next.config.ts` | optional (`http://localhost:5000`; Dockerfile sets `http://backend:5000`) | target of the `/api/v1` and `/uploads` rewrites |

**Used in code but missing from both example files**
- `CORS_ORIGIN`: legacy alias of `CORS_ORIGINS`.
- `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`: only for `scripts/create-admin.js`.
- `NEXT_PUBLIC_API_URL`, `BACKEND_URL`: there is no frontend example file. Production sets them in [deploy/docker-compose.yml](../deploy/docker-compose.yml) and [frontend/Dockerfile](../frontend/Dockerfile).
- The production example also leaves out `FAST2SMS_OTP_ID`, the `FAST2SMS_MSG_*` template IDs, `LOGIN_IP_RATE_LIMIT_MAX` and `TRUST_PROXY` (all optional).

**In example files but not read by the backend**
- `BACKUP_S3_BUCKET` in [deploy/.env.production.example](../deploy/.env.production.example): read by [deploy/backup.sh](../deploy/backup.sh), not by the app.

---

## 7. Deploy flow

- CI ([.github/workflows/ci.yml](../.github/workflows/ci.yml)) runs on every push and pull request: backend lint, migrate, seed and tests against Postgres 16 and Redis 7; frontend lint, tests and build. Deploying is still manual.
- The update steps are in [deploy/DEPLOY.md](../deploy/DEPLOY.md), sections 5 to 7.

```mermaid
flowchart TD
    A["Commit and push; CI must pass"] --> B["Copy code to /opt/dfc on the server (scp or git)"]
    B --> C["./backup.sh: database dump + uploads volume"]
    C --> D["docker compose --env-file .env.production build"]
    D --> E["docker compose run --rm tools npx prisma migrate deploy"]
    E --> F["docker compose --env-file .env.production up -d"]
    F --> G["Health check: exec backend wget /health/ready"]
    G -->|"database and redis ok"| H["Done"]
    G -->|"503 not ready"| I["docker compose logs -f backend"]
```

- First install is different (DEPLOY.md section 5):
  1. start postgres and redis
  2. migrate
  3. seed
  4. start everything
- `backup.sh` also runs nightly from cron and keeps 14 days ([deploy/backup.sh](../deploy/backup.sh)).

> Back up before every migration. The new images are built first, but the running containers keep the old code until `up -d`, after the migration.

**Rolling back code**
- There is no image registry or tag: images are built on the server from the copied source.
- Steps in [deploy/DEPLOY.md](../deploy/DEPLOY.md) section 7:
  1. put the previous source back in `/opt/dfc` (`git checkout <previous commit>` if cloned, or copy the old files)
  2. `docker compose --env-file .env.production build`, then `up -d`
- If the release included migrations, the old code then runs against the new schema: restore the database too.

**Rolling back the database**
- Prisma migrations here only go forward; the repo has no down migrations.
- Option 1: write a new migration that reverses the change.
- Option 2: restore the pre-migration dump with the steps in DEPLOY.md section 7 (stop backend, restore, start). Everything written after that dump is lost.
- Dumps from the current [deploy/backup.sh](../deploy/backup.sh) use `--clean --if-exists`, so they restore over the existing database. Older dumps without a time in the name need an empty database.

---

## 8. Local setup

Prerequisites:
- Node 24
- PostgreSQL 16 with an empty database matching `DATABASE_URL`
- Redis 7 (optional; without it the backend uses an in-memory store, single process only)

**Backend** (PowerShell, from the repo root)
```text
cd backend
Copy-Item .env.example .env
#   edit .env before installing: npm ci runs `prisma generate`, which reads DATABASE_URL
#   set DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ENCRYPTION_KEY and TOTP_ENC_KEY
#   generate each 64-hex key with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
#   set KYC_PROVIDER=internal_mock unless you have Sandbox.co.in keys
npm ci
npx prisma migrate deploy
npm run prisma:seed
npm run dev
```
- API: `http://localhost:5000/api/v1`
- Health: `http://localhost:5000/health/ready`
- Swagger: `http://localhost:5000/api-docs` (outside production only)
- Seed passwords come from the `SEED_*_PASSWORD` values, with built-in defaults outside production ([backend/prisma/seed.js](../backend/prisma/seed.js)).

**Frontend**
```text
cd frontend
npm ci
npm run dev
```
- App: `http://localhost:3000`
- Calls the API at `http://localhost:5000/api/v1` by default ([frontend/lib/api.ts](../frontend/lib/api.ts)).

**Tests and lint**
```text
cd backend;  npm test;  npm run lint
cd frontend; npm test;  npm run lint
```
- Database-backed backend tests run only with `TEST_DATABASE_URL` set to a database ending in `_test`.

---

## 9. Known issues

| Severity | Problem | File path | Impact |
|---|---|---|---|
| Medium | Old example passwords remain in git history | git history of [backend/.env.example](../backend/.env.example) | Any database or account still using them must have its password changed |
| Low | If Redis is unreachable, the backend keeps serving on an in-memory store (by design, logged as an error in production) | [backend/src/config/redis.js](../backend/src/config/redis.js) | Idempotency keys and KYC sessions are lost when Redis comes back or the backend restarts; `/health/ready` returns 503 meanwhile |
| Low | Values saved before encryption was enforced may still be plain text; `decrypt()` passes them through | [backend/src/utils/encryption.js](../backend/src/utils/encryption.js) | Older local or production rows can hold unencrypted Aadhaar or bank numbers until rewritten |

**Unverified**
- Whether production runs on the AWS Lightsail setup described in [deploy/DEPLOY.md](../deploy/DEPLOY.md).
- Which migrations production has applied; check with `npx prisma migrate status` in the `tools` container. The newest, `20261229000000_field_verification_guarantor_address`, is new in the working tree.
- What writes to the `uploads` volume in production when S3 is configured.
- How BullMQ receipt jobs behave if Redis is down when the backend starts. The queue uses the shared Redis proxy ([backend/src/services/receipt.service.js:36](../backend/src/services/receipt.service.js)).
- [deploy/backup.sh](../deploy/backup.sh) has not been run on a server; check one backup and one restore on a test machine.
- [.github/workflows/ci.yml](../.github/workflows/ci.yml) has not run on GitHub yet; check the first run after pushing.
