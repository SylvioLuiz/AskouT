-- Regras que o Prisma não expressa para "Quero ir", match e dicas (rodar depois da migração 20270314120000_dias_sem_evento).
DO $$ BEGIN
  ALTER TABLE "VenueWishMatch" ADD CONSTRAINT "VenueWishMatch_pair_order" CHECK ("userA" < "userB");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "VenueTip" ADD CONSTRAINT "VenueTip_text_len" CHECK (char_length("text") BETWEEN 1 AND 280);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "VenueTipPhoto" ADD CONSTRAINT "VenueTipPhoto_size" CHECK (octet_length("data") BETWEEN 1 AND 307200 AND "mime" IN ('image/jpeg', 'image/png', 'image/webp'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Ficha do local: o servidor confere as opções; aqui só um teto de tamanho.
DO $$ BEGIN
  ALTER TABLE "Venue" ADD CONSTRAINT "Venue_detailsJson_size" CHECK ("detailsJson" IS NULL OR length("detailsJson") <= 4000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Cardápio: teto do texto e dos arquivos (PDF até 10 MB, foto até 2 MB).
DO $$ BEGIN
  ALTER TABLE "VenueMenu" ADD CONSTRAINT "VenueMenu_text_len" CHECK ("text" IS NULL OR char_length("text") BETWEEN 1 AND 8000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "VenueMenuFile" ADD CONSTRAINT "VenueMenuFile_kind" CHECK (
    ("mime" = 'application/pdf' AND octet_length("data") BETWEEN 1 AND 10485760)
    OR ("mime" IN ('image/jpeg', 'image/png', 'image/webp') AND octet_length("data") BETWEEN 1 AND 2097152));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
