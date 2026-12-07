-- Marcações e curtidas nas fotos dos álbuns (só dentro do álbum).
CREATE TABLE "AlbumPhotoTag" (
    "photoId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlbumPhotoTag_pkey" PRIMARY KEY ("photoId","userId")
);
CREATE INDEX "AlbumPhotoTag_userId_idx" ON "AlbumPhotoTag"("userId");
ALTER TABLE "AlbumPhotoTag" ADD CONSTRAINT "AlbumPhotoTag_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "AlbumPhoto"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlbumPhotoTag" ADD CONSTRAINT "AlbumPhotoTag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AlbumPhotoLike" (
    "photoId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlbumPhotoLike_pkey" PRIMARY KEY ("photoId","userId")
);
CREATE INDEX "AlbumPhotoLike_userId_idx" ON "AlbumPhotoLike"("userId");
ALTER TABLE "AlbumPhotoLike" ADD CONSTRAINT "AlbumPhotoLike_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "AlbumPhoto"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlbumPhotoLike" ADD CONSTRAINT "AlbumPhotoLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
