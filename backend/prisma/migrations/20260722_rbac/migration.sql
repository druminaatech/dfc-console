-- RBAC Migration: Add new roles, permissions table, user_permissions table

-- 1. Add new role values to the enum
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'BRANCH_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'LOAN_OFFICER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'COLLECTION_AGENT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'VIEWER';

-- 2. Create permissions table
CREATE TABLE IF NOT EXISTS "permissions" (
  "id"          TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "name"        TEXT NOT NULL,
  "description" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "permissions_name_key" ON "permissions"("name");
CREATE INDEX IF NOT EXISTS "permissions_name_idx" ON "permissions"("name");

-- 3. Create user_permissions join table
CREATE TABLE IF NOT EXISTS "user_permissions" (
  "id"           TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "userId"       TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  "grantedBy"    TEXT,
  "grantedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_permissions_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
  CONSTRAINT "user_permissions_permissionId_fkey"
    FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "user_permissions_userId_permissionId_key"
  ON "user_permissions"("userId", "permissionId");
CREATE INDEX IF NOT EXISTS "user_permissions_userId_idx"    ON "user_permissions"("userId");
CREATE INDEX IF NOT EXISTS "user_permissions_permId_idx"    ON "user_permissions"("permissionId");
