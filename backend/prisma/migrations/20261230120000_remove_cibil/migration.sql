-- CIBIL / credit score feature removed (2026-12-30): every check, consent record and saved score is deleted permanently.
DROP TABLE "credit_score_requests";

ALTER TABLE "customers"
  DROP COLUMN "civilScore",
  DROP COLUMN "civilScoreDate";
