-- CreateTable
CREATE TABLE "FlashList" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "memberIds" UUID[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSentAt" TIMESTAMP(3),

    CONSTRAINT "FlashList_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FlashList_ownerId_idx" ON "FlashList"("ownerId");

-- AddForeignKey
ALTER TABLE "FlashList" ADD CONSTRAINT "FlashList_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
