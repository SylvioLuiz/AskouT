import type { Prisma, PrismaClient } from '@prisma/client';
import type { BlogPostRecord, BlogPostRepository, BlogPostSource, BlogPostStatus } from '../../core/blog-ports.ts';
import { isUuid } from './helpers.ts';

type Row = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  sources: Prisma.JsonValue;
  angle: string | null;
  status: string;
  pitch: string | null;
  snoozedUntil: Date | null;
  aiModel: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
};

function sources(value: Prisma.JsonValue): BlogPostSource[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    return typeof o.url === 'string' ? [{ url: o.url, title: typeof o.title === 'string' ? o.title : o.url, source: typeof o.source === 'string' ? o.source : '', publishedAt: typeof o.publishedAt === 'string' ? o.publishedAt : null }] : [];
  });
}

function fromRow(r: Row): BlogPostRecord {
  const status: BlogPostStatus = r.status === 'PUBLISHED' || r.status === 'SUGGESTED' || r.status === 'DISCARDED' ? r.status : 'DRAFT';
  return { ...r, sources: sources(r.sources), status };
}

function data(p: BlogPostRecord) {
  return {
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    body: p.body,
    sources: p.sources as unknown as Prisma.InputJsonValue,
    angle: p.angle,
    status: p.status,
    pitch: p.pitch,
    snoozedUntil: p.snoozedUntil,
    aiModel: p.aiModel,
    updatedAt: p.updatedAt,
    publishedAt: p.publishedAt,
  };
}

export class PrismaBlogPostRepository implements BlogPostRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(post: BlogPostRecord): Promise<void> {
    await this.prisma.blogPost.create({ data: { id: post.id, createdById: post.createdById, createdAt: post.createdAt, ...data(post) } });
  }

  async update(post: BlogPostRecord): Promise<void> {
    await this.prisma.blogPost.updateMany({ where: { id: post.id }, data: data(post) });
  }

  async get(id: string): Promise<BlogPostRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const r = await this.prisma.blogPost.findUnique({ where: { id } });
    return r ? fromRow(r) : undefined;
  }

  async slugTaken(slug: string, exceptId: string | null): Promise<boolean> {
    const r = await this.prisma.blogPost.findUnique({ where: { slug }, select: { id: true } });
    return r !== null && r.id !== exceptId;
  }

  async list(limit: number): Promise<BlogPostRecord[]> {
    const rows = await this.prisma.blogPost.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
    return rows.map(fromRow);
  }

  async published(limit: number): Promise<BlogPostRecord[]> {
    const rows = await this.prisma.blogPost.findMany({ where: { status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, take: limit });
    return rows.map(fromRow);
  }

  async delete(id: string): Promise<void> {
    if (!isUuid(id)) return;
    await this.prisma.blogPost.deleteMany({ where: { id } });
  }
}
