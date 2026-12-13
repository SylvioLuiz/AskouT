import type { PrismaClient } from '@prisma/client';
import type { SearchSignalRepository } from '../../core/ports.ts';
import type { SearchSignalRecord } from '../../core/types.ts';
import { isUuid } from './helpers.ts';

export class PrismaSearchSignalRepository implements SearchSignalRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async add(record: SearchSignalRecord): Promise<void> {
    if (!isUuid(record.userId)) return;
    await this.prisma.searchSignal.create({ data: { ...record, venueId: record.venueId && isUuid(record.venueId) ? record.venueId : null } });
  }

  async listByUser(userId: string, since: Date, limit: number): Promise<SearchSignalRecord[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.searchSignal.findMany({ where: { userId, createdAt: { gte: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
    return rows.map((r) => ({ id: r.id, userId: r.userId, query: r.query, tasteIds: r.tasteIds, genres: r.genres, venueId: r.venueId, createdAt: r.createdAt }));
  }

  async deleteByUser(userId: string): Promise<number> {
    if (!isUuid(userId)) return 0;
    return (await this.prisma.searchSignal.deleteMany({ where: { userId } })).count;
  }

  async deleteOlderThan(userId: string, before: Date): Promise<number> {
    if (!isUuid(userId)) return 0;
    return (await this.prisma.searchSignal.deleteMany({ where: { userId, createdAt: { lt: before } } })).count;
  }
}
