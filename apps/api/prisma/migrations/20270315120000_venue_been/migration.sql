-- "Já fui" na página do local: a pessoa marca que já conheceu o lugar (sem o QR de check-in).

CREATE TABLE "VenueBeen" (
    "userId" UUID NOT NULL,
    "venueId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueBeen_pkey" PRIMARY KEY ("userId", "venueId")
);
CREATE INDEX "VenueBeen_venueId_idx" ON "VenueBeen"("venueId");
CREATE INDEX "VenueBeen_userId_createdAt_idx" ON "VenueBeen"("userId", "createdAt");
ALTER TABLE "VenueBeen" ADD CONSTRAINT "VenueBeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueBeen" ADD CONSTRAINT "VenueBeen_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
