-- Apagar álbum (para todos: some da lista e não volta) e tirar álbum da sua lista (só para você).
ALTER TABLE "Album" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "AlbumMember" ADD COLUMN "hiddenAt" TIMESTAMP(3);
