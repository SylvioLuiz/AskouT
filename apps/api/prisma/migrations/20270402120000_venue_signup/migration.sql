-- Inscrições de bares pelo formulário do site (aprovação na gestão)
CREATE TABLE "VenueSignup" (
    "id" UUID NOT NULL,
    "venueName" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "instagram" TEXT,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "message" TEXT,
    "networkKey" TEXT NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedBy" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VenueSignup_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VenueSignup_status_createdAt_idx" ON "VenueSignup"("status", "createdAt");
CREATE INDEX "VenueSignup_networkKey_createdAt_idx" ON "VenueSignup"("networkKey", "createdAt");
CREATE INDEX "VenueSignup_email_idx" ON "VenueSignup"("email");
