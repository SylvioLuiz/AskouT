-- Evento cancelado (de pessoa ou do local): quando foi cancelado. Nulo: não está cancelado.
ALTER TABLE "Post" ADD COLUMN "eventCancelledAt" TIMESTAMP(3);
ALTER TABLE "PlaceEvent" ADD COLUMN "cancelledAt" TIMESTAMP(3);
