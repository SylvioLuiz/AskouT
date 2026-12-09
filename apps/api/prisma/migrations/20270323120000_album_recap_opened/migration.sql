-- Quando a pessoa abriu o rolê pelo cartão "Seus últimos rolês" da Home: com todos abertos, a seção aparece recolhida.
ALTER TABLE "AlbumMember" ADD COLUMN "recapOpenedAt" TIMESTAMP(3);
