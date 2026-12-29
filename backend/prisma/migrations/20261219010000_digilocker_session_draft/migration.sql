-- AlterTable
ALTER TABLE "digilocker_sessions" ADD COLUMN     "appliedAt" TIMESTAMP(3),
ADD COLUMN     "consentId" TEXT,
ADD COLUMN     "draftId" TEXT;
