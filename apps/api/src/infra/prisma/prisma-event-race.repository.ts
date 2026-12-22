import type { PrismaClient } from '@prisma/client';
import type { EventRaceRepository } from '../../core/ports.ts';
import type { RaceRecord, RaceRunnerRecord, RaceRunnerStatus, RaceStatus } from '../../core/types.ts';
import { isUuid, uniqueViolationTargets } from './helpers.ts';

type RaceRow = Omit<RaceRecord, 'status'> & { status: string };
type RunnerRow = Omit<RaceRunnerRecord, 'status'> & { status: string };

const toRace = (row: RaceRow): RaceRecord => ({ ...row, status: row.status as RaceStatus });
const toRunner = (row: RunnerRow): RaceRunnerRecord => ({ ...row, status: row.status as RaceRunnerStatus });

export class PrismaEventRaceRepository implements EventRaceRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(race: RaceRecord, firstRunner: RaceRunnerRecord): Promise<boolean> {
    try {
      await this.prisma.$transaction([this.prisma.eventRace.create({ data: race }), this.prisma.eventRaceRunner.create({ data: firstRunner })]);
      return true;
    } catch (error) {
      if (uniqueViolationTargets(error) !== undefined) return false;
      throw error;
    }
  }

  async find(id: string): Promise<RaceRecord | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.eventRace.findUnique({ where: { id } });
    return row ? toRace(row) : undefined;
  }

  async listForConversation(conversationId: string, since: Date): Promise<RaceRecord[]> {
    if (!isUuid(conversationId)) return [];
    const rows = await this.prisma.eventRace.findMany({
      where: { conversationId, OR: [{ createdAt: { gte: since } }, { status: { in: ['PROPOSED', 'RUNNING'] } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 50,
    });
    return rows.map(toRace);
  }

  async listOpen(limit: number): Promise<RaceRecord[]> {
    const rows = await this.prisma.eventRace.findMany({ where: { status: { in: ['PROPOSED', 'RUNNING'] } }, orderBy: { createdAt: 'asc' }, take: limit });
    return rows.map(toRace);
  }

  async updateStatus(id: string, from: RaceStatus, patch: Partial<Pick<RaceRecord, 'status' | 'startedAt' | 'finishedAt' | 'endedById'>>): Promise<boolean> {
    if (!isUuid(id)) return false;
    const result = await this.prisma.eventRace.updateMany({ where: { id, status: from }, data: patch });
    return result.count > 0;
  }

  async listRunners(raceId: string): Promise<RaceRunnerRecord[]> {
    if (!isUuid(raceId)) return [];
    const rows = await this.prisma.eventRaceRunner.findMany({ where: { raceId }, orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }] });
    return rows.map(toRunner);
  }

  async addRunner(runner: RaceRunnerRecord): Promise<boolean> {
    if (!isUuid(runner.raceId)) return false;
    try {
      await this.prisma.eventRaceRunner.create({ data: runner });
      return true;
    } catch (error) {
      if (uniqueViolationTargets(error) !== undefined) return false;
      throw error;
    }
  }

  async updateRunner(raceId: string, userId: string, patch: Partial<Pick<RaceRunnerRecord, 'status' | 'startDistanceM' | 'lastDistanceM' | 'lastFixAt' | 'arrivedAt' | 'place'>>): Promise<boolean> {
    if (!isUuid(raceId) || !isUuid(userId)) return false;
    const result = await this.prisma.eventRaceRunner.updateMany({ where: { raceId, userId }, data: patch });
    return result.count > 0;
  }

  async removeRunner(raceId: string, userId: string): Promise<boolean> {
    if (!isUuid(raceId) || !isUuid(userId)) return false;
    const result = await this.prisma.eventRaceRunner.deleteMany({ where: { raceId, userId } });
    return result.count > 0;
  }

  async listForUser(userId: string, limit: number): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.prisma.eventRace.findMany({
      where: { runners: { some: { userId } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit,
      include: { runners: { orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }] } },
    });
    return rows.map(({ runners, ...race }) => ({ race: toRace(race), runners: runners.map(toRunner) }));
  }
}
