-- Tipos de evento passam a vir do catálogo da gestão (AppSetting `event.types`): as colunas viram texto.
-- Os valores gravados ficam iguais (SHOW, NIGHT...), então os eventos existentes mantêm o tipo.
ALTER TABLE "Post" ALTER COLUMN "eventKind" DROP DEFAULT;
ALTER TABLE "Post" ALTER COLUMN "eventKind" TYPE TEXT USING "eventKind"::text;
ALTER TABLE "Post" ALTER COLUMN "eventKind" SET DEFAULT 'OTHER';

ALTER TABLE "PlaceEvent" ALTER COLUMN "kind" DROP DEFAULT;
ALTER TABLE "PlaceEvent" ALTER COLUMN "kind" TYPE TEXT USING "kind"::text;
ALTER TABLE "PlaceEvent" ALTER COLUMN "kind" SET DEFAULT 'OTHER';

ALTER TABLE "VenueCalendarDraft" ALTER COLUMN "kind" DROP DEFAULT;
ALTER TABLE "VenueCalendarDraft" ALTER COLUMN "kind" TYPE TEXT USING "kind"::text;
ALTER TABLE "VenueCalendarDraft" ALTER COLUMN "kind" SET DEFAULT 'OTHER';

DROP TYPE "EventKind";
