-- Hora do encontro do NOW: quem propôs, quando, e se o outro aceitou.
ALTER TABLE "FlashInvite" ADD COLUMN "meetAt" TIMESTAMP(3), ADD COLUMN "meetAtBy" UUID, ADD COLUMN "meetAtConfirmedAt" TIMESTAMP(3);
