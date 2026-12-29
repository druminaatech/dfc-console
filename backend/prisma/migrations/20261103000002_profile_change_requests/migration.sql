CREATE TYPE "ProfileRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "profile_change_requests" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT,
  "phone" TEXT,
  "designation" TEXT,
  "photoPath" TEXT,
  "status" "ProfileRequestStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "rejectReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "profile_change_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "profile_change_requests_userId_status_idx" ON "profile_change_requests"("userId", "status");
CREATE INDEX "profile_change_requests_status_idx" ON "profile_change_requests"("status");

ALTER TABLE "profile_change_requests" ADD CONSTRAINT "profile_change_requests_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
