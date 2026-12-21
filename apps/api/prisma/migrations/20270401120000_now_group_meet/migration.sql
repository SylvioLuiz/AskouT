-- NOW: encontro em grupo. Quem está num encontro chama mais amigos; cada convite para entrar aponta para o encontro.
ALTER TABLE "FlashInvite" ADD COLUMN "meetId" UUID;
ALTER TABLE "FlashInvite" ADD COLUMN "fromLeft" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FlashInvite" ADD COLUMN "toLeft" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FlashInvite" ADD COLUMN "requireApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FlashInvite" ADD COLUMN "awaitingApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "FlashInvite" ADD COLUMN "approvedBy" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
ALTER TABLE "FlashInvite" ADD COLUMN "groupConversationId" UUID;
CREATE INDEX "FlashInvite_meetId_status_idx" ON "FlashInvite"("meetId", "status");
