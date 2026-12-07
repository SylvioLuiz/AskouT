-- Limite do álbum do evento, escolhido por quem organiza: ANY (sem limite), NO_PUBLIC (nada público), TAGGED_ONLY (só marcados).
ALTER TABLE "Album" ADD COLUMN "visibilityLimit" TEXT NOT NULL DEFAULT 'ANY';
