-- AlterTable
ALTER TABLE "loans" ADD COLUMN     "foreclosedAt" TIMESTAMP(3),
ADD COLUMN     "foreclosedBy" TEXT,
ADD COLUMN     "foreclosureAmount" DOUBLE PRECISION,
ADD COLUMN     "foreclosureCharge" DOUBLE PRECISION;
