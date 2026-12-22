import type { Prisma, PrismaClient } from '@prisma/client';
import type { SocialNetwork, SocialPostNetworkResult, SocialPostRecord, SocialPostRepository, SocialPostStatus } from '../../core/social-ports.ts';
import { isUuid } from './helpers.ts';

type Row = {
  id: string;
  text: string;
  link: string | null;
  altText: string | null;
  networks: string[];
  status: string;
  scheduledAt: Date | null;
  results: Prisma.JsonValue;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
};

const LIST_SELECT = { id: true, text: true, link: true, altText: true, networks: true, status: true, scheduledAt: true, results: true, createdById: true, createdAt: true, updatedAt: true, publishedAt: true } as const;

function fromRow(r: Row): Omit<SocialPostRecord, 'image'> {
  return {
    id: r.id,
    text: r.text,
    link: r.link,
    altText: r.altText,
    networks: r.networks.filter((n): n is SocialNetwork => n === 'INSTAGRAM' || n === 'LINKEDIN'),
    status: r.status as SocialPostStatus,
    scheduledAt: r.scheduledAt,
    results: (r.results && typeof r.results === 'object' && !Array.isArray(r.results) ? r.results : {}) as Partial<Record<SocialNetwork, SocialPostNetworkResult>>,
    createdById: r.createdById,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    publishedAt: r.publishedAt,
  };
}

function data(p: SocialPostRecord) {
  return {
    text: p.text,
    link: p.link,
    altText: p.altText,
    image: p.image ? Buffer.from(p.image) : null,
    networks: p.networks,
    status: p.status,
    scheduledAt: p.scheduledAt,
    results: p.results as Prisma.InputJsonValue,
    updatedAt: p.updatedAt,
    publishedAt: p.publishedAt,
  };
}

export class PrismaSocialPostRepository implements SocialPostRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(post: SocialPostRecord): Promise<void> {
    await this.prisma.socialPost.create({ data: { id: post.id, createdById: post.createdById, createdAt: post.createdAt, ...data(post) } });
  }

  async update(post: SocialPostRecord): Promise<void> {
    await this.prisma.socialPost.updateMany({ where: { id: post.id }, data: data(post) });
  }

  async get(id: string): Promise<SocialPostRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const r = await this.prisma.socialPost.findUnique({ where: { id } });
    return r ? { ...fromRow(r), image: r.image ? new Uint8Array(r.image) : null } : undefined;
  }

  async list(limit: number) {
    return this.withImageFlag(await this.prisma.socialPost.findMany({ select: LIST_SELECT, orderBy: { createdAt: 'desc' }, take: limit }));
  }

  async between(from: Date, to: Date, limit: number) {
    const range = { gte: from, lt: to };
    return this.withImageFlag(
      await this.prisma.socialPost.findMany({ where: { OR: [{ scheduledAt: range }, { publishedAt: range }] }, select: LIST_SELECT, orderBy: [{ scheduledAt: 'asc' }, { publishedAt: 'asc' }], take: limit }),
    );
  }

  private async withImageFlag(rows: Row[]) {
    if (rows.length === 0) return [];
    const withImage = new Set((await this.prisma.socialPost.findMany({ where: { id: { in: rows.map((r) => r.id) }, image: { not: null } }, select: { id: true } })).map((r) => r.id));
    return rows.map((r) => ({ ...fromRow(r), hasImage: withImage.has(r.id) }));
  }

  async delete(id: string): Promise<void> {
    if (!isUuid(id)) return;
    await this.prisma.socialPost.deleteMany({ where: { id } });
  }

  async image(id: string): Promise<Uint8Array | undefined> {
    if (!isUuid(id)) return undefined;
    const r = await this.prisma.socialPost.findUnique({ where: { id }, select: { image: true } });
    return r?.image ? new Uint8Array(r.image) : undefined;
  }

  async claim(id: string, from: SocialPostStatus, at: Date): Promise<boolean> {
    if (!isUuid(id)) return false;
    const r = await this.prisma.socialPost.updateMany({ where: { id, status: from }, data: { status: 'PUBLISHING', updatedAt: at } });
    return r.count > 0;
  }

  async due(now: Date, limit: number): Promise<string[]> {
    const rows = await this.prisma.socialPost.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: now } }, orderBy: { scheduledAt: 'asc' }, take: limit, select: { id: true } });
    return rows.map((r) => r.id);
  }
}
