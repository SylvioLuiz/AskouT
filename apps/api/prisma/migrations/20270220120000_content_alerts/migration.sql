-- Filtro de palavras da gestão: alertas automáticos de posts, comentários e feed.

-- CreateTable
CREATE TABLE "ContentAlert" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "contentId" UUID,
    "postId" UUID,
    "authorId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "terms" TEXT[],
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,

    CONSTRAINT "ContentAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentAlert_reviewedAt_createdAt_idx" ON "ContentAlert"("reviewedAt", "createdAt");
CREATE INDEX "ContentAlert_createdAt_idx" ON "ContentAlert"("createdAt");
CREATE INDEX "ContentAlert_authorId_idx" ON "ContentAlert"("authorId");

-- AddForeignKey
ALTER TABLE "ContentAlert" ADD CONSTRAINT "ContentAlert_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
