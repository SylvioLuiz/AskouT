import type { Prisma, PrismaClient } from '@prisma/client';
import type { NotificationFilter } from '../../core/notification-categories.ts';
import type { EventReminderSettings, NotificationRepository, PushSubscriptionRepository, AdminPushDeliveryRecord, AdminPushPlatform, AdminPushRecord, AdminPushRepository, AdminPushStatus } from '../../core/ports.ts';
import { decodeReminders, encodeReminders } from '../../core/event-reminders.ts';
import { DEFAULT_SOUNDS, soundOrDefault } from '../../core/notification-sounds.ts';
import type { NotificationSoundSettings } from '../../core/notification-sounds.ts';
import type { NotificationMuteSettings, NotificationRecord, NotificationType, PushSubscriptionRecord } from '../../core/types.ts';
import { isUuid } from './helpers.ts';

interface Payload {
  title: string;
  body: string;
  url: string;
  dedupeKey: string | null;
  actorId?: string | null;
  /** Fim do NOW, em ISO (só nos avisos "fulano ligou o NOW"). */
  nowUntil?: string | null;
}

/** Cláusulas do filtro da tela (tipo e, às vezes, começo da chave do aviso) no formato do Prisma. */
function filterWhere(filter: NotificationFilter | undefined): Prisma.NotificationWhereInput {
  if (!filter) return {};
  return { OR: filter.map((c) => (c.dedupePrefix === undefined ? { type: { in: c.types } } : { type: { in: c.types }, payload: { path: ['dedupeKey'], string_starts_with: c.dedupePrefix } })) };
}

function nowUntilOf(p: Payload): Date | null {
  if (typeof p.nowUntil !== 'string') return null;
  const d = new Date(p.nowUntil);
  return Number.isNaN(d.getTime()) ? null : d;
}

