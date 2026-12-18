-- Quem enviou a foto do post, quando não foi o autor (capa trocada por outro organizador).
ALTER TABLE "PostImage" ADD COLUMN "uploadedById" UUID;
