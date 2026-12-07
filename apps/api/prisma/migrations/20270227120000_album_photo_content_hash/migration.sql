-- Impressão digital da foto do álbum: a mesma imagem não entra (nem aparece) duas vezes.
ALTER TABLE "AlbumPhoto" ADD COLUMN "contentHash" TEXT;
UPDATE "AlbumPhoto" SET "contentHash" = encode(sha256("data"), 'hex');
CREATE INDEX "AlbumPhoto_albumId_contentHash_idx" ON "AlbumPhoto"("albumId", "contentHash");
