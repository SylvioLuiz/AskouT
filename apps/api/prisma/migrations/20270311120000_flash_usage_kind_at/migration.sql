-- "Quem topa hoje?" na gestão: horários em que o NOW é ligado e quem ligou depois de cada envio (busca por tipo e hora, de todo mundo).
CREATE INDEX "FlashUsage_kind_at_idx" ON "FlashUsage"("kind", "at");
