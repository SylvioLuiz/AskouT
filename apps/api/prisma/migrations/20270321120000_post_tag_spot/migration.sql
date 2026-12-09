-- Marcação num ponto de uma foto do post (como no álbum): a foto e o ponto (0 a 1).
ALTER TABLE "PostTag" ADD COLUMN "imageId" UUID;
ALTER TABLE "PostTag" ADD COLUMN "spotX" DOUBLE PRECISION;
ALTER TABLE "PostTag" ADD COLUMN "spotY" DOUBLE PRECISION;
