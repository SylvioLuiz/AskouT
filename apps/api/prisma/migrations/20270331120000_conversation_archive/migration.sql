-- Arquivar conversa (só para quem arquivou): sai da lista principal e fica em "Arquivadas".
ALTER TABLE "ConversationParticipant" ADD COLUMN "archivedAt" TIMESTAMP(3);
