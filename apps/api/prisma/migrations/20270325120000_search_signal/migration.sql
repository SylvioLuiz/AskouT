-- Buscas do Explorar traduzidas em gostos (tipo de local, gênero musical e local pesquisado).
CREATE TABLE "SearchSignal" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "query" TEXT NOT NULL,
    "tasteIds" TEXT[],
    "genres" TEXT[],
    "venueId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchSignal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SearchSignal_userId_createdAt_idx" ON "SearchSignal"("userId", "createdAt");

ALTER TABLE "SearchSignal" ADD CONSTRAINT "SearchSignal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
