-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LoanStatus" ADD VALUE 'NEW';
ALTER TYPE "LoanStatus" ADD VALUE 'PENDING_APPROVAL';
ALTER TYPE "LoanStatus" ADD VALUE 'DISBURSEMENT_PENDING';
ALTER TYPE "LoanStatus" ADD VALUE 'DISBURSED';
ALTER TYPE "LoanStatus" ADD VALUE 'OVERDUE';
ALTER TYPE "LoanStatus" ADD VALUE 'COMPLETED';

-- RenameForeignKey
ALTER TABLE "documents" RENAME CONSTRAINT "documents_customerDraftId_fkey" TO "documents_customer_draft_id_fkey";

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
