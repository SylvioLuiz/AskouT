-- Fotos de evento públicas ou privadas: as públicas aparecem também nas fotos do local. Privada é o padrão (lembrança).
ALTER TABLE "FeedPost" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AlbumPhoto" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "FeedPost_placeEventId_isPublic_idx" ON "FeedPost"("placeEventId", "isPublic");
CREATE INDEX "AlbumPhoto_albumId_isPublic_idx" ON "AlbumPhoto"("albumId", "isPublic");
