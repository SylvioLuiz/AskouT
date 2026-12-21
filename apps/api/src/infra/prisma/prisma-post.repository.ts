import type { Prisma, PrismaClient } from '@prisma/client';
import type { PostponedState } from '../../core/event-changes.ts';
import { storedEventExtraAnswers } from '../../core/event-extras.ts';
import type { PostRepository } from '../../core/ports.ts';
import type { EngagementRow, Page, PostCommentRecord, PostPatch, PostReportRecord, PostScope, PostKindFilter, PostImageRecord, PostRecord, PostTagRecord, PostTagSpot, PostTagStatus, PostWithImages, EventInviteRecord, EventAdminRecord } from '../../core/types.ts';
import { isUuid } from './helpers.ts';

export class PrismaPostRepository implements PostRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(post: PostRecord, images: PostImageRecord[]): Promise<void> {
    await this.prisma.post.create({
      data: {
        id: post.id,
        authorId: post.authorId,
        caption: post.caption,
        placeName: post.placeName,
        placeAddress: post.placeAddress,
        eventTitle: post.eventTitle,
        eventStartsAt: post.eventStartsAt,
        eventEndsAt: post.eventEndsAt,
        eventKind: post.eventKind,
        eventPrivate: post.eventPrivate ?? false,
        // Evento privado nasce com o feed aberto: só os convidados abrem a página, então todos eles já podem publicar.
        ...(post.eventPrivate && post.eventTitle ? { feedPolicy: 'OPEN' as const } : {}),
        eventExtras: (post.eventExtras ?? []) as Prisma.InputJsonValue,
        eventPlaylistUrl: post.eventPlaylistUrl ?? null,
        eventTicketUrl: post.eventTicketUrl ?? null,
        eventEntryUntil: post.eventEntryUntil ?? null,
        eventLateJoin: post.eventLateJoin ?? false,
        eventPostponedAt: post.eventPostponedAt ?? null,
        eventPostponedFrom: post.eventPostponedFrom ?? null,
        eventCancelledAt: post.eventCancelledAt ?? null,
        archivedAt: post.archivedAt,
        editedAt: post.editedAt,
        createdAt: post.createdAt,
        venueId: post.venueId ?? null,
        placeVenueId: post.placeVenueId ?? null,
        linkedEventId: post.linkedEventId ?? null,
        originGroupId: post.originGroupId ?? null,
        images: {
          create: images.map((i) => ({
            id: i.id,
            position: i.position,
            mime: i.mime,
            data: i.data ? Buffer.from(i.data) : null,
            placePhotoRef: i.placePhotoRef,
            placePhotoAuthor: i.placePhotoAuthor,
            videoMime: i.videoMime ?? null,
            videoData: i.videoData ? Buffer.from(i.videoData) : null,
          })),
        },
      },
    });
  }

  private static toView(row: {
    id: string;
    authorId: string;
    caption: string | null;
    placeName: string | null;
    placeAddress: string | null;
    eventTitle: string | null;
    eventStartsAt: Date | null;
    eventEndsAt: Date | null;
    eventKind: PostRecord['eventKind'];
    eventPrivate: boolean;
    eventExtras: Prisma.JsonValue;
    eventPlaylistUrl?: string | null;
    eventTicketUrl?: string | null;
    eventEntryUntil?: Date | null;
    eventLateJoin?: boolean;
    eventPostponedAt?: Date | null;
    eventPostponedFrom?: Date | null;
    eventCancelledAt?: Date | null;
    archivedAt: Date | null;
    editedAt: Date | null;
    createdAt: Date;
    venueId?: string | null;
    placeVenueId?: string | null;
    linkedEventId?: string | null;
    originGroupId?: string | null;
    images: { id: string; position: number; mime: string | null; placePhotoRef: string | null; placePhotoAuthor: string | null; videoMime: string | null; uploadedById?: string | null }[];
  }): PostWithImages {
    return {
      post: { id: row.id, authorId: row.authorId, caption: row.caption, placeName: row.placeName, placeAddress: row.placeAddress, eventTitle: row.eventTitle, eventStartsAt: row.eventStartsAt, eventEndsAt: row.eventEndsAt, eventKind: row.eventKind, eventPrivate: row.eventPrivate, eventExtras: storedEventExtraAnswers(row.eventExtras), eventPlaylistUrl: row.eventPlaylistUrl ?? null, eventTicketUrl: row.eventTicketUrl ?? null, eventEntryUntil: row.eventEntryUntil ?? null, eventLateJoin: row.eventLateJoin ?? false, eventPostponedAt: row.eventPostponedAt ?? null, eventPostponedFrom: row.eventPostponedFrom ?? null, eventCancelledAt: row.eventCancelledAt ?? null, archivedAt: row.archivedAt, editedAt: row.editedAt, createdAt: row.createdAt, venueId: row.venueId ?? null, placeVenueId: row.placeVenueId ?? null, linkedEventId: row.linkedEventId ?? null, originGroupId: row.originGroupId ?? null },
      images: row.images.map((i) => ({ id: i.id, position: i.position, isUpload: i.mime !== null, placePhotoRef: i.placePhotoRef, placePhotoAuthor: i.placePhotoAuthor, videoMime: i.videoMime, uploadedById: i.uploadedById ?? null })),
    };
  }

  // Não traz os bytes das fotos nem dos vídeos: só os campos de metadados.
  private static readonly include = {
    images: { select: { id: true, position: true, mime: true, placePhotoRef: true, placePhotoAuthor: true, videoMime: true, uploadedById: true }, orderBy: { position: 'asc' as const } },
  };

  async findById(id: string): Promise<PostWithImages | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.post.findUnique({ where: { id }, include: PrismaPostRepository.include });
    return row ? PrismaPostRepository.toView(row) : undefined;
  }

  private static viaTag(taggedIds: string[]) {
    return { tags: { some: { userId: { in: taggedIds }, status: 'ACCEPTED' } } };
  }

  private static kindWhere(only?: PostKindFilter) {
    return only === undefined ? {} : only === 'EVENT' ? { eventTitle: { not: null } } : { eventTitle: null };
  }

  /** Filtro de `listFor`/`oldestFor`. `undefined` quando nada pode entrar. */
  private static forWhere(authorIds: string[], taggedIds: string[], only: PostKindFilter | undefined, scope: PostScope) {
    const authors = authorIds.filter(isUuid);
    const tagged = taggedIds.filter(isUuid);
    const venues = (scope.venueIds ?? []).filter(isUuid);
    // Posts em nome de um local só entram pelo local (seguido ou da página), nunca pelo perfil de quem postou.
    const or = [
      ...(authors.length > 0 ? [{ authorId: { in: authors }, venueId: null }] : []),
      ...(tagged.length > 0 ? [{ AND: [PrismaPostRepository.viaTag(tagged), { venueId: null }] }] : []),
      ...(venues.length > 0 ? [{ venueId: { in: venues } }] : []),
    ];
    if (or.length === 0) return undefined;
    return {
      AND: [
        { OR: or },
        PrismaPostRepository.kindWhere(only),
        scope.archived ? { archivedAt: { not: null } } : { archivedAt: null },
        ...(scope.hideFor && isUuid(scope.hideFor) ? [{ hiddenBy: { none: { userId: scope.hideFor } } }] : []),
        ...(scope.before ? [{ createdAt: { lt: scope.before } }] : []),
      ],
    };
  }

  async listFor(authorIds: string[], taggedIds: string[], page: Page, only?: PostKindFilter, scope: PostScope = {}): Promise<PostWithImages[]> {
    const where = PrismaPostRepository.forWhere(authorIds, taggedIds, only, scope);
    if (!where) return [];
    const rows = await this.prisma.post.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: page.offset,
      take: page.limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async oldestFor(authorIds: string[], taggedIds: string[], scope: PostScope = {}): Promise<Date | undefined> {
    const where = PrismaPostRepository.forWhere(authorIds, taggedIds, undefined, scope);
    if (!where) return undefined;
    const row = await this.prisma.post.findFirst({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { createdAt: true } });
    return row?.createdAt;
  }

  async listEventsStartingBetween(from: Date, to: Date, limit: number): Promise<PostWithImages[]> {
    const rows = await this.prisma.post.findMany({
      where: { archivedAt: null, eventStartsAt: { gt: from, lte: to } },
      orderBy: [{ eventStartsAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async listUpcomingEventsByAuthors(authorIds: string[], from: Date, to: Date, limit: number): Promise<PostWithImages[]> {
    const ids = authorIds.filter(isUuid);
    if (ids.length === 0 || limit <= 0) return [];
    // Filtra pelo autor primeiro (índice authorId+createdAt): só os posts dos amigos são lidos, não a tabela toda.
    const rows = await this.prisma.post.findMany({
      where: { authorId: { in: ids }, archivedAt: null, eventCancelledAt: null, eventPrivate: false, eventTitle: { not: null }, eventEndsAt: { gt: from }, eventStartsAt: { lte: to } },
      orderBy: [{ eventStartsAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async countFor(userId: string, only?: PostKindFilter): Promise<number> {
    if (!isUuid(userId)) return 0;
    return this.prisma.post.count({ where: { AND: [{ OR: [{ authorId: userId }, PrismaPostRepository.viaTag([userId])] }, { venueId: null }, PrismaPostRepository.kindWhere(only), { archivedAt: null }] } });
  }

  async createTags(postId: string, userIds: string[], at: Date): Promise<void> {
    const ids = userIds.filter(isUuid);
    if (!isUuid(postId) || ids.length === 0) return;
    await this.prisma.postTag.createMany({ data: ids.map((userId) => ({ postId, userId, status: 'PENDING', createdAt: at })), skipDuplicates: true });
  }

  async tagsFor(postIds: string[]): Promise<PostTagRecord[]> {
    const ids = postIds.filter(isUuid);
    if (ids.length === 0) return [];
    const rows = await this.prisma.postTag.findMany({ where: { postId: { in: ids } } });
    return rows.map((r) => ({ postId: r.postId, userId: r.userId, status: r.status as PostTagStatus, createdAt: r.createdAt, spot: r.imageId !== null && r.spotX !== null && r.spotY !== null ? { imageId: r.imageId, x: r.spotX, y: r.spotY } : null }));
  }

  async setTagSpot(postId: string, userId: string, spot: PostTagSpot | null): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId) || (spot !== null && !isUuid(spot.imageId))) return false;
    const result = await this.prisma.postTag.updateMany({ where: { postId, userId }, data: spot ? { imageId: spot.imageId, spotX: spot.x, spotY: spot.y } : { imageId: null, spotX: null, spotY: null } });
    return result.count > 0;
  }

  async removeTag(postId: string, userId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    const result = await this.prisma.postTag.deleteMany({ where: { postId, userId } });
    return result.count > 0;
  }

  async respondTag(postId: string, userId: string, status: PostTagStatus): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    const result = await this.prisma.postTag.updateMany({ where: { postId, userId }, data: { status } });
    return result.count > 0;
  }

  async autoTagUsers(userIds: string[]): Promise<Set<string>> {
    const ids = [...new Set(userIds.filter(isUuid))];
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.userSettings.findMany({ where: { userId: { in: ids }, autoTags: true }, select: { userId: true } });
    return new Set(rows.map((r) => r.userId));
  }

  async setAutoTags(userId: string, on: boolean): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.userSettings.upsert({ where: { userId }, create: { userId, autoTags: on }, update: { autoTags: on } });
  }

  async addInvites(postId: string, userIds: string[], invitedById: string, at: Date): Promise<string[]> {
    const ids = [...new Set(userIds.filter(isUuid))];
    if (!isUuid(postId) || !isUuid(invitedById) || ids.length === 0) return [];
    const existing = new Set((await this.prisma.eventInvite.findMany({ where: { postId, userId: { in: ids } }, select: { userId: true } })).map((r) => r.userId));
    const fresh = ids.filter((id) => !existing.has(id));
    if (fresh.length === 0) return [];
    await this.prisma.eventInvite.createMany({ data: fresh.map((userId) => ({ postId, userId, invitedById, createdAt: at })), skipDuplicates: true });
    return fresh;
  }

  async listInvites(postId: string): Promise<EventInviteRecord[]> {
    if (!isUuid(postId)) return [];
    const rows = await this.prisma.eventInvite.findMany({ where: { postId }, orderBy: { createdAt: 'asc' }, take: 1000 });
    return rows.map((r) => ({ postId: r.postId, userId: r.userId, invitedById: r.invitedById, createdAt: r.createdAt }));
  }

  async listByOriginGroup(conversationId: string): Promise<PostWithImages[]> {
    if (!isUuid(conversationId)) return [];
    const rows = await this.prisma.post.findMany({ where: { originGroupId: conversationId }, include: PrismaPostRepository.include, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((r) => PrismaPostRepository.toView(r));
  }

  async isInvited(postId: string, userId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    return (await this.prisma.eventInvite.count({ where: { postId, userId } })) > 0;
  }

  async removeInvite(postId: string, userId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    const [removed] = await this.prisma.$transaction([this.prisma.eventInvite.deleteMany({ where: { postId, userId } }), this.prisma.postTag.deleteMany({ where: { postId, userId } })]);
    return removed.count > 0;
  }

  async listEventAdmins(postId: string): Promise<EventAdminRecord[]> {
    if (!isUuid(postId)) return [];
    const rows = await this.prisma.eventAdmin.findMany({ where: { postId }, orderBy: { createdAt: 'asc' }, take: 100 });
    return rows.map((r) => ({ postId: r.postId, userId: r.userId, addedById: r.addedById, createdAt: r.createdAt }));
  }

  async isEventAdmin(postId: string, userId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    return (await this.prisma.eventAdmin.count({ where: { postId, userId } })) > 0;
  }

  async setEventPostponed(postId: string, state: PostponedState): Promise<boolean> {
    if (!isUuid(postId)) return false;
    const result = await this.prisma.post.updateMany({ where: { id: postId }, data: { eventPostponedAt: state.at, eventPostponedFrom: state.at ? state.from : null } });
    return result.count > 0;
  }

  async setEventCancelled(postId: string, at: Date | null): Promise<boolean> {
    if (!isUuid(postId)) return false;
    const result = await this.prisma.post.updateMany({ where: { id: postId, eventTitle: { not: null } }, data: { eventCancelledAt: at } });
    return result.count > 0;
  }

  async addEventAdmin(postId: string, userId: string, addedById: string, at: Date): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    const result = await this.prisma.eventAdmin.createMany({ data: [{ postId, userId, addedById: isUuid(addedById) ? addedById : null, createdAt: at }], skipDuplicates: true });
    return result.count > 0;
  }

  async removeEventAdmin(postId: string, userId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(userId)) return false;
    return (await this.prisma.eventAdmin.deleteMany({ where: { postId, userId } })).count > 0;
  }

  async listPendingTags(userId: string, page: Page): Promise<PostWithImages[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.post.findMany({
      where: { tags: { some: { userId, status: 'PENDING' } }, archivedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: page.offset,
      take: page.limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async listAnsweredTags(userId: string, page: Page): Promise<PostWithImages[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.post.findMany({
      where: { tags: { some: { userId, status: { in: ['ACCEPTED', 'DECLINED'] } } }, archivedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: page.offset,
      take: page.limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async delete(postId: string, authorId: string): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(authorId)) return false;
    const result = await this.prisma.post.deleteMany({ where: { id: postId, authorId } });
    return result.count > 0;
  }

  async update(postId: string, authorId: string, patch: PostPatch): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(authorId)) return false;
    const { eventExtras, ...rest } = patch;
    const data = eventExtras === undefined ? rest : { ...rest, eventExtras: eventExtras as Prisma.InputJsonValue };
    const result = await this.prisma.post.updateMany({ where: { id: postId, authorId }, data });
    return result.count > 0;
  }

  async setArchived(postId: string, authorId: string, at: Date | null): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(authorId)) return false;
    const result = await this.prisma.post.updateMany({ where: { id: postId, authorId }, data: { archivedAt: at } });
    return result.count > 0;
  }

  async listArchived(authorId: string, page: Page): Promise<PostWithImages[]> {
    if (!isUuid(authorId)) return [];
    const rows = await this.prisma.post.findMany({
      where: { authorId, archivedAt: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: page.offset,
      take: page.limit,
      include: PrismaPostRepository.include,
    });
    return rows.map(PrismaPostRepository.toView);
  }

  async replaceImage(postId: string, imageId: string, newId: string, mime: string, data: Uint8Array): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(imageId) || !isUuid(newId)) return false;
    const result = await this.prisma.postImage.updateMany({ where: { id: imageId, postId, data: { not: null } }, data: { id: newId, mime, data: Buffer.from(data) } });
    return result.count > 0;
  }

  async setCover(postId: string, newId: string, mime: string, data: Uint8Array, uploadedById: string | null = null): Promise<void> {
    if (!isUuid(postId) || !isUuid(newId)) return;
    const first = await this.prisma.postImage.findFirst({ where: { postId }, orderBy: { position: 'asc' }, select: { id: true } });
    const bytes = Buffer.from(data);
    const by = uploadedById && isUuid(uploadedById) ? uploadedById : null;
    if (first) await this.prisma.postImage.update({ where: { id: first.id }, data: { id: newId, mime, data: bytes, placePhotoRef: null, placePhotoAuthor: null, videoMime: null, videoData: null, uploadedById: by } });
    else await this.prisma.postImage.create({ data: { id: newId, postId, position: 0, mime, data: bytes, uploadedById: by } });
  }

  async setPlaceCover(postId: string, newId: string, placePhotoRef: string, placePhotoAuthor: string | null): Promise<void> {
    if (!isUuid(postId) || !isUuid(newId)) return;
    const first = await this.prisma.postImage.findFirst({ where: { postId }, orderBy: { position: 'asc' }, select: { id: true } });
    const photo = { mime: null, data: null, placePhotoRef, placePhotoAuthor, videoMime: null, videoData: null, uploadedById: null };
    if (first) await this.prisma.postImage.update({ where: { id: first.id }, data: { id: newId, ...photo } });
    else await this.prisma.postImage.create({ data: { id: newId, postId, position: 0, ...photo } });
  }

  async hide(postId: string, userId: string): Promise<void> {
    if (!isUuid(postId) || !isUuid(userId)) return;
    await this.prisma.postHidden.createMany({ data: [{ postId, userId }], skipDuplicates: true });
  }

  async hiddenAmong(userId: string, postIds: string[]): Promise<string[]> {
    const ids = [...new Set(postIds)].filter(isUuid);
    if (!isUuid(userId) || ids.length === 0) return [];
    const rows = await this.prisma.postHidden.findMany({ where: { userId, postId: { in: ids } }, select: { postId: true } });
    return rows.map((r) => r.postId);
  }

  async like(postId: string, userId: string, at: Date): Promise<void> {
    if (!isUuid(postId) || !isUuid(userId)) return;
    await this.prisma.postLike.createMany({ data: [{ postId, userId, createdAt: at }], skipDuplicates: true });
  }

  async unlike(postId: string, userId: string): Promise<void> {
    if (!isUuid(postId) || !isUuid(userId)) return;
    await this.prisma.postLike.deleteMany({ where: { postId, userId } });
  }

  async likeStats(postIds: string[], viewerId: string): Promise<{ postId: string; count: number; liked: boolean }[]> {
    const ids = postIds.filter(isUuid);
    if (ids.length === 0) return [];
    const [groups, mine] = await Promise.all([
      this.prisma.postLike.groupBy({ by: ['postId'], where: { postId: { in: ids } }, _count: { _all: true } }),
      isUuid(viewerId) ? this.prisma.postLike.findMany({ where: { postId: { in: ids }, userId: viewerId }, select: { postId: true } }) : Promise.resolve([]),
    ]);
    const counts = new Map(groups.map((g) => [g.postId, g._count._all]));
    const liked = new Set(mine.map((m) => m.postId));
    return ids.map((postId) => ({ postId, count: counts.get(postId) ?? 0, liked: liked.has(postId) }));
  }

  async listLikers(postId: string, page: Page): Promise<string[]> {
    if (!isUuid(postId)) return [];
    const rows = await this.prisma.postLike.findMany({ where: { postId }, orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }], skip: page.offset, take: page.limit, select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  async listEngagement(userId: string, since: Date, limit: number): Promise<EngagementRow[]> {
    if (!isUuid(userId)) return [];
    const [likes, comments] = await Promise.all([
      this.prisma.postLike.findMany({ where: { userId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: limit }),
      this.prisma.postComment.findMany({ where: { authorId: userId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: limit }),
    ]);
    const rows: EngagementRow[] = [
      ...likes.map((l) => ({ postId: l.postId, kind: 'LIKE' as const, at: l.createdAt })),
      ...comments.map((c) => ({ postId: c.postId, kind: 'COMMENT' as const, at: c.createdAt })),
    ];
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async addComment(comment: PostCommentRecord): Promise<void> {
    await this.prisma.postComment.create({ data: { id: comment.id, postId: comment.postId, authorId: comment.authorId, body: comment.body, createdAt: comment.createdAt, venueId: comment.venueId ?? null, gifId: comment.gifId ?? null, gifUrl: comment.gifUrl ?? null, parentId: comment.parentId ?? null } });
  }

  async findComment(id: string): Promise<PostCommentRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.postComment.findUnique({ where: { id } });
    return row ?? undefined;
  }

  async listComments(postId: string, page: Page): Promise<PostCommentRecord[]> {
    if (!isUuid(postId)) return [];
    return this.prisma.postComment.findMany({ where: { postId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], skip: page.offset, take: page.limit });
  }

  async deleteComment(id: string): Promise<void> {
    if (!isUuid(id)) return;
    await this.prisma.postComment.deleteMany({ where: { id } });
  }

  async likeComment(commentId: string, userId: string, at: Date): Promise<void> {
    if (!isUuid(commentId) || !isUuid(userId)) return;
    await this.prisma.postCommentLike.createMany({ data: [{ commentId, userId, createdAt: at }], skipDuplicates: true });
  }

  async unlikeComment(commentId: string, userId: string): Promise<void> {
    if (!isUuid(commentId) || !isUuid(userId)) return;
    await this.prisma.postCommentLike.deleteMany({ where: { commentId, userId } });
  }

  async commentLikeStats(commentIds: string[], viewerId: string): Promise<{ commentId: string; count: number; liked: boolean }[]> {
    const ids = commentIds.filter(isUuid);
    if (ids.length === 0) return [];
    const groups = await this.prisma.postCommentLike.groupBy({ by: ['commentId'], where: { commentId: { in: ids } }, _count: { _all: true } });
    const counts = new Map(groups.map((g) => [g.commentId, g._count._all]));
    const mine = isUuid(viewerId) ? await this.prisma.postCommentLike.findMany({ where: { commentId: { in: ids }, userId: viewerId }, select: { commentId: true } }) : [];
    const liked = new Set(mine.map((m) => m.commentId));
    return ids.map((commentId) => ({ commentId, count: counts.get(commentId) ?? 0, liked: liked.has(commentId) }));
  }

  async commentCounts(postIds: string[]): Promise<{ postId: string; count: number }[]> {
    const ids = postIds.filter(isUuid);
    if (ids.length === 0) return [];
    const groups = await this.prisma.postComment.groupBy({ by: ['postId'], where: { postId: { in: ids } }, _count: { _all: true } });
    const counts = new Map(groups.map((g) => [g.postId, g._count._all]));
    return ids.map((postId) => ({ postId, count: counts.get(postId) ?? 0 }));
  }

  async report(report: PostReportRecord): Promise<void> {
    await this.prisma.postReport.upsert({
      where: { postId_reporterId: { postId: report.postId, reporterId: report.reporterId } },
      create: { id: report.id, postId: report.postId, reporterId: report.reporterId, reason: report.reason, details: report.details, createdAt: report.createdAt },
      update: { reason: report.reason, details: report.details, resolvedAt: null, resolvedBy: null, resolution: null, resolutionNote: null },
    });
  }

  async attachVideo(postId: string, imageId: string, mime: string, data: Uint8Array): Promise<boolean> {
    if (!isUuid(postId) || !isUuid(imageId)) return false;
    const result = await this.prisma.postImage.updateMany({ where: { id: imageId, postId, data: { not: null } }, data: { videoMime: mime, videoData: Buffer.from(data) } });
    return result.count > 0;
  }

  async findVideo(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(imageId)) return undefined;
    const row = await this.prisma.postImage.findUnique({ where: { id: imageId }, select: { videoMime: true, videoData: true } });
    return row && row.videoMime && row.videoData ? { mime: row.videoMime, data: new Uint8Array(row.videoData) } : undefined;
  }

  async findImage(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(imageId)) return undefined;
    const row = await this.prisma.postImage.findUnique({ where: { id: imageId }, select: { mime: true, data: true } });
    return row && row.mime && row.data ? { mime: row.mime, data: new Uint8Array(row.data) } : undefined;
  }
}