export class PrismaNotificationRepository implements NotificationRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(record: NotificationRecord): Promise<void> {
    const payload: Payload = { title: record.title, body: record.body, url: record.url, dedupeKey: record.dedupeKey, actorId: record.actorId ?? null, ...(record.nowUntil ? { nowUntil: record.nowUntil.toISOString() } : {}) };
    await this.prisma.notification.create({ data: { id: record.id, userId: record.userId, type: record.type, payload: payload as unknown as Prisma.InputJsonObject, readAt: record.readAt, createdAt: record.createdAt } });
  }

  async listForUser(userId: string, limit: number, filter?: NotificationFilter): Promise<NotificationRecord[]> {
    if (!isUuid(userId)) return [];
    const where: Prisma.NotificationWhereInput = { userId, ...filterWhere(filter) };
    const rows = await this.prisma.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
    return rows.map((r) => {
      const p = r.payload as unknown as Payload;
      return { id: r.id, userId: r.userId, type: r.type as NotificationType, title: p.title, body: p.body, url: p.url, dedupeKey: p.dedupeKey ?? null, actorId: typeof p.actorId === 'string' ? p.actorId : null, nowUntil: nowUntilOf(p), readAt: r.readAt, createdAt: r.createdAt };
    });
  }

  async unreadCount(userId: string, filter?: NotificationFilter): Promise<number> {
    if (!isUuid(userId)) return 0;
    return this.prisma.notification.count({ where: { userId, readAt: null, ...filterWhere(filter) } });
  }

  async hasUnread(userId: string, dedupeKey: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const count = await this.prisma.notification.count({ where: { userId, readAt: null, payload: { path: ['dedupeKey'], equals: dedupeKey } } });
    return count > 0;
  }

  async deleteByKey(userId: string, dedupeKey: string): Promise<number> {
    if (!isUuid(userId)) return 0;
    const result = await this.prisma.notification.deleteMany({ where: { userId, payload: { path: ['dedupeKey'], equals: dedupeKey } } });
    return result.count;
  }

  async setNowUntil(dedupeKeys: string[], since: Date, until: Date): Promise<number> {
    if (dedupeKeys.length === 0) return 0;
    const rows = await this.prisma.notification.findMany({
      where: { type: 'FLASH_INVITE', createdAt: { gte: since }, OR: dedupeKeys.map((k) => ({ payload: { path: ['dedupeKey'], equals: k } })) },
      select: { id: true, payload: true },
    });
    if (rows.length === 0) return 0;
    const iso = until.toISOString();
    await this.prisma.$transaction(rows.map((r) => this.prisma.notification.update({ where: { id: r.id }, data: { payload: { ...(r.payload as unknown as Payload), nowUntil: iso } as unknown as Prisma.InputJsonObject } })));
    return rows.length;
  }

  async deleteByPaths(paths: string[]): Promise<number> {
    const clean = paths.filter((p) => p.startsWith('/') && p.length > 1);
    if (clean.length === 0) return 0;
    const url = (c: Prisma.JsonFilter<'Notification'>) => ({ payload: { path: ['url'], ...c } });
    const OR = clean.flatMap((p) => [url({ equals: p }), url({ string_starts_with: `${p}?` }), url({ string_starts_with: `${p}/` }), url({ string_starts_with: `${p}#` })]);
    const result = await this.prisma.notification.deleteMany({ where: { OR } });
    return result.count;
  }

  async getMuteSettings(userId: string): Promise<NotificationMuteSettings> {
    if (!isUuid(userId)) return { all: false, chats: false, events: false, nudges: false };
    const row = await this.prisma.notificationSetting.findUnique({ where: { userId } });
    return { all: row?.muteAll ?? false, chats: row?.muteChats ?? false, events: row?.muteEvents ?? false, nudges: row?.muteNudges ?? false };
  }

  async setMuteSettings(userId: string, settings: NotificationMuteSettings, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.notificationSetting.upsert({
      where: { userId },
      create: { userId, muteAll: settings.all, muteChats: settings.chats, muteEvents: settings.events, muteNudges: settings.nudges, updatedAt: at },
      update: { muteAll: settings.all, muteChats: settings.chats, muteEvents: settings.events, muteNudges: settings.nudges, updatedAt: at },
    });
  }

  async getSoundSettings(userId: string): Promise<NotificationSoundSettings> {
    if (!isUuid(userId)) return { ...DEFAULT_SOUNDS };
    const row = await this.prisma.notificationSetting.findUnique({ where: { userId } });
    if (!row) return { ...DEFAULT_SOUNDS };
    return { chats: soundOrDefault(row.soundChats), invites: soundOrDefault(row.soundInvites), arrival: soundOrDefault(row.soundArrival), other: soundOrDefault(row.soundOther) };
  }

  async setSoundSettings(userId: string, settings: NotificationSoundSettings, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    const data = { soundChats: settings.chats, soundInvites: settings.invites, soundArrival: settings.arrival, soundOther: settings.other, updatedAt: at };
    await this.prisma.notificationSetting.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  async getEventReminderSettings(userIds: string[]): Promise<Map<string, EventReminderSettings>> {
    const ids = [...new Set(userIds.filter(isUuid))];
    const out = new Map<string, EventReminderSettings>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.notificationSetting.findMany({ where: { userId: { in: ids }, OR: [{ eventReminders: { not: null } }, { reminderTimeZone: { not: null } }] }, select: { userId: true, eventReminders: true, reminderTimeZone: true } });
    for (const r of rows) out.set(r.userId, { reminders: r.eventReminders === null ? null : decodeReminders(r.eventReminders), timeZone: r.reminderTimeZone });
    return out;
  }

  async setEventReminderSettings(userId: string, settings: EventReminderSettings, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    const data = { eventReminders: settings.reminders === null ? null : encodeReminders(settings.reminders), reminderTimeZone: settings.timeZone, updatedAt: at };
    await this.prisma.notificationSetting.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  async markRead(userId: string, now: Date, ids?: string[]): Promise<number> {
    if (!isUuid(userId)) return 0;
    const valid = ids?.filter(isUuid);
    if (ids && valid && valid.length === 0) return 0;
    const result = await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(valid ? { id: { in: valid } } : {}) }, data: { readAt: now } });
    return result.count;
  }

  async deleteForUser(userId: string, ids: string[]): Promise<number> {
    const valid = ids.filter(isUuid);
    if (!isUuid(userId) || valid.length === 0) return 0;
    const result = await this.prisma.notification.deleteMany({ where: { userId, id: { in: valid } } });
    return result.count;
  }
}

