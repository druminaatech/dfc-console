-- Surepass CIBIL score: consent version, Surepass client_id, name check, re-check reason, optional loan link
ALTER TABLE "credit_score_requests"
  ADD COLUMN "clientId" TEXT,
  ADD COLUMN "consentVersion" TEXT,
  ADD COLUMN "nameMismatch" BOOLEAN,
  ADD COLUMN "recheckReason" TEXT,
  ADD COLUMN "loanId" TEXT;

ALTER TABLE "credit_score_requests" ADD CONSTRAINT "credit_score_requests_loanId_fkey"
  FOREIGN KEY ("loanId") REFERENCES "loans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "credit_score_requests_loanId_idx" ON "credit_score_requests"("loanId");
