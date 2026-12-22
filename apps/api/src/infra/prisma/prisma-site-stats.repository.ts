import type { PrismaClient } from '@prisma/client';
import type { SiteStatsRepository, SiteVisitCount } from '../../core/ports.ts';

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const asDay = (d: Date) => d.toISOString().slice(0, 10);

export class PrismaSiteStatsRepository implements SiteStatsRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async addHit(site: string, day: string, keys: readonly { dim: SiteVisitCount['dim']; key: string }[], session: boolean): Promise<void> {
    const date = asDate(day);
    const s = session ? 1 : 0;
    await this.prisma.$transaction(
      keys.map(({ dim, key }) =>
        this.prisma.siteVisitCount.upsert({
          where: { site_day_dim_key: { site, day: date, dim, key } },
          create: { site, day: date, dim, key, views: 1, sessions: s },
          update: { views: { increment: 1 }, sessions: { increment: s } },
        }),
      ),
    );
  }

  async listSince(site: string, fromDay: string): Promise<SiteVisitCount[]> {
    const rows = await this.prisma.siteVisitCount.findMany({ where: { site, day: { gte: asDate(fromDay) } } });
    return rows.map((r) => ({ site: r.site, day: asDay(r.day), dim: r.dim as SiteVisitCount['dim'], key: r.key, views: r.views, sessions: r.sessions }));
  }

  async firstDay(site: string): Promise<string | undefined> {
    const r = await this.prisma.siteVisitCount.findFirst({ where: { site }, orderBy: { day: 'asc' }, select: { day: true } });
    return r ? asDay(r.day) : undefined;
  }

  async signupsByDay(since: Date, timeZone: string): Promise<{ day: string; count: number }[]> {
    // createdAt é gravado em UTC (timestamp sem fuso): converte para o fuso pedido antes de cortar o dia.
    const rows = await this.prisma.$queryRaw<{ day: string; count: bigint }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}, 'YYYY-MM-DD') AS day, COUNT(*) AS count
      FROM "User" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`;
    return rows.map((r) => ({ day: r.day, count: Number(r.count) }));
  }
}
