-- A guarantor now keeps only name, phone, dob/age, photo, identity proof and bank details.
-- This permanently deletes the dropped columns' data.
ALTER TABLE "guarantors"
  DROP COLUMN "email",
  DROP COLUMN "address",
  DROP COLUMN "relationship",
  DROP COLUMN "aadhaar",
  DROP COLUMN "pan",
  DROP COLUMN "occupation",
  DROP COLUMN "income",
  DROP COLUMN "drivingLicense",
  DROP COLUMN "voterId";
