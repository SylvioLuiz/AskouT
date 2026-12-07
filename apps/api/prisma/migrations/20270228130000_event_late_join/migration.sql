-- Entrar depois que o evento acabou (convite ou Eu fui).
ALTER TABLE "Post" ADD COLUMN "eventLateJoin" BOOLEAN NOT NULL DEFAULT false;
