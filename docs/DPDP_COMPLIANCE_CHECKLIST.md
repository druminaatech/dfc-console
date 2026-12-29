# Drumina LMS – DPDP Compliance Checklist

Status of each item, checked against the code on branch `feat/security-hardening` (2026-12-29).

**Key:** ✅ Done · 🟡 Partial · ❌ Not started · 🏗️ Infra/ops task (outside the code)

**Summary:** RBAC, encryption, masking and most audit logging exist. Missing: privacy notice and consent records for anything beyond KYC (Phase 1), all of Phases 4, 6 and 7, retention automation (Phase 5) and multi-tenancy (Phase 8, the app is single-tenant with branch scoping).

---

## Phase 1 – Privacy Notice & Consent Records (Critical)

| # | Item | Status | Location / notes |
|---|------|--------|------------------|
| 1.1 | Privacy Policy page | ❌ | No page under `frontend/app/` |
| 1.2 | Customer Privacy Notice | ❌ | Only the DigiLocker and CIBIL consent texts exist |
| 1.3 | Show privacy notice during customer registration | 🟡 | Only a DigiLocker consent screen: `frontend/app/(dashboard)/customers/add/steps/KycStep.tsx:31-33` |
| 1.4 | Store privacy notice versions | 🟡 | `consentVersion` + `consentText` on `KycConsent` (`backend/prisma/schema.prisma:284-303`); `CIBIL_CONSENT_VERSION` in `backend/src/modules/credit-scores/`; `CONSENT_VERSION` in `backend/src/modules/digilocker/`. No general versioned-notice table |
| 1.5 | Purpose-wise consent collection | 🟡 | `KycConsent.purpose` field (KYC only). No purposes for loan processing, SMS or CIBIL in one model |
| 1.6 | Store consent date and time | ✅ | `KycConsent.consentTimestamp`; `CreditScoreRequest.consentAt` (`schema.prisma:935-945`) |
| 1.7 | Store customer ID and employee ID | ✅ | `KycConsent.customerId` / `userId` |
| 1.8 | Record consent withdrawal | ❌ | No withdrawal field or endpoint |
| 1.9 | Maintain consent history | ✅ | `KycConsent` rows are append-only and are kept when a customer is hard-deleted (`backend/src/modules/customers/customer.routes.js`) |
| 1.10 | Separate optional marketing consent | ❌ | — |
| 1.11 | English and Gujarati privacy notices | 🟡 | The EN/GU setup exists for loan documents (`frontend/components/loan-documents/translations.ts`), but there is no privacy notice to translate |

## Phase 2 – RBAC & Document Security (Critical)

| # | Item | Status | Location / notes |
|---|------|--------|------------------|
| 2.1 | Role-Based Access Control | ✅ | `backend/src/config/permissions.js`, `requirePermission` in `backend/src/middlewares/auth.js` |
| 2.2 | Admin, Manager, Loan Officer, Accountant, Viewer roles | ✅ | `enum Role` in `schema.prisma` (SUPER_ADMIN, ADMIN, BRANCH_MANAGER, LOAN_OFFICER, COLLECTION_AGENT, ACCOUNTANT, VIEWER) |
| 2.3 | Restrict customer access by employee permissions | ✅ | Branch scoping in `backend/src/utils/branchScope.js`, used in customer/loan/document routes |
| 2.4 | Restrict Aadhaar and PAN document access | 🟡 | Aadhaar reveal is gated and audited (`employee.routes.js:259`, `customer-draft.service.js:368`). Document download is one permission (`DOCUMENT_DOWNLOAD`) for all document types; ACCOUNTANT has it (`permissions.js:145`) |
| 2.5 | Private AWS S3 buckets | 🏗️ | Bucket set in `backend/src/config/env.js:99-103`; whether the bucket is private (Block Public Access) is an AWS console setting. `deploy/docker-compose.yml` also has a local `dfc_uploads` volume served at `/uploads/*` (`deploy/Caddyfile`): check that path is not public |
| 2.6 | Encryption at rest | ✅ | S3 `ServerSideEncryption: 'AES256'` (`backend/src/services/storage.service.js:36`, `customer-drafts/draft-files.js:32`); field encryption for Aadhaar and bank account (`backend/src/utils/encryption.js`). 🏗️ Turn on DB disk encryption |
| 2.7 | HTTPS/TLS | ✅ | Caddy auto-TLS (`deploy/Caddyfile`); HSTS (`backend/src/middlewares/security.js:14`) |
| 2.8 | Short-lived presigned URLs | ✅ | `getPresignedUrl` (`storage.service.js:57`), default 900 s (`env.js:103`, `S3_PRESIGN_EXPIRY_SECONDS` in `deploy/.env.production.example`) |
| 2.9 | Validate file type and size | ✅ | Magic-byte check `sniffMime` (`backend/src/utils/fileType.js`), `customer.service.js:190-195`; size limits in `backend/src/middlewares/upload.js:17`, `loan-drafts/loan-files.js:18` |
| 2.10 | Malware scanning | ❌ | No ClamAV or scanning service |
| 2.11 | Mask Aadhaar and PAN in UI | ✅ | `maskAadhaar` (`utils/encryption.js`), `maskCustomer` (`customer.service.js:21`), `maskPan` (`credit-score.service.js:220`) |
| 2.12 | Employee session expiration | ✅ | Access token 15 min, refresh 7 days (`env.js:63-64`); `SESSION_TTL_MS` (`backend/src/modules/auth/session.service.js:10`). No idle timeout |
| 2.13 | Revoke access when employees leave | ✅ | Every request checks `isActive` and `deletedAt` (`middlewares/auth.js:46`); delete revokes sessions (`employee.routes.js:587`) |

