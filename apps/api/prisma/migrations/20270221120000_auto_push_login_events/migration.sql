-- Registro das notificações automáticas (para a gestão) e dos logins de cada pessoa (último, quantos e o aparelho).
CREATE TABLE "AutoPush" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "deliveries" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AutoPush_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AutoPush_createdAt_idx" ON "AutoPush"("createdAt");
CREATE INDEX "AutoPush_userId_createdAt_idx" ON "AutoPush"("userId", "createdAt");
CREATE INDEX "AutoPush_status_createdAt_idx" ON "AutoPush"("status", "createdAt");
ALTER TABLE "AutoPush" ADD CONSTRAINT "AutoPush_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LoginEvent" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "device" TEXT NOT NULL,
    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LoginEvent_userId_at_idx" ON "LoginEvent"("userId", "at");
ALTER TABLE "LoginEvent" ADD CONSTRAINT "LoginEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
