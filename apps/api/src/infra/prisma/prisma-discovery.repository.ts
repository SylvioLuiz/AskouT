import { Prisma, type PrismaClient } from '@prisma/client';
import { boundingBox, distanceMeters } from '../../core/geo.ts';
import type { DiscoveryRepository } from '../../core/ports.ts';
import type { VenueMenuFileRecord, VenueMenuRecord, VenueRecord, VenueTipRecord, VenueTopCandidate, VenueWishRecord } from '../../core/types.ts';
import { isUuid } from './helpers.ts';
import { toVenue } from './prisma-place.repository.ts';

function isKnownError(failure: unknown, code: string): boolean {
  return (failure as { code?: unknown }).code === code;
}

function toTip(r: { id: string; venueId: string; authorId: string; text: string; photoMime: string | null; createdAt: Date }): VenueTipRecord {
  return { id: r.id, venueId: r.venueId, authorId: r.authorId, text: r.text, photoMime: r.photoMime, createdAt: r.createdAt };
}

/** "Quero ir", dicas dos locais, locais com horário perto e as contas do Top 10. */
export class PrismaDiscoveryRepository implements DiscoveryRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async addWish(userId: string, venueId: string, at: Date): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    try {
      await this.prisma.venueWish.create({ data: { userId, venueId, createdAt: at } });
      return true;
    } catch (failure) {
      // Já estava (P2002) ou o local/pessoa não existe (P2003).
      if (isKnownError(failure, 'P2002') || isKnownError(failure, 'P2003')) return false;
      throw failure;
    }
  }

  async removeWish(userId: string, venueId: string): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    return (await this.prisma.venueWish.deleteMany({ where: { userId, venueId } })).count > 0;
  }

  async addBeen(userId: string, venueId: string, at: Date): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    try {
      await this.prisma.venueBeen.create({ data: { userId, venueId, createdAt: at } });
      return true;
    } catch (failure) {
      // Já estava (P2002) ou o local/pessoa não existe (P2003).
      if (isKnownError(failure, 'P2002') || isKnownError(failure, 'P2003')) return false;
      throw failure;
    }
  }

  async removeBeen(userId: string, venueId: string): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    return (await this.prisma.venueBeen.deleteMany({ where: { userId, venueId } })).count > 0;
  }

  async hasBeen(userId: string, venueId: string): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    return (await this.prisma.venueBeen.count({ where: { userId, venueId } })) > 0;
  }

  async hasWish(userId: string, venueId: string): Promise<boolean> {
    if (!isUuid(userId) || !isUuid(venueId)) return false;
    return (await this.prisma.venueWish.count({ where: { userId, venueId } })) > 0;
  }

  async listWishes(userId: string, limit: number): Promise<VenueWishRecord[]> {
    if (!isUuid(userId) || limit <= 0) return [];
    const rows = await this.prisma.venueWish.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { venueId: 'asc' }], take: limit });
    return rows.map((r) => ({ userId: r.userId, venueId: r.venueId, createdAt: r.createdAt }));
  }

  async countWishes(userId: string): Promise<number> {
    if (!isUuid(userId)) return 0;
    return this.prisma.venueWish.count({ where: { userId } });
  }

  async listWishersAmong(venueId: string, userIds: readonly string[]): Promise<string[]> {
    const ids = userIds.filter(isUuid);
    if (!isUuid(venueId) || ids.length === 0) return [];
    const rows = await this.prisma.venueWish.findMany({ where: { venueId, userId: { in: ids } }, select: { userId: true } });
    const found = new Set(rows.map((r) => r.userId));
    return ids.filter((id) => found.has(id));
  }

  async claimWishMatch(venueId: string, a: string, b: string, at: Date): Promise<boolean> {
    if (!isUuid(venueId) || !isUuid(a) || !isUuid(b) || a === b) return false;
    const [userA, userB] = [a, b].sort() as [string, string];
    try {
      await this.prisma.venueWishMatch.create({ data: { venueId, userA, userB, createdAt: at } });
      return true;
    } catch (failure) {
      if (isKnownError(failure, 'P2002') || isKnownError(failure, 'P2003')) return false;
      throw failure;
    }
  }

  async createTip(tip: VenueTipRecord, photo: { mime: string; data: Uint8Array } | null): Promise<void> {
    if (!isUuid(tip.venueId) || !isUuid(tip.authorId)) return;
    try {
      await this.prisma.venueTip.create({
        data: { id: tip.id, venueId: tip.venueId, authorId: tip.authorId, text: tip.text, photoMime: tip.photoMime, createdAt: tip.createdAt, ...(photo ? { photo: { create: { mime: photo.mime, data: Buffer.from(photo.data) } } } : {}) },
      });
    } catch (failure) {
      if (!isKnownError(failure, 'P2003')) throw failure;
    }
  }

  async listTips(venueId: string, limit: number): Promise<VenueTipRecord[]> {
    if (!isUuid(venueId) || limit <= 0) return [];
    const rows = await this.prisma.venueTip.findMany({ where: { venueId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
    return rows.map(toTip);
  }

  async findTip(id: string): Promise<VenueTipRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.venueTip.findUnique({ where: { id } });
    return row ? toTip(row) : undefined;
  }

  async deleteTip(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.venueTip.deleteMany({ where: { id } })).count > 0;
  }

  async findTipPhoto(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.venueTipPhoto.findUnique({ where: { tipId: id } });
    return row ? { mime: row.mime, data: new Uint8Array(row.data) } : undefined;
  }

  async countTipsSince(authorId: string, since: Date): Promise<number> {
    if (!isUuid(authorId)) return 0;
    return this.prisma.venueTip.count({ where: { authorId, createdAt: { gte: since } } });
  }

  async listVenuesWithHoursNear(center: { lat: number; lng: number }, radiusM: number, limit: number): Promise<VenueRecord[]> {
    if (limit <= 0) return [];
    const box = boundingBox(center, radiusM);
    const rows = await this.prisma.venue.findMany({
      where: { isSample: false, hoursJson: { not: null }, lat: { gte: box.minLat, lte: box.maxLat }, lng: { gte: box.minLng, lte: box.maxLng } },
      take: limit * 2,
    });
    return rows.map(toVenue).filter((v) => v.hours && distanceMeters(center, v) <= radiusM).slice(0, limit);
  }

  async listVenuesNear(center: { lat: number; lng: number }, radiusM: number, limit: number): Promise<VenueRecord[]> {
    if (limit <= 0) return [];
    const box = boundingBox(center, radiusM);
    const rows = await this.prisma.venue.findMany({
      where: { isSample: false, isOrganization: false, lat: { gte: box.minLat, lte: box.maxLat }, lng: { gte: box.minLng, lte: box.maxLng } },
      take: limit * 3,
    });
    return rows
      .map(toVenue)
      .map((v) => ({ v, d: distanceMeters(center, v) }))
      .filter((x) => x.d <= radiusM)
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map((x) => x.v);
  }

  async listVenueAddresses(limit: number): Promise<{ address: string; lat: number; lng: number }[]> {
    if (limit <= 0) return [];
    const rows = await this.prisma.venue.findMany({ where: { isSample: false, isOrganization: false, address: { not: null } }, select: { address: true, lat: true, lng: true }, take: limit });
    return rows.flatMap((r) => (r.address ? [{ address: r.address, lat: r.lat, lng: r.lng }] : []));
  }

  async topCandidates(since: Date, limit: number): Promise<VenueTopCandidate[]> {
    if (limit <= 0) return [];
    const rows = await this.prisma.$queryRaw<{ id: string; rc: number; rs: number; ck: number; wc: number }[]>(Prisma.sql`
      SELECT v.id, COALESCE(r.cnt, 0)::int AS rc, COALESCE(r.total, 0)::int AS rs, COALESCE(c.cnt, 0)::int AS ck, COALESCE(w.cnt, 0)::int AS wc
      FROM "Venue" v
      LEFT JOIN (SELECT "venueId", count(*) AS cnt, sum(stars) AS total FROM "VenueRating" GROUP BY "venueId") r ON r."venueId" = v.id
      LEFT JOIN (SELECT "venueId", count(*) AS cnt FROM "VenueCheckin" WHERE "createdAt" >= ${since} GROUP BY "venueId") c ON c."venueId" = v.id
      LEFT JOIN (SELECT "venueId", count(*) AS cnt FROM "VenueWish" GROUP BY "venueId") w ON w."venueId" = v.id
      WHERE v."isSample" = false AND v."isOrganization" = false AND (r.cnt > 0 OR c.cnt > 0 OR w.cnt > 0)
      ORDER BY COALESCE(r.cnt, 0) DESC, v.id ASC
      LIMIT ${limit}`);
    if (rows.length === 0) return [];
    const venues = new Map((await this.prisma.venue.findMany({ where: { id: { in: rows.map((r) => r.id) } } })).map((v) => [v.id, toVenue(v)]));
    return rows.flatMap((r) => {
      const venue = venues.get(r.id);
      return venue ? [{ venue, ratingCount: Number(r.rc), ratingSum: Number(r.rs), checkins: Number(r.ck), wishes: Number(r.wc) }] : [];
    });
  }

  async listCheckinUserIds(venueId: string, from: Date, to: Date, limit: number): Promise<string[]> {
    if (!isUuid(venueId) || limit <= 0) return [];
    const rows = await this.prisma.venueCheckin.groupBy({ by: ['userId'], where: { venueId, createdAt: { gte: from, lte: to } }, _min: { createdAt: true }, orderBy: [{ _min: { createdAt: 'asc' } }, { userId: 'asc' }], take: limit });
    return rows.map((r) => r.userId);
  }

  async listCheckinsOf(userId: string, since: Date, limit: number): Promise<{ venueId: string; createdAt: Date }[]> {
    if (!isUuid(userId) || limit <= 0) return [];
    return this.prisma.venueCheckin.findMany({ where: { userId, createdAt: { gte: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit, select: { venueId: true, createdAt: true } });
  }

  async listVenueCheckinsSince(venueId: string, since: Date, limit: number): Promise<{ userId: string; createdAt: Date }[]> {
    if (!isUuid(venueId) || limit <= 0) return [];
    return this.prisma.venueCheckin.findMany({ where: { venueId, createdAt: { gte: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit, select: { userId: true, createdAt: true } });
  }

  async getMenu(venueId: string): Promise<VenueMenuRecord | undefined> {
    if (!isUuid(venueId)) return undefined;
    const menu = await this.prisma.venueMenu.findUnique({
      where: { venueId },
      select: { venueId: true, text: true, updatedAt: true, files: { orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true, venueId: true, mime: true, size: true, position: true, createdAt: true } } },
    });
    return menu ?? undefined;
  }

  async setMenuText(venueId: string, text: string | null, at: Date): Promise<void> {
    if (!isUuid(venueId)) return;
    try {
      await this.prisma.venueMenu.upsert({ where: { venueId }, create: { venueId, text, updatedAt: at }, update: { text, updatedAt: at } });
    } catch (failure) {
      if (isKnownError(failure, 'P2003')) return; // o local não existe mais
      throw failure;
    }
  }

  async addMenuFile(file: Omit<VenueMenuFileRecord, 'position' | 'size'>, data: Uint8Array, max: number): Promise<boolean> {
    if (!isUuid(file.venueId) || !isUuid(file.id)) return false;
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Trava a linha do cardápio para duas fotos ao mesmo tempo não passarem do teto.
        await tx.venueMenu.upsert({ where: { venueId: file.venueId }, create: { venueId: file.venueId, updatedAt: file.createdAt }, update: { updatedAt: file.createdAt } });
        const agg = await tx.venueMenuFile.aggregate({ where: { venueId: file.venueId }, _count: { _all: true }, _max: { position: true } });
        if (agg._count._all >= max) return false;
        await tx.venueMenuFile.create({ data: { id: file.id, venueId: file.venueId, mime: file.mime, size: data.length, data: Buffer.from(data), position: (agg._max.position ?? 0) + 1, createdAt: file.createdAt } });
        return true;
      });
    } catch (failure) {
      if (isKnownError(failure, 'P2003')) return false;
      throw failure;
    }
  }

  async deleteMenuFile(venueId: string, fileId: string, at: Date): Promise<boolean> {
    if (!isUuid(venueId) || !isUuid(fileId)) return false;
    const gone = (await this.prisma.venueMenuFile.deleteMany({ where: { id: fileId, venueId } })).count > 0;
    if (gone) await this.prisma.venueMenu.updateMany({ where: { venueId }, data: { updatedAt: at } });
    return gone;
  }

  async findMenuFile(fileId: string): Promise<{ venueId: string; mime: string; data: Uint8Array } | undefined> {
    if (!isUuid(fileId)) return undefined;
    const row = await this.prisma.venueMenuFile.findUnique({ where: { id: fileId }, select: { venueId: true, mime: true, data: true } });
    return row ? { venueId: row.venueId, mime: row.mime, data: new Uint8Array(row.data) } : undefined;
  }

  async recordVenueVisit(visit: { venueId: string; userId: string; day: string; at: Date; closed: boolean }): Promise<boolean> {
    if (!isUuid(visit.venueId) || !isUuid(visit.userId)) return false;
    try {
      await this.prisma.venueVisit.create({ data: { venueId: visit.venueId, userId: visit.userId, day: visit.day, at: visit.at, closed: visit.closed } });
      return true;
    } catch (failure) {
      if (isKnownError(failure, 'P2002') || isKnownError(failure, 'P2003')) return false;
      throw failure;
    }
  }

  async listVenueVisitsSince(venueId: string, since: Date, limit: number): Promise<{ userId: string; at: Date; closed: boolean }[]> {
    if (!isUuid(venueId) || limit <= 0) return [];
    return this.prisma.venueVisit.findMany({ where: { venueId, at: { gte: since } }, orderBy: [{ at: 'desc' }, { userId: 'asc' }], take: limit, select: { userId: true, at: true, closed: true } });
  }

  async countVenueWishers(venueId: string): Promise<number> {
    if (!isUuid(venueId)) return 0;
    return this.prisma.venueWish.count({ where: { venueId } });
  }
}
