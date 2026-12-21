-- "Lugares bons para todos" do evento: localização aproximada (~1 km) que cada participante compartilhou.
CREATE TABLE "EventPlacePosition" (
    "source" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EventPlacePosition_pkey" PRIMARY KEY ("source","eventId","userId")
);
CREATE INDEX "EventPlacePosition_userId_idx" ON "EventPlacePosition"("userId");
ALTER TABLE "EventPlacePosition" ADD CONSTRAINT "EventPlacePosition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
