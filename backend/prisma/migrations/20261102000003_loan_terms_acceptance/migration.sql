-- Records that the loan agreement was shown and accepted when the loan was created
ALTER TABLE "loans" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN "termsAcceptedBy" TEXT,
ADD COLUMN "termsVersion" TEXT,
ADD COLUMN "termsLanguage" TEXT;
