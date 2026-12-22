-- Evento só para maiores de 18 anos.
ALTER TABLE "PlaceEvent" ADD COLUMN "adultOnly" BOOLEAN NOT NULL DEFAULT false;
