-- AlterTable
ALTER TABLE "loans" ADD COLUMN     "writeOffAmount" DOUBLE PRECISION,
ADD COLUMN     "writeOffReason" TEXT,
ADD COLUMN     "writeOffRequestedAt" TIMESTAMP(3),
ADD COLUMN     "writeOffRequestedBy" TEXT,
ADD COLUMN     "writtenOffAt" TIMESTAMP(3),
ADD COLUMN     "writtenOffBy" TEXT;
