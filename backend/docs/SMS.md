# Fast2SMS integration

Code: `src/modules/sms/`. Business flows call `sms.notify(templateKey, {...})` (never throws). Messages are stored in `sms_messages`, processed by a BullMQ worker (inline if Redis is down).

## Enable safely
1. `npx prisma migrate deploy` (adds `sms_messages`, `customers.smsOptOut`).
2. Set in `.env`: `FAST2SMS_API_KEY`, `FAST2SMS_SENDER_ID`, `FAST2SMS_OTP_ID`, and `FAST2SMS_MSG_<KEY>` for each template (see `.env.example`).
3. **Dry run first:** `FAST2SMS_ENABLED=true`, `FAST2SMS_DRY_RUN=true` — full pipeline, rows end as `DRY_RUN`, no provider call.
4. Go live: `FAST2SMS_DRY_RUN=false`. Reminders also need `SMS_SCHEDULER_ENABLED=true`.

Template wording and `{#var#}` order in `sms.templates.js` must match what is approved at BSNL SmartPing / Fast2SMS DLT Manager.

## Statuses
`QUEUED` → `ACCEPTED` (Fast2SMS accepted the request; **not** handset delivery) / `FAILED` / `SKIPPED` (disabled, or EMI already paid) / `DRY_RUN`.

## API (Bearer token; `Idempotency` via optional `X-Idempotency-Key`)
| Call | Permission |
|---|---|
| `GET /api/v1/sms/templates`, `/history?status=&search=&page=`, `/status`, `/:id` | settings.view |
| `POST /api/v1/sms/send` `{ "templateKey":"LOAN_APPROVED","phone":"9876543210","variables":{"name":"Asha","loanNo":"L-1","amount":"50000"} }` | settings.update |
| `POST /api/v1/sms/bulk` `{ "templateKey":"EMI_REMINDER","recipients":[{"customerId":"<uuid>","variables":{"emiAmount":"2500","loanNo":"L-1","dueDate":"05 Nov 2026"}}] }` (opted-out/unknown customers skipped) | settings.update |
| `POST /api/v1/sms/:id/retry` (FAILED only) | settings.update |
| `POST /api/v1/sms/otp/send` / `otp/resend` `{ "phone":"9876543210" }`, `otp/verify` `{ "phone":"…","otp":"123456" }` | customer.update |

Postman: set `{{baseUrl}}=http://localhost:5000/api/v1`, header `Authorization: Bearer {{token}}`, `Content-Type: application/json`.

## Tests
`npm test -- --testPathPattern="sms.test"` (all provider traffic mocked).
Dry-run OTP verify accepts only `000000` (no provider exists to check against).
