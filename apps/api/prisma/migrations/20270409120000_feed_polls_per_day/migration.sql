-- Mais de uma enquete por dia: cada dia tem vagas numeradas (0, 1, 2...).
ALTER TABLE "FeedPoll" ADD COLUMN "slot" INTEGER NOT NULL DEFAULT 0;

DROP INDEX "FeedPoll_day_key";

CREATE UNIQUE INDEX "FeedPoll_day_slot_key" ON "FeedPoll"("day", "slot");
