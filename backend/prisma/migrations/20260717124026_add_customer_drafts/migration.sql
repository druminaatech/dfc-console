-- CreateEnum
CREATE TYPE "CustomerDraftStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'EXPIRED', 'CANCELLED');

-- AlterTable
ALTER TABLE "aadhaar_kyc_sessions" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "otp_requested_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "otp_expires_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "resend_available_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "verified_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "expires_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "updated_at" DROP DEFAULT,
ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "customer_kyc_records" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "verified_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "updated_at" DROP DEFAULT,
ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "guarantors" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "bankAccountNo" TEXT,
ADD COLUMN     "bankBranch" TEXT,
ADD COLUMN     "bankHolderName" TEXT,
ADD COLUMN     "bankIfsc" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "dob" TIMESTAMP(3),
ADD COLUMN     "drivingLicense" TEXT,
ADD COLUMN     "identificationNo" TEXT,
ADD COLUMN     "voterId" TEXT;

-- AlterTable
ALTER TABLE "kyc_audit_logs" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "kyc_consents" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "consent_timestamp" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "nominees" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "bankAccountNo" TEXT,
ADD COLUMN     "bankBranch" TEXT,
ADD COLUMN     "bankHolderName" TEXT,
ADD COLUMN     "bankIfsc" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "identificationNo" TEXT,
ADD COLUMN     "pan" TEXT,
ADD COLUMN     "voterId" TEXT;

-- CreateTable
CREATE TABLE "customer_drafts" (
    "id" TEXT NOT NULL,
    "draftNo" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "status" "CustomerDraftStatus" NOT NULL DEFAULT 'DRAFT',
    "currentStep" INTEGER NOT NULL DEFAULT 1,
    "step1Done" BOOLEAN NOT NULL DEFAULT false,
    "step2Done" BOOLEAN NOT NULL DEFAULT false,
    "step3Done" BOOLEAN NOT NULL DEFAULT false,
    "step4Done" BOOLEAN NOT NULL DEFAULT false,
    "step5Done" BOOLEAN NOT NULL DEFAULT false,
    "step1Data" JSONB,
    "step2Data" JSONB,
    "step3Data" JSONB,
    "step4Data" JSONB,
    "step5Data" JSONB,
    "photoKey" TEXT,
    "customerId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_drafts_draftNo_key" ON "customer_drafts"("draftNo");

-- CreateIndex
CREATE UNIQUE INDEX "customer_drafts_customerId_key" ON "customer_drafts"("customerId");

-- CreateIndex
CREATE INDEX "customer_drafts_createdBy_idx" ON "customer_drafts"("createdBy");

-- CreateIndex
CREATE INDEX "customer_drafts_status_idx" ON "customer_drafts"("status");

-- CreateIndex
CREATE INDEX "customer_drafts_expiresAt_idx" ON "customer_drafts"("expiresAt");

-- CreateIndex
CREATE INDEX "customer_drafts_deletedAt_idx" ON "customer_drafts"("deletedAt");

-- AddForeignKey
ALTER TABLE "customer_kyc_records" ADD CONSTRAINT "customer_kyc_records_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "aadhaar_kyc_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_drafts" ADD CONSTRAINT "customer_drafts_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_drafts" ADD CONSTRAINT "customer_drafts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "customer_kyc_records_session_fk" RENAME TO "customer_kyc_records_session_id_key";

-- RenameIndex
ALTER INDEX "kyc_consents_timestamp_idx" RENAME TO "kyc_consents_consent_timestamp_idx";
