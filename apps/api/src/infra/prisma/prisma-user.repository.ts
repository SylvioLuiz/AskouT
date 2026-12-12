import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { foldedSql } from './fold-sql.ts';
import { conflict } from '../../core/errors.ts';
import type { UserRepository } from '../../core/ports.ts';
import type { Profile, ProfilePhotoRecord, User, UserReportRecord } from '../../core/types.ts';
import { isUuid, onlyUuids, uniqueViolationTargets } from './helpers.ts';

function toUser(row: {
  id: string;
  email: string;
  passwordHash: string;
  status: User['status'];
  role: User['role'];
  createdAt: Date;
  birthDate: Date | null;
  termsAcceptedAt: Date | null;
  termsVersion: string | null;
  onboardedAt: Date | null;
  tastes?: string[];
  musicGenres?: string[];
  profilePending?: boolean;
  passwordless?: boolean;
  phone?: string | null;
  phoneVerifiedAt?: Date | null;
  lastAppOpenAt?: Date | null;
}): User {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    status: row.status,
    role: row.role,
    createdAt: row.createdAt,
    birthDate: row.birthDate ? row.birthDate.toISOString().slice(0, 10) : null,
    termsAcceptedAt: row.termsAcceptedAt,
    termsVersion: row.termsVersion,
    onboardedAt: row.onboardedAt,
    tastes: row.tastes ?? [],
    musicGenres: row.musicGenres ?? [],
    profilePending: row.profilePending === true,
    passwordless: row.passwordless === true,
    phone: row.phone ?? null,
    phoneVerifiedAt: row.phoneVerifiedAt ?? null,
    lastAppOpenAt: row.lastAppOpenAt ?? null,
  };
}

function toProfile(row: {
  userId: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  isPrivate: boolean;
}): Profile {
  return {
    userId: row.userId,
    username: row.username,
    displayName: row.displayName,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    isPrivate: row.isPrivate,
  };
}

