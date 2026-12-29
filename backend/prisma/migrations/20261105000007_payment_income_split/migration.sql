-- How each payment was split when collected, so income for a past month never changes.
-- Older payments stay empty and reports estimate them as before.
ALTER TABLE "payments" ADD COLUMN "feesPaid" DOUBLE PRECISION,
ADD COLUMN "interestPaid" DOUBLE PRECISION,
ADD COLUMN "principalPaid" DOUBLE PRECISION;
