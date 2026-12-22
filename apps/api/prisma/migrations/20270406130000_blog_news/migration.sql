-- Notícias coletadas a cada 5 horas para o blog do site (Gestão > Blog do site). Limpas após 30 dias.
CREATE TABLE "BlogNews" (
    "id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SITE',
    "publishedAt" TIMESTAMP(3),
    "collectedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlogNews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BlogNews_url_key" ON "BlogNews"("url");
CREATE INDEX "BlogNews_collectedAt_idx" ON "BlogNews"("collectedAt");
