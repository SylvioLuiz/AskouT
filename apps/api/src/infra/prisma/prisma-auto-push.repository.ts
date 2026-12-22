import type { Prisma, PrismaClient } from '@prisma/client';
import { AUTO_PUSH_SEALED_PREFIX, AUTO_PUSH_STATUSES } from '../../core/ports.ts';
import type { AutoPushDelivery, AutoPushFilter, AutoPushRecord, AutoPushRepository, AutoPushStatus } from '../../core/ports.ts';
import type { NotificationType } from '../../core/types.ts';
import { LOGIN_METHODS } from '../../core/login-log.ts';
import type { AppPlatformDay, LoginEventRecord, LoginEventRepository, LoginMethod, LoginSummary } from '../../core/login-log.ts';
import { isUuid, onlyUuids } from './helpers.ts';

function deliveriesOf(raw: Prisma.JsonValue): AutoPushDelivery[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((d) => {
    if (typeof d !== 'object' || d === null || Array.isArray(d)) return [];
    const o = d as Record<string, unknown>;
    const platform = o.platform === 'IOS' || o.platform === 'ANDROID' ? o.platform : 'WEB';
    const result = o.result === 'SENT' || o.result === 'GONE' ? o.result : 'FAILED';
    return [{ platform, device: typeof o.device === 'string' ? o.device : null, tokenTail: typeof o.tokenTail === 'string' ? o.tokenTail : '', result }];
  });
}

const SEALED = AUTO_PUSH_SEALED_PREFIX;

type AutoPushRow = Awaited<ReturnType<PrismaClient['autoPush']['findMany']>>[number];

const toRecord = (r: AutoPushRow): AutoPushRecord => ({
  ...r,
  type: r.type as NotificationType,
  status: ((AUTO_PUSH_STATUSES as readonly string[]).includes(r.status) ? r.status : 'FAILED') as AutoPushStatus,
  deliveries: deliveriesOf(r.deliveries),
});

export class PrismaAutoPushRepository implements AutoPushRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async add(record: AutoPushRecord): Promise<void> {
    await this.prisma.autoPush.create({ data: { ...record, deliveries: record.deliveries as unknown as Prisma.InputJsonValue } });
  }

  private where(filter: AutoPushFilter): Prisma.AutoPushWhereInput | undefined {
    if (filter.userId !== undefined && !isUuid(filter.userId)) return undefined;
    return {
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.type ? { type: filter.type } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.from || filter.to ? { createdAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lt: filter.to } : {}) } } : {}),
      ...(filter.text
        ? {
            OR: [
              { AND: [{ title: { contains: filter.text, mode: 'insensitive' as const } }, { NOT: { title: { startsWith: SEALED } } }] },
              { AND: [{ body: { contains: filter.text, mode: 'insensitive' as const } }, { NOT: { body: { startsWith: SEALED } } }] },
            ],
          }
        : {}),
    };
  }

  async list(filter: AutoPushFilter, offset: number, limit: number): Promise<AutoPushRecord[]> {
    const where = this.where(filter);
    if (!where) return [];
    const rows = await this.prisma.autoPush.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: offset, take: limit });
    return rows.map(toRecord);
  }

  async listUnsealed(types: string[], prefix: string, limit: number): Promise<AutoPushRecord[]> {
    if (types.length === 0) return [];
    const rows = await this.prisma.autoPush.findMany({
      where: { type: { in: types }, OR: [{ NOT: { title: { startsWith: prefix } } }, { NOT: { body: { startsWith: prefix } } }] },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(toRecord);
  }

  async setText(id: string, title: string, body: string): Promise<void> {
    if (!isUuid(id)) return;
    await this.prisma.autoPush.updateMany({ where: { id }, data: { title, body } });
  }

  async count(filter: AutoPushFilter): Promise<number> {
    const where = this.where(filter);
    return where ? this.prisma.autoPush.count({ where }) : 0;
  }

  async purgeBefore(at: Date): Promise<number> {
    return (await this.prisma.autoPush.deleteMany({ where: { createdAt: { lt: at } } })).count;
  }
}

const methodOf = (v: string): LoginMethod => ((LOGIN_METHODS as readonly string[]).includes(v) ? (v as LoginMethod) : 'PASSWORD');

export class PrismaLoginEventRepository implements LoginEventRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async add(record: LoginEventRecord): Promise<void> {
    await this.prisma.loginEvent.create({ data: record });
  }

  async summaries(userIds: string[]): Promise<Map<string, LoginSummary>> {
    const ids = onlyUuids(userIds);
    const out = new Map<string, LoginSummary>();
    if (ids.length === 0) return out;
    const [counts, latest] = await Promise.all([
      this.prisma.loginEvent.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: { _all: true } }),
      this.prisma.loginEvent.findMany({ where: { userId: { in: ids } }, orderBy: [{ userId: 'asc' }, { at: 'desc' }], distinct: ['userId'], select: { userId: true, at: true, device: true, method: true, surface: true } }),
    ]);
    const last = new Map(latest.map((l) => [l.userId, l]));
    for (const c of counts) {
      const l = last.get(c.userId);
      out.set(c.userId, { count: c._count._all, lastAt: l?.at ?? null, lastDevice: l?.device ?? null, lastMethod: l ? methodOf(l.method) : null, lastSurface: l ? (l.surface === 'ADMIN' ? 'ADMIN' : 'APP') : null });
    }
    return out;
  }

  async recent(userId: string, limit: number): Promise<LoginEventRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.loginEvent.findMany({ where: { userId }, orderBy: { at: 'desc' }, take: limit });
    return rows.map((r) => ({ ...r, method: methodOf(r.method), surface: r.surface === 'ADMIN' ? 'ADMIN' : 'APP' }));
  }

  async appActivity(since: Date, until: Date): Promise<AppPlatformDay[]> {
    // Mesma regra de appPlatformOf (core/login-log.ts): só o app nativo ("App · ..."), iPhone/iPad/iPod ou Android.
    const rows = await this.prisma.$queryRaw<{ day: string; platform: 'IOS' | 'ANDROID'; signups: number; users: number }[]>`
      SELECT to_char((("at" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS day,
             CASE WHEN "device" ~ '\\m(iPhone|iPad|iPod)\\M' THEN 'IOS' ELSE 'ANDROID' END AS platform,
             (COUNT(*) FILTER (WHERE "method" = 'SIGNUP'))::int AS signups,
             COUNT(DISTINCT "userId")::int AS users
        FROM "LoginEvent"
       WHERE "surface" = 'APP' AND "at" >= ${since} AND "at" < ${until}
         AND "device" LIKE 'App ·%' AND "device" ~ '\\m(iPhone|iPad|iPod|Android)\\M'
       GROUP BY 1, 2`;
    const days = new Map<string, AppPlatformDay>();
    for (const r of rows) {
      const d = days.get(r.day) ?? { day: r.day, iosSignups: 0, androidSignups: 0, iosUsers: 0, androidUsers: 0 };
      days.set(r.day, d);
      if (r.platform === 'IOS') {
        d.iosSignups += Number(r.signups);
        d.iosUsers += Number(r.users);
      } else {
        d.androidSignups += Number(r.signups);
        d.androidUsers += Number(r.users);
      }
    }
    return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  }
}
