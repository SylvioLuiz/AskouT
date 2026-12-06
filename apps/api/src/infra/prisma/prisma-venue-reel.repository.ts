import type { PrismaClient } from '@prisma/client';
import type { VenueReelRecord } from '../../core/album.ts';
import type { VenueReelRepository } from '../../core/ports.ts';
import { isUuid } from './helpers.ts';

type ReelRow = { id: string; venueId: string; authorId: string; caption: string | null; createdAt: Date; videoMime: string | null };

const META = { id: true, venueId: true, authorId: true, caption: true, createdAt: true, videoMime: true } as const;

const toRecord = (r: ReelRow): VenueReelRecord => ({ id: r.id, venueId: r.venueId, authorId: r.authorId, caption: r.caption, createdAt: r.createdAt, hasVideo: r.videoMime !== null });

/** Reels do perfil dos locais: a capa chega primeiro e o vídeo depois; sem vídeo o reel não aparece na lista. */
export class PrismaVenueReelRepository implements VenueReelRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async add(reel: VenueReelRecord, cover: { mime: string; data: Uint8Array }): Promise<void> {
    await this.prisma.venueReel.create({ data: { id: reel.id, venueId: reel.venueId, authorId: reel.authorId, caption: reel.caption, coverMime: cover.mime, coverData: Buffer.from(cover.data), createdAt: reel.createdAt } });
  }

  async find(id: string): Promise<VenueReelRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.venueReel.findUnique({ where: { id }, select: META });
    return row ? toRecord(row) : undefined;
  }

  async listByVenue(venueId: string, limit: number): Promise<VenueReelRecord[]> {
    if (!isUuid(venueId) || limit <= 0) return [];
    const rows = await this.prisma.venueReel.findMany({ where: { venueId, videoMime: { not: null } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit, select: META });
    return rows.map(toRecord);
  }

  async attachVideo(id: string, mime: string, data: Uint8Array): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.venueReel.updateMany({ where: { id, videoMime: null }, data: { videoMime: mime, videoData: Buffer.from(data) } })).count > 0;
  }

  async cover(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.venueReel.findUnique({ where: { id }, select: { coverMime: true, coverData: true } });
    return row ? { mime: row.coverMime, data: new Uint8Array(row.coverData) } : undefined;
  }

  async video(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.venueReel.findUnique({ where: { id }, select: { videoMime: true, videoData: true } });
    return row && row.videoMime && row.videoData ? { mime: row.videoMime, data: new Uint8Array(row.videoData) } : undefined;
  }

  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.venueReel.deleteMany({ where: { id } })).count > 0;
  }
}
