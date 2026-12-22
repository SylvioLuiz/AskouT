-- Corrida até o evento no chat do grupo de um evento particular. Só a distância de quem corre fica guardada, nunca a posição.
CREATE TABLE "EventRace" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "eventPostId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "endedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "EventRace_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EventRaceRunner" (
    "raceId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startDistanceM" INTEGER NOT NULL,
    "lastDistanceM" INTEGER NOT NULL,
    "lastFixAt" TIMESTAMP(3) NOT NULL,
    "arrivedAt" TIMESTAMP(3),
    "place" INTEGER,

    CONSTRAINT "EventRaceRunner_pkey" PRIMARY KEY ("raceId","userId")
);

CREATE INDEX "EventRace_conversationId_createdAt_idx" ON "EventRace"("conversationId", "createdAt");
CREATE INDEX "EventRace_status_idx" ON "EventRace"("status");
CREATE UNIQUE INDEX "EventRaceRunner_userId_conversationId_day_key" ON "EventRaceRunner"("userId", "conversationId", "day");
CREATE INDEX "EventRaceRunner_userId_joinedAt_idx" ON "EventRaceRunner"("userId", "joinedAt");

ALTER TABLE "EventRace" ADD CONSTRAINT "EventRace_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventRace" ADD CONSTRAINT "EventRace_eventPostId_fkey" FOREIGN KEY ("eventPostId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventRaceRunner" ADD CONSTRAINT "EventRaceRunner_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "EventRace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
