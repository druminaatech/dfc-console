-- Add customerDraftId FK to documents table (camelCase to match existing column convention)
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "customerDraftId" TEXT;

ALTER TABLE "documents"
  ADD CONSTRAINT "documents_customerDraftId_fkey"
  FOREIGN KEY ("customerDraftId")
  REFERENCES "customer_drafts"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "documents_customerDraftId_idx" ON "documents"("customerDraftId");
