import type { PrismaClient } from '@prisma/client';
import type { FlashNudgeCandidateQuery, FlashNudgeRepository, FlashWeekHourCount } from '../../core/ports.ts';
import { isUuid } from './helpers.ts';

/**
 * "Quem topa hoje?" no Postgres. Cada consulta é uma só, com índice: o envio roda em segundo plano a cada poucos minutos
 * e não pode pesar na API (um painel lento já travou tudo uma vez).
 */
export class PrismaFlashNudgeRepository implements FlashNudgeRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async onsByWeekHour(since: Date, timeZone: string): Promise<FlashWeekHourCount[]> {
    // `at` é gravado em UTC sem fuso: primeiro diz que é UTC, depois converte para o fuso pedido.
    const rows = await this.prisma.$queryRaw<{ weekday: number; hour: number; users: bigint }[]>`
      SELECT EXTRACT(DOW FROM ("at" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone})::int AS weekday,
             EXTRACT(HOUR FROM ("at" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone})::int AS hour,
             COUNT(DISTINCT "userId") AS users
      FROM "FlashUsage"
      WHERE "kind" = 'ON' AND "at" >= ${since}
      GROUP BY 1, 2`;
    return rows.map((r) => ({ weekday: Number(r.weekday), hour: Number(r.hour), users: Number(r.users) }));
  }

  async listCandidates(q: FlashNudgeCandidateQuery, after: string | null, limit: number): Promise<string[]> {
    const from = after !== null && isUuid(after) ? after : '00000000-0000-0000-0000-000000000000';
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT u."id"
      FROM "User" u
      WHERE u."status" = 'ACTIVE'
        AND u."id" > ${from}::uuid
        AND u."lastAppOpenAt" >= ${q.activeSince}
        AND (u."birthDate" IS NULL OR u."birthDate" <= ${q.bornBefore})
        AND EXISTS (SELECT 1 FROM "PushSubscription" ps WHERE ps."userId" = u."id")
        AND NOT EXISTS (SELECT 1 FROM "NotificationSetting" ns WHERE ns."userId" = u."id" AND (ns."muteAll" OR ns."muteNudges"))
        AND NOT EXISTS (SELECT 1 FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'NUDGE' AND f."at" >= ${q.nudgedSince})
        AND NOT EXISTS (SELECT 1 FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'ON' AND f."at" >= ${q.onSince})
        AND (SELECT COUNT(*) FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'NUDGE' AND f."at" >= ${q.weekSince}) < ${q.maxPerWeek}
      ORDER BY u."id"
      LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  async record(userId: string, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.flashUsage.create({ data: { userId, kind: 'NUDGE', at } });
  }

  async stats(since: Date, withinMs: number): Promise<{ sent: number; turnedOn: number }> {
    const seconds = Math.round(withinMs / 1000);
    const rows = await this.prisma.$queryRaw<{ sent: bigint; turned: bigint }[]>`
      SELECT COUNT(*) AS sent,
             COUNT(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM "FlashUsage" o
               WHERE o."userId" = n."userId" AND o."kind" = 'ON' AND o."at" >= n."at" AND o."at" < n."at" + make_interval(secs => ${seconds})
             )) AS turned
      FROM "FlashUsage" n
      WHERE n."kind" = 'NUDGE' AND n."at" >= ${since}`;
    const r = rows[0];
    return { sent: Number(r?.sent ?? 0), turnedOn: Number(r?.turned ?? 0) };
  }
}
