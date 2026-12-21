-- Posts da gestão para o Instagram e o LinkedIn da marca (Gestão > Redes sociais)
CREATE TABLE "SocialPost" (
    "id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "link" TEXT,
    "altText" TEXT,
    "image" BYTEA,
    "networks" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMP(3),
    "results" JSONB NOT NULL DEFAULT '{}',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SocialPost_status_scheduledAt_idx" ON "SocialPost"("status", "scheduledAt");
CREATE INDEX "SocialPost_createdAt_idx" ON "SocialPost"("createdAt");
