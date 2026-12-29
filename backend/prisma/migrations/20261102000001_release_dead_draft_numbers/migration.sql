-- Free the numbers held by already cancelled/expired drafts so they can be reused
UPDATE "customer_drafts"
SET "draftNo" = "draftNo" || '~' || LEFT("id", 8)
WHERE "status" IN ('CANCELLED', 'EXPIRED') AND "draftNo" NOT LIKE '%~%';
