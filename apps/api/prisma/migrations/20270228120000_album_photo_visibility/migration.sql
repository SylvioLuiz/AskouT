-- Quem vê cada foto do álbum: PUBLIC, TAGGED (só marcados), FRIENDS (quem foi e é amigo de quem postou) ou GROUP (um grupo do evento).
ALTER TABLE "AlbumPhoto" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'FRIENDS';
ALTER TABLE "AlbumPhoto" ADD COLUMN "visibleGroupId" UUID;
-- As que já apareciam nas fotos do local continuam públicas.
UPDATE "AlbumPhoto" SET "visibility" = 'PUBLIC' WHERE "isPublic" = true;
