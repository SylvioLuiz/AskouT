-- Capa do álbum escolhida por quem organiza, legenda nas fotos e fotos que vieram de uma publicação no feed do evento.
ALTER TABLE "Album" ADD COLUMN "coverPhotoId" UUID;
ALTER TABLE "AlbumPhoto" ADD COLUMN "caption" TEXT;
ALTER TABLE "AlbumPhoto" ADD COLUMN "sourceFeedPostId" UUID;
CREATE INDEX "AlbumPhoto_sourceFeedPostId_idx" ON "AlbumPhoto"("sourceFeedPostId");
ALTER TABLE "FeedPost" ADD COLUMN "toAlbum" BOOLEAN NOT NULL DEFAULT false;
