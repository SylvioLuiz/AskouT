import type { PrismaClient } from '@prisma/client';
import type { NowNudgeAudienceRepository, NowNudgeCandidateQuery } from '../../core/ports.ts';
import { isUuid } from './helpers.ts';

/**
 * Quem recebe o "Quem topa hoje?", no Postgres. Uma consulta por página, com índice, e só uma vez por horário marcado:
 * não pesa na API (um painel lento já travou tudo uma vez).
 */
export class PrismaNowNudgeAudienceRepository implements NowNudgeAudienceRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async listCandidates(q: NowNudgeCandidateQuery, after: string | null, limit: number): Promise<string[]> {
    const from = after !== null && isUuid(after) ? after : '00000000-0000-0000-0000-000000000000';
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT u."id"
      FROM "User" u
      WHERE u."status" = 'ACTIVE'
        AND u."id" > ${from}::uuid
        AND u."lastAppOpenAt" >= ${q.activeSince}
        AND (u."birthDate" IS NULL OR u."birthDate" <= ${q.bornBefore})
        AND EXISTS (SELECT 1 FROM "PushSubscription" ps WHERE ps."userId" = u."id")
        AND EXISTS (SELECT 1 FROM friendships fr WHERE fr.user_a = u."id" OR fr.user_b = u."id")
        AND NOT EXISTS (SELECT 1 FROM "NotificationSetting" ns WHERE ns."userId" = u."id" AND (ns."muteAll" OR ns."muteNudges"))
        AND NOT EXISTS (SELECT 1 FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'NUDGE' AND f."at" >= ${q.nudgedSince})
        AND NOT EXISTS (SELECT 1 FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'ON' AND f."at" >= ${q.onSince})
        AND (SELECT COUNT(*) FROM "FlashUsage" f WHERE f."userId" = u."id" AND f."kind" = 'NUDGE' AND f."at" >= ${q.weekSince}) < ${q.maxPerWeek}
      ORDER BY u."id"
      LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  async record(userIds: string[], at: Date): Promise<void> {
    const ids = [...new Set(userIds.filter(isUuid))];
    for (let i = 0; i < ids.length; i += 1000) {
      await this.prisma.flashUsage.createMany({ data: ids.slice(i, i + 1000).map((userId) => ({ id: crypto.randomUUID(), userId, kind: 'NUDGE', at })) });
    }
  }
}
