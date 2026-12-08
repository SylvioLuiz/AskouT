-- "Quem topa hoje?": convite para ligar o NOW nos dias e horários de mais movimento.
-- Quem não quer receber desliga em Notificações; o envio fica registrado em FlashUsage (kind NUDGE).
ALTER TABLE "NotificationSetting" ADD COLUMN "muteNudges" BOOLEAN NOT NULL DEFAULT false;

-- Os horários de pico saem de quantas pessoas ligaram o NOW em cada dia da semana e hora (kind + período).
CREATE INDEX "FlashUsage_kind_at_idx" ON "FlashUsage"("kind", "at");
