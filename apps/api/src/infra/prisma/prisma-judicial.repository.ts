import type { Prisma, PrismaClient } from '@prisma/client';
import type {
  AccessLogRecord, AccessSurface, JudicialDataset, JudicialMessage, JudicialRepository, LegalHoldRecord, PreservedKind, PreservedRecord,
} from '../../core/judicial.ts';
import { isUuid, onlyUuids } from './helpers.ts';

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
/** Limite de segurança por exportação. */
const MAX_MESSAGES = 100_000;

type MessageRow = { id: string; createdAt: Date; senderId: string; kind: string; body: string; deletedAt: Date | null; gifUrl: string | null; audioMs: number | null; eventId: string | null; postEventId: string | null; media: { mime: string } | null };

function attachmentOf(m: MessageRow): string | null {
  if (m.media) return `arquivo ${m.media.mime}`;
  if (m.kind === 'AUDIO') return `áudio${m.audioMs ? ` ${Math.round(m.audioMs / 1000)}s` : ''}`;
  if (m.gifUrl) return `GIF ${m.gifUrl}`;
  if (m.eventId) return `evento ${m.eventId}`;
  if (m.postEventId) return `evento ${m.postEventId}`;
  return null;
}

const messageSelect = { id: true, createdAt: true, senderId: true, kind: true, body: true, deletedAt: true, gifUrl: true, audioMs: true, eventId: true, postEventId: true, media: { select: { mime: true } } } as const;

