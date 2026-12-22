-- Cópia das fotos, vídeos e áudios do trecho das denúncias de conversa (Gestão > Denúncias)
CREATE TABLE "ConversationReportMedia" (
    "reportId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "sender" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationReportMedia_pkey" PRIMARY KEY ("reportId","messageId")
);

ALTER TABLE "ConversationReportMedia" ADD CONSTRAINT "ConversationReportMedia_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ConversationReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
