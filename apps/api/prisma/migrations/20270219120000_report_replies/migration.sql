-- Resposta da gestão para quem fez a denúncia (aviso no app e lista "Suas denúncias").

-- CreateTable
CREATE TABLE "ReportReply" (
    "id" UUID NOT NULL,
    "reportType" TEXT NOT NULL,
    "reportId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "subjectKind" TEXT NOT NULL,
    "subjectName" TEXT,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "resolution" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "ReportReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportReply_reportType_reportId_key" ON "ReportReply"("reportType", "reportId");
CREATE INDEX "ReportReply_reporterId_seenAt_idx" ON "ReportReply"("reporterId", "seenAt");

-- AddForeignKey
ALTER TABLE "ReportReply" ADD CONSTRAINT "ReportReply_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
