-- A nominee no longer keeps email, address, occupation or income.
-- This permanently deletes the dropped columns' data.
ALTER TABLE "nominees"
  DROP COLUMN "email",
  DROP COLUMN "address",
  DROP COLUMN "occupation",
  DROP COLUMN "income";
