-- Migration: add_nominee_guarantor_fields
-- Adds email, occupation, income to nominees and guarantors
-- These match the new PersonEntry fields added to the frontend store

ALTER TABLE "nominees"
  ADD COLUMN IF NOT EXISTS "email"      TEXT,
  ADD COLUMN IF NOT EXISTS "occupation" TEXT,
  ADD COLUMN IF NOT EXISTS "income"     DOUBLE PRECISION;

ALTER TABLE "guarantors"
  ADD COLUMN IF NOT EXISTS "email"      TEXT,
  ADD COLUMN IF NOT EXISTS "occupation" TEXT,
  ADD COLUMN IF NOT EXISTS "income"     DOUBLE PRECISION;
