-- Funções para os dias sem evento: lista "Quero ir" (com aviso de match entre amigos), dicas dos locais com foto
-- e índice para o selo Explorador (locais diferentes com check-in de cada pessoa).

CREATE INDEX "VenueCheckin_userId_createdAt_idx" ON "VenueCheckin"("userId", "createdAt");

CREATE TABLE "VenueWish" (
    "userId" UUID NOT NULL,
    "venueId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueWish_pkey" PRIMARY KEY ("userId", "venueId")
);
CREATE INDEX "VenueWish_venueId_idx" ON "VenueWish"("venueId");
CREATE INDEX "VenueWish_userId_createdAt_idx" ON "VenueWish"("userId", "createdAt");
ALTER TABLE "VenueWish" ADD CONSTRAINT "VenueWish_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueWish" ADD CONSTRAINT "VenueWish_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenueWishMatch" (
    "venueId" UUID NOT NULL,
    "userA" UUID NOT NULL,
    "userB" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueWishMatch_pkey" PRIMARY KEY ("venueId", "userA", "userB")
);
CREATE INDEX "VenueWishMatch_userA_idx" ON "VenueWishMatch"("userA");
CREATE INDEX "VenueWishMatch_userB_idx" ON "VenueWishMatch"("userB");
ALTER TABLE "VenueWishMatch" ADD CONSTRAINT "VenueWishMatch_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueWishMatch" ADD CONSTRAINT "VenueWishMatch_userA_fkey" FOREIGN KEY ("userA") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueWishMatch" ADD CONSTRAINT "VenueWishMatch_userB_fkey" FOREIGN KEY ("userB") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenueTip" (
    "id" UUID NOT NULL,
    "venueId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "photoMime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueTip_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VenueTip_venueId_createdAt_idx" ON "VenueTip"("venueId", "createdAt");
CREATE INDEX "VenueTip_authorId_createdAt_idx" ON "VenueTip"("authorId", "createdAt");
ALTER TABLE "VenueTip" ADD CONSTRAINT "VenueTip_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueTip" ADD CONSTRAINT "VenueTip_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenueTipPhoto" (
    "tipId" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    CONSTRAINT "VenueTipPhoto_pkey" PRIMARY KEY ("tipId")
);
ALTER TABLE "VenueTipPhoto" ADD CONSTRAINT "VenueTipPhoto_tipId_fkey" FOREIGN KEY ("tipId") REFERENCES "VenueTip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ficha do local: acessibilidade, público, lotação e estrutura.
ALTER TABLE "Venue" ADD COLUMN "detailsJson" TEXT;

-- "Quem estava lá" e números do dono: check-ins do local por período.
CREATE INDEX "VenueCheckin_venueId_createdAt_idx" ON "VenueCheckin"("venueId", "createdAt");

-- Cardápio do local: texto simples e arquivos (PDF ou fotos).
CREATE TABLE "VenueMenu" (
    "venueId" UUID NOT NULL,
    "text" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueMenu_pkey" PRIMARY KEY ("venueId")
);
ALTER TABLE "VenueMenu" ADD CONSTRAINT "VenueMenu_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenueMenuFile" (
    "id" UUID NOT NULL,
    "venueId" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VenueMenuFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VenueMenuFile_venueId_position_idx" ON "VenueMenuFile"("venueId", "position");
ALTER TABLE "VenueMenuFile" ADD CONSTRAINT "VenueMenuFile_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "VenueMenu"("venueId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Números do dono: quem abriu a página do local por dia e se estava fechado.
CREATE TABLE "VenueVisit" (
    "venueId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "closed" BOOLEAN NOT NULL,
    CONSTRAINT "VenueVisit_pkey" PRIMARY KEY ("venueId", "userId", "day")
);
CREATE INDEX "VenueVisit_venueId_at_idx" ON "VenueVisit"("venueId", "at");
CREATE INDEX "VenueVisit_userId_idx" ON "VenueVisit"("userId");
ALTER TABLE "VenueVisit" ADD CONSTRAINT "VenueVisit_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueVisit" ADD CONSTRAINT "VenueVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
