# Aadhaar e-KYC Setup Guide

> ⚠️ **DEPRECATION NOTICE**
> The direct Aadhaar OTP API (OKYC) used here is **deprecated by UIDAI**.
> This integration is intentionally isolated behind the `KycProvider` service layer so it can be replaced with **Sandbox DigiLocker verification** without touching any other code.
> To migrate: set `KYC_PROVIDER=sandbox_digilocker` and implement `DigiLockerKycProvider` in `providers/digilocker.provider.js`.
> The current implementation is for **test/sandbox use only**.

---

## Provider: Sandbox.co.in Aadhaar OKYC

API docs: https://docs.sandbox.co.in/#aadhaar-okyc

---

## Environment Variables

```env
# Use internal_mock for local dev (no API calls, fictional data)
KYC_PROVIDER=internal_mock

# Use sandbox_aadhaar_okyc to call the real Sandbox.co.in test API
# KYC_PROVIDER=sandbox_aadhaar_okyc
SANDBOX_API_URL=https://test-api.sandbox.co.in
SANDBOX_API_KEY=<your_sandbox_co_in_api_key>
SANDBOX_API_SECRET=<your_sandbox_co_in_api_secret>
SANDBOX_API_VERSION=2.0
KYC_SESSION_TTL_MINUTES=15
```

Set these in `backend/.env`. Never commit real credentials to version control.

---

## KYC_PROVIDER values

| Value | Behaviour |
|-------|-----------|
| `internal_mock` | Fictional mock — dev/unit tests only. **Blocked in `NODE_ENV=production`.** |
| `sandbox_aadhaar_okyc` | Calls Sandbox.co.in Aadhaar OKYC API. Requires `SANDBOX_API_KEY` + `SANDBOX_API_SECRET`. |
| `sandbox_digilocker` | Future DigiLocker replacement. Not yet implemented. |

---

## Sandbox.co.in Authentication Flow

The backend authenticates with Sandbox.co.in **before** every OTP request:

```
POST https://test-api.sandbox.co.in/authenticate
Headers:
  x-api-key: <SANDBOX_API_KEY>
  x-api-secret: <SANDBOX_API_SECRET>
  x-api-version: 2.0

Response:
  { "access_token": "...", "expires_in": 1800 }
```

The `access_token` is cached in-process with a 5-minute buffer before expiry.
It is sent as `authorization: <token>` (no "Bearer" prefix — Sandbox.co.in spec).

---

## API Flow

### Step 1 — Generate OTP

```
POST https://test-api.sandbox.co.in/kyc/aadhaar/okyc/otp
Headers:
  authorization: <access_token>
  x-api-key: <SANDBOX_API_KEY>
  x-api-version: 2.0

Body:
{
  "@entity": "in.co.sandbox.kyc.aadhaar.okyc.otp.request",
  "aadhaar_number": "XXXXXXXXXXXX",
  "consent": "Y",
  "reason": "Customer identity verification and KYC for loan application"
}

Response:
{
  "code": 200,
  "data": {
    "reference_id": 1234567890,
    "message": "OTP sent to mobile number XXXXXXX890"
  }
}
```

The `reference_id` is stored in Redis only — never in PostgreSQL.
The frontend receives an internal `sessionId` (UUID) — `reference_id` is never exposed.

### Step 2 — Verify OTP

```
POST https://test-api.sandbox.co.in/kyc/aadhaar/okyc/otp/verify
Headers:
  authorization: <access_token>
  x-api-key: <SANDBOX_API_KEY>
  x-api-version: 2.0

Body:
{
  "@entity": "in.co.sandbox.kyc.aadhaar.okyc.request",
  "reference_id": 1234567890,
  "otp": "XXXXXX",
  "share_code": "1234"
}

Response (status must be "VALID" to mark aadhaarVerified: true):
{
  "code": 200,
  "data": {
    "status": "VALID",
    "name": "...",
    "dob": "DD-MM-YYYY",
    "gender": "M|F|T",
    "care_of": "...",
    "address": {
      "house": "...", "street": "...", "landmark": "...",
      "vtc": "...",      ← village/town/city
      "loc": "...",      ← locality
      "subdist": "...",  ← sub-district
      "po": "...",       ← post office
      "dist": "...", "state": "...", "pin": "...", "country": "..."
    },
    "photo": "<base64>",
    "mobile_hash": "<sha256>",
    "email_hash": "<sha256>",
    "reference_id": 1234567890
  }
}
```

---

## Fields Returned by Aadhaar e-KYC

| Field | Source | Notes |
|-------|--------|-------|
| Full name | Aadhaar XML | Auto-filled |
| Date of birth | Aadhaar XML | YYYY-MM-DD after normalisation |
| Year of birth | Aadhaar XML | Extracted from DOB |
| Gender | Aadhaar XML | M/F/T → MALE/FEMALE/OTHER |
| Care of | Aadhaar XML | S/O, D/O, W/O etc. |
| House | address.house | |
| Street | address.street | |
| Landmark | address.landmark | |
| Village/Town/City | address.vtc | |
| Locality | address.loc | |
| Sub-district | address.subdist | |
| Post office | address.po | |
| District | address.dist | |
| State | address.state | |
| Country | address.country | |
| PIN code | address.pin | |
| Aadhaar photo | photo | base64 JPEG |
| Mobile hash | mobile_hash | SHA-256 of registered mobile |
| Email hash | email_hash | SHA-256 of registered email |

Fields **NOT** provided — must be collected separately:
- Mobile number (plaintext), email (plaintext), PAN, bank details, CIBIL score

---

## Internal Mock Test Numbers (fictional)

| Aadhaar | Name | OTP | Behaviour |
|---------|------|-----|-----------|
| 999999990019 | Ramesh Kumar Sharma | 123456 | Success |
| 999999990027 | Priya Devi Patel | 123456 | Success |
| 999999990035 | OTP Expiry Test | 123456 | OTP_EXPIRED on verify |
| 999999990043 | Rate Limit Test | — | MAX_ATTEMPTS_EXCEEDED on generate |

---

## Security

- Full Aadhaar number stored only in Redis (TTL = 15 min, base64 encoded), never in PostgreSQL
- OTPs are never stored or logged at any layer
- `reference_id` from Sandbox is stored in Redis only — never returned to frontend
- Frontend receives only an internal `sessionId` (UUID)
- Replay protection: Redis session deleted immediately after successful verify
- Rate limiting: max 5 OTP requests per user per 10 min, max 3 per Aadhaar per 10 min
- Max 3 verification attempts per session before session is locked
- Aadhaar masked as `XXXX-XXXX-1234` everywhere in DB and responses
- `SANDBOX_API_KEY` and `SANDBOX_API_SECRET` are backend-only env vars, never sent to frontend

---

## Migration to DigiLocker

1. Set `KYC_PROVIDER=sandbox_digilocker` in `.env`
2. Implement `DigiLockerKycProvider` in `providers/digilocker.provider.js`
3. No changes needed in `kyc.service.js`, `kyc.routes.js`, or any frontend code

---

## Running Tests

```bash
# Unit tests (uses internal_mock, no API calls)
KYC_PROVIDER=internal_mock npm test -- --testPathPattern=kyc

# Integration tests against Sandbox.co.in test API
KYC_PROVIDER=sandbox_aadhaar_okyc npm test -- --testPathPattern=kyc.integration
```
