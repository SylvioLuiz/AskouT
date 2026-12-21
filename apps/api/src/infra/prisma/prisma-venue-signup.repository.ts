import type { PrismaClient } from '@prisma/client';
import { isUuid } from './helpers.ts';
import type { VenueSignupRecord, VenueSignupRepository } from '../../core/ports.ts';
import type { ClaimStatus } from '../../core/types.ts';

export class PrismaVenueSignupRepository implements VenueSignupRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(signup: VenueSignupRecord): Promise<void> {
    await this.prisma.venueSignup.create({ data: signup });
  }

  async findById(id: string): Promise<VenueSignupRecord | undefined> {
    if (!isUuid(id)) return undefined;
    return (await this.prisma.venueSignup.findUnique({ where: { id } })) ?? undefined;
  }

  async listByStatus(status: ClaimStatus, limit: number): Promise<VenueSignupRecord[]> {
    return this.prisma.venueSignup.findMany({ where: { status }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit });
  }

  countByStatus(status: ClaimStatus): Promise<number> {
    return this.prisma.venueSignup.count({ where: { status } });
  }

  countByNetworkSince(networkKey: string, since: Date): Promise<number> {
    return this.prisma.venueSignup.count({ where: { networkKey, createdAt: { gte: since } } });
  }

  async findPendingDuplicate(email: string, venueName: string): Promise<VenueSignupRecord | undefined> {
    return (await this.prisma.venueSignup.findFirst({ where: { status: 'PENDING', email, venueName: { equals: venueName, mode: 'insensitive' } } })) ?? undefined;
  }

  async review(id: string, status: 'APPROVED' | 'REJECTED', reviewerId: string, reviewNote: string | null, at: Date): Promise<boolean> {
    if (!isUuid(id)) return false;
    const r = await this.prisma.venueSignup.updateMany({ where: { id, status: 'PENDING' }, data: { status, reviewedBy: reviewerId, reviewNote, reviewedAt: at } });
    return r.count > 0;
  }
}
