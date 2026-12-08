-- Onda sonora das mensagens de voz (48 barras, um caractere cada). Áudios antigos ficam sem: o app mostra barras neutras.
ALTER TABLE "Message" ADD COLUMN "audioWave" TEXT;