export class PrismaUserRepository implements UserRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(user: User, profile: Profile): Promise<void> {
    try {
      // Criação aninhada: usuário, perfil e configurações entram na mesma transação.
      await this.prisma.user.create({
        data: {
          id: user.id,
          email: user.email,
          passwordHash: user.passwordHash,
          status: user.status,
          role: user.role,
          createdAt: user.createdAt,
          birthDate: user.birthDate ? new Date(`${user.birthDate}T00:00:00.000Z`) : null,
          termsAcceptedAt: user.termsAcceptedAt ?? null,
          termsVersion: user.termsVersion ?? null,
          onboardedAt: user.onboardedAt ?? null,
          profilePending: user.profilePending === true,
          passwordless: user.passwordless === true,
          profile: {
            create: {
              username: profile.username,
              displayName: profile.displayName,
              bio: profile.bio,
              avatarUrl: profile.avatarUrl,
              isPrivate: profile.isPrivate,
            },
          },
          settings: { create: {} },
        },
      });
    } catch (error) {
      const targets = uniqueViolationTargets(error);
      if (targets) {
        if (targets.some((t) => t.includes('email'))) {
          throw conflict('Este e-mail já está em uso', { email: 'Este e-mail já está em uso' });
        }
        if (targets.some((t) => t.includes('username'))) {
          throw conflict('Este nome de usuário já está em uso', { username: 'Este nome de usuário já está em uso' });
        }
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | undefined> {
    if (!isUuid(id)) return undefined;
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row ? toUser(row) : undefined;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const row = await this.prisma.user.findUnique({ where: { email } });
    return row ? toUser(row) : undefined;
  }

  async findIdsByEmailHashes(hashes: string[]): Promise<string[]> {
    if (hashes.length === 0) return [];
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM "User"
      WHERE status <> 'SUSPENDED' AND encode(sha256(convert_to(lower(email), 'UTF8')), 'hex') = ANY(${hashes}::text[])`;
    return rows.map((r) => r.id);
  }

  async findIdsByPhoneHashes(hashes: string[]): Promise<string[]> {
    if (hashes.length === 0) return [];
    const rows = await this.prisma.user.findMany({ where: { phoneHash: { in: hashes }, status: { not: 'SUSPENDED' } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async setPhone(userId: string, phone: string | null): Promise<void> {
    if (!isUuid(userId)) return;
    const phoneHash = phone ? createHash('sha256').update(phone, 'utf8').digest('hex') : null;
    try {
      // Número diferente perde a confirmação por SMS; o mesmo número mantém.
      await this.prisma.$transaction([
        this.prisma.user.updateMany({ where: { id: userId, NOT: { phone } }, data: { phoneVerifiedAt: null } }),
        this.prisma.user.updateMany({ where: { id: userId }, data: { phone, phoneHash } }),
      ]);
    } catch (error) {
      const targets = uniqueViolationTargets(error);
      if (targets && targets.some((t) => t.includes('phone'))) throw conflict('Este celular já está em outra conta', { phone: 'Este celular já está em outra conta' });
      throw error;
    }
  }

  async findByPhone(phone: string): Promise<User | undefined> {
    const row = await this.prisma.user.findUnique({ where: { phone } });
    return row ? toUser(row) : undefined;
  }

  async markPhoneVerified(userId: string, phone: string, at: Date): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const { count } = await this.prisma.user.updateMany({ where: { id: userId, phone }, data: { phoneVerifiedAt: at } });
    return count > 0;
  }

  async findProfileById(userId: string): Promise<Profile | undefined> {
    if (!isUuid(userId)) return undefined;
    const row = await this.prisma.profile.findUnique({ where: { userId } });
    return row ? toProfile(row) : undefined;
  }

  async updateUsername(userId: string, username: string): Promise<void> {
    await this.prisma.profile.update({ where: { userId }, data: { username } });
  }

  async findProfileByUsername(username: string): Promise<Profile | undefined> {
    const row = await this.prisma.profile.findUnique({ where: { username } });
    return row ? toProfile(row) : undefined;
  }

  async findProfilesByIds(ids: string[]): Promise<Profile[]> {
    const valid = onlyUuids(ids);
    if (valid.length === 0) return [];
    const rows = await this.prisma.profile.findMany({
      where: { userId: { in: valid }, user: { status: { not: 'SUSPENDED' } } },
    });
    const byId = new Map((rows as Parameters<typeof toProfile>[0][]).map((r) => [r.userId, toProfile(r)] as const));
    const ordered: Profile[] = [];
    for (const id of ids) {
      const p = byId.get(id);
      if (p) ordered.push(p);
    }
    return ordered;
  }

  async setPhoto(userId: string, photo: ProfilePhotoRecord | null): Promise<void> {
    if (!isUuid(userId)) return;
    if (photo === null) {
      await this.prisma.profilePhoto.deleteMany({ where: { userId } });
      return;
    }
    const data = Buffer.from(photo.data);
    await this.prisma.profilePhoto.upsert({
      where: { userId },
      create: { userId, mime: photo.mime, data, updatedAt: photo.updatedAt },
      update: { mime: photo.mime, data, updatedAt: photo.updatedAt },
    });
  }

  async findPhoto(userId: string): Promise<ProfilePhotoRecord | undefined> {
    if (!isUuid(userId)) return undefined;
    const row = await this.prisma.profilePhoto.findUnique({ where: { userId } });
    return row ? { mime: row.mime as ProfilePhotoRecord['mime'], data: new Uint8Array(row.data), updatedAt: row.updatedAt } : undefined;
  }

  async addReport(report: UserReportRecord): Promise<void> {
    const dedupeKey = `${report.reporterId}:${report.reportedUserId}:${report.kind}:${report.commentId ?? ''}${report.variant ? `:${report.variant}` : ''}`;
    await this.prisma.userReport.upsert({
      where: { dedupeKey },
      create: { id: report.id, dedupeKey, kind: report.kind, reporterId: report.reporterId, reportedUserId: report.reportedUserId, commentId: report.commentId, reason: report.reason, details: report.details, evidence: report.evidence, createdAt: report.createdAt },
      update: { reason: report.reason, details: report.details, evidence: report.evidence, resolvedAt: null, resolvedBy: null, resolution: null, resolutionNote: null },
    });
  }

  async setBirthDate(userId: string, birthDate: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const r = await this.prisma.user.updateMany({ where: { id: userId, birthDate: null }, data: { birthDate: new Date(`${birthDate}T00:00:00.000Z`) } });
    return r.count === 1;
  }

  async updateBirthDate(userId: string, birthDate: string): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId }, data: { birthDate: new Date(`${birthDate}T00:00:00.000Z`) } });
  }

  async acceptTerms(userId: string, version: string, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId }, data: { termsVersion: version, termsAcceptedAt: at } });
  }

  async markOnboarded(userId: string, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId, onboardedAt: null }, data: { onboardedAt: at } });
  }

  async markAppOpened(userId: string, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId }, data: { lastAppOpenAt: at } });
  }

  async getPhonePrompt(userId: string): Promise<{ count: number; lastAt: Date | null }> {
    if (!isUuid(userId)) return { count: 0, lastAt: null };
    const row = await this.prisma.userSettings.findUnique({ where: { userId }, select: { phonePromptCount: true, phonePromptAt: true } });
    return { count: row?.phonePromptCount ?? 0, lastAt: row?.phonePromptAt ?? null };
  }

  async markPhonePrompted(userId: string, at: Date): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.userSettings.upsert({
      where: { userId },
      create: { userId, phonePromptCount: 1, phonePromptAt: at },
      update: { phonePromptCount: { increment: 1 }, phonePromptAt: at },
    });
  }

  async setTastes(userId: string, tastes: string[], musicGenres?: string[]): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId }, data: { tastes, ...(musicGenres ? { musicGenres } : {}) } });
  }

  async completePendingProfile(userId: string, data: { username: string; displayName: string; birthDate: string; termsVersion: string; termsAcceptedAt: Date }): Promise<void> {
    if (!isUuid(userId)) return;
    try {
      await this.prisma.$transaction([
        this.prisma.profile.update({ where: { userId }, data: { username: data.username, displayName: data.displayName } }),
        this.prisma.user.update({
          where: { id: userId },
          data: { birthDate: new Date(`${data.birthDate}T00:00:00.000Z`), termsVersion: data.termsVersion, termsAcceptedAt: data.termsAcceptedAt, profilePending: false },
        }),
      ]);
    } catch (error) {
      const targets = uniqueViolationTargets(error);
      if (targets?.some((t) => t.includes('username'))) throw conflict('Este nome de usuário já está em uso', { username: 'Este nome de usuário já está em uso' });
      throw error;
    }
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    if (!isUuid(userId)) return;
    await this.prisma.user.updateMany({ where: { id: userId }, data: { passwordHash, passwordless: false } });
  }

  async updateProfile(profile: Profile): Promise<void> {
    await this.prisma.profile.update({
      where: { userId: profile.userId },
      data: {
        displayName: profile.displayName,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        isPrivate: profile.isPrivate,
      },
    });
  }

  async searchProfiles(query: string, limit: number, excludeIds: string[]): Promise<Profile[]> {
    const q = query.toLowerCase();
    // Nome sem acento e sem maiúscula: "joao" acha "João".
    const folded = query.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
    const pattern = `%${folded.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const byName = folded
      ? (await this.prisma.$queryRaw<{ userId: string }[]>`SELECT "userId" FROM "Profile" WHERE ${foldedSql(Prisma.sql`"displayName"`)} LIKE ${pattern} LIMIT 500`).map((r) => r.userId)
      : [];
    const rows = await this.prisma.profile.findMany({
      where: {
        userId: { notIn: onlyUuids(excludeIds) },
        user: { status: { not: 'SUSPENDED' } },
        OR: [{ username: { startsWith: q } }, ...(folded && folded !== q ? [{ username: { startsWith: folded } }] : []), { displayName: { contains: q, mode: 'insensitive' } }, ...(byName.length > 0 ? [{ userId: { in: byName } }] : [])],
      },
      orderBy: { username: 'asc' },
      take: limit,
    });
    return (rows as Parameters<typeof toProfile>[0][]).map(toProfile);
  }
}
