-- Guarantor address and PAN, printed on the Guarantor document
ALTER TABLE "guarantors"
  ADD COLUMN "address" TEXT,
  ADD COLUMN "pan" TEXT;

-- The staff visit to the customer's home, printed as the Verification Report
CREATE TABLE "field_verifications" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "visitedAt" TIMESTAMP(3) NOT NULL,
    "verifiedBy" TEXT NOT NULL,
    "residenceType" TEXT NOT NULL,
    "landlordName" TEXT,
    "landlordAddress" TEXT,
    "neighbourFeedback" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "photoPath" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_verifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "field_verifications_loanId_key" ON "field_verifications"("loanId");
CREATE INDEX "field_verifications_verifiedBy_idx" ON "field_verifications"("verifiedBy");

ALTER TABLE "field_verifications" ADD CONSTRAINT "field_verifications_loanId_fkey"
  FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "field_verifications" ADD CONSTRAINT "field_verifications_verifiedBy_fkey"
  FOREIGN KEY ("verifiedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
