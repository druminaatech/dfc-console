-- Migration: add_aadhaar_offline_kyc_records
-- Stores parsed Aadhaar offline e-KYC XML data linked to a customer.
-- Photo is stored as encrypted bytea (AES-256-GCM, encrypted at application layer).
-- Full Aadhaar number is NEVER stored — only the masked UID from the XML file.

CREATE TABLE "aadhaar_offline_kyc_records" (
    "id"            TEXT        NOT NULL,
    "customer_id"   TEXT        NOT NULL,
    "reference_id"  TEXT        NOT NULL,
    "masked_uid"    TEXT        NOT NULL,
    "name"          TEXT        NOT NULL,
    "dob"           DATE        NOT NULL,
    "gender"        TEXT        NOT NULL,
    "address"       JSONB       NOT NULL,
    "photo"         BYTEA,
    "kyc_timestamp" TIMESTAMP(3) NOT NULL,
    "consent_given" BOOLEAN     NOT NULL DEFAULT false,
    "uploaded_by"   TEXT        NOT NULL,
    "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aadhaar_offline_kyc_records_pkey" PRIMARY KEY ("id")
);

-- Unique reference_id prevents duplicate XML uploads
CREATE UNIQUE INDEX "aadhaar_offline_kyc_records_reference_id_key"
    ON "aadhaar_offline_kyc_records"("reference_id");

CREATE INDEX "aadhaar_offline_kyc_records_customer_id_idx"
    ON "aadhaar_offline_kyc_records"("customer_id");

CREATE INDEX "aadhaar_offline_kyc_records_reference_id_idx"
    ON "aadhaar_offline_kyc_records"("reference_id");

CREATE INDEX "aadhaar_offline_kyc_records_created_at_idx"
    ON "aadhaar_offline_kyc_records"("created_at");

-- FK to customers table
ALTER TABLE "aadhaar_offline_kyc_records"
    ADD CONSTRAINT "aadhaar_offline_kyc_records_customer_id_fkey"
    FOREIGN KEY ("customer_id")
    REFERENCES "customers"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
