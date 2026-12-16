-- Chapelaria: cobrança por item, por pessoa ou por tamanho de saco.

-- CreateEnum
CREATE TYPE "CloakroomPriceMode" AS ENUM ('ITEM', 'PERSON', 'BAG');

-- AlterTable
ALTER TABLE "CloakroomSetting" ADD COLUMN "priceMode" "CloakroomPriceMode" NOT NULL DEFAULT 'ITEM',
ADD COLUMN "bagSizes" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "CloakroomTicket" ADD COLUMN "bagSize" TEXT;
