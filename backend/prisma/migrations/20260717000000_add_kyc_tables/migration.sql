-- Migration: add_kyc_tables
-- Adds Aadhaar e-KYC compliance tables:
--   kyc_consents, kyc_verification_sessions, customer_kyc_records, kyc_audit_logs

-- ── Enum ──────────────────────────────────────────────────────────────────────
CREATE TYPE "KycSessionStatus" AS ENUM (
  'INITIATED', 'OTP_SENT', 'OTP_VERIFIED', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED'
);

-- ── kyc_consents ──────────────────────────────────────────────────────────────
CREATE TABLE "kyc_consents" (
  "id"             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "customerId"     TEXT,
  "initiatedBy"    TEXT NOT NULL,
  "consentVersion" TEXT NOT NULL DEFAULT '1.0',
  "purpose"        TEXT NOT NULL DEFAULT 'Aadhaar OTP e-KYC for loan application identity verification',
  "consentGiven"   BOOLEAN NOT NULL,
  "consentAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ipAddress"      TEXT,
  "userAgent"      TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kyc_consents_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "kyc_consents_customerId_idx" ON "kyc_consents"("customerId");
CREATE INDEX "kyc_consents_initiatedBy_idx" ON "kyc_consents"("initiatedBy");
CREATE INDEX "kyc_consents_consentAt_idx" ON "kyc_consents"("consentAt");

-- ── kyc_verification_sessions ─────────────────────────────────────────────────
CREATE TABLE "kyc_verification_sessions" (
  "id"                   TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "customerId"           TEXT,
  "initiatedBy"          TEXT NOT NULL,
  "transactionId"        TEXT NOT NULL,
  "providerRefId"        TEXT,
  "maskedAadhaar"        TEXT,
  "aadhaarLast4"         TEXT,
  "uidToken"             TEXT,
  "status"               "KycSessionStatus" NOT NULL DEFAULT 'INITIATED',
  "otpAttempts"          INTEGER NOT NULL DEFAULT 0,
  "resendCount"          INTEGER NOT NULL DEFAULT 0,
  "lastOtpSentAt"        TIMESTAMP(3),
  "consentId"            TEXT,
  "providerResponseCode" TEXT,
  "failureReason"        TEXT,
  "ipAddress"            TEXT,
  "userAgent"            TEXT,
  "expiresAt"            TIMESTAMP(3) NOT NULL,
  "completedAt"          TIMESTAMP(3),
  "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kyc_verification_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kyc_verification_sessions_transactionId_key" UNIQUE ("transactionId"),
  CONSTRAINT "kyc_verification_sessions_initiatedBy_fkey"
    FOREIGN KEY ("initiatedBy") REFERENCES "users"("id") ON DELETE RESTRICT,
  CONSTRAINT "kyc_verification_sessions_consentId_fkey"
    FOREIGN KEY ("consentId") REFERENCES "kyc_consents"("id") ON DELETE SET NULL
);
CREATE INDEX "kyc_verification_sessions_customerId_idx" ON "kyc_verification_sessions"("customerId");
CREATE INDEX "kyc_verification_sessions_transactionId_idx" ON "kyc_verification_sessions"("transactionId");
CREATE INDEX "kyc_verification_sessions_status_idx" ON "kyc_verification_sessions"("status");
CREATE INDEX "kyc_verification_sessions_expiresAt_idx" ON "kyc_verification_sessions"("expiresAt");
CREATE INDEX "kyc_verification_sessions_initiatedBy_idx" ON "kyc_verification_sessions"("initiatedBy");

-- ── customer_kyc_records ──────────────────────────────────────────────────────
CREATE TABLE "customer_kyc_records" (
  "id"                   TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "customerId"           TEXT,
  "sessionId"            TEXT NOT NULL,
  "maskedAadhaar"        TEXT,
  "aadhaarLast4"         TEXT,
  "uidToken"             TEXT,
  "verifiedName"         TEXT,
  "verifiedDob"          TEXT,
  "verifiedGender"       TEXT,
  "verifiedAddress"      JSONB,
  "photoPath"            TEXT,
  "providerResponseCode" TEXT,
  "verifiedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_kyc_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_kyc_records_sessionId_key" UNIQUE ("sessionId"),
  CONSTRAINT "customer_kyc_records_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "kyc_verification_sessions"("id") ON DELETE RESTRICT
);
CREATE INDEX "customer_kyc_records_customerId_idx" ON "customer_kyc_records"("customerId");
CREATE INDEX "customer_kyc_records_sessionId_idx" ON "customer_kyc_records"("sessionId");

-- ── kyc_audit_logs ────────────────────────────────────────────────────────────
CREATE TABLE "kyc_audit_logs" (
  "id"          TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "sessionId"   TEXT,
  "customerId"  TEXT,
  "actorId"     TEXT,
  "event"       TEXT NOT NULL,
  "status"      TEXT,
  "ipAddress"   TEXT,
  "userAgent"   TEXT,
  "requestId"   TEXT,
  "meta"        JSONB,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kyc_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kyc_audit_logs_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "kyc_verification_sessions"("id") ON DELETE SET NULL
);
CREATE INDEX "kyc_audit_logs_sessionId_idx" ON "kyc_audit_logs"("sessionId");
CREATE INDEX "kyc_audit_logs_customerId_idx" ON "kyc_audit_logs"("customerId");
CREATE INDEX "kyc_audit_logs_event_idx" ON "kyc_audit_logs"("event");
CREATE INDEX "kyc_audit_logs_createdAt_idx" ON "kyc_audit_logs"("createdAt");
