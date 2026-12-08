import type { PrismaClient } from '@prisma/client';
import type { ReportInboxRepository, ReportReplyRecord, ReportSnapshot, ReportSubjectKind, ReportType } from '../../core/report-inbox.ts';
import type { PostReportReason, ReportResolution } from '../../core/types.ts';

const WHO = { select: { profile: { select: { username: true } } } } as const;
const BASE = { id: true, reporterId: true, reason: true, createdAt: true, resolvedAt: true, resolution: true } as const;

type Base = { id: string; reporterId: string; reason: string; createdAt: Date; resolvedAt: Date | null; resolution: string | null };
type Who = { profile: { username: string } | null } | null;

function snap(type: ReportType, r: Base, subjectKind: ReportSubjectKind, subjectName: string | null | undefined): ReportSnapshot {
  return {
    type, id: r.id, reporterId: r.reporterId, reason: r.reason as PostReportReason, subjectKind, subjectName: subjectName ?? null,
    createdAt: r.createdAt, resolvedAt: r.resolvedAt, resolution: (r.resolution as ReportResolution | null) ?? null,
  };
}

const name = (who: Who | undefined): string | null => who?.profile?.username ?? null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Aviso automático de quando a pessoa bloqueia alguém (ver BlockService): não é uma denúncia que ela fez. */
const NOT_BLOCK = { NOT: { dedupeKey: { endsWith: ':BLOCK' } } } as const;

export class PrismaReportInboxRepository implements ReportInboxRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  private queries(where: { id?: string; reporterId?: string }, take: number) {
    const p = this.prisma;
    const order = { createdAt: 'desc' } as const;
    return {
      POST: async () =>
        (await p.postReport.findMany({ where, take, orderBy: order, select: { ...BASE, post: { select: { eventTitle: true, author: WHO } } } })).map((r) =>
          r.post.eventTitle ? snap('POST', r, 'EVENT', r.post.eventTitle) : snap('POST', r, 'POST', name(r.post.author)),
        ),
      EVENT_STORY: async () =>
        (await p.eventStoryReport.findMany({ where, take, orderBy: order, select: { ...BASE, story: { select: { user: WHO } } } })).map((r) => snap('EVENT_STORY', r, 'EVENT_STORY', name(r.story.user))),
      VENUE_STORY: async () =>
        (await p.venueStoryReport.findMany({ where, take, orderBy: order, select: { ...BASE, story: { select: { venue: { select: { name: true } } } } } })).map((r) =>
          snap('VENUE_STORY', r, 'VENUE_STORY', r.story.venue.name),
        ),
      CONVERSATION: async () =>
        (await p.conversationReport.findMany({ where, take, orderBy: order, select: { ...BASE, messageId: true, reportedUserId: true, reported: WHO, conversation: { select: { group: { select: { name: true } } } } } })).map((r) =>
          r.messageId ? snap('CONVERSATION', r, 'MESSAGE', name(r.reported)) : r.reportedUserId ? snap('CONVERSATION', r, 'CONVERSATION', name(r.reported)) : snap('CONVERSATION', r, 'GROUP', r.conversation.group?.name),
        ),
      USER: async () =>
        (await p.userReport.findMany({ where: { ...where, ...NOT_BLOCK }, take, orderBy: order, select: { ...BASE, kind: true, reported: WHO } })).map((r) =>
          snap('USER', r, r.kind === 'COMMENT' ? 'COMMENT' : 'PROFILE', name(r.reported)),
        ),
      FEED: async () =>
        (await p.feedReport.findMany({ where, take, orderBy: order, select: { ...BASE, kind: true, reported: WHO } })).map((r) =>
          snap('FEED', r, r.kind === 'COMMENT' ? 'FEED_COMMENT' : 'FEED_POST', name(r.reported)),
        ),
    } satisfies Record<ReportType, () => Promise<ReportSnapshot[]>>;
  }

  async findReport(type: ReportType, id: string): Promise<ReportSnapshot | undefined> {
    if (!UUID.test(id)) return undefined;
    return (await this.queries({ id }, 1)[type]())[0];
  }

  async saveReply(reply: ReportReplyRecord): Promise<void> {
    const data = {
      reporterId: reply.reporterId, reason: reply.reason, subjectKind: reply.subjectKind, subjectName: reply.subjectName, reportedAt: reply.reportedAt,
      resolution: reply.resolution, message: reply.message, createdAt: reply.createdAt, seenAt: reply.seenAt,
    };
    await this.prisma.reportReply.upsert({
      where: { reportType_reportId: { reportType: reply.reportType, reportId: reply.reportId } },
      create: { id: reply.id, reportType: reply.reportType, reportId: reply.reportId, ...data },
      update: data,
    });
  }

  async listMade(reporterId: string, limit: number): Promise<ReportSnapshot[]> {
    const q = this.queries({ reporterId }, limit);
    const all = (await Promise.all(Object.values(q).map((run) => run()))).flat();
    return all.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
  }

  async listReplies(reporterId: string, limit: number): Promise<ReportReplyRecord[]> {
    const rows = await this.prisma.reportReply.findMany({ where: { reporterId }, orderBy: { createdAt: 'desc' }, take: limit });
    return rows.map((r) => ({
      id: r.id, reportType: r.reportType as ReportType, reportId: r.reportId, reporterId: r.reporterId, reason: r.reason as PostReportReason,
      subjectKind: r.subjectKind as ReportSubjectKind, subjectName: r.subjectName, reportedAt: r.reportedAt, resolution: r.resolution as ReportResolution,
      message: r.message, createdAt: r.createdAt, seenAt: r.seenAt,
    }));
  }

  async markSeen(reporterId: string, ids: string[] | undefined, at: Date): Promise<void> {
    await this.prisma.reportReply.updateMany({ where: { reporterId, seenAt: null, ...(ids ? { id: { in: ids.filter((id) => UUID.test(id)) } } : {}) }, data: { seenAt: at } });
  }
}
