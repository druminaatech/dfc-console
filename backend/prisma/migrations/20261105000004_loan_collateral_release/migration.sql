-- AlterTable
ALTER TABLE "loans" ADD COLUMN     "collateralReleaseNote" TEXT,
ADD COLUMN     "collateralReleasedAt" TIMESTAMP(3),
ADD COLUMN     "collateralReleasedBy" TEXT,
ADD COLUMN     "collateralReleasedTo" TEXT;
