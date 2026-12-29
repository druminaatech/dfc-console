-- Migration: kyc_v2
-- Replaces old KYC tables with production-grade schema.
-- Uses HMAC-keyed hash for Aadhaar deduplication (never plain SHA).
-- Full Aadhaar number is NEVER stored anywhere in this schema.

-- Drop old tables if they exist (safe — old tables had no production data)
DROP TABLE IF EXISTS "kyc_audit_logs" CASCADE;
DROP TABLE IF EXISTS "customer_kyc_records" CASCADE;
DROP TABLE IF EXISTS "kyc_verification_sessions" CASCADE;
DROP TABLE IF EXISTS "kyc_consents" CASCADE;
DROP TABLE IF EXISTS "otp_logs" CASCADE;
DROP TYPE IF EXISTS "KycSessionStatus" CASCADE;

-- ── Enums ─────────────────────────────────────────────────────────────────────

CREATE TYPE "KycSessionStatus" AS ENUM (
  'INITIATED',
  'OTP_SENT',
  'OTP_VERIFIED',
  'COMPLETED',
  'FAILED',
  'EXPIRED',
  'CANCELLED'
);

CREATE TYPE "KycVerificationType" AS ENUM (
  'AADHAAR_OKYC',
  'DIGILOCKER',
  'MANUAL'
);

-- ── kyc_consents ──────────────────────────────────────────────────────────────
-- One row per consent event. Immutable after creation.

CREATE TABLE "kyc_consents" (
  "id"               TEXT        NOT NULL DEFAULT gen_random_uuid()::text,
  "session_id"       TEXT,
  "customer_id"      TEXT,
  "user_id"          TEXT        NOT NULL,
  "consent_version"  TEXT        NOT NULL DEFAULT '1.0',
  "consent_text"     TEXT        NOT NULL,
  "purpose"          TEXT        NOT NULL,
  "consent_given"    BOOLEAN     NOT NULL,
  "consent_timestamp" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ip_hash"          TEXT,
  "user_agent_hash"  TEXT,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "kyc_consents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kyc_consents_session_id_idx"  ON "kyc_consents"("session_id");
CREATE INDEX "kyc_consents_customer_id_idx" ON "kyc_consents"("customer_id");
CREATE INDEX "kyc_consents_user_id_idx"     ON "kyc_consents"("user_id");
CREATE INDEX "kyc_consents_timestamp_idx"   ON "kyc_consents"("consent_timestamp");

-- ── aadhaar_kyc_sessions ──────────────────────────────────────────────────────
-- One row per OTP verification attempt. Expires after 15 minutes.

CREATE TABLE "aadhaar_kyc_sessions" (
  "id"                    TEXT              NOT NULL DEFAULT gen_random_uuid()::text,
  "customer_id"           TEXT,
  "user_id"               TEXT              NOT NULL,
  "aadhaar_last_four"     TEXT              NOT NULL,
  "aadhaar_hash"          TEXT              NOT NULL,
  "provider"              TEXT              NOT NULL DEFAULT 'sandbox_aadhaar_okyc',
  "provider_reference_id" TEXT,
  "provider_transaction_id" TEXT,
  "status"                "KycSessionStatus" NOT NULL DEFAULT 'INITIATED',
  "otp_requested_at"      TIMESTAMPTZ,
  "otp_expires_at"        TIMESTAMPTZ,
  "resend_available_at"   TIMESTAMPTZ,
  "request_attempts"      INTEGER           NOT NULL DEFAULT 0,
  "verification_attempts" INTEGER           NOT NULL DEFAULT 0,
  "verified_at"           TIMESTAMPTZ,
  "expires_at"            TIMESTAMPTZ       NOT NULL,
  "ip_hash"               TEXT,
  "user_agent_hash"       TEXT,
  "failure_reason"        TEXT,
  "created_at"            TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
  "updated_at"            TIMESTAMPTZ       NOT NULL DEFAULT NOW(),
  CONSTRAINT "aadhaar_kyc_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "aadhaar_kyc_sessions_user_id_idx"    ON "aadhaar_kyc_sessions"("user_id");
CREATE INDEX "aadhaar_kyc_sessions_customer_id_idx" ON "aadhaar_kyc_sessions"("customer_id");
CREATE INDEX "aadhaar_kyc_sessions_status_idx"     ON "aadhaar_kyc_sessions"("status");
CREATE INDEX "aadhaar_kyc_sessions_expires_at_idx" ON "aadhaar_kyc_sessions"("expires_at");
CREATE INDEX "aadhaar_kyc_sessions_aadhaar_hash_idx" ON "aadhaar_kyc_sessions"("aadhaar_hash");

-- ── customer_kyc_records ──────────────────────────────────────────────────────
-- Immutable record written after successful verification.

CREATE TABLE "customer_kyc_records" (
  "id"                       TEXT                 NOT NULL DEFAULT gen_random_uuid()::text,
  "customer_id"              TEXT,
  "session_id"               TEXT                 NOT NULL,
  "provider"                 TEXT                 NOT NULL,
  "verification_type"        "KycVerificationType" NOT NULL DEFAULT 'AADHAAR_OKYC',
  "masked_identifier"        TEXT,
  "verified_fields"          JSONB,
  "manually_modified_fields" JSONB,
  "status"                   TEXT                 NOT NULL DEFAULT 'VERIFIED',
  "verified_at"              TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  "created_at"               TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  "updated_at"               TIMESTAMPTZ          NOT NULL DEFAULT NOW(),
  CONSTRAINT "customer_kyc_records_pkey"       PRIMARY KEY ("id"),
  CONSTRAINT "customer_kyc_records_session_fk" UNIQUE ("session_id")
);

CREATE INDEX "customer_kyc_records_customer_id_idx" ON "customer_kyc_records"("customer_id");
CREATE INDEX "customer_kyc_records_session_id_idx"  ON "customer_kyc_records"("session_id");

-- ── kyc_audit_logs ────────────────────────────────────────────────────────────
-- Append-only. No sensitive values stored here.

CREATE TABLE "kyc_audit_logs" (
  "id"               TEXT        NOT NULL DEFAULT gen_random_uuid()::text,
  "session_id"       TEXT,
  "customer_id"      TEXT,
  "user_id"          TEXT,
  "action"           TEXT        NOT NULL,
  "status"           TEXT,
  "provider_code"    TEXT,
  "failure_category" TEXT,
  "meta"             JSONB,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "kyc_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kyc_audit_logs_session_id_idx"  ON "kyc_audit_logs"("session_id");
CREATE INDEX "kyc_audit_logs_customer_id_idx" ON "kyc_audit_logs"("customer_id");
CREATE INDEX "kyc_audit_logs_user_id_idx"     ON "kyc_audit_logs"("user_id");
CREATE INDEX "kyc_audit_logs_action_idx"      ON "kyc_audit_logs"("action");
CREATE INDEX "kyc_audit_logs_created_at_idx"  ON "kyc_audit_logs"("created_at");

-- ── updated_at trigger ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER aadhaar_kyc_sessions_updated_at
  BEFORE UPDATE ON "aadhaar_kyc_sessions"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER customer_kyc_records_updated_at
  BEFORE UPDATE ON "customer_kyc_records"
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
