-- Histórico mínimo do NOW para os números da gestão ("Vezes que ligou", convites, encontros).
-- Antes a gestão contava FlashSession e FlashInvite, que são apagados um dia depois de terminar,
-- então quem tinha ligado o NOW há mais de um dia aparecia com 0.
CREATE TABLE "FlashUsage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FlashUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FlashUsage_userId_kind_at_idx" ON "FlashUsage"("userId", "kind", "at");

ALTER TABLE "FlashUsage" ADD CONSTRAINT "FlashUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Recuperação do que já aconteceu.
-- 1) O que ainda está nas tabelas do NOW (o último dia).
-- ---------------------------------------------------------------------------------------------
INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT "userId", 'ON', "startsAt" FROM "FlashSession";

INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT "fromUserId", 'INVITE_SENT', "createdAt" FROM "FlashInvite"
UNION ALL
SELECT "toUserId", 'INVITE_RECEIVED', "createdAt" FROM "FlashInvite";

INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT u, 'MEETUP', COALESCE("respondedAt", "createdAt")
FROM "FlashInvite", LATERAL (VALUES ("fromUserId"), ("toUserId")) AS p(u)
WHERE "status" IN ('ACCEPTED', 'ENDED');

-- ---------------------------------------------------------------------------------------------
-- 2) O que já foi apagado, pelos avisos que ficaram no sino dos amigos. É um piso: o aviso de "ligou o NOW"
--    não sai quando a pessoa religa em poucas horas, e um aviso ainda não lido é trocado pelo novo.
-- ---------------------------------------------------------------------------------------------

-- "Fulano ligou o NOW" (amigos e quem perguntou "está livre?"): um envio vira vários avisos quase na mesma hora,
-- então os horários a menos de 10 minutos um do outro contam como uma vez só.
WITH avisos AS (
  SELECT u."id" AS "userId", n."createdAt" AS at
  FROM "Notification" n
  JOIN "User" u ON u."id"::text = substring(n."payload"->>'dedupeKey' FROM '^flash-(?:ask-)?on:(.*)$')
  WHERE n."payload"->>'dedupeKey' LIKE 'flash-%on:%'
),
ordenados AS (
  SELECT "userId", at, lag(at) OVER (PARTITION BY "userId" ORDER BY at) AS anterior FROM avisos
)
INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT o."userId", 'ON', o.at
FROM ordenados o
WHERE (o.anterior IS NULL OR o.at - o.anterior > interval '10 minutes')
  AND NOT EXISTS (
    SELECT 1 FROM "FlashSession" s
    WHERE s."userId" = o."userId" AND s."startsAt" BETWEEN o.at - interval '10 minutes' AND o.at + interval '10 minutes'
  );

-- "Fulano convidou você para o NOW": cada aviso é um convite (quem recebeu o aviso é quem foi convidada).
WITH convites AS (
  SELECT u."id" AS "fromId", n."userId" AS "toId", n."createdAt" AS at
  FROM "Notification" n
  JOIN "User" u ON u."id"::text = substring(n."payload"->>'dedupeKey' FROM '^flash-invite:(.*)$')
  WHERE n."payload"->>'dedupeKey' LIKE 'flash-invite:%'
    AND NOT EXISTS (
      SELECT 1 FROM "FlashInvite" i
      WHERE i."fromUserId" = u."id" AND i."toUserId" = n."userId"
        AND i."createdAt" BETWEEN n."createdAt" - interval '2 minutes' AND n."createdAt" + interval '2 minutes'
    )
)
INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT "fromId", 'INVITE_SENT', at FROM convites
UNION ALL
SELECT "toId", 'INVITE_RECEIVED', at FROM convites;

-- "Fulano aceitou seu convite do NOW": um encontro para cada um dos dois (o aviso vai para quem convidou).
WITH encontros AS (
  SELECT u."id" AS "accepterId", n."userId" AS "inviterId", n."createdAt" AS at
  FROM "Notification" n
  JOIN "User" u ON u."id"::text = substring(n."payload"->>'dedupeKey' FROM '^flash-accepted:(.*)$')
  WHERE n."payload"->>'dedupeKey' LIKE 'flash-accepted:%'
    AND NOT EXISTS (
      SELECT 1 FROM "FlashInvite" i
      WHERE i."fromUserId" = n."userId" AND i."toUserId" = u."id" AND i."status" IN ('ACCEPTED', 'ENDED')
        AND COALESCE(i."respondedAt", i."createdAt") BETWEEN n."createdAt" - interval '2 minutes' AND n."createdAt" + interval '2 minutes'
    )
)
INSERT INTO "FlashUsage" ("userId", "kind", "at")
SELECT "accepterId", 'MEETUP', at FROM encontros
UNION ALL
SELECT "inviterId", 'MEETUP', at FROM encontros;

-- O id padrão do banco só serviu para a recuperação acima; daqui em diante quem gera é o Prisma, como nas outras tabelas.
ALTER TABLE "FlashUsage" ALTER COLUMN "id" DROP DEFAULT;
