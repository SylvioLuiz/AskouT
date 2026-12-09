-- Motor do Hunter que achou o evento (nome legível), para a gestão mostrar na origem.
ALTER TABLE "HunterEventLink" ADD COLUMN "source" TEXT;