export class PrismaPushSubscriptionRepository implements PushSubscriptionRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async upsert(record: PushSubscriptionRecord): Promise<void> {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: record.endpoint },
      create: { endpoint: record.endpoint, userId: record.userId, p256dh: record.p256dh, auth: record.auth, createdAt: record.createdAt, replyable: record.replyable === true, sounds: record.sounds === true, device: record.device ?? null },
      update: { userId: record.userId, p256dh: record.p256dh, auth: record.auth, replyable: record.replyable === true, sounds: record.sounds === true, ...(record.device ? { device: record.device } : {}) },
    });
  }

  async remove(endpoint: string, userId?: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint, ...(userId ? { userId } : {}) } });
  }

  async listForUser(userId: string): Promise<PushSubscriptionRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ userId: r.userId, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, createdAt: r.createdAt, replyable: r.replyable, sounds: r.sounds, device: r.device }));
  }

  async listForUsers(userIds: string[]): Promise<PushSubscriptionRecord[]> {
    const ids = userIds.filter(isUuid);
    if (ids.length === 0) return [];
    const rows = await this.prisma.pushSubscription.findMany({ where: { userId: { in: ids } }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ userId: r.userId, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, createdAt: r.createdAt, replyable: r.replyable, sounds: r.sounds, device: r.device }));
  }

  async listByPrefixes(prefixes: string[], after: string | null, limit: number): Promise<PushSubscriptionRecord[]> {
    const rows = await this.prisma.pushSubscription.findMany({
      where: { OR: prefixes.map((p) => ({ endpoint: { startsWith: p } })), ...(after !== null ? { endpoint: { gt: after } } : {}) },
      orderBy: { endpoint: 'asc' },
      take: limit,
    });
    return rows.map((r) => ({ userId: r.userId, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, createdAt: r.createdAt, replyable: r.replyable, sounds: r.sounds, device: r.device }));
  }
}

const toAdminPush = (r: { id: string; title: string; body: string; url: string; audience: string; userIds: string[]; areaLabel: string | null; inactiveMinDays: number | null; inactiveMaxDays: number | null; controlIds: string[]; platforms: string[]; sendAt: Date; status: string; createdById: string | null; createdAt: Date; sentAt: Date | null; total: number; delivered: number; failed: number; opened: number }): AdminPushRecord => ({
  ...r,
  audience: r.audience === 'USERS' ? 'USERS' : r.audience === 'AREA' ? 'AREA' : r.audience === 'INACTIVE' ? 'INACTIVE' : 'ALL',
  platforms: r.platforms.filter((p): p is AdminPushPlatform => p === 'IOS' || p === 'ANDROID'),
  status: r.status as AdminPushStatus,
});

