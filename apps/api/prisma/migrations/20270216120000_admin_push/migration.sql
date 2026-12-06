-- Notificações agendadas pela gestão e o registro de entrega por aparelho.
ALTER TABLE "PushSubscription" ADD COLUMN "device" TEXT;

CREATE TABLE "AdminPush" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "userIds" UUID[],
    "platforms" TEXT[],
    "sendAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "total" INTEGER NOT NULL DEFAULT 0,
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "AdminPush_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminPush_status_sendAt_idx" ON "AdminPush"("status", "sendAt");

CREATE TABLE "AdminPushDelivery" (
    "id" UUID NOT NULL,
    "pushId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "platform" TEXT NOT NULL,
    "device" TEXT,
    "tokenTail" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminPushDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminPushDelivery_pushId_idx" ON "AdminPushDelivery"("pushId");
ALTER TABLE "AdminPushDelivery" ADD CONSTRAINT "AdminPushDelivery_pushId_fkey" FOREIGN KEY ("pushId") REFERENCES "AdminPush"("id") ON DELETE CASCADE ON UPDATE CASCADE;
