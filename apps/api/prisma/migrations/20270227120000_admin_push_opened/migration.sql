-- Toque nas notificações da gestão: quem abriu e quantas pessoas abriram.
ALTER TABLE "AdminPush" ADD COLUMN "opened" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdminPushDelivery" ADD COLUMN "openedAt" TIMESTAMP(3);
