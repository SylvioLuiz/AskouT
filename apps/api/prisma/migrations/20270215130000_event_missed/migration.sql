-- "Não fui": eventos que a pessoa disse que não foi (pode voltar para "Eu fui" pelo perfil).
CREATE TABLE "EventMissed" (
    "userId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventMissed_pkey" PRIMARY KEY ("userId","source","eventId")
);
CREATE INDEX "EventMissed_userId_createdAt_idx" ON "EventMissed"("userId", "createdAt");
ALTER TABLE "EventMissed" ADD CONSTRAINT "EventMissed_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
