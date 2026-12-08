-- Notificação da gestão para quem sumiu: há quantos dias sem abrir o app e o grupo de comparação (quem ficou de fora).
ALTER TABLE "AdminPush" ADD COLUMN "inactiveMinDays" INTEGER;
ALTER TABLE "AdminPush" ADD COLUMN "inactiveMaxDays" INTEGER;
ALTER TABLE "AdminPush" ADD COLUMN "controlIds" UUID[] DEFAULT ARRAY[]::UUID[];