## Phase 3 – Audit Logs & Monitoring (Critical)

Model: `AuditLog` (`schema.prisma`, `@@map("audit_logs")`): userId, action, entity, old/new values, ipAddress, userAgent, requestId, createdAt.

| # | Item | Status | Location / notes |
|---|------|--------|------------------|
| 3.1 | Customer creation | ✅ | `CREATE` in `customer-drafts/customer-draft.service.js:575-579` |
| 3.2 | Customer updates | ✅ | `CUSTOMER_UPDATED` with old/new values (ID and bank fields named only) and `CUSTOMER_DEACTIVATED`: `customers/customer.service.js` `update()` / `deactivate()` |
| 3.3 | Document uploads | ✅ | `DOCUMENT_UPLOADED` (`documents/document.service.js`, `loan-drafts/loan-files.js`), `DOCUMENT_REPLACED` (`customer.service.js`), `VAULT_SAVE` (`loan-document.service.js`). Registration-draft uploads are logged at finalize (`CREATE`) |
| 3.4 | Document views/downloads | ✅ | `DOCUMENT_VIEWED`: `documents/document.service.js:63`, `customers/customer.service.js:150`, `loan-drafts/loan-files.js:96` |
| 3.5 | Loan modifications | ✅ | `LoanStatusHistory` + audit (`loans/loan.service.js`, `write-off.service.js`, `foreclosure.service.js`, `overdue.service.js`, `renewals/renewal.service.js`) |
| 3.6 | Customer deletion requests | 🟡 | `CUSTOMER_DELETED` (`customer.routes.js:141`). There are no deletion *requests* (see Phase 4) |
| 3.7 | Consent changes | 🟡 | `CONSENT_GIVEN` in `kyc/kyc.service.js:118`, `DIGILOCKER_CONFIRMED`. Withdrawals are not logged (no feature) |
| 3.8 | Employee login/logout | ✅ | `LOGIN`/`LOGOUT`/`LOGOUT_ALL` (`auth/auth.service.js:194,270,278`) |
| 3.9 | Failed login attempts | ✅ | `LoginEvent` with `success:false` (`auth.service.js:141`), `ACCOUNT_LOCKED` (`:136`) |
| 3.10 | Employee ID and timestamp | ✅ | `AuditLog.userId`, `createdAt` |
| 3.11 | IP address | ✅ | `AuditLog.ipAddress`; `trust proxy` set (`app.js:60`) |
| 3.12 | Ordinary employees cannot modify audit logs | ✅ | API is read-only (`audit-logs/audit.routes.js`). DB trigger blocks UPDATE/DELETE except FK set-to-NULL: `backend/prisma/migrations/20261229010000_audit_logs_append_only/migration.sql`. The app DB user owns the table and could drop the trigger: 🏗️ run the app as a non-owner role for full protection |
| 3.13 | Audit-log retention policy | 🟡 | Login events purged after 90 days (`auth/login-events.scheduler.js:5`). `audit_logs` has no policy |

## Phase 4 – Data Rights & Grievance Management (High)

None of this exists. `support/` (SupportTicket) and `profile-requests/` (employee-only change requests) are the closest patterns to reuse.

