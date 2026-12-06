-- Proteção judicial: retenção legal por pessoa, registros de acesso (Marco Civil, art. 15) e cópias preservadas.

-- CreateTable
CREATE TABLE "LegalHold" (
    "userId" UUID NOT NULL,
    "label" TEXT,
    "reason" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,
    "by" UUID,

    CONSTRAINT "LegalHold_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AccessLog" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "ip" TEXT NOT NULL,
    "port" INTEGER,
    "userAgent" TEXT,
    "surface" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalHoldPreservation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalHoldPreservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccessLog_userId_at_idx" ON "AccessLog"("userId", "at");
CREATE INDEX "AccessLog_at_idx" ON "AccessLog"("at");
CREATE INDEX "LegalHoldPreservation_userId_idx" ON "LegalHoldPreservation"("userId");
CREATE INDEX "LegalHoldPreservation_kind_createdAt_idx" ON "LegalHoldPreservation"("kind", "createdAt");
