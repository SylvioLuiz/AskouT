-- CreateTable
CREATE TABLE "FeedPoll" (
    "id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "day" TEXT,
    "position" INTEGER NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedPoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedPollVote" (
    "pollId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "option" TEXT NOT NULL,
    "latCell" INTEGER,
    "lngCell" INTEGER,
    "votedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedPollVote_pkey" PRIMARY KEY ("pollId","userId")
);

-- CreateTable
CREATE TABLE "FeedPollSuggestion" (
    "pollId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "suggestedId" UUID NOT NULL,
    "shownAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedPollSuggestion_pkey" PRIMARY KEY ("pollId","userId","suggestedId")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeedPoll_day_key" ON "FeedPoll"("day");

-- CreateIndex
CREATE INDEX "FeedPoll_position_idx" ON "FeedPoll"("position");

-- CreateIndex
CREATE INDEX "FeedPollVote_pollId_option_latCell_lngCell_idx" ON "FeedPollVote"("pollId", "option", "latCell", "lngCell");

-- CreateIndex
CREATE INDEX "FeedPollVote_votedAt_idx" ON "FeedPollVote"("votedAt");

-- CreateIndex
CREATE INDEX "FeedPollVote_userId_idx" ON "FeedPollVote"("userId");

-- CreateIndex
CREATE INDEX "FeedPollSuggestion_userId_suggestedId_idx" ON "FeedPollSuggestion"("userId", "suggestedId");

-- CreateIndex
CREATE INDEX "FeedPollSuggestion_suggestedId_idx" ON "FeedPollSuggestion"("suggestedId");

-- AddForeignKey
ALTER TABLE "FeedPollVote" ADD CONSTRAINT "FeedPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "FeedPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedPollVote" ADD CONSTRAINT "FeedPollVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedPollSuggestion" ADD CONSTRAINT "FeedPollSuggestion_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "FeedPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedPollSuggestion" ADD CONSTRAINT "FeedPollSuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedPollSuggestion" ADD CONSTRAINT "FeedPollSuggestion_suggestedId_fkey" FOREIGN KEY ("suggestedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- As 10 primeiras enquetes. Saem uma por dia, na ordem, a partir do primeiro dia em que o app for aberto com esta versão.
INSERT INTO "FeedPoll" ("id", "question", "options", "position") VALUES
  ('fd91ec4c-b883-527b-b4b8-1253f85188a5', 'Hoje é bar, show ou sofá?', '[{"id": "1", "label": "Bar"}, {"id": "2", "label": "Show"}, {"id": "3", "label": "Sofá"}]', 1),
  ('c2b3df0d-71d0-5ba9-ba51-1c9b4e617642', 'Qual é a sexta perfeita?', '[{"id": "1", "label": "Boteco"}, {"id": "2", "label": "Balada"}, {"id": "3", "label": "Show ao vivo"}, {"id": "4", "label": "Jantar com calma"}]', 2),
  ('348ebc14-9468-5035-b6d3-8eb11608981d', 'O que toca no seu rolê?', '[{"id": "1", "label": "Samba e pagode"}, {"id": "2", "label": "Sertanejo"}, {"id": "3", "label": "Funk"}, {"id": "4", "label": "Rock"}, {"id": "5", "label": "Eletrônica"}]', 3),
  ('44482151-a31c-57f4-a549-b8f98d160992', 'Rolê bom começa que horas?', '[{"id": "1", "label": "De tarde"}, {"id": "2", "label": "No happy hour"}, {"id": "3", "label": "Depois das 22h"}]', 4),
  ('efdc9047-502d-5244-b1c6-c11387dd56be', 'Domingo é dia de quê?', '[{"id": "1", "label": "Praia ou parque"}, {"id": "2", "label": "Churrasco"}, {"id": "3", "label": "Cinema"}, {"id": "4", "label": "Não sair da cama"}]', 5),
  ('a7f43401-d2f2-52ca-b8cd-bacc81cc36a1', 'Você é quem no grupo?', '[{"id": "1", "label": "Chega cedo"}, {"id": "2", "label": "Chega atrasado"}, {"id": "3", "label": "Fecha o lugar"}, {"id": "4", "label": "Cancela na hora"}]', 6),
  ('bd057465-55a6-5952-8e11-a2b7ac179c9d', 'O que não pode faltar num rolê?', '[{"id": "1", "label": "Comida boa"}, {"id": "2", "label": "Música ao vivo"}, {"id": "3", "label": "Lugar para sentar"}, {"id": "4", "label": "Pista de dança"}]', 7),
  ('8a833b5f-b774-559e-b0e9-83b10dc8124f', 'Rolê ideal tem quanta gente?', '[{"id": "1", "label": "Só 2 ou 3"}, {"id": "2", "label": "De 4 a 10"}, {"id": "3", "label": "Quanto mais, melhor"}]', 8),
  ('c9156721-e980-5e85-9ccf-3d71fdf1032b', 'Qual programa você faria sem companhia?', '[{"id": "1", "label": "Show"}, {"id": "2", "label": "Cinema"}, {"id": "3", "label": "Café"}, {"id": "4", "label": "Nenhum, só com gente"}]', 9),
  ('2ca15a5e-dff5-5b64-aaa0-8621e9a1067b', 'Próximo rolê diferente: qual você topa?', '[{"id": "1", "label": "Karaokê"}, {"id": "2", "label": "Festival"}, {"id": "3", "label": "Teatro"}, {"id": "4", "label": "Trilha"}, {"id": "5", "label": "Noite de jogos"}]', 10);
