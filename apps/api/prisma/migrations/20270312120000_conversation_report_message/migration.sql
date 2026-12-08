-- Denúncia de uma mensagem do chat: vazio = a conversa toda (as denúncias antigas continuam assim).
ALTER TABLE "ConversationReport" ADD COLUMN "messageId" TEXT NOT NULL DEFAULT '';
DROP INDEX "ConversationReport_conversationId_reporterId_key";
CREATE UNIQUE INDEX "ConversationReport_conversationId_reporterId_messageId_key" ON "ConversationReport"("conversationId", "reporterId", "messageId");
