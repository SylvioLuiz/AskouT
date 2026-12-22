import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { BlogNewsRepository, StoredNewsItem } from '../../core/blog-ports.ts';

export class PrismaBlogNewsRepository implements BlogNewsRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async save(items: StoredNewsItem[]): Promise<number> {
    if (items.length === 0) return 0;
    // Link repetido no mesmo lote: fica o primeiro. Os que já estão no banco são pulados pelo índice único.
    const seen = new Set<string>();
    const data = items
      .filter((it) => (seen.has(it.url) ? false : (seen.add(it.url), true)))
      .map((it) => ({
        id: randomUUID(),
        url: it.url.slice(0, 2000),
        title: it.title.slice(0, 300),
        summary: it.summary.slice(0, 400),
        source: it.source.slice(0, 80),
        kind: it.kind,
        publishedAt: it.publishedAt ? new Date(it.publishedAt) : null,
        collectedAt: it.collectedAt,
      }));
    const r = await this.prisma.blogNews.createMany({ data, skipDuplicates: true });
    return r.count;
  }

  async recent(since: Date, limit: number): Promise<StoredNewsItem[]> {
    const rows = await this.prisma.blogNews.findMany({ where: { collectedAt: { gte: since } }, orderBy: { collectedAt: 'desc' }, take: limit });
    return rows.map((r) => ({ title: r.title, url: r.url, source: r.source, summary: r.summary, publishedAt: r.publishedAt?.toISOString() ?? null, kind: r.kind === 'NEWSLETTER' ? 'NEWSLETTER' : 'SITE', collectedAt: r.collectedAt }));
  }

  async purge(before: Date): Promise<number> {
    const r = await this.prisma.blogNews.deleteMany({ where: { collectedAt: { lt: before } } });
    return r.count;
  }

  async count(): Promise<number> {
    return this.prisma.blogNews.count();
  }
}
