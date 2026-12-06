-- Reels: vídeo vertical no álbum do evento e no perfil do local.
ALTER TABLE "AlbumPhoto" ADD COLUMN "videoMime" TEXT;
ALTER TABLE "AlbumPhoto" ADD COLUMN "videoData" BYTEA;

CREATE TABLE "VenueReel" (
    "id" UUID NOT NULL,
    "venueId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "caption" TEXT,
    "coverMime" TEXT NOT NULL,
    "coverData" BYTEA NOT NULL,
    "videoMime" TEXT,
    "videoData" BYTEA,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueReel_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VenueReel_venueId_createdAt_idx" ON "VenueReel"("venueId", "createdAt");
CREATE INDEX "VenueReel_authorId_idx" ON "VenueReel"("authorId");
ALTER TABLE "VenueReel" ADD CONSTRAINT "VenueReel_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueReel" ADD CONSTRAINT "VenueReel_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