/** Retenção legal, registros de acesso e coleta de dados para ordem judicial. */
export class PrismaJudicialRepository implements JudicialRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async getHold(userId: string): Promise<LegalHoldRecord | undefined> {
    if (!isUuid(userId)) return undefined;
    const r = await this.prisma.legalHold.findUnique({ where: { userId } });
    return r ? { userId: r.userId, label: r.label, reason: r.reason, since: r.since, by: r.by } : undefined;
  }

  async setHold(userId: string, hold: LegalHoldRecord | null): Promise<void> {
    if (!isUuid(userId)) return;
    if (!hold) {
      await this.prisma.legalHold.deleteMany({ where: { userId } });
      return;
    }
    const data = { label: hold.label, reason: hold.reason, since: hold.since, by: hold.by };
    await this.prisma.legalHold.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  async heldAmong(userIds: string[]): Promise<string[]> {
    const ids = onlyUuids(userIds);
    if (ids.length === 0) return [];
    return (await this.prisma.legalHold.findMany({ where: { userId: { in: ids } }, select: { userId: true } })).map((r) => r.userId);
  }

  async heldParticipants(conversationId: string): Promise<string[]> {
    if (!isUuid(conversationId)) return [];
    const parts = await this.prisma.conversationParticipant.findMany({ where: { conversationId }, select: { userId: true } });
    return this.heldAmong(parts.map((p) => p.userId));
  }

  async addAccessLog(r: AccessLogRecord): Promise<void> {
    if (!isUuid(r.userId)) return;
    await this.prisma.accessLog.create({ data: { id: r.id, userId: r.userId, ip: r.ip, port: r.port, userAgent: r.userAgent, surface: r.surface, at: r.at } });
  }

  async accessLogSummary(userId: string): Promise<{ count: number; oldest: Date | null; newest: Date | null }> {
    if (!isUuid(userId)) return { count: 0, oldest: null, newest: null };
    const agg = await this.prisma.accessLog.aggregate({ where: { userId }, _count: { _all: true }, _min: { at: true }, _max: { at: true } });
    return { count: agg._count._all, oldest: agg._min.at, newest: agg._max.at };
  }

  async purgeAccessLogs(before: Date): Promise<number> {
    const held = (await this.prisma.legalHold.findMany({ select: { userId: true } })).map((h) => h.userId);
    const result = await this.prisma.accessLog.deleteMany({ where: { at: { lt: before }, ...(held.length > 0 ? { userId: { notIn: held } } : {}) } });
    return result.count;
  }

  async collect(userId: string, from: Date, to: Date): Promise<JudicialDataset> {
    if (!isUuid(userId)) return { profile: null, conversations: [], content: [], accessLogs: [] };
    const p = this.prisma;
    const period = { gte: from, lte: to };
    const [user, identities, participations, posts, comments, feedPosts, feedComments, stories, logs] = await Promise.all([
      p.user.findUnique({ where: { id: userId }, include: { profile: true } }),
      p.externalIdentity.findMany({ where: { userId }, select: { provider: true, createdAt: true } }),
      p.conversationParticipant.findMany({
        where: { userId },
        include: { conversation: { select: { id: true, type: true, createdAt: true, group: { select: { name: true } }, participants: { select: { userId: true, user: { select: { profile: { select: { username: true } } } } } } } } },
      }),
      p.post.findMany({ where: { authorId: userId, createdAt: period }, select: { id: true, createdAt: true, caption: true, eventTitle: true, placeName: true } }),
      p.postComment.findMany({ where: { authorId: userId, createdAt: period }, select: { id: true, createdAt: true, body: true, postId: true, gifUrl: true } }),
      p.feedPost.findMany({ where: { authorId: userId, createdAt: period }, select: { id: true, createdAt: true, body: true, placeEventId: true, userEventId: true } }),
      p.feedComment.findMany({ where: { authorId: userId, createdAt: period }, select: { id: true, createdAt: true, body: true, postId: true } }),
      p.eventStory.findMany({ where: { userId, createdAt: period }, select: { id: true, createdAt: true, caption: true, isVideo: true, placeEventId: true, postId: true } }),
      p.accessLog.findMany({ where: { userId, at: period }, orderBy: { at: 'asc' } }),
    ]);

    const conversationIds = participations.map((c) => c.conversationId);
    const messages = conversationIds.length === 0 ? [] : await p.message.findMany({
      where: { conversationId: { in: conversationIds }, createdAt: period },
      select: { ...messageSelect, conversationId: true },
      orderBy: { createdAt: 'asc' },
      take: MAX_MESSAGES,
    });
    const names = new Map<string, string | null>();
    for (const c of participations) for (const part of c.conversation.participants) names.set(part.userId, part.user.profile?.username ?? null);
    const unknownSenders = [...new Set(messages.map((m) => m.senderId))].filter((id) => !names.has(id));
    if (unknownSenders.length > 0) {
      for (const pr of await p.profile.findMany({ where: { userId: { in: unknownSenders } }, select: { userId: true, username: true } })) names.set(pr.userId, pr.username);
    }
    const byConversation = new Map<string, JudicialMessage[]>();
    for (const m of messages) {
      const list = byConversation.get(m.conversationId) ?? [];
      list.push(this.toMessage(m, names));
      byConversation.set(m.conversationId, list);
    }

    return {
      profile: user
        ? {
            id: user.id, email: user.email, username: user.profile?.username ?? null, displayName: user.profile?.displayName ?? null, bio: user.profile?.bio ?? null,
            phone: user.phone, phoneVerifiedAt: iso(user.phoneVerifiedAt), birthDate: user.birthDate ? user.birthDate.toISOString().slice(0, 10) : null,
            status: user.status, role: user.role, createdAt: user.createdAt.toISOString(), termsAcceptedAt: iso(user.termsAcceptedAt), termsVersion: user.termsVersion,
            loginProviders: identities.map((i) => ({ provider: i.provider, linkedAt: i.createdAt.toISOString() })),
          }
        : null,
      conversations: participations.map((c) => ({
        id: c.conversation.id, type: c.conversation.type, name: c.conversation.group?.name ?? null, createdAt: c.conversation.createdAt.toISOString(),
        participants: c.conversation.participants.map((x) => ({ id: x.userId, username: x.user.profile?.username ?? null })),
        messages: byConversation.get(c.conversationId) ?? [],
      })),
      content: [
        ...posts.map((x) => ({ type: 'POST' as const, id: x.id, at: x.createdAt.toISOString(), text: [x.eventTitle, x.caption, x.placeName].filter(Boolean).join(' · ') || null, ref: null })),
        ...comments.map((x) => ({ type: 'POST_COMMENT' as const, id: x.id, at: x.createdAt.toISOString(), text: x.gifUrl ? `${x.body} (GIF ${x.gifUrl})` : x.body, ref: `post ${x.postId}` })),
        ...feedPosts.map((x) => ({ type: 'FEED_POST' as const, id: x.id, at: x.createdAt.toISOString(), text: x.body, ref: x.placeEventId ? `evento ${x.placeEventId}` : x.userEventId ? `evento ${x.userEventId}` : null })),
        ...feedComments.map((x) => ({ type: 'FEED_COMMENT' as const, id: x.id, at: x.createdAt.toISOString(), text: x.body, ref: `publicação ${x.postId}` })),
        ...stories.map((x) => ({ type: 'STORY' as const, id: x.id, at: x.createdAt.toISOString(), text: `${x.isVideo ? 'vídeo' : 'foto'}${x.caption ? `: ${x.caption}` : ''}`, ref: x.placeEventId ? `evento ${x.placeEventId}` : x.postId ? `evento ${x.postId}` : null })),
      ],
      accessLogs: logs.map((l) => ({ at: l.at.toISOString(), ip: l.ip, port: l.port, userAgent: l.userAgent, surface: l.surface as AccessSurface })),
    };
  }

  private toMessage(m: MessageRow, names: Map<string, string | null>): JudicialMessage {
    return {
      id: m.id, at: m.createdAt.toISOString(), senderId: m.senderId, senderUsername: names.get(m.senderId) ?? null, kind: m.kind,
      body: m.deletedAt ? null : m.body, deleted: m.deletedAt !== null, deletedAt: iso(m.deletedAt), attachment: attachmentOf(m),
    };
  }

  async preserve(r: PreservedRecord): Promise<void> {
    await this.prisma.legalHoldPreservation.create({ data: { id: r.id, userId: r.userId, kind: r.kind, refId: r.refId, data: r.data as Prisma.InputJsonValue, createdAt: r.createdAt } });
  }

  async listPreserved(userId: string): Promise<PreservedRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.legalHoldPreservation.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ id: r.id, userId: r.userId, kind: r.kind as PreservedKind, refId: r.refId, data: r.data, createdAt: r.createdAt }));
  }

  async listPreservedAccounts(): Promise<{ userId: string; label: string | null; createdAt: Date }[]> {
    const rows = await this.prisma.legalHoldPreservation.findMany({ where: { kind: 'ACCOUNT_DELETED' }, orderBy: { createdAt: 'desc' }, take: 500 });
    return rows.map((r) => {
      const d = r.data as { label?: unknown } | null;
      return { userId: r.userId, label: d && typeof d.label === 'string' ? d.label : null, createdAt: r.createdAt };
    });
  }

  async messagesToHeld(userId: string): Promise<{ heldUserId: string; conversationId: string; messages: JudicialMessage[] }[]> {
    if (!isUuid(userId)) return [];
    const mine = await this.prisma.conversationParticipant.findMany({ where: { userId }, select: { conversationId: true } });
    if (mine.length === 0) return [];
    const others = await this.prisma.conversationParticipant.findMany({ where: { conversationId: { in: mine.map((c) => c.conversationId) }, userId: { not: userId } }, select: { conversationId: true, userId: true } });
    const held = new Set(await this.heldAmong(others.map((o) => o.userId)));
    const pairs = others.filter((o) => held.has(o.userId));
    if (pairs.length === 0) return [];
    const profile = await this.prisma.profile.findUnique({ where: { userId }, select: { username: true } });
    const names = new Map<string, string | null>([[userId, profile?.username ?? null]]);
    const out: { heldUserId: string; conversationId: string; messages: JudicialMessage[] }[] = [];
    const cache = new Map<string, JudicialMessage[]>();
    for (const pair of pairs) {
      let messages = cache.get(pair.conversationId);
      if (!messages) {
        const rows = await this.prisma.message.findMany({ where: { conversationId: pair.conversationId, senderId: userId }, select: messageSelect, orderBy: { createdAt: 'asc' }, take: MAX_MESSAGES });
        messages = rows.map((m) => this.toMessage(m, names));
        cache.set(pair.conversationId, messages);
      }
      out.push({ heldUserId: pair.userId, conversationId: pair.conversationId, messages });
    }
    return out;
  }
}
