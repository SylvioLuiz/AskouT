-- A mesma foto em outra resolução: impressão visual e tamanho, para ficar só a de melhor qualidade.
ALTER TABLE "AlbumPhoto" ADD COLUMN "perceptualHash" TEXT;
ALTER TABLE "AlbumPhoto" ADD COLUMN "width" INTEGER;
ALTER TABLE "AlbumPhoto" ADD COLUMN "height" INTEGER;
