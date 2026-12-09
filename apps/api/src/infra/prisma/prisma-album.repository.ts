import type { PrismaClient } from '@prisma/client';
import type { AlbumLimit, AlbumPhotoImage, AlbumPhotoLike, AlbumPhotoMeta, AlbumPhotoVisibility, AlbumPhotoRecord, AlbumPhotoTag, AlbumRecord, AlbumTagStatus, PublicAlbumPhoto, TagSpot } from '../../core/album.ts';
import type { AlbumRepository } from '../../core/ports.ts';
import { isUuid } from './helpers.ts';

type AlbumRow = { id: string; kind: string; refId: string; title: string | null; placeName: string | null; startedAt: Date; createdAt: Date; visibilityLimit: string; deletedAt?: Date | null; coverPhotoId?: string | null };

const toRecord = (r: AlbumRow): AlbumRecord => ({ id: r.id, kind: r.kind as AlbumRecord['kind'], refId: r.refId, title: r.title, placeName: r.placeName, startedAt: r.startedAt, createdAt: r.createdAt, limit: r.visibilityLimit as AlbumLimit, ...(r.deletedAt ? { deletedAt: r.deletedAt } : {}), coverPhotoId: r.coverPhotoId ?? null });

export class PrismaAlbumRepository implements AlbumRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async ensure(album: AlbumRecord): Promise<AlbumRecord> {
    // skipDuplicates: duas instâncias abrindo o mesmo álbum juntas acabam com uma linha só.
    await this.prisma.album.createMany({
      data: [{ id: album.id, kind: album.kind, refId: album.refId, title: album.title, placeName: album.placeName, startedAt: album.startedAt, createdAt: album.createdAt }],
      skipDuplicates: true,
    });
    const row = await this.prisma.album.findUniqueOrThrow({ where: { kind_refId: { kind: album.kind, refId: album.refId } } });
    return toRecord(row);
  }

  async find(id: string): Promise<AlbumRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.album.findUnique({ where: { id } });
    return row && !row.deletedAt ? toRecord(row) : undefined;
  }

  async findByRef(kind: AlbumRecord['kind'], refId: string): Promise<AlbumRecord | undefined> {
    const row = await this.prisma.album.findUnique({ where: { kind_refId: { kind, refId } } });
    return row && !row.deletedAt ? toRecord(row) : undefined;
  }

  async addMembers(albumId: string, userIds: string[], at: Date): Promise<void> {
    if (!isUuid(albumId)) return;
    const ids = [...new Set(userIds)].filter(isUuid);
    if (ids.length === 0) return;
    await this.prisma.albumMember.createMany({ data: ids.map((userId) => ({ albumId, userId, joinedAt: at })), skipDuplicates: true });
  }

  async listMembers(albumId: string): Promise<string[]> {
    if (!isUuid(albumId)) return [];
    const rows = await this.prisma.albumMember.findMany({ where: { albumId }, orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }], select: { userId: true } });
    return rows.map((r) => r.userId);
  }

  async isMember(albumId: string, userId: string): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(userId)) return false;
    return (await this.prisma.albumMember.count({ where: { albumId, userId } })) > 0;
  }

  async listForUser(userId: string, since: Date, limit: number): Promise<AlbumRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.album.findMany({ where: { startedAt: { gt: since }, deletedAt: null, members: { some: { userId, hiddenAt: null } } }, orderBy: [{ startedAt: 'desc' }, { id: 'asc' }], take: limit });
    return rows.map(toRecord);
  }

  async hideForUser(albumId: string, userId: string, at: Date): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(userId)) return false;
    const { count } = await this.prisma.albumMember.updateMany({ where: { albumId, userId }, data: { hiddenAt: at } });
    return count > 0;
  }

  async markRecapOpened(albumId: string, userId: string, at: Date): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(userId)) return false;
    if ((await this.prisma.albumMember.updateMany({ where: { albumId, userId, recapOpenedAt: null }, data: { recapOpenedAt: at } })).count > 0) return true;
    return (await this.prisma.albumMember.count({ where: { albumId, userId } })) > 0;
  }

  async listRecapOpened(userId: string, albumIds: string[]): Promise<string[]> {
    const ids = [...new Set(albumIds)].filter(isUuid);
    if (!isUuid(userId) || ids.length === 0) return [];
    const rows = await this.prisma.albumMember.findMany({ where: { userId, albumId: { in: ids }, recapOpenedAt: { not: null } }, select: { albumId: true } });
    return rows.map((r) => r.albumId);
  }

  async deleteAlbum(albumId: string, at: Date): Promise<void> {
    if (!isUuid(albumId)) return;
    await this.prisma.$transaction([this.prisma.albumPhoto.deleteMany({ where: { albumId } }), this.prisma.album.update({ where: { id: albumId }, data: { deletedAt: at } })]);
  }

  async listStartedBetween(from: Date, to: Date, limit: number): Promise<AlbumRecord[]> {
    const rows = await this.prisma.album.findMany({ where: { startedAt: { gt: from, lte: to }, deletedAt: null }, orderBy: [{ startedAt: 'asc' }, { id: 'asc' }], take: limit });
    return rows.map(toRecord);
  }

  async addPhoto(photo: AlbumPhotoRecord): Promise<void> {
    await this.prisma.albumPhoto.create({ data: { id: photo.id, albumId: photo.albumId, authorId: photo.authorId, mime: photo.mime, data: Buffer.from(photo.data), contentHash: photo.contentHash ?? null, perceptualHash: photo.perceptualHash ?? null, width: photo.width ?? null, height: photo.height ?? null, hdMime: photo.hdData ? (photo.hdMime ?? null) : null, hdData: photo.hdData ? Buffer.from(photo.hdData) : null, isPublic: photo.isPublic === true, visibility: photo.visibility ?? 'FRIENDS', visibleGroupId: photo.visibleGroupId ?? null, caption: photo.caption ?? null, sourceFeedPostId: photo.sourceFeedPostId ?? null, createdAt: photo.createdAt } });
  }

  async listPhotos(albumId: string): Promise<AlbumPhotoMeta[]> {
    if (!isUuid(albumId)) return [];
    const rows = await this.prisma.albumPhoto.findMany({ where: { albumId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, albumId: true, authorId: true, isPublic: true, videoMime: true, contentHash: true, perceptualHash: true, width: true, height: true, hdMime: true, visibility: true, visibleGroupId: true, caption: true, sourceFeedPostId: true, createdAt: true } });
    return rows.map(({ videoMime, hdMime, visibility, ...r }) => ({ ...r, visibility: visibility as AlbumPhotoVisibility, reel: videoMime !== null, hd: hdMime !== null }));
  }

  async countPhotos(albumId: string, authorId?: string): Promise<number> {
    if (!isUuid(albumId) || (authorId !== undefined && !isUuid(authorId))) return 0;
    return this.prisma.albumPhoto.count({ where: { albumId, ...(authorId === undefined ? {} : { authorId }) } });
  }

  async findPhoto(albumId: string, photoId: string): Promise<AlbumPhotoRecord | undefined> {
    if (!isUuid(albumId) || !isUuid(photoId)) return undefined;
    const row = await this.prisma.albumPhoto.findFirst({ where: { id: photoId, albumId }, select: { id: true, albumId: true, authorId: true, mime: true, data: true, isPublic: true, visibility: true, visibleGroupId: true, createdAt: true } });
    return row ? { id: row.id, albumId: row.albumId, authorId: row.authorId, mime: row.mime, data: new Uint8Array(row.data), isPublic: row.isPublic, visibility: row.visibility as AlbumPhotoVisibility, visibleGroupId: row.visibleGroupId, createdAt: row.createdAt } : undefined;
  }

  async setLimit(albumId: string, limit: AlbumLimit, showPublic: boolean): Promise<void> {
    if (!isUuid(albumId)) return;
    await this.prisma.$transaction([
      this.prisma.album.updateMany({ where: { id: albumId }, data: { visibilityLimit: limit } }),
      this.prisma.albumPhoto.updateMany({ where: { albumId, visibility: 'PUBLIC' }, data: { isPublic: showPublic } }),
    ]);
  }

  async setPhotoVisibility(albumId: string, photoId: string, authorId: string, visibility: AlbumPhotoVisibility, visibleGroupId: string | null, isPublic: boolean): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId) || !isUuid(authorId)) return false;
    return (await this.prisma.albumPhoto.updateMany({ where: { id: photoId, albumId, authorId }, data: { visibility, visibleGroupId, isPublic } })).count > 0;
  }

  async replacePhotoImage(albumId: string, photoId: string, image: AlbumPhotoImage): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId)) return false;
    const data = { mime: image.mime, data: Buffer.from(image.data), contentHash: image.contentHash, perceptualHash: image.perceptualHash, width: image.width, height: image.height, hdMime: image.hdData ? image.hdMime : null, hdData: image.hdData ? Buffer.from(image.hdData) : null };
    return (await this.prisma.albumPhoto.updateMany({ where: { id: photoId, albumId }, data })).count > 0;
  }

  async findPhotoHd(albumId: string, photoId: string): Promise<{ authorId: string; mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(albumId) || !isUuid(photoId)) return undefined;
    const row = await this.prisma.albumPhoto.findFirst({ where: { id: photoId, albumId }, select: { authorId: true, hdMime: true, hdData: true } });
    return row && row.hdMime && row.hdData ? { authorId: row.authorId, mime: row.hdMime, data: new Uint8Array(row.hdData) } : undefined;
  }

  async setPhotoPublic(albumId: string, photoId: string, authorId: string, isPublic: boolean): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId) || !isUuid(authorId)) return false;
    return (await this.prisma.albumPhoto.updateMany({ where: { id: photoId, albumId, authorId }, data: { isPublic } })).count > 0;
  }

  async listPublicPhotos(refIds: string[], limit: number): Promise<PublicAlbumPhoto[]> {
    if (refIds.length === 0 || limit <= 0) return [];
    const rows = await this.prisma.albumPhoto.findMany({
      where: { isPublic: true, album: { kind: 'EVENT', refId: { in: refIds } } },
      select: { id: true, albumId: true, authorId: true, isPublic: true, videoMime: true, createdAt: true, album: { select: { refId: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.map((r) => ({ id: r.id, albumId: r.albumId, authorId: r.authorId, isPublic: r.isPublic, reel: r.videoMime !== null, createdAt: r.createdAt, refId: r.album.refId }));
  }

  async findPublicPhoto(photoId: string): Promise<AlbumPhotoRecord | undefined> {
    if (!isUuid(photoId)) return undefined;
    const row = await this.prisma.albumPhoto.findFirst({ where: { id: photoId, isPublic: true } });
    return row ? { id: row.id, albumId: row.albumId, authorId: row.authorId, mime: row.mime, data: new Uint8Array(row.data), isPublic: true, createdAt: row.createdAt } : undefined;
  }

  async deletePhoto(albumId: string, photoId: string, authorId: string): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId) || !isUuid(authorId)) return false;
    return (await this.prisma.albumPhoto.deleteMany({ where: { id: photoId, albumId, authorId } })).count > 0;
  }

  async deletePhotosFromFeedPost(feedPostId: string): Promise<number> {
    if (!isUuid(feedPostId)) return 0;
    return (await this.prisma.albumPhoto.deleteMany({ where: { sourceFeedPostId: feedPostId } })).count;
  }

  async setPhotoCaption(albumId: string, photoId: string, authorId: string, caption: string | null): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId) || !isUuid(authorId)) return false;
    return (await this.prisma.albumPhoto.updateMany({ where: { id: photoId, albumId, authorId }, data: { caption } })).count > 0;
  }

  async setCover(albumId: string, photoId: string | null): Promise<void> {
    if (!isUuid(albumId) || (photoId !== null && !isUuid(photoId))) return;
    await this.prisma.album.updateMany({ where: { id: albumId }, data: { coverPhotoId: photoId } });
  }

  async markSummarized(albumId: string, userId: string, at: Date): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(userId)) return false;
    // Só uma instância consegue virar a linha de "nunca avisado" para "avisado".
    return (await this.prisma.albumMember.updateMany({ where: { albumId, userId, summarizedAt: null }, data: { summarizedAt: at } })).count > 0;
  }

  async setStartedAt(albumId: string, at: Date): Promise<void> {
    if (!isUuid(albumId)) return;
    await this.prisma.album.updateMany({ where: { id: albumId }, data: { startedAt: at } });
  }

  async attachVideo(albumId: string, photoId: string, authorId: string, mime: string, data: Uint8Array): Promise<boolean> {
    if (!isUuid(albumId) || !isUuid(photoId) || !isUuid(authorId)) return false;
    // Só o autor, e só uma vez: o vídeo de um reel não é trocado depois.
    return (await this.prisma.albumPhoto.updateMany({ where: { id: photoId, albumId, authorId, videoMime: null }, data: { videoMime: mime, videoData: Buffer.from(data) } })).count > 0;
  }

  async findVideo(photoId: string, publicOnly: boolean): Promise<{ albumId: string; authorId: string; mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(photoId)) return undefined;
    const row = await this.prisma.albumPhoto.findFirst({ where: { id: photoId, videoMime: { not: null }, ...(publicOnly ? { isPublic: true } : {}) }, select: { albumId: true, authorId: true, videoMime: true, videoData: true } });
    return row && row.videoMime && row.videoData ? { albumId: row.albumId, authorId: row.authorId, mime: row.videoMime, data: new Uint8Array(row.videoData) } : undefined;
  }

  async setTag(photoId: string, userId: string, status: AlbumTagStatus, at: Date, spot?: TagSpot): Promise<void> {
    if (!isUuid(photoId) || !isUuid(userId)) return;
    if (!(await this.prisma.albumPhoto.findUnique({ where: { id: photoId }, select: { id: true } }))) return;
    const where = spot ? { x: spot.x, y: spot.y } : {};
    await this.prisma.albumPhotoTag.upsert({ where: { photoId_userId: { photoId, userId } }, create: { photoId, userId, status, createdAt: at, ...where }, update: { status, ...where } });
  }

  async removeTag(photoId: string, userId: string): Promise<boolean> {
    if (!isUuid(photoId) || !isUuid(userId)) return false;
    return (await this.prisma.albumPhotoTag.deleteMany({ where: { photoId, userId } })).count > 0;
  }

  async listTags(photoIds: string[]): Promise<AlbumPhotoTag[]> {
    const ids = photoIds.filter(isUuid);
    if (ids.length === 0) return [];
    const rows = await this.prisma.albumPhotoTag.findMany({ where: { photoId: { in: ids } }, orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }] });
    return rows.map((r) => ({ photoId: r.photoId, userId: r.userId, status: r.status as AlbumTagStatus, x: r.x, y: r.y, createdAt: r.createdAt }));
  }

  async setLike(photoId: string, userId: string, liked: boolean, at: Date): Promise<boolean> {
    if (!isUuid(photoId) || !isUuid(userId)) return false;
    if (!liked) return (await this.prisma.albumPhotoLike.deleteMany({ where: { photoId, userId } })).count > 0;
    if (!(await this.prisma.albumPhoto.findUnique({ where: { id: photoId }, select: { id: true } }))) return false;
    return (await this.prisma.albumPhotoLike.createMany({ data: [{ photoId, userId, createdAt: at }], skipDuplicates: true })).count > 0;
  }

  async listLikes(photoIds: string[]): Promise<AlbumPhotoLike[]> {
    const ids = photoIds.filter(isUuid);
    if (ids.length === 0) return [];
    const rows = await this.prisma.albumPhotoLike.findMany({ where: { photoId: { in: ids } }, orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }] });
    return rows.map((r) => ({ photoId: r.photoId, userId: r.userId, createdAt: r.createdAt }));
  }
}
