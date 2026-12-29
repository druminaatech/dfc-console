-- CreateTable
CREATE TABLE "digilocker_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "docTypes" TEXT[],
    "documentsConsented" TEXT[],
    "redirectUrl" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "digilocker_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "digilocker_sessions_userId_idx" ON "digilocker_sessions"("userId");

-- CreateIndex
CREATE INDEX "digilocker_sessions_status_idx" ON "digilocker_sessions"("status");

-- CreateIndex
CREATE INDEX "digilocker_sessions_createdAt_idx" ON "digilocker_sessions"("createdAt");
