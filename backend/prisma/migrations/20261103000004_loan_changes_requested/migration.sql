-- Reviewer can send a loan back to staff with a reason ("Request changes").
ALTER TYPE "LoanStatus" ADD VALUE IF NOT EXISTS 'CHANGES_REQUESTED';

ALTER TABLE "loans"
  ADD COLUMN IF NOT EXISTS "changesRequestedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "changesRequestedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "changesRequestedAt" TIMESTAMP(3);
