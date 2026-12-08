-- "Quem topa hoje?": cada pessoa pode desligar só esse aviso em Notificações.
-- Quem recebeu fica registrado em FlashUsage (kind NUDGE), para o limite por semana.
ALTER TABLE "NotificationSetting" ADD COLUMN "muteNudges" BOOLEAN NOT NULL DEFAULT false;
