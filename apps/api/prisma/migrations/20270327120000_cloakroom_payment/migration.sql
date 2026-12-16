-- Chapelaria: pagamento opcional do ticket pelo app (Pix/cartão). Quem não paga pelo app continua pagando na porta.

-- CreateEnum
CREATE TYPE "CloakroomPaymentStatus" AS ENUM ('NONE', 'PENDING', 'PAID');

-- AlterTable
ALTER TABLE "CloakroomSetting" ADD COLUMN "payInApp" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CloakroomTicket" ADD COLUMN "paymentStatus" "CloakroomPaymentStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN "amountCents" INTEGER,
ADD COLUMN "chargeId" TEXT,
ADD COLUMN "payCode" TEXT,
ADD COLUMN "payUrl" TEXT,
ADD COLUMN "paidAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "CloakroomTicket_chargeId_key" ON "CloakroomTicket"("chargeId");