| # | Item | Status |
|---|------|--------|
| 4.1 | Personal-data access request | ❌ |
| 4.2 | Data correction request | ❌ |
| 4.3 | Data updating request | ❌ |
| 4.4 | Data erasure request | ❌ |
| 4.5 | Consent withdrawal request | ❌ |
| 4.6 | Grievance registration | ❌ (`SupportTicket` is for staff, not customers) |
| 4.7 | Request verification | ❌ (OTP exists for reuse: `sms.service.js` `sendOtp`) |
| 4.8 | Assign request to employee | ❌ |
| 4.9 | Status tracking | ❌ |
| 4.10 | Resolution remarks | ❌ |
| 4.11 | Notify customer after resolution | ❌ (SMS/email services exist for reuse: `modules/sms`, `sendAccountDeactivatedEmail`) |
| 4.12 | Nomination mechanism for rights | ❌ (`Nominee` model is loan nominees, not a DPDP nominee) |

## Phase 5 – Data Retention & Erasure (High)

| # | Item | Status | Location / notes |
|---|------|--------|------------------|
| 5.1 | Data-retention policies | ❌ | No written policy |
| 5.2 | Retention periods by category | ❌ | Hardcoded only for login events (90 d) and drafts (`DRAFT_EXPIRY_MS`, `customer-drafts/customer-draft.scheduler.js`) |
| 5.3 | Track loan closure dates | 🟡 | `LoanStatusHistory` has the date of the CLOSED change; no `closedAt` column on `Loan` |
| 5.4 | Identify records eligible for erasure | ❌ | — |
| 5.5 | Legal hold | ❌ | — |
| 5.6 | Admin deletion approval workflow | 🟡 | Two-person approval exists for settings (`settings/settings-change.service.js`) and write-offs; customer delete has none (`customer.routes.js:97`) |
| 5.7 | Delete documents from S3 | ✅ | Customer hard-delete removes all their document, photo, guarantor and nominee files after commit (`customer.routes.js`, `deleteObject` in `customer-drafts/draft-files.js`) |
| 5.8 | Delete/anonymize DB records | 🟡 | Hard delete only for customers with no disbursed loans (`customer.routes.js:97-147`). No anonymization for closed-loan customers |
| 5.9 | Backup expiry | ✅ | 14-day rotation (`deploy/backup.sh:29`). 🏗️ Do the same for S3 versioning and RDS snapshots if used |
| 5.10 | Deletion logs | 🟡 | `CUSTOMER_DELETED`, `LOAN_DELETED` audit rows |
| 5.11 | Third-party processor deletion requests | ❌ | — |
| 5.12 | Legal retention respected | 🟡 | Disbursed loans block delete (`customer.routes.js:101-108`). RBI KYC retention (5 years after the relationship ends) not encoded |

## Phase 6 – Breach Management & Reporting (High)

None of this exists. `settings/config-alert.js` (`raiseConfigAlert`) is the only alerting.

| # | Item | Status |
|---|------|--------|
| 6.1 | Security incident management | ❌ |
| 6.2 | Record breach incidents | ❌ |
| 6.3 | Breach discovery date/time | ❌ |
| 6.4 | Identify affected customers | ❌ (AuditLog `DOCUMENT_VIEWED` by user/date can help) |
| 6.5 | Affected document categories | ❌ |
| 6.6 | Track investigation | ❌ |
| 6.7 | Incident evidence | ❌ |
| 6.8 | Corrective actions | ❌ |
| 6.9 | Customer notification workflow | ❌ |
| 6.10 | Data Protection Board notification workflow | ❌ |
| 6.11 | Notification deadlines (72 h to the Board) | ❌ |
| 6.12 | Breach history | ❌ |
| 6.13 | Test incident response | ❌ 🏗️ |

## Phase 7 – Processor Agreements & Compliance Reports (High)

Mostly legal/document work. Processors seen in the code:

| Processor | Purpose | Code |
|-----------|---------|------|
| AWS S3 (ap-south-1) | Document storage | `backend/src/services/storage.service.js`, `config/s3.js` |
| SMS DLT provider | OTP, reminders | `backend/src/modules/sms/` |
| Surepass / Sandbox | Aadhaar OKYC, CIBIL | `backend/src/modules/kyc/`, `credit-scores/` |
| DigiLocker | e-KYC documents | `backend/src/modules/digilocker/` |
| Email provider | Notifications | `sendAccountDeactivatedEmail` (customers module) |

