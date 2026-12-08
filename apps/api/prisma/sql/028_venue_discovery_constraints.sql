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
