-- Surepass "Credit Report CIBIL PDF": one row per bureau enquiry. The PDF itself lives in private S3 (pdfKey).
CREATE TABLE "cibil_reports" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "score" INTEGER,
    "clientId" TEXT,
    "pdfKey" TEXT,
    "errorCode" TEXT,
    "consentVersion" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cibil_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cibil_reports_customerId_createdAt_idx" ON "cibil_reports"("customerId", "createdAt");

ALTER TABLE "cibil_reports" ADD CONSTRAINT "cibil_reports_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cibil_reports" ADD CONSTRAINT "cibil_reports_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