| # | Item | Status |
|---|------|--------|
| 7.1 | Data Processing Agreement | ❌ 🏗️ |
| 7.2 | Third-party processor records | ❌ (table above is a start) |
| 7.3 | AWS recorded | ❌ |
| 7.4 | SMS providers recorded | ❌ |
| 7.5 | KYC providers recorded | ❌ |
| 7.6 | Data-sharing purposes | ❌ |
| 7.7 | Processor access permissions | ❌ |
| 7.8 | Cross-border transfers | ❌ (S3 is in `ap-south-1` Mumbai: `env.js:99`) |
| 7.9 | Vendor security reviews | ❌ |
| 7.10 | Privacy compliance reports | ❌ |
| 7.11 | Records of processing activities | ❌ |
| 7.12 | Contractual deletion obligations | ❌ |

## Phase 8 – SaaS Multi-Tenant Privacy & Security (Critical)

The app is **single-tenant**: no `tenantId` in `schema.prisma`. Isolation is by **branch** only (`utils/branchScope.js`). Every item below needs a `tenantId` on every model plus enforcement (Prisma middleware or Postgres RLS).

| # | Item | Status |
|---|------|--------|
| 8.1 | Tenant isolation | ❌ |
| 8.2 | Tenant-specific privacy notices | ❌ |
| 8.3 | Tenant-specific consent records | ❌ |
| 8.4 | Tenant-specific retention policies | ❌ |
| 8.5 | Tenant-specific employee permissions | ❌ (per-user permissions exist: `UserPermission`) |
| 8.6 | Tenant-specific audit logs | ❌ |
| 8.7 | Tenant-specific document access | ❌ |
| 8.8 | Tenant-specific data exports | ❌ |
| 8.9 | Tenant-specific deletion workflows | ❌ |
| 8.10 | Restrict platform administrator access | 🟡 | `canActOn` guards SUPER_ADMIN (`permissions.js:84`); SUPER_ADMIN sees everything |
| 8.11 | Tenant data isolation tests | ❌ |
| 8.12 | Tenant offboarding and data return | ❌ |

## Final Testing & Deployment Checklist

| # | Test | Status | Existing tests |
|---|------|--------|----------------|
| T1 | Consent workflows | 🟡 | `backend/src/modules/digilocker/__tests__/digilocker.test.js` |
| T2 | Consent withdrawal | ❌ | Feature missing |
| T3 | Unauthorized customer access | 🟡 | `employees/__tests__/employee-access.test.js`, `auth/__tests__/auth.middleware.test.js` |
| T4 | Unauthorized document downloads | 🟡 | `documents/__tests__/document.service.test.js`, `customers/__tests__/customer-files.test.js`, `loan-drafts/__tests__/loan-files.test.js` |
| T5 | Tenant isolation | ❌ | Feature missing |
| T6 | Customer data export | ❌ | Feature missing |
| T7 | Correction and erasure requests | ❌ | Feature missing |
| T8 | Retention automation | 🟡 | Login-event purge only |
| T9 | Audit-log accuracy | 🟡 | Audit rows checked in emi, write-off, foreclosure and loan-document tests |
| T10 | Security incident workflows | ❌ | Feature missing |
| T11 | Backup restoration | ❌ 🏗️ | `deploy/backup.sh` writes backups; no restore drill |
| T12 | Review privacy notices and DPAs | ❌ 🏗️ | — |
| T13 | Security assessment | 🟡 | `backend/SECURITY.md`, `SECURITY_CHANGES.md` |
| T14 | DPDP compliance review before launch | ❌ 🏗️ | — |

---

## Quick wins: done 2026-12-29

1. ✅ Customer `update()` and `deactivate()` audited: `backend/src/modules/customers/customer.service.js`.
2. ✅ First-time document uploads audited: `documents/document.service.js`, `loan-drafts/loan-files.js`.
3. ✅ Presigned link default lowered to 900 s: `backend/src/config/env.js`, `backend/.env.example`, `deploy/.env.production.example`.
4. ✅ S3 files deleted on customer hard-delete: `backend/src/modules/customers/customer.routes.js`.
5. ✅ `KycConsent` rows kept on customer hard-delete.
6. ✅ `audit_logs` append-only trigger: `backend/prisma/migrations/20261229010000_audit_logs_append_only/migration.sql`. `scripts/hard-delete-cleanup.js` no longer deletes audit rows; `prisma/seed-test-cleanup.js` opts out with `SET LOCAL app.audit_purge = 'on'`.