-- AlterTable
ALTER TABLE "loans" ADD COLUMN "emiStartDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "guarantors" ADD COLUMN "idProofType" TEXT;
