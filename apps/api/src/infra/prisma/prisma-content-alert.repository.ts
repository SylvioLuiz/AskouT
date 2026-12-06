import type { PrismaClient } from '@prisma/client';
import type { ContentAlertKind, ContentAlertRecord, ContentAlertRepository, ContentAlertView } from '../../core/content-watch.ts';

type Row = { id: string; kind: string; contentId: string | null; postId: string | null; authorId: string; text: string; terms: string[]; blocked: boolean; createdAt: Date; reviewedAt: Date | null; reviewedById: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: Row): ContentAlertRecord => ({ ...r, kind: r.kind as ContentAlertKind, terms: [...r.terms] });

export class PrismaContentAlertRepository implements ContentAlertRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(alert: ContentAlertRecord): Promise<void> {
    await this.prisma.contentAlert.create({ data: { ...alert, terms: [...alert.terms] } });
  }

  async list(query: { status: 'OPEN' | 'REVIEWED' | 'ALL'; limit: number; offset: number }): Promise<{ items: ContentAlertView[]; total: number }> {
    const where = query.status === 'ALL' ? {} : query.status === 'OPEN' ? { reviewedAt: null } : { reviewedAt: { not: null } };
    const [rows, total] = await Promise.all([
      this.prisma.contentAlert.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: query.limit, skip: query.offset, include: { author: { select: { profile: { select: { username: true } } } } } }),
      this.prisma.contentAlert.count({ where }),
    ]);
    const ids = (kind: ContentAlertKind) => rows.filter((r) => r.kind === kind && r.contentId).map((r) => r.contentId as string);
    const reviewerIds = [...new Set(rows.map((r) => r.reviewedById).filter((x): x is string => x !== null))];
    const [posts, comments, feedPosts, feedComments, reviewers] = await Promise.all([
      this.prisma.post.findMany({ where: { id: { in: ids('POST') } }, select: { id: true } }),
      this.prisma.postComment.findMany({ where: { id: { in: ids('POST_COMMENT') } }, select: { id: true } }),
      this.prisma.feedPost.findMany({ where: { id: { in: ids('FEED_POST') } }, select: { id: true } }),
      this.prisma.feedComment.findMany({ where: { id: { in: ids('FEED_COMMENT') } }, select: { id: true } }),
      this.prisma.profile.findMany({ where: { userId: { in: reviewerIds } }, select: { userId: true, username: true } }),
    ]);
    const alive = new Set([...posts, ...comments, ...feedPosts, ...feedComments].map((x) => x.id));
    const reviewerName = new Map(reviewers.map((p) => [p.userId, p.username]));
    return {
      total,
      items: rows.map((r) => ({
        ...toRecord(r),
        authorUsername: r.author.profile?.username ?? null,
        reviewedByUsername: r.reviewedById ? (reviewerName.get(r.reviewedById) ?? null) : null,
        contentExists: r.contentId !== null && alive.has(r.contentId),
      })),
    };
  }

  async find(id: string): Promise<ContentAlertRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const r = await this.prisma.contentAlert.findUnique({ where: { id } });
    return r ? toRecord(r) : undefined;
  }

  async markReviewed(id: string, by: string | null, at: Date | null): Promise<void> {
    await this.prisma.contentAlert.updateMany({ where: { id }, data: { reviewedAt: at, reviewedById: by } });
  }

  countOpen(): Promise<number> {
    return this.prisma.contentAlert.count({ where: { reviewedAt: null } });
  }
}
