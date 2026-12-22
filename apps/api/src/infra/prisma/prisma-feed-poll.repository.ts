import type { Prisma, PrismaClient } from '@prisma/client';
import type { FeedPollOption, FeedPollRecord, FeedPollRepository, FeedPollSuggestionOutcome, FeedPollVoteRecord } from '../../core/feed-poll-ports.ts';
import { isUuid, onlyUuids, uniqueViolationTargets } from './helpers.ts';

type Row = { id: string; question: string; options: Prisma.JsonValue; day: string | null; slot: number; position: number; createdById: string | null; createdAt: Date };

function fromRow(r: Row): FeedPollRecord {
  const options = (Array.isArray(r.options) ? r.options : []).flatMap((v): FeedPollOption[] => {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    return typeof o.id === 'string' && typeof o.label === 'string' ? [{ id: o.id, label: o.label }] : [];
  });
  return { id: r.id, question: r.question, options, day: r.day, slot: r.slot, position: r.position, createdById: r.createdById, createdAt: r.createdAt };
}

export class PrismaFeedPollRepository implements FeedPollRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async find(id: string): Promise<FeedPollRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const r = await this.prisma.feedPoll.findUnique({ where: { id } });
    return r ? fromRow(r) : undefined;
  }

  async listByDay(day: string): Promise<FeedPollRecord[]> {
    return (await this.prisma.feedPoll.findMany({ where: { day }, orderBy: { slot: 'asc' } })).map(fromRow);
  }

  private async findBySlot(day: string, slot: number): Promise<FeedPollRecord | undefined> {
    const r = await this.prisma.feedPoll.findUnique({ where: { day_slot: { day, slot } } });
    return r ? fromRow(r) : undefined;
  }

  async publishNext(day: string, slot: number): Promise<FeedPollRecord | undefined> {
    // Dia e vaga são únicos no banco: se duas instâncias publicam ao mesmo tempo, a segunda é recusada e usa a da primeira.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const next = await this.prisma.feedPoll.findFirst({ where: { day: null }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true } });
      if (!next) break;
      try {
        if ((await this.prisma.feedPoll.updateMany({ where: { id: next.id, day: null }, data: { day, slot } })).count === 1) return this.find(next.id);
      } catch (error) {
        if (uniqueViolationTargets(error) === undefined) throw error;
        break;
      }
    }
    return this.findBySlot(day, slot);
  }

  async list(limit: number): Promise<FeedPollRecord[]> {
    const queued = await this.prisma.feedPoll.findMany({ where: { day: null }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: limit });
    const published = await this.prisma.feedPoll.findMany({ where: { day: { not: null } }, orderBy: [{ day: 'desc' }, { slot: 'asc' }], take: limit });
    return [...queued, ...published].map(fromRow);
  }

  async create(poll: FeedPollRecord): Promise<void> {
    await this.prisma.feedPoll.create({ data: { ...poll, options: poll.options as unknown as Prisma.InputJsonValue } });
  }

  async updateQueued(id: string, patch: { question?: string; options?: FeedPollOption[]; position?: number }): Promise<boolean> {
    if (!isUuid(id)) return false;
    const { options, ...rest } = patch;
    const r = await this.prisma.feedPoll.updateMany({ where: { id, day: null }, data: { ...rest, ...(options ? { options: options as unknown as Prisma.InputJsonValue } : {}) } });
    return r.count === 1;
  }

  async deleteQueued(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    return (await this.prisma.feedPoll.deleteMany({ where: { id, day: null } })).count === 1;
  }

  async vote(vote: FeedPollVoteRecord): Promise<void> {
    const { pollId, userId, ...data } = vote;
    await this.prisma.feedPollVote.upsert({ where: { pollId_userId: { pollId, userId } }, create: vote, update: data });
  }

  async findVote(pollId: string, userId: string): Promise<FeedPollVoteRecord | undefined> {
    if (!isUuid(pollId) || !isUuid(userId)) return undefined;
    return (await this.prisma.feedPollVote.findUnique({ where: { pollId_userId: { pollId, userId } } })) ?? undefined;
  }

  async counts(pollIds: readonly string[]): Promise<{ pollId: string; option: string; count: number }[]> {
    const rows = await this.prisma.feedPollVote.groupBy({ by: ['pollId', 'option'], where: { pollId: { in: onlyUuids([...pollIds]) } }, _count: { _all: true } });
    return rows.map((r) => ({ pollId: r.pollId, option: r.option, count: r._count._all }));
  }

  async sameVoters(vote: { pollId: string; userId: string; option: string; latCell: number; lngCell: number }, limit: number): Promise<string[]> {
    const rows = await this.prisma.feedPollVote.findMany({
      where: { pollId: vote.pollId, option: vote.option, userId: { not: vote.userId }, latCell: { gte: vote.latCell - 1, lte: vote.latCell + 1 }, lngCell: { gte: vote.lngCell - 1, lte: vote.lngCell + 1 } },
      orderBy: [{ votedAt: 'desc' }, { userId: 'asc' }],
      take: limit,
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  async forgetRegions(before: Date): Promise<number> {
    return (await this.prisma.feedPollVote.updateMany({ where: { votedAt: { lt: before }, latCell: { not: null } }, data: { latCell: null, lngCell: null } })).count;
  }

  async recordShown(pollId: string, userId: string, suggestedIds: readonly string[], at: Date): Promise<void> {
    if (suggestedIds.length === 0) return;
    await this.prisma.feedPollSuggestion.createMany({ data: suggestedIds.map((suggestedId) => ({ pollId, userId, suggestedId, shownAt: at })), skipDuplicates: true });
  }

  async outcomes(): Promise<FeedPollSuggestionOutcome[]> {
    return this.prisma.$queryRaw<FeedPollSuggestionOutcome[]>`
      SELECT s."pollId", s."userId", s."suggestedId", s."shownAt",
             f."createdAt" AS "followedAt", (f.status = 'ACCEPTED') AS "accepted", b."createdAt" AS "followedBackAt"
      FROM "FeedPollSuggestion" s
      JOIN "Follow" f ON f."followerId" = s."userId" AND f."followeeId" = s."suggestedId"
      LEFT JOIN "Follow" b ON b."followerId" = s."suggestedId" AND b."followeeId" = s."userId" AND b.status = 'ACCEPTED'`;
  }
}
