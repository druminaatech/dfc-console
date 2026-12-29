-- Add paymentDetails JSON column to payments table
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "paymentDetails" JSONB;
