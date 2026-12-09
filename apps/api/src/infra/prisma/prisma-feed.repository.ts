import type { Prisma, PrismaClient } from '@prisma/client';
import type { FeedRepository } from '../../core/ports.ts';
import type { FeedCommentRecord, FeedCursor, FeedImageInput, FeedPolicy, FeedPostRecord, FeedPostStatus, FeedPostWithImages, FeedReactionStats, FeedReportRecord, FeedTarget, Page, PostReportReason, PublicFeedPhoto, ReportResolution } from '../../core/types.ts';
import { isUuid, onlyUuids } from './helpers.ts';

const postSelect = {
  id: true,
  authorId: true,
  placeEventId: true,
  userEventId: true,
  venueId: true,
  kind: true,
  body: true,
  status: true,
  asVenue: true,
  isPublic: true,
  toAlbum: true,
  createdAt: true,
  reviewedAt: true,
  images: { select: { id: true }, orderBy: { position: 'asc' } },
} satisfies Prisma.FeedPostSelect;

type PostRow = Prisma.FeedPostGetPayload<{ select: typeof postSelect }>;

export class PrismaFeedRepository implements FeedRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  /** A coluna do alvo na tabela FeedPost. */
  private static where(target: FeedTarget): Prisma.FeedPostWhereInput {
    if (target.type === 'PLACE_EVENT') return { placeEventId: target.id };
    if (target.type === 'USER_EVENT') return { userEventId: target.id };
    return { venueId: target.id };
  }

  private static toRecord(r: PostRow): FeedPostWithImages {
    const target: FeedTarget = r.placeEventId ? { type: 'PLACE_EVENT', id: r.placeEventId } : r.userEventId ? { type: 'USER_EVENT', id: r.userEventId } : { type: 'VENUE', id: r.venueId ?? '' };
    return {
      post: { id: r.id, target, authorId: r.authorId, kind: r.kind, body: r.body, status: r.status, asVenue: r.asVenue, isPublic: r.isPublic, toAlbum: r.toAlbum, createdAt: r.createdAt, reviewedAt: r.reviewedAt },
      imageIds: r.images.map((i) => i.id),
    };
  }

  async getPolicy(target: FeedTarget): Promise<FeedPolicy> {
    if (!isUuid(target.id)) return 'OWNER_ONLY';
    const select = { feedPolicy: true } as const;
    const row =
      target.type === 'PLACE_EVENT'
        ? await this.prisma.placeEvent.findUnique({ where: { id: target.id }, select })
        : target.type === 'USER_EVENT'
          ? await this.prisma.post.findUnique({ where: { id: target.id }, select })
          : await this.prisma.venue.findUnique({ where: { id: target.id }, select });
    return row?.feedPolicy ?? 'OWNER_ONLY';
  }

  async setPolicy(target: FeedTarget, policy: FeedPolicy): Promise<boolean> {
    if (!isUuid(target.id)) return false;
    const data = { feedPolicy: policy };
    const result =
      target.type === 'PLACE_EVENT'
        ? await this.prisma.placeEvent.updateMany({ where: { id: target.id }, data })
        : target.type === 'USER_EVENT'
          ? await this.prisma.post.updateMany({ where: { id: target.id, eventTitle: { not: null } }, data })
          : await this.prisma.venue.updateMany({ where: { id: target.id }, data });
    return result.count > 0;
  }

  async createPost(post: FeedPostRecord, images: FeedImageInput[]): Promise<void> {
    await this.prisma.feedPost.create({
      data: {
        id: post.id,
        authorId: post.authorId,
        placeEventId: post.target.type === 'PLACE_EVENT' ? post.target.id : null,
        userEventId: post.target.type === 'USER_EVENT' ? post.target.id : null,
        venueId: post.target.type === 'VENUE' ? post.target.id : null,
        kind: post.kind,
        body: post.body,
        status: post.status,
        asVenue: post.asVenue,
        isPublic: post.isPublic === true,
        toAlbum: post.toAlbum === true,
        createdAt: post.createdAt,
        reviewedAt: post.reviewedAt,
        images: { create: images.map((img, position) => ({ id: img.id, position, mime: img.mime, data: Buffer.from(img.data) })) },
      },
    });
  }

  async setPostPublic(id: string, isPublic: boolean): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.feedPost.updateMany({ where: { id }, data: { isPublic } })).count > 0;
  }

  async listPublicEventPhotos(placeEventIds: string[], limit: number): Promise<PublicFeedPhoto[]> {
    const ids = onlyUuids(placeEventIds);
    if (ids.length === 0 || limit <= 0) return [];
    const rows = await this.prisma.feedPostImage.findMany({
      where: { post: { placeEventId: { in: ids }, isPublic: true, status: 'PUBLISHED' } },
      select: { id: true, position: true, post: { select: { id: true, authorId: true, placeEventId: true, createdAt: true } } },
      orderBy: [{ post: { createdAt: 'desc' } }, { postId: 'desc' }, { position: 'asc' }],
      take: limit,
    });
    return rows.map((r) => ({ imageId: r.id, postId: r.post.id, authorId: r.post.authorId, placeEventId: r.post.placeEventId ?? '', createdAt: r.post.createdAt }));
  }

  async findPost(id: string): Promise<FeedPostWithImages | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.feedPost.findUnique({ where: { id }, select: postSelect });
    return row ? PrismaFeedRepository.toRecord(row) : undefined;
  }

  async listPosts(target: FeedTarget, query: { status: FeedPostStatus; before?: FeedCursor; limit: number }): Promise<FeedPostWithImages[]> {
    if (!isUuid(target.id)) return [];
    const before = query.before;
    const rows = await this.prisma.feedPost.findMany({
      where: {
        ...PrismaFeedRepository.where(target),
        status: query.status,
        ...(before && isUuid(before.id) ? { OR: [{ createdAt: { lt: before.createdAt } }, { createdAt: before.createdAt, id: { lt: before.id } }] } : {}),
      },
      select: postSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
    });
    return rows.map(PrismaFeedRepository.toRecord);
  }

  async countPosts(target: FeedTarget, status: FeedPostStatus): Promise<number> {
    if (!isUuid(target.id)) return 0;
    return this.prisma.feedPost.count({ where: { ...PrismaFeedRepository.where(target), status } });
  }

  async approvePost(id: string, at: Date): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.prisma.feedPost.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PUBLISHED', reviewedAt: at } });
    return result.count > 0;
  }

  async deletePost(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.prisma.feedPost.deleteMany({ where: { id } });
    return result.count > 0;
  }

  async findImage(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.feedPostImage.findUnique({ where: { id }, select: { mime: true, data: true } });
    return row ? { mime: row.mime, data: new Uint8Array(row.data) } : undefined;
  }

  async setReaction(postId: string, userId: string, emoji: string, at: Date): Promise<void> {
    if (!isUuid(postId) || !isUuid(userId)) return;
    await this.prisma.feedReaction.upsert({ where: { postId_userId: { postId, userId } }, create: { postId, userId, emoji, createdAt: at }, update: { emoji, createdAt: at } });
  }

  async removeReaction(postId: string, userId: string): Promise<void> {
    if (!isUuid(postId) || !isUuid(userId)) return;
    await this.prisma.feedReaction.deleteMany({ where: { postId, userId } });
  }

  private static stats(ids: string[], groups: { id: string; emoji: string; count: number }[], mine: { id: string; emoji: string }[]): FeedReactionStats[] {
    return ids.map((id) => ({
      id,
      mine: mine.find((m) => m.id === id)?.emoji ?? null,
      counts: groups
        .filter((g) => g.id === id)
        .map((g) => ({ emoji: g.emoji, count: g.count }))
        .sort((a, b) => b.count - a.count || (a.emoji < b.emoji ? -1 : 1)),
    }));
  }

  async reactionStats(postIds: string[], viewerId: string): Promise<FeedReactionStats[]> {
    const ids = onlyUuids(postIds);
    if (ids.length === 0) return postIds.map((id) => ({ id, counts: [], mine: null }));
    const [groups, mine] = await Promise.all([
      this.prisma.feedReaction.groupBy({ by: ['postId', 'emoji'], where: { postId: { in: ids } }, _count: { _all: true } }),
      isUuid(viewerId) ? this.prisma.feedReaction.findMany({ where: { postId: { in: ids }, userId: viewerId }, select: { postId: true, emoji: true } }) : Promise.resolve([]),
    ]);
    return PrismaFeedRepository.stats(
      postIds,
      groups.map((g) => ({ id: g.postId, emoji: g.emoji, count: g._count._all })),
      mine.map((m) => ({ id: m.postId, emoji: m.emoji })),
    );
  }

  async commentCounts(postIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>(postIds.map((id) => [id, 0]));
    const ids = onlyUuids(postIds);
    if (ids.length === 0) return out;
    const groups = await this.prisma.feedComment.groupBy({ by: ['postId'], where: { postId: { in: ids } }, _count: { _all: true } });
    for (const g of groups) out.set(g.postId, g._count._all);
    return out;
  }

  async addComment(comment: FeedCommentRecord): Promise<void> {
    await this.prisma.feedComment.create({ data: { id: comment.id, postId: comment.postId, authorId: comment.authorId, body: comment.body, createdAt: comment.createdAt, gifId: comment.gifId ?? null, gifUrl: comment.gifUrl ?? null, parentId: comment.parentId ?? null } });
  }

  async findComment(id: string): Promise<FeedCommentRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.feedComment.findUnique({ where: { id } });
    return row ? { id: row.id, postId: row.postId, authorId: row.authorId, body: row.body, createdAt: row.createdAt, gifId: row.gifId, gifUrl: row.gifUrl, parentId: row.parentId } : undefined;
  }

  async listComments(postId: string, query: { after?: FeedCursor; limit: number }): Promise<FeedCommentRecord[]> {
    if (!isUuid(postId)) return [];
    const after = query.after;
    const rows = await this.prisma.feedComment.findMany({
      where: { postId, ...(after && isUuid(after.id) ? { OR: [{ createdAt: { gt: after.createdAt } }, { createdAt: after.createdAt, id: { gt: after.id } }] } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: query.limit,
    });
    return rows.map((r) => ({ id: r.id, postId: r.postId, authorId: r.authorId, body: r.body, createdAt: r.createdAt, gifId: r.gifId, gifUrl: r.gifUrl, parentId: r.parentId }));
  }

  async deleteComment(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.prisma.feedComment.deleteMany({ where: { id } });
    return result.count > 0;
  }

  async setCommentReaction(commentId: string, userId: string, emoji: string, at: Date): Promise<void> {
    if (!isUuid(commentId) || !isUuid(userId)) return;
    await this.prisma.feedCommentReaction.upsert({ where: { commentId_userId: { commentId, userId } }, create: { commentId, userId, emoji, createdAt: at }, update: { emoji, createdAt: at } });
  }

  async removeCommentReaction(commentId: string, userId: string): Promise<void> {
    if (!isUuid(commentId) || !isUuid(userId)) return;
    await this.prisma.feedCommentReaction.deleteMany({ where: { commentId, userId } });
  }

  async commentReactionStats(commentIds: string[], viewerId: string): Promise<FeedReactionStats[]> {
    const ids = onlyUuids(commentIds);
    if (ids.length === 0) return commentIds.map((id) => ({ id, counts: [], mine: null }));
    const [groups, mine] = await Promise.all([
      this.prisma.feedCommentReaction.groupBy({ by: ['commentId', 'emoji'], where: { commentId: { in: ids } }, _count: { _all: true } }),
      isUuid(viewerId) ? this.prisma.feedCommentReaction.findMany({ where: { commentId: { in: ids }, userId: viewerId }, select: { commentId: true, emoji: true } }) : Promise.resolve([]),
    ]);
    return PrismaFeedRepository.stats(
      commentIds,
      groups.map((g) => ({ id: g.commentId, emoji: g.emoji, count: g._count._all })),
      mine.map((m) => ({ id: m.commentId, emoji: m.emoji })),
    );
  }
  // ---------- Denúncias ----------

  private static reportKey(r: { reporterId: string; postId: string; commentId: string | null }): string {
    return `${r.reporterId}|${r.postId}|${r.commentId ?? ''}`;
  }

  private static toReport(r: Prisma.FeedReportGetPayload<object>): FeedReportRecord {
    return {
      id: r.id, kind: r.kind === 'COMMENT' ? 'COMMENT' : 'POST', postId: r.postId, commentId: r.commentId, reporterId: r.reporterId, reportedUserId: r.reportedUserId,
      reason: r.reason as PostReportReason, details: r.details, evidence: r.evidence, createdAt: r.createdAt,
      resolvedAt: r.resolvedAt, resolvedBy: r.resolvedBy, resolution: r.resolution as ReportResolution | null, resolutionNote: r.resolutionNote,
    };
  }

  async addReport(report: FeedReportRecord): Promise<boolean> {
    if (!isUuid(report.postId) || !isUuid(report.reporterId) || !isUuid(report.reportedUserId) || (report.commentId !== null && !isUuid(report.commentId))) return false;
    try {
      const result = await this.prisma.feedReport.createMany({
        data: [{
          id: report.id, dedupeKey: PrismaFeedRepository.reportKey(report), kind: report.kind, postId: report.postId, commentId: report.commentId,
          reporterId: report.reporterId, reportedUserId: report.reportedUserId, reason: report.reason, details: report.details, evidence: report.evidence, createdAt: report.createdAt,
        }],
        skipDuplicates: true,
      });
      return result.count > 0;
    } catch (failure) {
      // A publicação ou o comentário sumiu entre a leitura e a gravação.
      if ((failure as { code?: string }).code === 'P2003') return false;
      throw failure;
    }
  }

  async reportedPostIds(userId: string, postIds: string[]): Promise<Set<string>> {
    const ids = onlyUuids(postIds);
    if (ids.length === 0 || !isUuid(userId)) return new Set();
    const rows = await this.prisma.feedReport.findMany({ where: { reporterId: userId, commentId: null, postId: { in: ids } }, select: { postId: true } });
    return new Set(rows.map((r) => r.postId));
  }

  async reportedCommentIds(userId: string, commentIds: string[]): Promise<Set<string>> {
    const ids = onlyUuids(commentIds);
    if (ids.length === 0 || !isUuid(userId)) return new Set();
    const rows = await this.prisma.feedReport.findMany({ where: { reporterId: userId, commentId: { in: ids } }, select: { commentId: true } });
    return new Set(rows.flatMap((r) => (r.commentId ? [r.commentId] : [])));
  }

  async listReports(open: boolean, page: Page): Promise<FeedReportRecord[]> {
    const rows = await this.prisma.feedReport.findMany({
      where: { resolvedAt: open ? null : { not: null } },
      orderBy: open ? [{ createdAt: 'asc' }, { id: 'asc' }] : [{ resolvedAt: 'desc' }, { id: 'asc' }],
      skip: page.offset,
      take: page.limit,
    });
    return rows.map(PrismaFeedRepository.toReport);
  }

  async findReport(id: string): Promise<FeedReportRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.feedReport.findUnique({ where: { id } });
    return row ? PrismaFeedRepository.toReport(row) : undefined;
  }

  async resolveReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.prisma.feedReport.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note } });
    return result.count > 0;
  }

  async countOpenReports(): Promise<number> {
    return this.prisma.feedReport.count({ where: { resolvedAt: null } });
  }

  async openReportCounts(postIds: string[], commentIds: string[]): Promise<{ posts: Map<string, number>; comments: Map<string, number> }> {
    const posts = new Map<string, number>(postIds.map((id) => [id, 0]));
    const comments = new Map<string, number>(commentIds.map((id) => [id, 0]));
    const pIds = onlyUuids(postIds);
    const cIds = onlyUuids(commentIds);
    const [byPost, byComment] = await Promise.all([
      pIds.length ? this.prisma.feedReport.groupBy({ by: ['postId'], where: { resolvedAt: null, commentId: null, postId: { in: pIds } }, _count: { _all: true } }) : Promise.resolve([]),
      cIds.length ? this.prisma.feedReport.groupBy({ by: ['commentId'], where: { resolvedAt: null, commentId: { in: cIds } }, _count: { _all: true } }) : Promise.resolve([]),
    ]);
    for (const g of byPost) posts.set(g.postId, g._count._all);
    for (const g of byComment) if (g.commentId) comments.set(g.commentId, g._count._all);
    return { posts, comments };
  }

  async countAdminPosts(query: { status?: FeedPostStatus; text: string }): Promise<number> {
    const q = query.text.trim();
    return this.prisma.feedPost.count({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(q ? { OR: [{ body: { contains: q, mode: 'insensitive' } }, { author: { profile: { username: { contains: q.replace(/^@/, ''), mode: 'insensitive' } } } }] } : {}),
      },
    });
  }

  async countReports(open: boolean): Promise<number> {
    return this.prisma.feedReport.count({ where: { resolvedAt: open ? null : { not: null } } });
  }

  async adminListPosts(query: { status?: FeedPostStatus; text: string; page: Page }): Promise<FeedPostWithImages[]> {
    const q = query.text.trim();
    const rows = await this.prisma.feedPost.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(q ? { OR: [{ body: { contains: q, mode: 'insensitive' } }, { author: { profile: { username: { contains: q.replace(/^@/, ''), mode: 'insensitive' } } } }] } : {}),
      },
      select: postSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: query.page.offset,
      take: query.page.limit,
    });
    return rows.map(PrismaFeedRepository.toRecord);
  }

  async countAllPosts(status: FeedPostStatus): Promise<number> {
    return this.prisma.feedPost.count({ where: { status } });
  }

  /** A coluna do evento na tabela FeedBell (local não tem sininho de feed). */
  private static bellWhere(target: FeedTarget): Prisma.FeedBellWhereInput | undefined {
    if (!isUuid(target.id)) return undefined;
    if (target.type === 'PLACE_EVENT') return { placeEventId: target.id };
    if (target.type === 'USER_EVENT') return { userEventId: target.id };
    return undefined;
  }

  async setBell(target: FeedTarget, userId: string, on: boolean, at: Date): Promise<boolean> {
    const where = PrismaFeedRepository.bellWhere(target);
    if (!where || !isUuid(userId)) return false;
    const exists =
      target.type === 'PLACE_EVENT'
        ? (await this.prisma.placeEvent.count({ where: { id: target.id } })) > 0
        : (await this.prisma.post.count({ where: { id: target.id, eventTitle: { not: null } } })) > 0;
    if (!exists) return false;
    if (!on) {
      await this.prisma.feedBell.deleteMany({ where: { ...where, userId } });
      return true;
    }
    if ((await this.prisma.feedBell.count({ where: { ...where, userId } })) > 0) return true;
    try {
      await this.prisma.feedBell.create({ data: { ...(where as { placeEventId?: string; userEventId?: string }), userId, createdAt: at } });
    } catch (failure) {
      // Dois toques ao mesmo tempo: a linha já existe, e é isso que se queria.
      if ((failure as { code?: string }).code !== 'P2002') throw failure;
    }
    return true;
  }

  async hasBell(target: FeedTarget, userId: string): Promise<boolean> {
    const where = PrismaFeedRepository.bellWhere(target);
    if (!where || !isUuid(userId)) return false;
    return (await this.prisma.feedBell.count({ where: { ...where, userId } })) > 0;
  }

  async listBellUsers(target: FeedTarget, limit: number): Promise<string[]> {
    const where = PrismaFeedRepository.bellWhere(target);
    if (!where) return [];
    const rows = await this.prisma.feedBell.findMany({ where, select: { userId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit });
    return rows.map((r) => r.userId);
  }
}
