import type { Prisma, PrismaClient } from '@prisma/client';
import { conflict } from '../../core/errors.ts';
import type { FlashRepository } from '../../core/ports.ts';
import type { FlashHiddenRecord, FlashInviteRecord, FlashListRecord, FlashPositionRecord, FlashSessionRecord, SuggestionCard } from '../../core/types.ts';
import { isUuid, onlyUuids } from './helpers.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN: FlashInviteRecord['status'][] = ['PENDING', 'ACCEPTED'];

type SessionRow = { id: string; userId: string; startsAt: Date; expiresAt: Date; endedAt: Date | null; note: string | null; areaLat?: number | null; areaLng?: number | null };
type InviteRow = {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: FlashInviteRecord['status'];
  createdAt: Date;
  expiresAt: Date;
  respondedAt: Date | null;
  endedAt: Date | null;
  destinationName: string | null;
  destinationLat: number | null;
  destinationLng: number | null;
  destinationChosenBy: string | null;
  destinationChosenAt: Date | null;
  place?: Prisma.JsonValue | null;
  fromApprox?: boolean;
  toApprox?: boolean;
  fromArrival?: boolean;
  toArrival?: boolean;
  meetAt?: Date | null;
  meetAtBy?: string | null;
  meetAtConfirmedAt?: Date | null;
  meetId?: string | null;
  fromLeft?: boolean;
  toLeft?: boolean;
  requireApproval?: boolean;
  awaitingApproval?: boolean;
  approvedBy?: string[];
  groupConversationId?: string | null;
};
type PositionRow = { inviteId: string; userId: string; lat: number; lng: number; accuracyM: number | null; updatedAt: Date };

const toSession = (r: SessionRow): FlashSessionRecord => ({
  id: r.id,
  userId: r.userId,
  startsAt: r.startsAt,
  expiresAt: r.expiresAt,
  endedAt: r.endedAt,
  note: r.note,
  area: r.areaLat != null && r.areaLng != null ? { lat: r.areaLat, lng: r.areaLng } : null,
});
const toInvite = (r: InviteRow): FlashInviteRecord => ({
  id: r.id,
  fromUserId: r.fromUserId,
  toUserId: r.toUserId,
  status: r.status,
  createdAt: r.createdAt,
  expiresAt: r.expiresAt,
  respondedAt: r.respondedAt,
  endedAt: r.endedAt,
  destination:
    r.destinationName !== null && r.destinationLat !== null && r.destinationLng !== null && r.destinationChosenBy !== null && r.destinationChosenAt !== null
      ? { name: r.destinationName, lat: r.destinationLat, lng: r.destinationLng, chosenById: r.destinationChosenBy, chosenAt: r.destinationChosenAt }
      : null,
  place: r.place ? (r.place as unknown as SuggestionCard) : null,
  fromApprox: r.fromApprox === true,
  toApprox: r.toApprox === true,
  fromArrival: r.fromArrival === true,
  toArrival: r.toArrival === true,
  meetAt: r.meetAt && r.meetAtBy ? { at: r.meetAt, by: r.meetAtBy, confirmedAt: r.meetAtConfirmedAt ?? null } : null,
  meetId: r.meetId ?? null,
  fromLeft: r.fromLeft === true,
  toLeft: r.toLeft === true,
  requireApproval: r.requireApproval === true,
  awaitingApproval: r.awaitingApproval === true,
  approvedBy: r.approvedBy ?? [],
  groupConversationId: r.groupConversationId ?? null,
});
const toPosition = (r: PositionRow): FlashPositionRecord => ({
  inviteId: r.inviteId,
  userId: r.userId,
  lat: r.lat,
  lng: r.lng,
  accuracyM: r.accuracyM,
  updatedAt: r.updatedAt,
});

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null ? ((error as { code?: unknown }).code as string | undefined) : undefined;
}

/** Corrida entre duas requisições: P2034 (falha de serialização) ou P2002 (índice único parcial) viram CONFLICT. */
function isRace(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'P2034' || code === 'P2002';
}

