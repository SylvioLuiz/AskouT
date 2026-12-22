-- Sugestões automáticas de postagem do blog: motivo da sugestão e "ignorar por agora".
ALTER TABLE "BlogPost" ADD COLUMN "pitch" TEXT;
ALTER TABLE "BlogPost" ADD COLUMN "snoozedUntil" TIMESTAMP(3);
