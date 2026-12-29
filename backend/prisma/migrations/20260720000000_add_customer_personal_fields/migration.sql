-- Migration: add_customer_personal_fields
-- Adds: street, motherName, jobAddress to customers table
-- These fields were added to PersonalData (Step1PersonalBank) and must be persisted.

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "street"      TEXT,
  ADD COLUMN IF NOT EXISTS "motherName"  TEXT,
  ADD COLUMN IF NOT EXISTS "jobAddress"  TEXT;

-- Index on motherName for search
CREATE INDEX IF NOT EXISTS "customers_motherName_idx" ON "customers"("motherName");