export class PrismaFlashRepository implements FlashRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async listTurnedOn(since: Date, until: Date, limit: number): Promise<{ userId: string; at: Date }[]> {
    return this.prisma.flashUsage.findMany({ where: { kind: 'ON', at: { gte: since, lt: until } }, select: { userId: true, at: true }, orderBy: { at: 'desc' }, take: limit });
  }

  async findActiveSession(userId: string, now: Date): Promise<FlashSessionRecord | undefined> {
    if (!isUuid(userId)) return undefined;
    const row = await this.prisma.flashSession.findFirst({ where: { userId, endedAt: null, expiresAt: { gt: now } } });
    return row ? toSession(row) : undefined;
  }

  async listActiveSessions(userIds: string[], now: Date): Promise<FlashSessionRecord[]> {
    const valid = onlyUuids(userIds);
    if (valid.length === 0) return [];
    const rows = await this.prisma.flashSession.findMany({ where: { userId: { in: valid }, endedAt: null, expiresAt: { gt: now } } });
    return (rows as SessionRow[]).map(toSession);
  }

  async lastSessionStart(userId: string): Promise<Date | undefined> {
    if (!isUuid(userId)) return undefined;
    const row = await this.prisma.flashSession.findFirst({ where: { userId }, orderBy: { startsAt: 'desc' }, select: { startsAt: true } });
    return row?.startsAt ?? undefined;
  }

  async createSession(session: FlashSessionRecord, now: Date): Promise<void> {
    const message = 'Seu NOW já está ligado. Desligue para recomeçar.';
    try {
      await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          // Sessões que venceram sem ninguém desligar são fechadas aqui, para não bloquearem a nova.
          await tx.flashSession.updateMany({ where: { userId: session.userId, endedAt: null, expiresAt: { lte: now } }, data: { endedAt: now } });
          const open = await tx.flashSession.findFirst({ where: { userId: session.userId, endedAt: null }, select: { id: true } });
          if (open) throw conflict(message);
          await tx.flashSession.create({
            data: {
              id: session.id,
              userId: session.userId,
              startsAt: session.startsAt,
              expiresAt: session.expiresAt,
              endedAt: null,
              note: session.note,
              areaLat: session.area?.lat ?? null,
              areaLng: session.area?.lng ?? null,
            },
          });
          // A sessão some um dia depois de terminar; isto fica para a gestão saber quantas vezes a pessoa ligou.
          await tx.flashUsage.create({ data: { userId: session.userId, kind: 'ON', at: session.startsAt } });
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error) {
      if (isRace(error)) throw conflict(message);
      throw error;
    }
  }

  async extendSession(userId: string, now: Date, expiresAt: Date): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const result = await this.prisma.flashSession.updateMany({ where: { userId, endedAt: null, expiresAt: { gt: now } }, data: { expiresAt } });
    return result.count > 0;
  }

  async setSessionNote(userId: string, now: Date, note: string | null): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const result = await this.prisma.flashSession.updateMany({ where: { userId, endedAt: null, expiresAt: { gt: now } }, data: { note } });
    return result.count > 0;
  }

  async endSession(userId: string, now: Date): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const result = await this.prisma.flashSession.updateMany({
      where: { userId, endedAt: null, expiresAt: { gt: now } },
      data: { endedAt: now, areaLat: null, areaLng: null },
    });
    return result.count > 0;
  }

  async createInvite(invite: FlashInviteRecord, now: Date): Promise<void> {
    const message = 'Já existe um convite aberto entre vocês dois';
    try {
      await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const open = await tx.flashInvite.findMany({
            where: {
              status: { in: OPEN },
              OR: [
                { fromUserId: invite.fromUserId, toUserId: invite.toUserId },
                { fromUserId: invite.toUserId, toUserId: invite.fromUserId },
              ],
            },
          });
          for (const existing of open as InviteRow[]) {
            if (existing.expiresAt > now) throw conflict(message);
            await tx.flashInvite.update({
              where: { id: existing.id },
              data: { status: existing.status === 'ACCEPTED' ? 'ENDED' : 'EXPIRED', endedAt: now },
            });
            await tx.flashPosition.deleteMany({ where: { inviteId: existing.id } });
          }
          await tx.flashInvite.create({
            data: {
              id: invite.id,
              fromUserId: invite.fromUserId,
              toUserId: invite.toUserId,
              status: invite.status,
              createdAt: invite.createdAt,
              expiresAt: invite.expiresAt,
              respondedAt: invite.respondedAt,
              endedAt: invite.endedAt,
              ...(invite.place ? { place: invite.place as unknown as Prisma.InputJsonValue } : {}),
              fromApprox: invite.fromApprox === true,
              toApprox: invite.toApprox === true,
              fromArrival: invite.fromArrival === true,
              toArrival: invite.toArrival === true,
              meetId: invite.meetId ?? null,
              awaitingApproval: invite.awaitingApproval === true,
              approvedBy: onlyUuids(invite.approvedBy ?? []),
            },
          });
          await tx.flashUsage.createMany({
            data: [
              { userId: invite.fromUserId, kind: 'INVITE_SENT', at: invite.createdAt },
              { userId: invite.toUserId, kind: 'INVITE_RECEIVED', at: invite.createdAt },
            ],
          });
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error) {
      if (isRace(error)) throw conflict(message);
      throw error;
    }
  }

  async getInvite(id: string): Promise<FlashInviteRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.flashInvite.findUnique({ where: { id } });
    return row ? toInvite(row) : undefined;
  }

  async saveInvite(invite: FlashInviteRecord): Promise<void> {
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const before = (await tx.flashInvite.findUnique({ where: { id: invite.id }, select: { status: true } })) as { status: string } | null;
      await tx.flashInvite.update({
        where: { id: invite.id },
        data: {
          status: invite.status,
          expiresAt: invite.expiresAt,
          respondedAt: invite.respondedAt,
          endedAt: invite.endedAt,
          destinationName: invite.destination?.name ?? null,
          destinationLat: invite.destination?.lat ?? null,
          destinationLng: invite.destination?.lng ?? null,
          destinationChosenBy: invite.destination?.chosenById ?? null,
          destinationChosenAt: invite.destination?.chosenAt ?? null,
          fromApprox: invite.fromApprox === true,
          toApprox: invite.toApprox === true,
          fromArrival: invite.fromArrival === true,
          toArrival: invite.toArrival === true,
          meetAt: invite.meetAt?.at ?? null,
          meetAtBy: invite.meetAt?.by ?? null,
          meetAtConfirmedAt: invite.meetAt?.confirmedAt ?? null,
          fromLeft: invite.fromLeft === true,
          toLeft: invite.toLeft === true,
          requireApproval: invite.requireApproval === true,
          awaitingApproval: invite.awaitingApproval === true,
          approvedBy: onlyUuids(invite.approvedBy ?? []),
          groupConversationId: invite.groupConversationId ?? null,
        },
      });
      // Convite que acabou de ser aceito vira um encontro no histórico dos dois.
      if (invite.status === 'ACCEPTED' && before !== null && before.status !== 'ACCEPTED') {
        const at = invite.respondedAt ?? new Date();
        // Entrar num encontro em grupo conta só para quem entrou: quem chamou já tinha o encontro contado.
        const who = invite.meetId ? [invite.toUserId] : [invite.fromUserId, invite.toUserId];
        await tx.flashUsage.createMany({ data: who.map((userId) => ({ userId, kind: 'MEETUP', at })) });
      }
      // Só encontro aceito compartilha posição: em qualquer outro estado ela é apagada.
      if (invite.status !== 'ACCEPTED') await tx.flashPosition.deleteMany({ where: { inviteId: invite.id } });
    });
  }

  async listOpenInvitesFor(userId: string, now: Date): Promise<FlashInviteRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.flashInvite.findMany({
      where: { status: { in: OPEN }, expiresAt: { gt: now }, OR: [{ fromUserId: userId }, { toUserId: userId }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return (rows as InviteRow[]).map(toInvite);
  }

  private async closeWhere(where: Prisma.FlashInviteWhereInput, now: Date): Promise<number> {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const rows = (await tx.flashInvite.findMany({ where: { AND: [{ status: { in: OPEN } }, where] }, select: { id: true, status: true } })) as {
        id: string;
        status: FlashInviteRecord['status'];
      }[];
      const pending = rows.filter((r) => r.status === 'PENDING').map((r) => r.id);
      const accepted = rows.filter((r) => r.status === 'ACCEPTED').map((r) => r.id);
      if (pending.length > 0) await tx.flashInvite.updateMany({ where: { id: { in: pending } }, data: { status: 'CANCELED', endedAt: now } });
      if (accepted.length > 0) await tx.flashInvite.updateMany({ where: { id: { in: accepted } }, data: { status: 'ENDED', endedAt: now } });
      if (rows.length > 0) await tx.flashPosition.deleteMany({ where: { inviteId: { in: rows.map((r) => r.id) } } });
      return rows.length;
    });
  }

  async closeOpenInvitesOf(userId: string, now: Date): Promise<number> {
    if (!isUuid(userId)) return 0;
    return this.closeWhere({ OR: [{ fromUserId: userId }, { toUserId: userId }] }, now);
  }

  async closeOpenInvitesBetween(a: string, b: string, now: Date): Promise<number> {
    if (!isUuid(a) || !isUuid(b)) return 0;
    return this.closeWhere(
      {
        OR: [
          { fromUserId: a, toUserId: b },
          { fromUserId: b, toUserId: a },
        ],
      },
      now,
    );
  }

  async setHidden(record: FlashHiddenRecord): Promise<void> {
    const { ownerId, otherId, hideTheirs, hideMine } = record;
    if (!isUuid(ownerId) || !isUuid(otherId)) return;
    if (hideTheirs || hideMine) {
      await this.prisma.flashHidden.upsert({
        where: { ownerId_otherId: { ownerId, otherId } },
        create: { ownerId, otherId, hideTheirs, hideMine },
        update: { hideTheirs, hideMine },
      });
    } else {
      await this.prisma.flashHidden.deleteMany({ where: { ownerId, otherId } });
    }
  }

  async listHidden(userId: string): Promise<FlashHiddenRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.flashHidden.findMany({
      where: { OR: [{ ownerId: userId }, { otherId: userId }] },
      select: { ownerId: true, otherId: true, hideTheirs: true, hideMine: true },
    });
    return rows.map((r) => ({ ownerId: r.ownerId, otherId: r.otherId, hideTheirs: r.hideTheirs, hideMine: r.hideMine }));
  }

  async upsertPosition(position: FlashPositionRecord): Promise<void> {
    await this.prisma.flashPosition.upsert({
      where: { inviteId_userId: { inviteId: position.inviteId, userId: position.userId } },
      create: {
        inviteId: position.inviteId,
        userId: position.userId,
        lat: position.lat,
        lng: position.lng,
        accuracyM: position.accuracyM,
        updatedAt: position.updatedAt,
      },
      update: { lat: position.lat, lng: position.lng, accuracyM: position.accuracyM, updatedAt: position.updatedAt },
    });
  }

  async listPositions(inviteId: string): Promise<FlashPositionRecord[]> {
    if (!isUuid(inviteId)) return [];
    const rows = await this.prisma.flashPosition.findMany({ where: { inviteId } });
    return (rows as PositionRow[]).map(toPosition);
  }

  async deletePosition(inviteId: string, userId: string): Promise<void> {
    if (!isUuid(inviteId) || !isUuid(userId)) return;
    await this.prisma.flashPosition.deleteMany({ where: { inviteId, userId } });
  }

  async listMeetInvites(meetId: string): Promise<FlashInviteRecord[]> {
    if (!isUuid(meetId)) return [];
    const rows = await this.prisma.flashInvite.findMany({ where: { meetId, status: { in: OPEN } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return (rows as InviteRow[]).map(toInvite);
  }

  async listLists(ownerId: string): Promise<FlashListRecord[]> {
    if (!isUuid(ownerId)) return [];
    return (await this.prisma.flashList.findMany({ where: { ownerId }, orderBy: { createdAt: 'asc' } })) as FlashListRecord[];
  }

  async getList(id: string): Promise<FlashListRecord | undefined> {
    if (!isUuid(id)) return undefined;
    return ((await this.prisma.flashList.findUnique({ where: { id } })) as FlashListRecord | null) ?? undefined;
  }

  async saveList(list: FlashListRecord): Promise<void> {
    const data = { name: list.name, memberIds: onlyUuids(list.memberIds), updatedAt: list.updatedAt, lastSentAt: list.lastSentAt };
    await this.prisma.flashList.upsert({ where: { id: list.id }, create: { id: list.id, ownerId: list.ownerId, createdAt: list.createdAt, ...data }, update: data });
  }

  async deleteList(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.flashList.deleteMany({ where: { id } })).count > 0;
  }

  async recordAsk(askerId: string, targetId: string, at: Date): Promise<void> {
    if (!isUuid(askerId) || !isUuid(targetId)) return;
    await this.prisma.flashAsk.upsert({
      where: { askerId_targetId: { askerId, targetId } },
      create: { askerId, targetId, createdAt: at },
      update: { createdAt: at },
    });
  }

  async lastAsk(askerId: string, targetId: string): Promise<Date | undefined> {
    if (!isUuid(askerId) || !isUuid(targetId)) return undefined;
    const row = (await this.prisma.flashAsk.findUnique({ where: { askerId_targetId: { askerId, targetId } }, select: { createdAt: true } })) as { createdAt: Date } | null;
    return row?.createdAt;
  }

  async listAskersOf(targetId: string, since: Date): Promise<string[]> {
    if (!isUuid(targetId)) return [];
    const rows = (await this.prisma.flashAsk.findMany({ where: { targetId, createdAt: { gte: since } }, select: { askerId: true } })) as { askerId: string }[];
    return rows.map((r) => r.askerId);
  }

  async clearAsksFor(targetId: string): Promise<void> {
    if (!isUuid(targetId)) return;
    await this.prisma.flashAsk.deleteMany({ where: { targetId } });
  }

  async purgeExpired(now: Date): Promise<{ invites: number; positions: number; removed: number }> {
    const cutoff = new Date(now.getTime() - DAY_MS);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const expired = (await tx.flashInvite.findMany({
        where: { status: { in: OPEN }, expiresAt: { lte: now } },
        select: { id: true, status: true },
      })) as { id: string; status: FlashInviteRecord['status'] }[];
      const pending = expired.filter((r) => r.status === 'PENDING').map((r) => r.id);
      const accepted = expired.filter((r) => r.status === 'ACCEPTED').map((r) => r.id);
      if (pending.length > 0) await tx.flashInvite.updateMany({ where: { id: { in: pending } }, data: { status: 'EXPIRED', endedAt: now } });
      if (accepted.length > 0) await tx.flashInvite.updateMany({ where: { id: { in: accepted } }, data: { status: 'ENDED', endedAt: now } });

      const positions = await tx.flashPosition.deleteMany({ where: { invite: { status: { not: 'ACCEPTED' } } } });

      // A região aproximada só vale enquanto o NOW está ligado.
      await tx.flashSession.updateMany({ where: { areaLat: { not: null }, OR: [{ endedAt: { not: null } }, { expiresAt: { lte: now } }] }, data: { areaLat: null, areaLng: null } });
      const oldSessions = await tx.flashSession.deleteMany({
        where: { OR: [{ endedAt: { lt: cutoff } }, { endedAt: null, expiresAt: { lt: cutoff } }] },
      });
      const oldInvites = await tx.flashInvite.deleteMany({ where: { status: { notIn: OPEN }, endedAt: { lt: cutoff } } });
      const oldAsks = await tx.flashAsk.deleteMany({ where: { createdAt: { lt: cutoff } } });
      return { invites: expired.length, positions: positions.count, removed: oldSessions.count + oldInvites.count + oldAsks.count };
    });
  }
}