export class PrismaAdminPushRepository implements AdminPushRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(record: AdminPushRecord): Promise<void> {
    await this.prisma.adminPush.create({ data: { ...record, controlIds: record.controlIds ?? [] } });
  }

  async list(limit: number): Promise<AdminPushRecord[]> {
    return (await this.prisma.adminPush.findMany({ orderBy: { sendAt: 'desc' }, take: limit })).map(toAdminPush);
  }

  async find(id: string): Promise<AdminPushRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.adminPush.findUnique({ where: { id } });
    return row ? toAdminPush(row) : undefined;
  }

  async claimDue(now: Date, limit: number): Promise<AdminPushRecord[]> {
    const due = await this.prisma.adminPush.findMany({ where: { status: 'SCHEDULED', sendAt: { lte: now } }, orderBy: { sendAt: 'asc' }, take: limit, select: { id: true } });
    const claimed: AdminPushRecord[] = [];
    for (const { id } of due) {
      // Só fica com a notificação quem conseguiu trocar SCHEDULED por SENDING (outra instância pode ter pegado antes).
      const result = await this.prisma.adminPush.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'SENDING' } });
      if (result.count === 0) continue;
      const row = await this.prisma.adminPush.findUnique({ where: { id } });
      if (row) claimed.push(toAdminPush(row));
    }
    return claimed;
  }

  async finish(id: string, sentAt: Date, counts: { total: number; delivered: number; failed: number }): Promise<void> {
    await this.prisma.adminPush.update({ where: { id }, data: { status: 'SENT', sentAt, ...counts } });
  }

  async cancel(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.adminPush.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'CANCELED' } })).count > 0;
  }

  async addDeliveries(rows: AdminPushDeliveryRecord[]): Promise<void> {
    if (rows.length === 0) return;
    await this.prisma.adminPushDelivery.createMany({ data: rows });
  }

  async listDeliveries(pushId: string): Promise<AdminPushDeliveryRecord[]> {
    if (!isUuid(pushId)) return [];
    const rows = await this.prisma.adminPushDelivery.findMany({ where: { pushId }, orderBy: { at: 'asc' } });
    return rows.map((r) => ({ ...r, platform: r.platform === 'IOS' ? 'IOS' : 'ANDROID', result: r.result === 'SENT' ? 'SENT' : r.result === 'GONE' ? 'GONE' : 'FAILED' }));
  }

  async markOpened(pushId: string, userId: string, at: Date): Promise<boolean> {
    if (!isUuid(pushId) || !isUuid(userId)) return false;
    return this.prisma.$transaction(async (tx) => {
      // Só a primeira marcação da pessoa conta: com dois toques (ou dois aparelhos), o segundo não acha entrega em aberto.
      const marked = await tx.adminPushDelivery.updateMany({ where: { pushId, userId, openedAt: null }, data: { openedAt: at } });
      if (marked.count === 0) return false;
      await tx.adminPush.update({ where: { id: pushId }, data: { opened: { increment: 1 } } });
      return true;
    });
  }

  async listInactive(before: Date, after: Date | null, limit: number): Promise<{ userId: string; lastActiveAt: Date }[]> {
    // Última atividade = a mais recente entre abrir o app, login e conteúdo visto; o cadastro vale como piso
    // (GREATEST ignora os nulos). Cada max() usa o índice (userId, data) da tabela.
    const rows = await this.prisma.$queryRaw<{ userId: string; lastActiveAt: Date }[]>`
      SELECT "userId", "lastActiveAt" FROM (
        SELECT u."id" AS "userId", GREATEST(
          u."createdAt",
          u."lastAppOpenAt",
          (SELECT max(l."at") FROM "LoginEvent" l WHERE l."userId" = u."id"),
          (SELECT max(d."createdAt") FROM "ContentDwell" d WHERE d."userId" = u."id")
        ) AS "lastActiveAt"
        FROM "User" u
        WHERE u."status" = 'ACTIVE'
      ) t
      WHERE t."lastActiveAt" < ${before} AND (${after}::timestamp IS NULL OR t."lastActiveAt" >= ${after}::timestamp)
      ORDER BY t."lastActiveAt" DESC
      LIMIT ${limit}`;
    return rows.map((r) => ({ userId: r.userId, lastActiveAt: new Date(r.lastActiveAt) }));
  }

  async lastAppOpens(userIds: string[]): Promise<Map<string, Date>> {
    const ids = userIds.filter(isUuid);
    const out = new Map<string, Date>();
    for (let i = 0; i < ids.length; i += 1000) {
      const rows = await this.prisma.user.findMany({ where: { id: { in: ids.slice(i, i + 1000) }, lastAppOpenAt: { not: null } }, select: { id: true, lastAppOpenAt: true } });
      for (const r of rows) if (r.lastAppOpenAt) out.set(r.id, r.lastAppOpenAt);
    }
    return out;
  }
}
