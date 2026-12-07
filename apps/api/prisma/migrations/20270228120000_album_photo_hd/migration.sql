-- Fotos do álbum em HD: a versão leve continua em "data" (mosaico); a grande só é baixada em tela cheia.
ALTER TABLE "AlbumPhoto" ADD COLUMN "hdMime" TEXT;
ALTER TABLE "AlbumPhoto" ADD COLUMN "hdData" BYTEA;
