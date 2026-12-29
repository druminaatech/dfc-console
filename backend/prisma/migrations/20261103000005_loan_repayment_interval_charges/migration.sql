-- Repayment interval, loan date and extra charges. File Charges reuses the existing "processingFee" column.
CREATE TYPE "RepaymentInterval" AS ENUM ('DAYS_7', 'DAYS_15', 'MONTHLY');

ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'SECURITY_DEPOSIT';
ALTER TYPE "DocumentType" ADD VALUE IF NOT EXISTS 'RECEIVER_ID';

ALTER TABLE "loans"
  ADD COLUMN "loanDate" TIMESTAMP(3),
  ADD COLUMN "repaymentInterval" "RepaymentInterval" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "extraCharges" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Existing loans: loan date is the day they were created
UPDATE "loans" SET "loanDate" = "createdAt" WHERE "loanDate" IS NULL;
