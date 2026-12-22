import { createHash } from 'node:crypto';
import type { PostponedState } from '../event-changes.ts';
import type { EventReminderOption } from '../event-reminders.ts';
import type { AlbumLimit, AlbumPhotoImage, AlbumPhotoLike, AlbumPhotoMeta, AlbumPhotoRecord, AlbumPhotoVisibility, AlbumPhotoTag, AlbumRecord, AlbumTagStatus, PublicAlbumPhoto, TagSpot, VenueReelRecord } from '../album.ts';
import type { VenueStoryMeta, VenueStoryPrefs, VenueStoryRecord, VenueStoryReportRecord } from '../venue-story.ts';
import { conflict } from '../errors.ts';
import { CalendarFetchError } from '../ports.ts';
import { evaluateFriendship } from '../friendship.ts';
import type {
  ReferralRecord,
  InviteClickRecord,
  ReferralRepository,
  AlbumRepository,
  VenueReelRepository,
  VenueStoryRepository,
  PostRepository,
  EventRoomRepository,
  FeedRepository,
  GuestListRepository,
  EventShoppingRepository,
  EventRaceRepository,
  ConversationRepository,
  MeetupRepository,
  SchedulingRepository,
  NotificationRepository,
  PushMessage,
  LiveActivityPush,
  PushResult,
  PushSender,
  PushSubscriptionRepository,
  ProfileEventRepository,
  PlaceRepository,
  VenueClaimRepository,
  VenueSignupRecord,
  SiteStatsRepository,
  SiteVisitCount,
  VenueSignupRepository,
  CalendarRepository,
  CalendarFetcher,
  AdminRepository,
  PlaceSource,
  GifSource,
  WebImagePage,
  WebImageSource,
  GifPage,
  AvailabilityRepository,
  FlashRepository,
  BlockRepository,
  Clock,
  EmailSender,
  FollowRepository,
  IdGenerator,
  PasswordResetRepository,
  PhoneCodeRepository,
  SmsSender,
  BoostRepository,
  BoostStatsRepository,
  OfferRepository,
  DiscoveryRepository,
  RegionRepository,
  ConsentRepository,
  CloakroomRepository,
  AccountRepository,
  DwellRepository,
  SearchSignalRepository,
  PaymentCharge,
  PaymentGateway,
  AppSettingRecord,
  AppSettingsRepository,
  StoreName,
  StorePurchaseVerifier,
  VerifiedStorePurchase,
  PendingSignupRepository,
  IdentityRepository,
  IdentityVerifier,
  UserRepository,
  EventSearchQuery, AdminPushDeliveryRecord, AdminPushRecord, AdminPushRepository, AutoPushFilter, AutoPushRecord, AutoPushRepository } from '../ports.ts';
import { appPlatformOf } from '../login-log.ts';
import type { AppPlatformDay, LoginEventRecord, LoginEventRepository, LoginSummary } from '../login-log.ts';
import { compareFor, compareMatchesAt, compareVenueMatches, countTags, fold, matchEvent, matchVenue, type EventMatch } from '../explore-match.ts';
import { distanceMeters } from '../geo.ts';
import { urlLeadsTo } from '../event-deletion.ts';
import { matchesNotificationFilter, type NotificationFilter } from '../notification-categories.ts';
import { DEFAULT_SOUNDS, type NotificationSoundSettings } from '../notification-sounds.ts';
import type {
  DirectActivityRow,
  DwellRecord,
  SearchSignalRecord,
  VenueOfferRecord,
  VenueMenuFileRecord,
  VenueTipRecord,
  VenueTopCandidate,
  VenueWishRecord,
  ConsentEventRecord,
  CloakroomSettingRecord,
  CloakroomTicketRecord,
  RaceRecord, RaceRunnerRecord, RaceStatus, EventShoppingRecord, ShoppingItemRecord, EventExpenseRecord, GuestListRecord, GuestListEntryRecord, EngagementRow, AdminUserReportRow, UserReportRecord, PasswordReset, PhoneCode, PollConfirmationRecord, PollParticipantRecord, PollProposalRecord, PollProposalStatus, PollRecord, PollStatus, PollVoteRecord, EventAttendanceRecord, EventRef, FeedCommentRecord, FeedCursor, FeedImageInput, FeedPolicy, FeedPostRecord, FeedPostStatus, FeedPostWithImages, FeedReportRecord, FeedReactionStats, FeedTarget, PublicFeedPhoto, PostCommentRecord, PostPatch, PostReportRecord, PostScope, PostKindFilter, PostImageRecord, PostRecord, PostTagRecord, PostTagSpot, PostTagStatus, EventInviteRecord, EventAdminRecord, PostWithImages, ProfilePhotoRecord, MeetupRecord, NotificationRecord, PushSubscriptionRecord, ConversationPrefsRecord, ConversationRecord, ConversationReportRecord, ConversationSummaryRecord, ExternalPlace, MessageReactionRecord, MessageRecord, PlaceEventRecord, SuggestionResponse, VenueRecord, VenueManagerRecord, VenueProfilePatch, VenueClaimRecord, VenueCalendarRecord, CalendarDraftRecord, CalendarDraftStatus, ClaimStatus, AdminStats, AdminUserRow, AdminVenueRow, AdminVenueFilter, AdminPlaceEventRow, AdminPostRow, AdminPostReportRow, AdminStoryReportRow, AdminConversationReportRow, AuditAction, AuditFilter, AuditRecord, ReportResolution, UserStatus, AvailabilitySlotRecord, Direction, FlashHiddenRecord, FlashListRecord, StoryHiddenRecord, FlashInviteRecord, FlashPositionRecord, FlashSessionRecord, Follow, FollowStatus, Page, PendingSignup, Profile, User, AdminPersonRef, AdminEventPerson, AdminUserExtras, AdminUserStats, AdminVenueExtras, AdminPlaceEventExtras, AdminPostDetail
} from '../types.ts';
import type { RegionRecord, BoostPlacement, BoostRecord, BoostStatKind, BoostStatRow, BoostStatus, EventStoryMeta, EventStoryRecord, NotificationMuteSettings, EventStoryReportRecord, ExternalProvider, IdentityClaims } from '../types.ts';
import { DELETED_BODY } from '../types.ts';
import type { ActivityRepository, AdminCountKind, MfaRepository } from '../ports.ts';
import type { GroupInviteRecord, ReportMediaRecord, UserMfa } from '../types.ts';
import type { ActivityAction, ActivityRecord, ActivityTarget } from '../types.ts';
import { placeEventOrigin, userEventOrigin } from '../event-origin.ts';

/**
 * Repositórios em memória. Servem para testar as regras sem banco e como
 * referência de comportamento para a implementação Prisma/Postgres.
 */

export class InMemoryUserRepository implements UserRepository {
  readonly users = new Map<string, User>();
  readonly profiles = new Map<string, Profile>();
  readonly reports = new Map<string, UserReportRecord & { resolvedAt?: Date | null; resolvedBy?: string | null; resolution?: ReportResolution | null; resolutionNote?: string | null }>();

  async addReport(report: UserReportRecord): Promise<void> {
    const key = `${report.reporterId}:${report.reportedUserId}:${report.kind}:${report.commentId ?? ''}${report.variant ? `:${report.variant}` : ''}`;
    const previous = this.reports.get(key);
    this.reports.set(key, { ...report, id: previous?.id ?? report.id, createdAt: previous?.createdAt ?? report.createdAt });
  }

  async create(user: User, profile: Profile): Promise<void> {
    for (const existing of this.users.values()) {
      if (existing.email === user.email) throw conflict('Este e-mail já está em uso', { email: 'Este e-mail já está em uso' });
    }
    for (const existing of this.profiles.values()) {
      if (existing.username === profile.username) {
        throw conflict('Este nome de usuário já está em uso', { username: 'Este nome de usuário já está em uso' });
      }
    }
    this.users.set(user.id, { ...user });
    this.profiles.set(profile.userId, { ...profile });
  }

  readonly photos = new Map<string, ProfilePhotoRecord>();
  readonly phonePrompts = new Map<string, { count: number; lastAt: Date | null }>();

  async setPhoto(userId: string, photo: ProfilePhotoRecord | null): Promise<void> {
    if (photo) this.photos.set(userId, { ...photo, data: new Uint8Array(photo.data) });
    else this.photos.delete(userId);
  }

  async findPhoto(userId: string): Promise<ProfilePhotoRecord | undefined> {
    const p = this.photos.get(userId);
    return p ? { ...p, data: new Uint8Array(p.data) } : undefined;
  }

  async findById(id: string): Promise<User | undefined> {
    const u = this.users.get(id);
    return u ? { ...u } : undefined;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    for (const u of this.users.values()) if (u.email === email) return { ...u };
    return undefined;
  }

  async findIdsByEmailHashes(hashes: string[]): Promise<string[]> {
    const wanted = new Set(hashes);
    const out: string[] = [];
    for (const u of this.users.values()) {
      if (u.status === 'SUSPENDED') continue;
      if (wanted.has(createHash('sha256').update(u.email.toLowerCase(), 'utf8').digest('hex'))) out.push(u.id);
    }
    return out;
  }

  async findIdsByPhoneHashes(hashes: string[]): Promise<string[]> {
    const wanted = new Set(hashes);
    const out: string[] = [];
    for (const u of this.users.values()) {
      if (u.status === 'SUSPENDED' || !u.phone) continue;
      if (wanted.has(createHash('sha256').update(u.phone, 'utf8').digest('hex'))) out.push(u.id);
    }
    return out;
  }

  async setPhone(userId: string, phone: string | null): Promise<void> {
    if (phone) {
      for (const other of this.users.values()) {
        if (other.id !== userId && other.phone === phone) throw conflict('Este celular já está em outra conta', { phone: 'Este celular já está em outra conta' });
      }
    }
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, phone, phoneVerifiedAt: phone !== null && phone === u.phone ? (u.phoneVerifiedAt ?? null) : null });
  }

  async findByPhone(phone: string): Promise<User | undefined> {
    for (const u of this.users.values()) if (u.phone === phone) return { ...u };
    return undefined;
  }

  async markPhoneVerified(userId: string, phone: string, at: Date): Promise<boolean> {
    const u = this.users.get(userId);
    if (!u || u.phone !== phone) return false;
    this.users.set(userId, { ...u, phoneVerifiedAt: at });
    return true;
  }

  async findProfileById(userId: string): Promise<Profile | undefined> {
    const p = this.profiles.get(userId);
    return p ? { ...p } : undefined;
  }

  async findProfileByUsername(username: string): Promise<Profile | undefined> {
    for (const p of this.profiles.values()) if (p.username === username) return { ...p };
    return undefined;
  }

  async findProfilesByIds(ids: string[]): Promise<Profile[]> {
    const out: Profile[] = [];
    for (const id of ids) {
      const p = this.profiles.get(id);
      if (p && this.users.get(id)?.status !== 'SUSPENDED') out.push({ ...p });
    }
    return out;
  }

  async setBirthDate(userId: string, birthDate: string): Promise<boolean> {
    const u = this.users.get(userId);
    if (!u || u.birthDate) return false;
    this.users.set(userId, { ...u, birthDate });
    return true;
  }

  async updateBirthDate(userId: string, birthDate: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, birthDate });
  }

  async acceptTerms(userId: string, version: string, at: Date): Promise<void> {
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, termsVersion: version, termsAcceptedAt: at });
  }

  async markOnboarded(userId: string, at: Date): Promise<void> {
    const u = this.users.get(userId);
    if (u && !u.onboardedAt) this.users.set(userId, { ...u, onboardedAt: at });
  }

  async markAppOpened(userId: string, at: Date): Promise<void> {
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, lastAppOpenAt: at });
  }

  async getPhonePrompt(userId: string): Promise<{ count: number; lastAt: Date | null }> {
    return { ...(this.phonePrompts.get(userId) ?? { count: 0, lastAt: null }) };
  }

  async markPhonePrompted(userId: string, at: Date): Promise<void> {
    const now = this.phonePrompts.get(userId) ?? { count: 0, lastAt: null };
    this.phonePrompts.set(userId, { count: now.count + 1, lastAt: at });
  }

  async setTastes(userId: string, tastes: string[], musicGenres?: string[]): Promise<void> {
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, tastes: [...tastes], ...(musicGenres ? { musicGenres: [...musicGenres] } : {}) });
  }

  async completePendingProfile(userId: string, data: { username: string; displayName: string; birthDate: string; termsVersion: string; termsAcceptedAt: Date }): Promise<void> {
    for (const p of this.profiles.values()) {
      if (p.userId !== userId && p.username === data.username) throw conflict('Este nome de usuário já está em uso', { username: 'Este nome de usuário já está em uso' });
    }
    const u = this.users.get(userId);
    const p = this.profiles.get(userId);
    if (!u || !p) return;
    this.users.set(userId, { ...u, birthDate: data.birthDate, termsVersion: data.termsVersion, termsAcceptedAt: data.termsAcceptedAt, profilePending: false });
    this.profiles.set(userId, { ...p, username: data.username, displayName: data.displayName });
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    const u = this.users.get(userId);
    if (u) this.users.set(userId, { ...u, passwordHash, passwordless: false });
  }

  async updateProfile(profile: Profile): Promise<void> {
    this.profiles.set(profile.userId, { ...profile });
  }

  async updateUsername(userId: string, username: string): Promise<void> {
    const p = this.profiles.get(userId);
    if (p) this.profiles.set(userId, { ...p, username });
  }

  async searchProfiles(query: string, limit: number, excludeIds: string[]): Promise<Profile[]> {
    const q = query.toLowerCase();
    const excluded = new Set(excludeIds);
    return [...this.profiles.values()]
      .filter((p) => !excluded.has(p.userId) && this.users.get(p.userId)?.status !== 'SUSPENDED')
      .filter((p) => p.username.startsWith(q) || fold(p.displayName).includes(fold(q)))
      .sort((a, b) => a.username.localeCompare(b.username))
      .slice(0, limit)
      .map((p) => ({ ...p }));
  }
}

export class InMemoryReferralRepository implements ReferralRepository {
  readonly rows = new Map<string, ReferralRecord>();
  clicks: InviteClickRecord[] = [];

  async hasInvitee(inviteeId: string): Promise<boolean> {
    return this.rows.has(inviteeId);
  }

  async recordClick(click: InviteClickRecord, purgeBefore: Date): Promise<void> {
    this.clicks = this.clicks.filter((c) => c.createdAt >= purgeBefore);
    this.clicks.push({ ...click });
  }

  async latestClick(networkKey: string, since: Date): Promise<InviteClickRecord | null> {
    const found = this.clicks.filter((c) => c.networkKey === networkKey && c.createdAt >= since).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return found ? { ...found } : null;
  }
  private readonly users: InMemoryUserRepository;

  constructor(users: InMemoryUserRepository) {
    this.users = users;
  }

  async create(record: ReferralRecord): Promise<boolean> {
    if (this.rows.has(record.inviteeId)) return false;
    this.rows.set(record.inviteeId, { ...record });
    return true;
  }

  async qualify(inviteeId: string, at: Date): Promise<boolean> {
    const row = this.rows.get(inviteeId);
    if (!row || row.qualifiedAt) return false;
    row.qualifiedAt = at;
    return true;
  }

  async listByInviter(inviterId: string, limit: number): Promise<ReferralRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.inviterId === inviterId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.inviteeId < b.inviteeId ? -1 : 1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async top(limit: number): Promise<{ inviterId: string; total: number; confirmed: number }[]> {
    const byInviter = new Map<string, { total: number; confirmed: number }>();
    for (const r of this.rows.values()) {
      if (this.users.users.get(r.inviteeId)?.status !== 'ACTIVE') continue;
      const acc = byInviter.get(r.inviterId) ?? { total: 0, confirmed: 0 };
      acc.total += 1;
      if (r.qualifiedAt) acc.confirmed += 1;
      byInviter.set(r.inviterId, acc);
    }
    return [...byInviter.entries()]
      .map(([inviterId, v]) => ({ inviterId, ...v }))
      .sort((a, b) => b.confirmed - a.confirmed || b.total - a.total || (a.inviterId < b.inviterId ? -1 : 1))
      .slice(0, limit);
  }
}

export class InMemoryBlockRepository implements BlockRepository {
  /** chave "blockerId>blockedId" */
  readonly rows = new Map<string, Date>();

  async add(blockerId: string, blockedId: string, createdAt: Date): Promise<void> {
    const key = `${blockerId}>${blockedId}`;
    if (!this.rows.has(key)) this.rows.set(key, createdAt);
  }

  async remove(blockerId: string, blockedId: string): Promise<boolean> {
    return this.rows.delete(`${blockerId}>${blockedId}`);
  }

  async exists(blockerId: string, blockedId: string): Promise<boolean> {
    return this.rows.has(`${blockerId}>${blockedId}`);
  }

  async existsEitherWay(a: string, b: string): Promise<boolean> {
    return this.rows.has(`${a}>${b}`) || this.rows.has(`${b}>${a}`);
  }

  async listBlockedBy(blockerId: string): Promise<string[]> {
    return [...this.rows.keys()].filter((k) => k.startsWith(`${blockerId}>`)).map((k) => k.slice(blockerId.length + 1));
  }

  async listRelatedIds(userId: string): Promise<string[]> {
    const out = new Set<string>();
    for (const key of this.rows.keys()) {
      const [blocker, blocked] = key.split('>') as [string, string];
      if (blocker === userId) out.add(blocked);
      if (blocked === userId) out.add(blocker);
    }
    return [...out];
  }
}

export class InMemoryAvailabilityRepository implements AvailabilityRepository {
  readonly rows = new Map<string, AvailabilitySlotRecord>();
  readonly sharing = new Set<string>();

  async isSharing(userId: string): Promise<boolean> {
    return this.sharing.has(userId);
  }

  async setSharing(userId: string, on: boolean): Promise<void> {
    if (on) this.sharing.add(userId);
    else this.sharing.delete(userId);
  }

  async sharingAmong(userIds: string[]): Promise<string[]> {
    return userIds.filter((id) => this.sharing.has(id));
  }

  async add(slot: AvailabilitySlotRecord): Promise<void> {
    for (const r of this.rows.values()) {
      if (r.userId === slot.userId && r.startsAt < slot.endsAt && slot.startsAt < r.endsAt) {
        throw conflict('Você já tem um horário neste período. Remova o outro antes.');
      }
    }
    this.rows.set(slot.id, { ...slot });
  }

  async delete(userId: string, slotId: string): Promise<boolean> {
    const r = this.rows.get(slotId);
    if (!r || r.userId !== userId) return false;
    return this.rows.delete(slotId);
  }

  async listForUsers(userIds: string[], from: Date, to: Date): Promise<AvailabilitySlotRecord[]> {
    const wanted = new Set(userIds);
    return [...this.rows.values()]
      .filter((r) => wanted.has(r.userId) && r.startsAt < to && from < r.endsAt)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id))
      .map((r) => ({ ...r }));
  }

  async countActive(userId: string, since: Date): Promise<number> {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.endsAt > since).length;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
const isOpen = (i: FlashInviteRecord) => i.status === 'PENDING' || i.status === 'ACCEPTED';

export class InMemoryFlashRepository implements FlashRepository {
  readonly sessions = new Map<string, FlashSessionRecord>();
  readonly invites = new Map<string, FlashInviteRecord>();
  readonly positions = new Map<string, FlashPositionRecord>();
  readonly hidden = new Map<string, FlashHiddenRecord>();
  readonly asks = new Map<string, { askerId: string; targetId: string; at: Date }>();
  readonly lists = new Map<string, FlashListRecord>();

  async listLists(ownerId: string): Promise<FlashListRecord[]> {
    return [...this.lists.values()]
      .filter((l) => l.ownerId === ownerId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((l) => ({ ...l, memberIds: [...l.memberIds] }));
  }

  async getList(id: string): Promise<FlashListRecord | undefined> {
    const l = this.lists.get(id);
    return l ? { ...l, memberIds: [...l.memberIds] } : undefined;
  }

  async saveList(list: FlashListRecord): Promise<void> {
    this.lists.set(list.id, { ...list, memberIds: [...list.memberIds] });
  }

  async deleteList(id: string): Promise<boolean> {
    return this.lists.delete(id);
  }

  async recordAsk(askerId: string, targetId: string, at: Date): Promise<void> {
    this.asks.set(`${askerId}|${targetId}`, { askerId, targetId, at });
  }

  async lastAsk(askerId: string, targetId: string): Promise<Date | undefined> {
    return this.asks.get(`${askerId}|${targetId}`)?.at;
  }

  async listAskersOf(targetId: string, since: Date): Promise<string[]> {
    return [...this.asks.values()].filter((a) => a.targetId === targetId && a.at >= since).map((a) => a.askerId);
  }

  async clearAsksFor(targetId: string): Promise<void> {
    for (const [k, a] of this.asks) if (a.targetId === targetId) this.asks.delete(k);
  }

  async listTurnedOn(since: Date, until: Date, limit: number): Promise<{ userId: string; at: Date }[]> {
    return [...this.sessions.values()]
      .filter((s) => s.startsAt >= since && s.startsAt < until)
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
      .slice(0, limit)
      .map((s) => ({ userId: s.userId, at: s.startsAt }));
  }

  private active(s: FlashSessionRecord, now: Date): boolean {
    return s.endedAt === null && s.expiresAt > now;
  }

  async findActiveSession(userId: string, now: Date): Promise<FlashSessionRecord | undefined> {
    for (const s of this.sessions.values()) if (s.userId === userId && this.active(s, now)) return { ...s };
    return undefined;
  }

  async listActiveSessions(userIds: string[], now: Date): Promise<FlashSessionRecord[]> {
    const wanted = new Set(userIds);
    return [...this.sessions.values()].filter((s) => wanted.has(s.userId) && this.active(s, now)).map((s) => ({ ...s }));
  }

  async lastSessionStart(userId: string): Promise<Date | undefined> {
    let last: Date | undefined;
    for (const s of this.sessions.values()) if (s.userId === userId && (!last || s.startsAt > last)) last = s.startsAt;
    return last;
  }

  async createSession(session: FlashSessionRecord, now: Date): Promise<void> {
    for (const s of this.sessions.values()) {
      if (s.userId !== session.userId || s.endedAt !== null) continue;
      if (s.expiresAt <= now) s.endedAt = s.expiresAt;
      else throw conflict('Seu NOW já está ligado. Desligue para recomeçar.');
    }
    this.sessions.set(session.id, { ...session, area: session.area ? { ...session.area } : null });
  }

  async setSessionNote(userId: string, now: Date, note: string | null): Promise<boolean> {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && this.active(s, now)) {
        s.note = note;
        return true;
      }
    }
    return false;
  }

  async extendSession(userId: string, now: Date, expiresAt: Date): Promise<boolean> {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && this.active(s, now)) {
        s.expiresAt = expiresAt;
        return true;
      }
    }
    return false;
  }

  async endSession(userId: string, now: Date): Promise<boolean> {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && this.active(s, now)) {
        s.endedAt = now;
        s.area = null;
        return true;
      }
    }
    return false;
  }

  private dropPositions(inviteId: string): number {
    let n = 0;
    for (const key of [...this.positions.keys()]) {
      if (key.startsWith(`${inviteId}|`)) {
        this.positions.delete(key);
        n += 1;
      }
    }
    return n;
  }

  private close(invite: FlashInviteRecord, endedAt: Date, accepted: 'ENDED' | 'EXPIRED', pending: 'CANCELED' | 'EXPIRED'): void {
    invite.status = invite.status === 'ACCEPTED' ? accepted : pending;
    invite.endedAt = endedAt;
    this.dropPositions(invite.id);
  }

  async createInvite(invite: FlashInviteRecord, now: Date): Promise<void> {
    for (const i of this.invites.values()) {
      const samePair =
        (i.fromUserId === invite.fromUserId && i.toUserId === invite.toUserId) ||
        (i.fromUserId === invite.toUserId && i.toUserId === invite.fromUserId);
      if (!samePair || !isOpen(i)) continue;
      if (i.expiresAt <= now) this.close(i, i.expiresAt, 'ENDED', 'EXPIRED');
      else throw conflict('Já existe um convite aberto entre vocês dois');
    }
    this.invites.set(invite.id, { ...invite });
  }

  async getInvite(id: string): Promise<FlashInviteRecord | undefined> {
    const i = this.invites.get(id);
    return i ? { ...i } : undefined;
  }

  async saveInvite(invite: FlashInviteRecord): Promise<void> {
    this.invites.set(invite.id, { ...invite });
    if (invite.status !== 'ACCEPTED') this.dropPositions(invite.id);
  }

  async listOpenInvitesFor(userId: string, now: Date): Promise<FlashInviteRecord[]> {
    return [...this.invites.values()]
      .filter((i) => (i.fromUserId === userId || i.toUserId === userId) && isOpen(i) && i.expiresAt > now)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((i) => ({ ...i }));
  }

  async closeOpenInvitesOf(userId: string, now: Date): Promise<number> {
    let n = 0;
    for (const i of this.invites.values()) {
      if ((i.fromUserId === userId || i.toUserId === userId) && isOpen(i)) {
        this.close(i, now, 'ENDED', 'CANCELED');
        n += 1;
      }
    }
    return n;
  }

  async closeOpenInvitesBetween(a: string, b: string, now: Date): Promise<number> {
    let n = 0;
    for (const i of this.invites.values()) {
      const pair = (i.fromUserId === a && i.toUserId === b) || (i.fromUserId === b && i.toUserId === a);
      if (pair && isOpen(i)) {
        this.close(i, now, 'ENDED', 'CANCELED');
        n += 1;
      }
    }
    return n;
  }

  async setHidden(record: FlashHiddenRecord): Promise<void> {
    const key = `${record.ownerId}|${record.otherId}`;
    if (record.hideTheirs || record.hideMine) this.hidden.set(key, { ...record });
    else this.hidden.delete(key);
  }

  async listHidden(userId: string): Promise<FlashHiddenRecord[]> {
    return [...this.hidden.values()].filter((r) => r.ownerId === userId || r.otherId === userId).map((r) => ({ ...r }));
  }

  async upsertPosition(position: FlashPositionRecord): Promise<void> {
    this.positions.set(`${position.inviteId}|${position.userId}`, { ...position });
  }

  async listPositions(inviteId: string): Promise<FlashPositionRecord[]> {
    return [...this.positions.values()].filter((p) => p.inviteId === inviteId).map((p) => ({ ...p }));
  }

  async deletePosition(inviteId: string, userId: string): Promise<void> {
    this.positions.delete(`${inviteId}|${userId}`);
  }

  async listMeetInvites(meetId: string): Promise<FlashInviteRecord[]> {
    return [...this.invites.values()]
      .filter((i) => i.meetId === meetId && isOpen(i))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((i) => ({ ...i, approvedBy: [...(i.approvedBy ?? [])] }));
  }

  async purgeExpired(now: Date): Promise<{ invites: number; positions: number; removed: number }> {
    let invites = 0;
    for (const i of this.invites.values()) {
      if (isOpen(i) && i.expiresAt <= now) {
        this.close(i, i.expiresAt, 'ENDED', 'EXPIRED');
        invites += 1;
      }
    }
    let positions = 0;
    for (const key of [...this.positions.keys()]) {
      const inviteId = key.split('|')[0] as string;
      if (this.invites.get(inviteId)?.status !== 'ACCEPTED') {
        this.positions.delete(key);
        positions += 1;
      }
    }
    let removed = 0;
    const cutoff = now.getTime() - DAY_MS;
    for (const [id, s] of this.sessions) {
      if (s.endedAt !== null || s.expiresAt <= now) {
        if ((s.endedAt ?? s.expiresAt).getTime() < cutoff) {
          this.sessions.delete(id);
          removed += 1;
        }
      }
    }
    for (const [k, a] of this.asks) {
      if (a.at.getTime() < cutoff) {
        this.asks.delete(k);
        removed += 1;
      }
    }
    for (const [id, i] of this.invites) {
      if (!isOpen(i) && i.endedAt !== null && i.endedAt.getTime() < cutoff) {
        this.invites.delete(id);
        removed += 1;
      }
    }
    return { invites, positions, removed };
  }
}

export class InMemoryFollowRepository implements FollowRepository {
  readonly rows = new Map<string, Follow>();
  private readonly blocks: BlockRepository;
  private readonly users: InMemoryUserRepository | undefined;

  /** `users` é opcional: sem ele, a busca por `query` não encontra ninguém. */
  constructor(blocks: BlockRepository, users?: InMemoryUserRepository) {
    this.blocks = blocks;
    this.users = users;
  }

  private key(followerId: string, followeeId: string): string {
    return `${followerId}>${followeeId}`;
  }

  async get(followerId: string, followeeId: string): Promise<Follow | undefined> {
    const f = this.rows.get(this.key(followerId, followeeId));
    return f ? { ...f } : undefined;
  }

  async save(follow: Follow): Promise<void> {
    const key = this.key(follow.followerId, follow.followeeId);
    const existing = this.rows.get(key);
    this.rows.set(key, { ...follow, createdAt: existing?.createdAt ?? follow.createdAt });
  }

  async delete(followerId: string, followeeId: string): Promise<boolean> {
    return this.rows.delete(this.key(followerId, followeeId));
  }

  async deleteBetween(a: string, b: string): Promise<void> {
    this.rows.delete(this.key(a, b));
    this.rows.delete(this.key(b, a));
  }

  async list(userId: string, direction: Direction, status: FollowStatus, page: Page, query?: string): Promise<Follow[]> {
    return this.matching(userId, direction, status, query)
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || x.followerId.localeCompare(y.followerId))
      .slice(page.offset, page.offset + page.limit)
      .map((f) => ({ ...f }));
  }

  async count(userId: string, direction: Direction, status: FollowStatus, query?: string): Promise<number> {
    return this.matching(userId, direction, status, query).length;
  }

  async acceptAllPending(followeeId: string): Promise<number> {
    let n = 0;
    for (const [key, f] of this.rows) {
      if (f.followeeId === followeeId && f.status === 'PENDING') {
        this.rows.set(key, { ...f, status: 'ACCEPTED' });
        n += 1;
      }
    }
    return n;
  }

  async listFriendIds(userId: string): Promise<string[]> {
    const out: string[] = [];
    for (const f of this.rows.values()) {
      if (f.followerId !== userId) continue;
      const back = this.rows.get(this.key(f.followeeId, userId));
      const blocked = await this.blocks.existsEitherWay(userId, f.followeeId);
      if (evaluateFriendship(f, back, blocked)) out.push(f.followeeId);
    }
    return out;
  }

  async listFollowingIds(userId: string): Promise<string[]> {
    const out: string[] = [];
    for (const f of this.rows.values()) {
      if (f.followerId !== userId || f.status !== 'ACCEPTED') continue;
      if (await this.blocks.existsEitherWay(userId, f.followeeId)) continue;
      out.push(f.followeeId);
    }
    return out;
  }

  private matching(userId: string, direction: Direction, status: FollowStatus, query?: string): Follow[] {
    return [...this.rows.values()].filter((f) => {
      if (f.status !== status || (direction === 'followers' ? f.followeeId !== userId : f.followerId !== userId)) return false;
      if (!query) return true;
      const p = this.users?.profiles.get(direction === 'followers' ? f.followerId : f.followeeId);
      return !!p && (p.username.startsWith(query) || p.displayName.toLowerCase().includes(query));
    });
  }
}

export class InMemoryIdentityRepository implements IdentityRepository {
  readonly rows = new Map<string, string>();
  private readonly linkedAt = new Map<string, Date>();

  async find(provider: ExternalProvider, subject: string): Promise<string | undefined> {
    return this.rows.get(`${provider}|${subject}`);
  }

  async link(provider: ExternalProvider, subject: string, userId: string, at?: Date): Promise<void> {
    const key = `${provider}|${subject}`;
    if (this.rows.has(key)) return;
    this.rows.set(key, userId);
    this.linkedAt.set(key, at ?? new Date(0));
  }

  async listForUser(userId: string): Promise<{ provider: ExternalProvider; subject: string; createdAt: Date }[]> {
    const out: { provider: ExternalProvider; subject: string; createdAt: Date }[] = [];
    for (const [key, owner] of this.rows) {
      if (owner !== userId) continue;
      const [provider, subject] = key.split('|') as [ExternalProvider, string];
      out.push({ provider, subject, createdAt: this.linkedAt.get(key) ?? new Date(0) });
    }
    return out.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async unlink(provider: ExternalProvider, userId: string): Promise<void> {
    for (const [key, owner] of [...this.rows]) {
      if (owner === userId && key.startsWith(`${provider}|`)) {
        this.rows.delete(key);
        this.linkedAt.delete(key);
      }
    }
  }
}

/** Verificador falso: o "token" é um JSON com as informações; "invalido" é recusado. */
export class FakeIdentityVerifier implements IdentityVerifier {
  providers() {
    return [{ provider: 'GOOGLE' as const, clientId: 'google-teste' }, { provider: 'APPLE' as const, clientId: 'apple-teste' }];
  }

  async verify(provider: ExternalProvider, idToken: string): Promise<IdentityClaims | undefined> {
    try {
      const v = JSON.parse(idToken) as { provider?: string; sub?: string; email?: string | null; verified?: boolean; name?: string | null; picture?: string | null };
      if (v.provider !== provider || typeof v.sub !== 'string') return undefined;
      return { subject: v.sub, email: v.email ?? null, emailVerified: v.verified === true, name: v.name ?? null, picture: v.picture ?? null };
    } catch {
      return undefined;
    }
  }
}

export class InMemoryPendingSignupRepository implements PendingSignupRepository {
  readonly rows = new Map<string, PendingSignup>();

  async find(email: string): Promise<PendingSignup | undefined> {
    const p = this.rows.get(email);
    return p ? { ...p } : undefined;
  }

  async save(pending: PendingSignup): Promise<void> {
    this.rows.set(pending.email, { ...pending });
  }

  async delete(email: string): Promise<void> {
    this.rows.delete(email);
  }

  async incrementAttempts(email: string): Promise<number | undefined> {
    const p = this.rows.get(email);
    if (!p) return undefined;
    p.attempts += 1;
    return p.attempts;
  }
}

export class InMemoryMfaRepository implements MfaRepository {
  readonly rows = new Map<string, UserMfa>();

  async find(userId: string) {
    const r = this.rows.get(userId);
    return r ? { ...r, recoveryCodeHashes: [...r.recoveryCodeHashes] } : undefined;
  }

  async save(record: UserMfa): Promise<void> {
    this.rows.set(record.userId, { ...record, recoveryCodeHashes: [...record.recoveryCodeHashes] });
  }

  async delete(userId: string): Promise<void> {
    this.rows.delete(userId);
  }

  async useStep(userId: string, step: number): Promise<boolean> {
    const r = this.rows.get(userId);
    if (!r || r.lastUsedStep >= step) return false;
    r.lastUsedStep = step;
    r.failedAttempts = 0;
    return true;
  }

  async useRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
    const r = this.rows.get(userId);
    const i = r ? r.recoveryCodeHashes.indexOf(codeHash) : -1;
    if (!r || i < 0) return false;
    r.recoveryCodeHashes.splice(i, 1);
    r.failedAttempts = 0;
    return true;
  }

  async incrementFailures(userId: string): Promise<number | undefined> {
    const r = this.rows.get(userId);
    if (!r) return undefined;
    r.failedAttempts += 1;
    return r.failedAttempts;
  }

  async lock(userId: string, until: Date): Promise<void> {
    const r = this.rows.get(userId);
    if (r) {
      r.lockedUntil = until;
      r.failedAttempts = 0;
    }
  }
}

export class InMemoryPasswordResetRepository implements PasswordResetRepository {
  readonly rows = new Map<string, PasswordReset>();

  async find(userId: string): Promise<PasswordReset | undefined> {
    const r = this.rows.get(userId);
    return r ? { ...r } : undefined;
  }

  async save(reset: PasswordReset): Promise<void> {
    this.rows.set(reset.userId, { ...reset });
  }

  async delete(userId: string): Promise<void> {
    this.rows.delete(userId);
  }

  async incrementAttempts(userId: string): Promise<number | undefined> {
    const r = this.rows.get(userId);
    if (!r) return undefined;
    r.attempts += 1;
    return r.attempts;
  }
}

export class InMemoryPhoneCodeRepository implements PhoneCodeRepository {
  readonly rows = new Map<string, PhoneCode>();

  async find(userId: string): Promise<PhoneCode | undefined> {
    const r = this.rows.get(userId);
    return r ? { ...r } : undefined;
  }

  async save(code: PhoneCode): Promise<void> {
    this.rows.set(code.userId, { ...code });
  }

  async delete(userId: string): Promise<void> {
    this.rows.delete(userId);
  }

  async incrementAttempts(userId: string): Promise<number | undefined> {
    const r = this.rows.get(userId);
    if (!r) return undefined;
    r.attempts += 1;
    return r.attempts;
  }
}

/** SMS de mentira: guarda o que seria enviado. `failNext` simula falha do provedor. */
export class FakeSmsSender implements SmsSender {
  readonly sent: { to: string; code: string; purpose: 'LOGIN' | 'VERIFY'; expiresInMinutes: number }[] = [];
  failNext = false;

  async sendCode(input: { to: string; code: string; purpose: 'LOGIN' | 'VERIFY'; expiresInMinutes: number }): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('falha simulada no envio de SMS');
    }
    this.sent.push({ ...input });
  }

  lastCodeFor(phone: string): string {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) if (this.sent[i]!.to === phone) return this.sent[i]!.code;
    return '';
  }
}

export class InMemorySearchSignalRepository implements SearchSignalRepository {
  readonly rows: SearchSignalRecord[] = [];

  async add(record: SearchSignalRecord): Promise<void> {
    this.rows.push({ ...record, tasteIds: [...record.tasteIds], genres: [...record.genres] });
  }

  async listByUser(userId: string, since: Date, limit: number): Promise<SearchSignalRecord[]> {
    return this.rows
      .filter((r) => r.userId === userId && r.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async deleteByUser(userId: string): Promise<number> {
    return this.removeWhere((r) => r.userId === userId);
  }

  async deleteOlderThan(userId: string, before: Date): Promise<number> {
    return this.removeWhere((r) => r.userId === userId && r.createdAt < before);
  }

  private removeWhere(test: (r: SearchSignalRecord) => boolean): number {
    const keep = this.rows.filter((r) => !test(r));
    const removed = this.rows.length - keep.length;
    this.rows.splice(0, this.rows.length, ...keep);
    return removed;
  }
}

export class InMemoryDwellRepository implements DwellRepository {
  readonly rows: DwellRecord[] = [];

  async addMany(records: DwellRecord[]): Promise<void> {
    for (const r of records) this.rows.push({ ...r });
  }

  async listByUser(userId: string, since: Date, limit: number): Promise<DwellRecord[]> {
    return this.rows
      .filter((r) => r.userId === userId && r.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async listAllSince(since: Date, limit: number): Promise<DwellRecord[]> {
    return this.rows
      .filter((r) => r.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async deleteByUser(userId: string): Promise<number> {
    return this.removeWhere((r) => r.userId === userId);
  }

  async deleteOlderThan(userId: string, before: Date): Promise<number> {
    return this.removeWhere((r) => r.userId === userId && r.createdAt < before);
  }

  private removeWhere(test: (r: DwellRecord) => boolean): number {
    const keep = this.rows.filter((r) => !test(r));
    const removed = this.rows.length - keep.length;
    this.rows.length = 0;
    this.rows.push(...keep);
    return removed;
  }
}

export class InMemoryCloakroomRepository implements CloakroomRepository {
  readonly settings = new Map<string, CloakroomSettingRecord>();
  readonly tickets = new Map<string, CloakroomTicketRecord>();

  async findSetting(placeEventId: string) {
    const s = this.settings.get(placeEventId);
    return s ? { ...s } : undefined;
  }

  async saveSetting(setting: CloakroomSettingRecord): Promise<void> {
    this.settings.set(setting.placeEventId, { ...setting });
  }

  async createTicket(ticket: Omit<CloakroomTicketRecord, 'number'>): Promise<CloakroomTicketRecord> {
    const number = [...this.tickets.values()].filter((t) => t.placeEventId === ticket.placeEventId).length + 1;
    const row = { ...ticket, number };
    this.tickets.set(row.id, row);
    return { ...row };
  }

  async findTicket(id: string) {
    const t = this.tickets.get(id);
    return t ? { ...t } : undefined;
  }

  async findTicketByCode(placeEventId: string, code: string) {
    const t = [...this.tickets.values()].find((x) => x.placeEventId === placeEventId && x.code === code);
    return t ? { ...t } : undefined;
  }

  async updateTicket(ticket: CloakroomTicketRecord): Promise<void> {
    this.tickets.set(ticket.id, { ...ticket });
  }

  async findTicketByChargeId(chargeId: string) {
    const t = [...this.tickets.values()].find((x) => x.chargeId === chargeId);
    return t ? { ...t } : undefined;
  }

  async markPaid(id: string, paidAt: Date): Promise<boolean> {
    const t = this.tickets.get(id);
    if (!t || t.paymentStatus === 'PAID') return false;
    this.tickets.set(id, { ...t, paymentStatus: 'PAID', paidAt });
    return true;
  }

  async listByEvent(placeEventId: string) {
    return [...this.tickets.values()].filter((t) => t.placeEventId === placeEventId).sort((a, b) => b.number - a.number).map((t) => ({ ...t }));
  }

  async listByUser(userId: string, placeEventId?: string) {
    return [...this.tickets.values()]
      .filter((t) => t.userId === userId && (placeEventId === undefined || t.placeEventId === placeEventId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.number - a.number)
      .map((t) => ({ ...t }));
  }
}

export class InMemoryConsentRepository implements ConsentRepository {
  readonly rows: ConsentEventRecord[] = [];

  async add(event: ConsentEventRecord): Promise<void> {
    this.rows.push({ ...event });
  }

  async listByUser(userId: string, limit: number): Promise<ConsentEventRecord[]> {
    return this.rows
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.userId === userId)
      .sort((a, b) => b.r.at.getTime() - a.r.at.getTime() || b.i - a.i)
      .slice(0, limit)
      .map(({ r }) => ({ ...r }));
  }
}

export class InMemoryRegionRepository implements RegionRepository {
  readonly rows = new Map<string, RegionRecord>();

  async find(userId: string): Promise<RegionRecord | undefined> {
    const r = this.rows.get(userId);
    return r ? { ...r } : undefined;
  }

  async upsert(region: RegionRecord): Promise<void> {
    this.rows.set(region.userId, { ...region });
  }

  async delete(userId: string): Promise<boolean> {
    return this.rows.delete(userId);
  }

  async listInBox(box: { minLat: number; maxLat: number; minLng: number; maxLng: number }, limit: number): Promise<RegionRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.lat >= box.minLat && r.lat <= box.maxLat && r.lng >= box.minLng && r.lng <= box.maxLng)
      .sort((a, b) => (a.userId < b.userId ? -1 : 1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}

export class InMemoryOfferRepository implements OfferRepository {
  readonly rows = new Map<string, VenueOfferRecord>();

  private static isActive(o: VenueOfferRecord, now: Date): boolean {
    return o.endedAt === null && o.startsAt.getTime() <= now.getTime() && o.endsAt.getTime() > now.getTime();
  }

  async create(offer: VenueOfferRecord, now: Date): Promise<void> {
    if ([...this.rows.values()].some((o) => o.venueId === offer.venueId && InMemoryOfferRepository.isActive(o, now))) throw conflict('Este local já tem uma oferta no ar.');
    this.rows.set(offer.id, { ...offer });
  }

  async find(id: string): Promise<VenueOfferRecord | undefined> {
    const r = this.rows.get(id);
    return r ? { ...r } : undefined;
  }

  async listByVenue(venueId: string, limit: number): Promise<VenueOfferRecord[]> {
    return [...this.rows.values()]
      .filter((o) => o.venueId === venueId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((o) => ({ ...o }));
  }

  async findActiveByVenue(venueId: string, now: Date): Promise<VenueOfferRecord | undefined> {
    const r = [...this.rows.values()].find((o) => o.venueId === venueId && InMemoryOfferRepository.isActive(o, now));
    return r ? { ...r } : undefined;
  }

  async countSince(venueId: string, since: Date): Promise<number> {
    return [...this.rows.values()].filter((o) => o.venueId === venueId && o.createdAt.getTime() >= since.getTime()).length;
  }

  async end(id: string, now: Date): Promise<boolean> {
    const r = this.rows.get(id);
    if (!r || !InMemoryOfferRepository.isActive(r, now)) return false;
    r.endedAt = now;
    return true;
  }

  async listActive(now: Date): Promise<VenueOfferRecord[]> {
    return [...this.rows.values()].filter((o) => InMemoryOfferRepository.isActive(o, now)).map((o) => ({ ...o }));
  }
}

export class InMemoryBoostRepository implements BoostRepository {
  readonly rows = new Map<string, BoostRecord>();

  async create(boost: BoostRecord): Promise<void> {
    this.rows.set(boost.id, { ...boost });
  }

  async find(id: string): Promise<BoostRecord | undefined> {
    const r = this.rows.get(id);
    return r ? { ...r } : undefined;
  }

  async findByChargeId(chargeId: string): Promise<BoostRecord | undefined> {
    const r = [...this.rows.values()].find((b) => b.chargeId === chargeId);
    return r ? { ...r } : undefined;
  }

  async listByVenue(venueId: string): Promise<BoostRecord[]> {
    return [...this.rows.values()]
      .filter((b) => b.venueId === venueId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .map((b) => ({ ...b }));
  }

  async markPaid(id: string, paid: { paidAt: Date; startsAt: Date; endsAt: Date; chargeId?: string }): Promise<boolean> {
    const r = this.rows.get(id);
    if (!r || r.status !== 'PENDING_PAYMENT') return false;
    // A cobrança é única: o mesmo recibo da loja não paga dois pedidos.
    if (paid.chargeId !== undefined && [...this.rows.values()].some((b) => b.id !== id && b.chargeId === paid.chargeId)) return false;
    Object.assign(r, { status: 'PAID', paidAt: paid.paidAt, startsAt: paid.startsAt, endsAt: paid.endsAt, payCode: null, payUrl: null, ...(paid.chargeId === undefined ? {} : { chargeId: paid.chargeId }) });
    return true;
  }

  async transition(id: string, from: BoostStatus[], to: BoostStatus): Promise<boolean> {
    const r = this.rows.get(id);
    if (!r || !from.includes(r.status)) return false;
    r.status = to;
    return true;
  }

  async listActive(now: Date): Promise<BoostRecord[]> {
    return [...this.rows.values()]
      .filter((b) => b.status === 'PAID' && b.startsAt !== null && b.endsAt !== null && b.startsAt.getTime() <= now.getTime() && b.endsAt.getTime() > now.getTime())
      .map((b) => ({ ...b }));
  }
}

/** Contadores do relatório do anúncio, em memória. */
export class InMemoryBoostStatsRepository implements BoostStatsRepository {
  readonly stats = new Map<string, BoostStatRow>();
  readonly seen = new Set<string>();

  async countOnce(entry: { boostId: string; day: string; kind: BoostStatKind; placement: BoostPlacement; viewerKey: string }): Promise<boolean> {
    const seenKey = `${entry.boostId}|${entry.day}|${entry.kind}|${entry.viewerKey}`;
    if (this.seen.has(seenKey)) return false;
    this.seen.add(seenKey);
    const statKey = `${entry.boostId}|${entry.day}|${entry.placement}|${entry.kind}`;
    const row = this.stats.get(statKey) ?? { boostId: entry.boostId, day: entry.day, placement: entry.placement, kind: entry.kind, count: 0 };
    row.count += 1;
    this.stats.set(statKey, row);
    return true;
  }

  async wasCounted(entry: { boostId: string; day: string; kind: BoostStatKind; viewerKey: string }): Promise<boolean> {
    return this.seen.has(`${entry.boostId}|${entry.day}|${entry.kind}|${entry.viewerKey}`);
  }

  async listByBoost(boostId: string): Promise<BoostStatRow[]> {
    return [...this.stats.values()]
      .filter((r) => r.boostId === boostId)
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.placement < b.placement ? -1 : a.placement > b.placement ? 1 : a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0))
      .map((r) => ({ ...r }));
  }

  async purgeSeenBefore(day: string): Promise<number> {
    let removed = 0;
    for (const k of [...this.seen]) {
      if (k.split('|')[1]! < day) {
        this.seen.delete(k);
        removed += 1;
      }
    }
    return removed;
  }
}

/** Provedor de pagamento de mentira: guarda as cobranças e aceita avisos com um “segredo” combinado. */
export class FakePaymentGateway implements PaymentGateway {
  provider: 'sandbox' | 'stripe' | 'none' = 'stripe';
  readonly sandbox: boolean;
  readonly charges: { chargeId: string; reference: string; amountCents: number; description: string; returnPath?: string }[] = [];
  failNext = false;
  static readonly SECRET = 'segredo-de-teste';

  constructor(sandbox = true) {
    this.sandbox = sandbox;
  }

  async createCharge(input: { reference: string; amountCents: number; description: string; returnPath?: string }): Promise<PaymentCharge> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('provedor fora do ar');
    }
    const chargeId = `ch_${this.charges.length + 1}`;
    this.charges.push({ chargeId, ...input });
    return { chargeId, pixCode: `PIX-${chargeId}`, checkoutUrl: null };
  }

  async parseWebhook(headers: Record<string, string | undefined>, rawBody: string): Promise<{ chargeId: string; paid: boolean; amountCents?: number } | undefined> {
    if (headers['x-signature'] !== FakePaymentGateway.SECRET) return undefined;
    try {
      const body = JSON.parse(rawBody) as { chargeId?: unknown; status?: unknown; amountCents?: unknown };
      if (typeof body.chargeId !== 'string') return undefined;
      return { chargeId: body.chargeId, paid: body.status === 'paid', ...(typeof body.amountCents === 'number' ? { amountCents: body.amountCents } : {}) };
    } catch {
      return undefined;
    }
  }
}

export class InMemoryAppSettingsRepository implements AppSettingsRepository {
  readonly rows = new Map<string, AppSettingRecord>();

  async get(key: string): Promise<AppSettingRecord | undefined> {
    const r = this.rows.get(key);
    return r ? { ...r } : undefined;
  }

  async set(setting: AppSettingRecord): Promise<void> {
    this.rows.set(setting.key, { ...setting });
  }
}

/** Loja de mentira: reconhece recibos no formato `produto|transação|ativo` que o teste monta. */
export class FakeStoreVerifier implements StorePurchaseVerifier {
  readonly calls: { store: string; receipt: string }[] = [];

  static receipt(productId: string, transactionId: string, active = true): string {
    return `${productId}|${transactionId}|${active ? 'ativo' : 'devolvido'}`;
  }

  async verify(input: { store: StoreName; receipt: string }): Promise<VerifiedStorePurchase | undefined> {
    this.calls.push({ ...input });
    const [productId, transactionId, state] = input.receipt.split('|');
    if (!productId || !transactionId || (state !== 'ativo' && state !== 'devolvido')) return undefined;
    return { productId, transactionId, active: state === 'ativo' };
  }
}

/** Guarda os e-mails "enviados" para os testes lerem o código. */
export class FakeEmailSender implements EmailSender {
  readonly sent: { to: string; code: string; expiresInMinutes: number }[] = [];
  readonly sentReset: { to: string; code: string; expiresInMinutes: number }[] = [];
  readonly welcomes: { to: string; username: string }[] = [];
  readonly deletions: { to: string; username: string }[] = [];
  failNext = false;
  /** Faz as boas-vindas e o aviso de conta apagada falharem (o cadastro e a exclusão têm que seguir mesmo assim). */
  failNotices = false;

  async sendWelcome(input: { to: string; username: string }): Promise<void> {
    if (this.failNotices) throw new Error('falha simulada no envio de e-mail');
    this.welcomes.push({ ...input });
  }

  async sendAccountDeleted(input: { to: string; username: string }): Promise<void> {
    if (this.failNotices) throw new Error('falha simulada no envio de e-mail');
    this.deletions.push({ ...input });
  }

  async sendPasswordResetCode(input: { to: string; code: string; expiresInMinutes: number }): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('falha simulada no envio de e-mail');
    }
    this.sentReset.push({ ...input });
  }

  lastResetCodeFor(email: string): string {
    for (let i = this.sentReset.length - 1; i >= 0; i -= 1) if (this.sentReset[i]!.to === email) return this.sentReset[i]!.code;
    return '';
  }

  async sendSignupCode(input: { to: string; code: string; expiresInMinutes: number }): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('falha simulada no envio de e-mail');
    }
    this.sent.push({ ...input });
  }

  lastCodeFor(email: string): string {
    for (let i = this.sent.length - 1; i >= 0; i -= 1) {
      const m = this.sent[i]!;
      if (m.to === email) return m.code;
    }
    throw new Error(`nenhum e-mail enviado para ${email}`);
  }
}

/** Relógio controlável: cada chamada a tick() avança o tempo. */
export class FakeClock implements Clock {
  private current: number;

  constructor(startIso = '2026-10-13T12:00:00.000Z') {
    this.current = Date.parse(startIso);
  }

  now(): Date {
    return new Date(this.current);
  }

  tick(ms = 1000): void {
    this.current += ms;
  }
}

export class SequentialIds implements IdGenerator {
  private n = 0;

  next(): string {
    this.n += 1;
    return `id-${this.n}`;
  }
}

export class InMemoryConversationRepository implements ConversationRepository {
  readonly conversations = new Map<string, ConversationRecord>();
  readonly participants = new Map<string, Map<string, Date | null>>();
  readonly cleared = new Map<string, Date>();
  readonly reports = new Map<string, ConversationReportRecord>();
  readonly messages: MessageRecord[] = [];
  readonly prefs = new Map<string, ConversationPrefsRecord>();
  readonly reactions = new Map<string, MessageReactionRecord>();
  readonly audioPlays = new Map<string, { messageId: string; userId: string; playedAt: Date }>();
  private medias = new Map<string, { mime: string; data: Uint8Array }>();

  async getOrCreateDirect(a: string, b: string, id: string, now: Date): Promise<ConversationRecord> {
    const directKey = a < b ? `${a}:${b}` : `${b}:${a}`;
    for (const c of this.conversations.values()) if (c.directKey === directKey) return { ...c };
    const record: ConversationRecord = { id, type: 'DIRECT', directKey, name: null, ownerId: null, imageUrl: null, createdAt: now };
    this.conversations.set(id, record);
    this.participants.set(id, new Map([[a, null], [b, null]]));
    return { ...record };
  }

  async findById(id: string): Promise<ConversationRecord | undefined> {
    const c = this.conversations.get(id);
    return c ? { ...c } : undefined;
  }

  readonly openDms = new Set<string>();

  async getOrCreateVenueDirect(venueId: string, customerId: string, ownerId: string, id: string, now: Date): Promise<ConversationRecord> {
    const directKey = `venue:${venueId}:${customerId}`;
    let record = [...this.conversations.values()].find((c) => c.directKey === directKey);
    if (!record) {
      record = { id, type: 'DIRECT', directKey, name: null, ownerId: null, imageUrl: null, venueId, createdAt: now };
      this.conversations.set(id, record);
      this.participants.set(id, new Map([[customerId, null], [ownerId, null]]));
    }
    const p = this.participants.get(record.id)!;
    for (const u of [...p.keys()]) if (u !== customerId && u !== ownerId) p.delete(u);
    if (!p.has(ownerId)) p.set(ownerId, null);
    return { ...record };
  }

  async findDirect(a: string, b: string): Promise<ConversationRecord | undefined> {
    const directKey = a < b ? `${a}:${b}` : `${b}:${a}`;
    for (const c of this.conversations.values()) if (c.directKey === directKey) return { ...c };
    return undefined;
  }

  async setRequest(conversationId: string, patch: { requestToId?: string | null; requestDeclinedAt?: Date | null; acceptedAt?: Date | null }): Promise<void> {
    const c = this.conversations.get(conversationId);
    if (!c || c.type !== 'DIRECT') return;
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (c as unknown as Record<string, unknown>)[k] = v;
  }

  async getOpenDms(userId: string): Promise<boolean> {
    return this.openDms.has(userId);
  }

  async setOpenDms(userId: string, on: boolean): Promise<void> {
    if (on) this.openDms.add(userId);
    else this.openDms.delete(userId);
  }

  readonly hiddenOnline = new Set<string>();

  async getShowOnline(userId: string): Promise<boolean> {
    return !this.hiddenOnline.has(userId);
  }

  async setShowOnline(userId: string, on: boolean): Promise<void> {
    if (on) this.hiddenOnline.delete(userId);
    else this.hiddenOnline.add(userId);
  }

  async listHiddenOnline(userIds: readonly string[]): Promise<string[]> {
    return userIds.filter((id) => this.hiddenOnline.has(id));
  }

  async participantIds(conversationId: string): Promise<string[] | undefined> {
    const p = this.participants.get(conversationId);
    return p ? [...p.keys()] : undefined;
  }

  async createGroup(input: { id: string; name: string; ownerId: string; now: Date; eventPostId?: string; community?: boolean }): Promise<ConversationRecord> {
    const record: ConversationRecord = { id: input.id, type: 'GROUP', directKey: null, name: input.name, ownerId: input.ownerId, imageUrl: null, eventPostId: input.eventPostId ?? null, community: input.community === true, createdAt: input.now };
    this.conversations.set(input.id, record);
    this.participants.set(input.id, new Map([[input.ownerId, null]]));
    return { ...record };
  }

  /** Convites pendentes de grupo de amigos: `conversa|pessoa`. */
  readonly groupInvites = new Map<string, GroupInviteRecord>();

  async addGroupInvite(conversationId: string, userId: string, invitedById: string, now: Date, shareHistory: boolean): Promise<boolean> {
    const key = `${conversationId}|${userId}`;
    if (this.groupInvites.has(key) || !this.conversations.has(conversationId)) return false;
    this.groupInvites.set(key, { conversationId, userId, invitedById, shareHistory, createdAt: now });
    return true;
  }

  async removeGroupInvite(conversationId: string, userId: string): Promise<boolean> {
    return this.groupInvites.delete(`${conversationId}|${userId}`);
  }

  async listGroupInvites(conversationId: string): Promise<GroupInviteRecord[]> {
    return [...this.groupInvites.values()].filter((i) => i.conversationId === conversationId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((i) => ({ ...i }));
  }

  async listGroupInvitesForUser(userId: string): Promise<GroupInviteRecord[]> {
    return [...this.groupInvites.values()].filter((i) => i.userId === userId && this.conversations.has(i.conversationId)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((i) => ({ ...i }));
  }

  async groupIdsForEventPost(postId: string): Promise<string[]> {
    return [...this.conversations.values()].filter((c) => c.type === 'GROUP' && c.eventPostId === postId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((c) => c.id);
  }

  async addParticipant(conversationId: string, userId: string, now: Date): Promise<void> {
    const p = this.participants.get(conversationId);
    if (p && !p.has(userId)) p.set(userId, null);
    if (p) this.former.delete(`${conversationId}|${userId}`);
    void now;
  }

  private readonly groupAdmins = new Map<string, Set<string>>();
  /** Quem saiu do grupo guardando o histórico: `conversa|pessoa` → quando saiu (e até quando lia). */
  readonly former = new Map<string, { at: Date; lastRead: Date | null }>();

  async markLeft(conversationId: string, userId: string, at: Date): Promise<void> {
    const p = this.participants.get(conversationId);
    if (!p?.has(userId)) return;
    this.former.set(`${conversationId}|${userId}`, { at, lastRead: p.get(userId) ?? null });
    p.delete(userId);
    this.groupAdmins.get(conversationId)?.delete(userId);
  }

  async leftAt(conversationId: string, userId: string): Promise<Date | null> {
    return this.former.get(`${conversationId}|${userId}`)?.at ?? null;
  }

  async forget(conversationId: string, userId: string): Promise<void> {
    const key = `${conversationId}|${userId}`;
    if (!this.former.delete(key)) return;
    this.cleared.delete(key);
    this.prefs.delete(key);
    const stillThere = (this.participants.get(conversationId)?.size ?? 0) > 0 || [...this.former.keys()].some((k) => k.startsWith(`${conversationId}|`));
    if (!stillThere) await this.deleteGroup(conversationId);
  }

  async removeParticipant(conversationId: string, userId: string): Promise<void> {
    this.participants.get(conversationId)?.delete(userId);
    this.groupAdmins.get(conversationId)?.delete(userId);
    // Como no banco: a linha de quem participa some, e com ela o "limpar conversa".
    this.cleared.delete(`${conversationId}|${userId}`);
  }

  async deleteGroup(conversationId: string): Promise<void> {
    const c = this.conversations.get(conversationId);
    if (!c || c.type !== 'GROUP') return;
    this.conversations.delete(conversationId);
    this.participants.delete(conversationId);
    this.groupAdmins.delete(conversationId);
    for (const key of [...this.groupInvites.keys()]) if (key.startsWith(`${conversationId}|`)) this.groupInvites.delete(key);
    for (const key of [...this.former.keys()]) if (key.startsWith(`${conversationId}|`)) this.former.delete(key);
    for (let i = this.messages.length - 1; i >= 0; i--) if (this.messages[i]!.conversationId === conversationId) this.messages.splice(i, 1);
    for (const key of [...this.cleared.keys()]) if (key.startsWith(`${conversationId}|`)) this.cleared.delete(key);
    for (const key of [...this.prefs.keys()]) if (key.startsWith(`${conversationId}|`)) this.prefs.delete(key);
  }

  async adminIds(conversationId: string): Promise<string[]> {
    return [...(this.groupAdmins.get(conversationId) ?? [])];
  }

  async setAdmin(conversationId: string, userId: string, admin: boolean): Promise<void> {
    const c = this.conversations.get(conversationId);
    if (!c || c.type !== 'GROUP' || c.ownerId === userId || !this.participants.get(conversationId)?.has(userId)) return;
    const set = this.groupAdmins.get(conversationId) ?? new Set<string>();
    if (admin) set.add(userId);
    else set.delete(userId);
    this.groupAdmins.set(conversationId, set);
  }

  async updateGroup(conversationId: string, patch: { name?: string; imageUrl?: string | null; ownerId?: string }): Promise<void> {
    const c = this.conversations.get(conversationId);
    if (!c || c.type !== 'GROUP') return;
    if (patch.name !== undefined) c.name = patch.name;
    if (patch.imageUrl !== undefined) c.imageUrl = patch.imageUrl;
    if (patch.ownerId !== undefined) {
      c.ownerId = patch.ownerId;
      this.groupAdmins.get(conversationId)?.delete(patch.ownerId);
    }
  }

  async listForUser(userId: string, hiddenSenderIds: readonly string[] = []): Promise<ConversationSummaryRecord[]> {
    const out: ConversationSummaryRecord[] = [];
    for (const [id, p] of this.participants) {
      if (!p.has(userId)) continue;
      const clearedAt = this.cleared.get(`${id}|${userId}`) ?? null;
      const msgs = this.messages.filter((m) => m.conversationId === id && !hiddenSenderIds.includes(m.senderId) && (clearedAt === null || m.createdAt > clearedAt));
      const lastRead = p.get(userId) ?? null;
      const unread = msgs.filter((m) => m.senderId !== userId && (lastRead === null || m.createdAt > lastRead)).length;
      const pref = this.prefs.get(`${id}|${userId}`);
      out.push({ conversation: { ...this.conversations.get(id)! }, participantIds: [...p.keys()], lastMessage: msgs.at(-1) ?? null, unread, pinnedAt: pref?.pinnedAt ?? null, muted: pref?.muted ?? false, archivedAt: pref?.archivedAt ?? null, clearedAt });
    }
    for (const [key, left] of this.former) {
      const [id, who] = key.split('|') as [string, string];
      if (who !== userId || !this.conversations.has(id)) continue;
      const clearedAt = this.cleared.get(key) ?? null;
      const msgs = this.messages.filter((m) => m.conversationId === id && m.createdAt <= left.at && !hiddenSenderIds.includes(m.senderId) && (clearedAt === null || m.createdAt > clearedAt));
      const unread = msgs.filter((m) => m.senderId !== userId && (left.lastRead === null || m.createdAt > left.lastRead)).length;
      const pref = this.prefs.get(key);
      out.push({ conversation: { ...this.conversations.get(id)! }, participantIds: [...(this.participants.get(id)?.keys() ?? [])], lastMessage: msgs.at(-1) ?? null, unread, pinnedAt: pref?.pinnedAt ?? null, muted: pref?.muted ?? false, archivedAt: pref?.archivedAt ?? null, clearedAt, leftAt: left.at });
    }
    const stamp = (s: ConversationSummaryRecord) => (s.lastMessage ?? s.conversation).createdAt.getTime();
    return out.sort((a, b) => stamp(b) - stamp(a));
  }

  private audios = new Map<string, { mime: string; data: Uint8Array }>();

  async addMessage(message: MessageRecord, attachment?: { mime: string; data: Uint8Array }): Promise<void> {
    this.messages.push({ ...message });
    if (!attachment) return;
    const copy = { mime: attachment.mime, data: new Uint8Array(attachment.data) };
    if (message.kind === 'AUDIO') this.audios.set(message.id, copy);
    else this.medias.set(message.id, copy);
  }

  async findMedia(messageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    const a = this.medias.get(messageId);
    return a ? { mime: a.mime, data: new Uint8Array(a.data) } : undefined;
  }

  async softDeleteMessage(messageId: string, at: Date): Promise<boolean> {
    const m = this.messages.find((x) => x.id === messageId);
    if (!m || m.deletedAt) return false;
    m.deletedAt = at;
    m.body = DELETED_BODY;
    this.audios.delete(messageId);
    this.medias.delete(messageId);
    for (const key of [...this.reactions.keys()]) if (key.startsWith(`${messageId}|`)) this.reactions.delete(key);
    return true;
  }

  async markAudioPlayed(messageId: string, userId: string, at: Date): Promise<void> {
    const key = `${messageId}|${userId}`;
    if (!this.audioPlays.has(key)) this.audioPlays.set(key, { messageId, userId, playedAt: at });
  }

  async listAudioPlays(messageIds: readonly string[]): Promise<{ messageId: string; userId: string }[]> {
    const wanted = new Set(messageIds);
    return [...this.audioPlays.values()].filter((p) => wanted.has(p.messageId)).map((p) => ({ messageId: p.messageId, userId: p.userId }));
  }

  async setReaction(messageId: string, userId: string, emoji: string | null, at: Date): Promise<void> {
    void at;
    const key = `${messageId}|${userId}`;
    if (emoji === null) this.reactions.delete(key);
    else this.reactions.set(key, { messageId, userId, emoji });
  }

  async listReactions(messageIds: readonly string[]): Promise<MessageReactionRecord[]> {
    const wanted = new Set(messageIds);
    return [...this.reactions.values()].filter((r) => wanted.has(r.messageId)).map((r) => ({ ...r })).sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  }

  async setPrefs(conversationId: string, userId: string, patch: { pinnedAt?: Date | null; muted?: boolean; color?: string | null; archivedAt?: Date | null }): Promise<void> {
    if (!this.participants.get(conversationId)?.has(userId)) return;
    const key = `${conversationId}|${userId}`;
    const current = this.prefs.get(key) ?? { pinnedAt: null, muted: false, color: null, archivedAt: null };
    this.prefs.set(key, { pinnedAt: patch.pinnedAt === undefined ? current.pinnedAt : patch.pinnedAt, muted: patch.muted ?? current.muted, color: patch.color === undefined ? current.color : patch.color, archivedAt: patch.archivedAt === undefined ? current.archivedAt : patch.archivedAt });
  }

  async getPrefs(conversationId: string, userId: string): Promise<ConversationPrefsRecord> {
    return { ...(this.prefs.get(`${conversationId}|${userId}`) ?? { pinnedAt: null, muted: false, color: null, archivedAt: null }) };
  }

  async countPinned(userId: string): Promise<number> {
    return [...this.prefs.entries()].filter(([key, v]) => key.endsWith(`|${userId}`) && v.pinnedAt !== null && this.participants.get(key.split('|')[0] as string)?.has(userId)).length;
  }

  async listCommunityIds(): Promise<string[]> {
    return [...this.conversations.values()].filter((c) => c.type === 'GROUP' && c.community === true).map((c) => c.id);
  }

  async mutedUserIds(conversationId: string): Promise<string[]> {
    return [...this.prefs.entries()].filter(([key, v]) => key.startsWith(`${conversationId}|`) && v.muted).map(([key]) => key.split('|')[1] as string);
  }

  async findAudio(messageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    const a = this.audios.get(messageId);
    return a ? { mime: a.mime, data: new Uint8Array(a.data) } : undefined;
  }

  async findMessage(id: string): Promise<MessageRecord | undefined> {
    const m = this.messages.find((x) => x.id === id);
    return m ? { ...m } : undefined;
  }

  async withdrawSuggestion(messageId: string, at: Date): Promise<boolean> {
    const m = this.messages.find((x) => x.id === messageId);
    if (!m || m.kind !== 'SUGGESTION' || (m.response !== null && m.response !== 'ACCEPTED')) return false;
    m.response = 'CANCELED';
    m.respondedAt = at;
    return true;
  }

  async clearSuggestionResponse(messageId: string, expected: SuggestionResponse): Promise<boolean> {
    const m = this.messages.find((x) => x.id === messageId);
    if (!m || m.kind !== 'SUGGESTION' || m.response !== expected) return false;
    m.response = null;
    m.respondedAt = null;
    return true;
  }

  async setSuggestionResponse(messageId: string, response: SuggestionResponse, at: Date): Promise<boolean> {
    const m = this.messages.find((x) => x.id === messageId);
    if (!m || m.kind !== 'SUGGESTION' || m.response !== null) return false;
    m.response = response;
    m.respondedAt = at;
    return true;
  }

  async listMessages(conversationId: string, limit: number, before?: Date, excludeSenderIds: readonly string[] = [], after?: Date): Promise<MessageRecord[]> {
    const all = this.messages.filter((m) => m.conversationId === conversationId && (before === undefined || m.createdAt < before) && (after === undefined || m.createdAt > after) && !excludeSenderIds.includes(m.senderId));
    return all.slice(Math.max(0, all.length - limit)).map((m) => ({ ...m }));
  }

  async listMessagesAfter(conversationId: string, limit: number, after: Date): Promise<MessageRecord[]> {
    return this.messages.filter((m) => m.conversationId === conversationId && m.createdAt > after).slice(0, limit).map((m) => ({ ...m }));
  }

  async setCleared(conversationId: string, userId: string, at: Date): Promise<void> {
    if (this.participants.get(conversationId)?.has(userId)) this.cleared.set(`${conversationId}|${userId}`, at);
  }

  async getCleared(conversationId: string, userId: string): Promise<Date | null> {
    return this.cleared.get(`${conversationId}|${userId}`) ?? null;
  }

  async addReport(report: ConversationReportRecord): Promise<void> {
    const key = `${report.conversationId}|${report.reporterId}|${report.messageId ?? ''}`;
    const previous = this.reports.get(key);
    this.reports.set(key, previous ? { ...report, id: previous.id, createdAt: previous.createdAt, resolvedAt: null, resolvedBy: null, resolution: null, resolutionNote: null } : { ...report });
  }

  async listShared(conversationId: string, limit: number, excludeSenderIds: readonly string[] = [], after?: Date): Promise<MessageRecord[]> {
    return this.messages
      .filter((m) => m.conversationId === conversationId && !excludeSenderIds.includes(m.senderId) && (after === undefined || m.createdAt > after) && !m.deletedAt && (m.kind === 'AUDIO' || m.kind === 'IMAGE' || m.kind === 'VIDEO' || (m.kind === 'TEXT' && /https?:\/\//i.test(m.body))))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((m) => ({ ...m }));
  }

  async listReads(conversationId: string): Promise<{ userId: string; lastReadAt: Date | null }[]> {
    return [...(this.participants.get(conversationId) ?? new Map<string, Date | null>())].map(([userId, lastReadAt]) => ({ userId, lastReadAt }));
  }

  async markRead(conversationId: string, userId: string, now: Date): Promise<void> {
    const p = this.participants.get(conversationId);
    if (p?.has(userId)) p.set(userId, now);
  }

  async directActivity(userId: string, since: Date, limit: number): Promise<DirectActivityRow[]> {
    const rows: DirectActivityRow[] = [];
    for (const m of this.messages) {
      if (m.createdAt < since || m.deletedAt || m.kind === 'SYSTEM') continue;
      const conversation = this.conversations.get(m.conversationId);
      const people = this.participants.get(m.conversationId);
      if (!conversation || conversation.type !== 'DIRECT' || !people?.has(userId)) continue;
      const otherId = [...people.keys()].find((id) => id !== userId);
      if (otherId) rows.push({ otherId, at: m.createdAt, mine: m.senderId === userId });
    }
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async countSentSince(userId: string, since: Date): Promise<number> {
    return this.messages.filter((m) => m.senderId === userId && m.createdAt >= since).length;
  }

  async hasPostEventAccess(userId: string, postId: string): Promise<boolean> {
    return this.messages.some((m) => m.postEventId === postId && this.participants.get(m.conversationId)?.has(userId));
  }

  async postEventConversationIds(postId: string, senderId: string): Promise<string[]> {
    return [...new Set(this.messages.filter((m) => m.postEventId === postId && m.senderId === senderId && !m.deletedAt).map((m) => m.conversationId))];
  }
}

export class InMemoryMeetupRepository implements MeetupRepository {
  readonly meetups = new Map<string, MeetupRecord>();

  private copy(m: MeetupRecord): MeetupRecord {
    return { ...m, participants: m.participants.map((p) => ({ ...p })) };
  }

  async create(meetup: MeetupRecord): Promise<void> {
    this.meetups.set(meetup.id, this.copy(meetup));
  }

  async find(id: string): Promise<MeetupRecord | undefined> {
    const m = this.meetups.get(id);
    return m ? this.copy(m) : undefined;
  }

  async listForConversation(conversationId: string): Promise<MeetupRecord[]> {
    return [...this.meetups.values()]
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((m) => this.copy(m));
  }

  async respond(meetupId: string, userId: string, status: 'CONFIRMED' | 'DECLINED', at: Date): Promise<boolean> {
    const p = this.meetups.get(meetupId)?.participants.find((x) => x.userId === userId);
    if (!p || p.status !== 'INVITED') return false;
    p.status = status;
    p.respondedAt = at;
    return true;
  }

  async update(meetupId: string, patch: { title?: string; status?: 'ACTIVE' | 'CANCELLED'; eventPostId?: string }): Promise<void> {
    const m = this.meetups.get(meetupId);
    if (!m) return;
    if (patch.eventPostId !== undefined) m.eventPostId = patch.eventPostId;
    if (patch.title !== undefined) m.title = patch.title;
    if (patch.status !== undefined) m.status = patch.status;
  }

  async renameForEventPost(postId: string, title: string): Promise<void> {
    for (const m of this.meetups.values()) if (m.eventPostId === postId) m.title = title;
  }

  async invite(meetupId: string, userIds: string[]): Promise<string[]> {
    const m = this.meetups.get(meetupId);
    if (!m) return [];
    const done: string[] = [];
    for (const userId of userIds) {
      const p = m.participants.find((x) => x.userId === userId);
      if (!p) {
        m.participants.push({ userId, status: 'INVITED', respondedAt: null });
        done.push(userId);
      } else if (p.status === 'DECLINED') {
        p.status = 'INVITED';
        p.respondedAt = null;
        done.push(userId);
      }
    }
    return done;
  }

  async declineAllFor(conversationId: string, userId: string, at: Date): Promise<void> {
    for (const m of this.meetups.values()) {
      if (m.conversationId !== conversationId || m.organizerId === userId) continue;
      const p = m.participants.find((x) => x.userId === userId);
      if (p && p.status !== 'DECLINED') {
        p.status = 'DECLINED';
        p.respondedAt = at;
      }
    }
  }

  async listForUser(userId: string, limit: number): Promise<MeetupRecord[]> {
    return [...this.meetups.values()]
      .filter((m) => m.organizerId === userId || m.participants.some((p) => p.userId === userId))
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((m) => this.copy(m));
  }

  async countCreatedSince(userId: string, since: Date): Promise<number> {
    return [...this.meetups.values()].filter((m) => m.organizerId === userId && m.createdAt >= since).length;
  }

  async remove(meetupId: string): Promise<void> {
    this.meetups.delete(meetupId);
  }
}

export class InMemoryPlaceRepository implements PlaceRepository {
  readonly venues = new Map<string, VenueRecord>();
  readonly events = new Map<string, PlaceEventRecord>();
  readonly covers = new Map<string, { mime: string; data: Uint8Array }>();
  readonly venueCovers = new Map<string, { mime: string; data: Uint8Array }>();
  readonly venueLogos = new Map<string, { mime: string; data: Uint8Array }>();
  readonly venueFollows = new Map<string, Date>();
  /** Sininho ligado (`userId|venueId`). Só vale enquanto a pessoa segue. */
  readonly venueNotify = new Set<string>();
  readonly venueRatings = new Map<string, number>();
  /** Equipe dos locais (`venueId|userId`). */
  readonly venueManagers = new Map<string, VenueManagerRecord>();
  readonly venueCheckinCodes = new Map<string, string>();
  readonly venueCheckins: { id: string; venueId: string; userId: string; createdAt: Date }[] = [];

  async updateVenueProfile(venueId: string, patch: VenueProfilePatch) {
    const v = this.venues.get(venueId);
    if (v) this.venues.set(venueId, { ...v, ...patch, instagram: patch.instagram === undefined ? v.instagram : patch.instagram, details: patch.details === undefined ? (v.details ?? null) : patch.details, hours: patch.hours ? patch.hours.map((d) => (d ? { ...d } : null)) : null });
  }

  async setVenueCover(venueId: string, mime: string, data: Uint8Array) {
    if (this.venues.has(venueId)) this.venueCovers.set(venueId, { mime, data: new Uint8Array(data) });
  }

  async clearVenueCover(venueId: string) {
    this.venueCovers.delete(venueId);
  }

  async findVenueCover(venueId: string) {
    const c = this.venueCovers.get(venueId);
    return c ? { mime: c.mime, data: new Uint8Array(c.data) } : undefined;
  }

  async setVenueLogo(venueId: string, mime: string, data: Uint8Array) {
    if (this.venues.has(venueId)) this.venueLogos.set(venueId, { mime, data: new Uint8Array(data) });
  }

  async clearVenueLogo(venueId: string) {
    this.venueLogos.delete(venueId);
  }

  async findVenueLogo(venueId: string) {
    const c = this.venueLogos.get(venueId);
    return c ? { mime: c.mime, data: new Uint8Array(c.data) } : undefined;
  }

  async findVenueByExternalKey(key: string) {
    for (const v of this.venues.values()) if (v.externalKey === key) return { ...v };
    return undefined;
  }

  async setVenueExternalKey(venueId: string, key: string) {
    const v = this.venues.get(venueId);
    if (!v) return false;
    this.venues.set(venueId, { ...v, externalKey: key });
    return true;
  }

  async followVenue(userId: string, venueId: string, at: Date) {
    if (!this.venues.has(venueId)) return;
    const key = `${userId}|${venueId}`;
    if (!this.venueFollows.has(key)) this.venueFollows.set(key, at);
  }

  async unfollowVenue(userId: string, venueId: string) {
    this.venueFollows.delete(`${userId}|${venueId}`);
    this.venueNotify.delete(`${userId}|${venueId}`);
  }

  async setVenueNotify(userId: string, venueId: string, notify: boolean) {
    const key = `${userId}|${venueId}`;
    if (!this.venueFollows.has(key)) return false;
    if (notify) this.venueNotify.add(key);
    else this.venueNotify.delete(key);
    return true;
  }

  async isVenueNotifyOn(userId: string, venueId: string) {
    return this.venueNotify.has(`${userId}|${venueId}`);
  }

  async listVenueNotifyFollowers(venueId: string) {
    return [...this.venueNotify].filter((k) => k.endsWith(`|${venueId}`) && this.venueFollows.has(k)).map((k) => k.slice(0, k.length - venueId.length - 1));
  }

  async isFollowingVenue(userId: string, venueId: string) {
    return this.venueFollows.has(`${userId}|${venueId}`);
  }

  async countVenueFollowers(venueId: string) {
    return [...this.venueFollows.keys()].filter((k) => k.endsWith(`|${venueId}`)).length;
  }

  async listFollowedVenueIds(userId: string) {
    return [...this.venueFollows.keys()].filter((k) => k.startsWith(`${userId}|`)).map((k) => k.slice(userId.length + 1));
  }

  async rateVenue(userId: string, venueId: string, stars: number) {
    if (!this.venues.has(venueId)) return;
    this.venueRatings.set(`${userId}|${venueId}`, stars);
  }

  async venueCheckinCode(venueId: string) {
    return this.venueCheckinCodes.get(venueId);
  }

  async setVenueCheckinCode(venueId: string, code: string) {
    if (this.venues.has(venueId)) this.venueCheckinCodes.set(venueId, code);
  }

  async addVenueCheckin(checkin: { id: string; venueId: string; userId: string; createdAt: Date }) {
    if (this.venues.has(checkin.venueId)) this.venueCheckins.push({ ...checkin });
  }

  async lastVenueCheckin(venueId: string, userId: string) {
    const times = this.venueCheckins.filter((c) => c.venueId === venueId && c.userId === userId).map((c) => c.createdAt.getTime());
    return times.length === 0 ? undefined : new Date(Math.max(...times));
  }

  async listCheckinVenueIds(userId: string, limit: number) {
    const last = new Map<string, number>();
    for (const c of this.venueCheckins) if (c.userId === userId) last.set(c.venueId, Math.max(last.get(c.venueId) ?? 0, c.createdAt.getTime()));
    return [...last].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([id]) => id);
  }

  async countVenueCheckinsByUser(venueId: string) {
    const out = new Map<string, number>();
    for (const c of this.venueCheckins) if (c.venueId === venueId) out.set(c.userId, (out.get(c.userId) ?? 0) + 1);
    return [...out].map(([userId, count]) => ({ userId, count }));
  }

  async clearVenueRating(userId: string, venueId: string) {
    this.venueRatings.delete(`${userId}|${venueId}`);
  }

  async venueRating(venueId: string, userId: string) {
    let count = 0;
    let sum = 0;
    for (const [k, v] of this.venueRatings) {
      if (k.endsWith(`|${venueId}`)) {
        count += 1;
        sum += v;
      }
    }
    return { count, sum, mine: this.venueRatings.get(`${userId}|${venueId}`) ?? null };
  }

  async createVenue(venue: VenueRecord): Promise<void> {
    this.venues.set(venue.id, { ...venue, ownerId: venue.ownerId ?? null });
  }

  async findVenue(id: string) {
    const v = this.venues.get(id);
    return v ? { ...v } : undefined;
  }

  async listVenuesByOwner(ownerId: string) {
    return [...this.venues.values()].filter((v) => v.ownerId === ownerId).map((v) => ({ ...v })).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  async listVenueManagers(venueId: string) {
    return [...this.venueManagers.values()].filter((m) => m.venueId === venueId).map((m) => ({ ...m })).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.userId < b.userId ? -1 : 1));
  }

  async findVenueManager(venueId: string, userId: string) {
    const m = this.venueManagers.get(`${venueId}|${userId}`);
    return m ? { ...m } : undefined;
  }

  async saveVenueManager(m: VenueManagerRecord) {
    this.venueManagers.set(`${m.venueId}|${m.userId}`, { ...m });
  }

  async deleteVenueManager(venueId: string, userId: string) {
    return this.venueManagers.delete(`${venueId}|${userId}`);
  }

  async listVenuesManagedBy(userId: string) {
    const ids = new Set([...this.venueManagers.values()].filter((m) => m.userId === userId && m.status === 'ACCEPTED').map((m) => m.venueId));
    return [...this.venues.values()].filter((v) => ids.has(v.id)).map((v) => ({ ...v })).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  }

  async listVenueManagerInvites(userId: string) {
    const out: { venue: VenueRecord; record: VenueManagerRecord }[] = [];
    for (const m of this.venueManagers.values()) {
      const venue = this.venues.get(m.venueId);
      if (m.userId === userId && m.status === 'PENDING' && venue) out.push({ venue: { ...venue }, record: { ...m } });
    }
    return out.sort((a, b) => b.record.createdAt.getTime() - a.record.createdAt.getTime() || (a.venue.id < b.venue.id ? -1 : 1));
  }

  async listVenueEvents(venueId: string) {
    return [...this.events.values()].filter((e) => e.venueId === venueId).map((e) => ({ ...e, tags: [...e.tags] })).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime() || (a.id < b.id ? -1 : 1));
  }

  async updateEvent(venueId: string, event: PlaceEventRecord) {
    const current = this.events.get(event.id);
    if (!current || current.venueId !== venueId) return false;
    this.events.set(event.id, { ...event, venueId, isSample: current.isSample, cancelledAt: current.cancelledAt ?? null, postponedAt: event.postponedAt === undefined ? (current.postponedAt ?? null) : event.postponedAt, postponedFrom: event.postponedFrom === undefined ? (current.postponedFrom ?? null) : event.postponedFrom, tags: [...event.tags] });
    return true;
  }

  async setEventPostponed(venueId: string, eventId: string, state: PostponedState) {
    const current = this.events.get(eventId);
    if (!current || current.venueId !== venueId) return false;
    current.postponedAt = state.at;
    current.postponedFrom = state.at ? state.from : null;
    return true;
  }

  async setEventCancelled(venueId: string, eventId: string, at: Date | null) {
    const current = this.events.get(eventId);
    if (!current || current.venueId !== venueId) return false;
    current.cancelledAt = at;
    return true;
  }

  async moveVenueEvents(fromVenueId: string, toVenueId: string, eventIds: string[]) {
    let moved = 0;
    for (const id of eventIds) {
      const e = this.events.get(id);
      if (e && e.venueId === fromVenueId && this.venues.has(toVenueId)) { this.events.set(id, { ...e, venueId: toVenueId }); moved += 1; }
    }
    return moved;
  }

  async deleteVenue(venueId: string) {
    if (!this.venues.delete(venueId)) return false;
    for (const [id, e] of [...this.events]) if (e.venueId === venueId) { this.events.delete(id); this.covers.delete(id); }
    this.venueCovers.delete(venueId);
    this.venueLogos.delete(venueId);
    return true;
  }

  async deleteEvent(venueId: string, eventId: string) {
    const current = this.events.get(eventId);
    if (!current || current.venueId !== venueId) return false;
    this.events.delete(eventId);
    this.covers.delete(eventId);
    return true;
  }

  async setEventCover(eventId: string, mime: string, data: Uint8Array) {
    if (this.events.has(eventId)) this.covers.set(eventId, { mime, data: new Uint8Array(data) });
  }

  async clearEventCover(eventId: string) {
    this.covers.delete(eventId);
  }

  async findEventCover(eventId: string) {
    const c = this.covers.get(eventId);
    return c ? { mime: c.mime, data: new Uint8Array(c.data) } : undefined;
  }

  async setVenueOwner(venueId: string, ownerId: string | null) {
    const v = this.venues.get(venueId);
    if (v) this.venues.set(venueId, { ...v, ownerId });
  }

  async createEvent(event: PlaceEventRecord): Promise<void> {
    this.events.set(event.id, { ...event, tags: [...event.tags] });
  }

  async findEventsNear(center: { lat: number; lng: number }, radiusM: number, from: Date, to: Date, limit: number) {
    const rows: { event: PlaceEventRecord; venue: VenueRecord; d: number }[] = [];
    for (const event of this.events.values()) {
      const venue = this.venues.get(event.venueId);
      if (!venue) continue;
      // Em andamento ou começando no intervalo: termina depois de `from` e começa antes de `to`.
      if (!(event.endsAt > from && event.startsAt < to)) continue;
      const d = distanceMeters(center, venue);
      if (d <= radiusM) rows.push({ event: { ...event }, venue: { ...venue }, d });
    }
    rows.sort((a, b) => a.d - b.d || a.event.startsAt.getTime() - b.event.startsAt.getTime() || (a.event.id < b.event.id ? -1 : 1));
    return rows.slice(0, limit).map(({ event, venue }) => ({ event, venue }));
  }

  async searchEvents(query: EventSearchQuery) {
    const out: EventMatch[] = [];
    for (const event of this.events.values()) {
      const venue = this.venues.get(event.venueId);
      if (!venue) continue;
      const m = matchEvent(event, venue, query);
      if (m) out.push(m);
    }
    return out.sort(compareFor(query)).slice(query.offset ?? 0, (query.offset ?? 0) + query.limit);
  }

  async findEvent(id: string) {
    const event = this.events.get(id);
    const venue = event ? this.venues.get(event.venueId) : undefined;
    return event && venue ? { event: { ...event, tags: [...event.tags] }, venue: { ...venue } } : undefined;
  }

  async listTags(prefix: string, from: Date, to: Date, limit: number) {
    const live = [...this.events.values()].filter((e) => e.endsAt > from && e.startsAt < to);
    return countTags(live, prefix, limit);
  }

  async listVenuesByCategories(categories: readonly string[], center: { lat: number; lng: number } | undefined, radiusM: number, limit: number) {
    const out: { venue: VenueRecord; distanceM: number | null }[] = [];
    for (const venue of this.venues.values()) {
      if (!venue.category || !categories.includes(venue.category)) continue;
      if ((venue.isOrganization || venue.isUserCreated) && !venue.ownerId) continue;
      const distanceM = center ? distanceMeters(center, venue) : null;
      if (center && radiusM > 0 && (distanceM ?? 0) > radiusM) continue;
      out.push({ venue: { ...venue }, distanceM });
    }
    return out.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0) || (a.venue.id < b.venue.id ? -1 : 1)).slice(0, limit);
  }

  async countVenuesByCategory() {
    const counts = new Map<string | null, number>();
    for (const v of this.venues.values()) {
      if (v.isSample || v.isOrganization || v.isUserCreated) continue;
      counts.set(v.category ?? null, (counts.get(v.category ?? null) ?? 0) + 1);
    }
    return [...counts].map(([category, count]) => ({ category, count }));
  }

  async searchVenues(text: string, center: { lat: number; lng: number } | undefined, radiusM: number, limit: number) {
    const out: { venue: VenueRecord; distanceM: number | null; fuzzy?: true }[] = [];
    for (const venue of this.venues.values()) {
      if ((venue.isOrganization || venue.isUserCreated) && !venue.ownerId) continue; // organização ou local novo ainda sem dono (pedido em análise ou recusado)
      const m = matchVenue(venue, text, center, radiusM);
      if (m) out.push(m);
    }
    return out.sort(compareVenueMatches).slice(0, limit);
  }
}

export class InMemoryCalendarRepository implements CalendarRepository {
  readonly configs = new Map<string, VenueCalendarRecord>();
  readonly drafts = new Map<string, CalendarDraftRecord>();

  async getConfig(venueId: string) {
    const c = this.configs.get(venueId);
    return c ? { ...c } : undefined;
  }

  async saveConfig(config: VenueCalendarRecord): Promise<void> {
    this.configs.set(config.venueId, { ...config });
  }

  async deleteConfig(venueId: string): Promise<void> {
    this.configs.delete(venueId);
    for (const [id, d] of this.drafts) if (d.venueId === venueId && d.status !== 'PUBLISHED') this.drafts.delete(id);
  }

  async listToSync(before: Date, limit: number) {
    return [...this.configs.values()]
      .filter((c) => c.enabled && (c.lastSyncAt === null || c.lastSyncAt.getTime() < before.getTime()))
      .sort((a, b) => (a.lastSyncAt?.getTime() ?? 0) - (b.lastSyncAt?.getTime() ?? 0) || (a.venueId < b.venueId ? -1 : 1))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  }

  async findDraft(id: string) {
    const d = this.drafts.get(id);
    return d ? { ...d, tags: [...d.tags] } : undefined;
  }

  async findDraftByKey(venueId: string, occKey: string) {
    const d = [...this.drafts.values()].find((x) => x.venueId === venueId && x.occKey === occKey);
    return d ? { ...d, tags: [...d.tags] } : undefined;
  }

  async listDrafts(venueId: string, statuses?: CalendarDraftStatus[]) {
    return [...this.drafts.values()]
      .filter((d) => d.venueId === venueId && (!statuses || statuses.includes(d.status)))
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((d) => ({ ...d, tags: [...d.tags] }));
  }

  async createDraft(draft: CalendarDraftRecord): Promise<void> {
    if ([...this.drafts.values()].some((x) => x.venueId === draft.venueId && x.occKey === draft.occKey)) throw new Error('rascunho duplicado');
    this.drafts.set(draft.id, { ...draft, tags: [...draft.tags] });
  }

  async updateDraft(draft: CalendarDraftRecord): Promise<void> {
    const cur = this.drafts.get(draft.id);
    if (!cur || cur.status === 'PUBLISHED') return;
    this.drafts.set(draft.id, { ...draft, tags: [...draft.tags] });
  }

  async moveDraft(id: string, from: CalendarDraftStatus[], to: CalendarDraftStatus, patch?: { notifiedAt?: Date; publishedEventId?: string; at: Date }) {
    const d = this.drafts.get(id);
    if (!d || !from.includes(d.status)) return false;
    this.drafts.set(id, { ...d, status: to, ...(patch?.notifiedAt ? { notifiedAt: patch.notifiedAt } : {}), ...(patch?.publishedEventId ? { publishedEventId: patch.publishedEventId } : {}), ...(patch ? { updatedAt: patch.at } : {}) });
    return true;
  }

  async listToNotify(before: Date, limit: number) {
    return [...this.drafts.values()]
      .filter((d) => d.status === 'WAITING' && d.publishAt.getTime() <= before.getTime())
      .sort((a, b) => a.publishAt.getTime() - b.publishAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((d) => ({ ...d, tags: [...d.tags] }));
  }

  async listToPublish(now: Date, limit: number) {
    return [...this.drafts.values()]
      .filter((d) => d.status === 'APPROVED' && d.publishAt.getTime() <= now.getTime())
      .sort((a, b) => a.publishAt.getTime() - b.publishAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((d) => ({ ...d, tags: [...d.tags] }));
  }

  async expire(now: Date) {
    let n = 0;
    for (const [id, d] of this.drafts) {
      if ((d.status === 'WAITING' || d.status === 'AWAITING' || d.status === 'APPROVED') && d.startsAt.getTime() <= now.getTime()) {
        this.drafts.set(id, { ...d, status: 'DISMISSED', updatedAt: now });
        n += 1;
      }
    }
    return n;
  }
}

/** Giphy falsa dos testes: devolve os GIFs de `items` e guarda as chamadas. */
export class FakeGifSource implements GifSource {
  items: GifPage['items'] = [
    { id: 'abc123XYZ', title: 'dança', url: 'https://media2.giphy.com/media/abc123XYZ/200w.gif', width: 200, height: 150 },
    { id: 'def456UVW', title: 'festa', url: 'https://media3.giphy.com/media/def456UVW/200w.gif', width: 200, height: 200 },
  ];
  readonly calls: { kind: 'trending' | 'search'; q?: string; limit: number; offset: number; lang: string }[] = [];

  async trending(query: { limit: number; offset: number; lang: string }): Promise<GifPage> {
    this.calls.push({ kind: 'trending', ...query });
    return { items: this.items, nextOffset: null };
  }

  async search(q: string, query: { limit: number; offset: number; lang: string }): Promise<GifPage> {
    this.calls.push({ kind: 'search', q, ...query });
    return { items: this.items.filter((i) => i.title.includes(q)), nextOffset: null };
  }
}

/** Pexels falso dos testes: devolve as fotos de `items` e os bytes de `files[id]`. */
export class FakeWebImageSource implements WebImageSource {
  items: WebImagePage['items'] = [
    { id: '101', thumb: 'https://images.pexels.com/photos/101/a.jpeg?w=350', width: 1200, height: 800, alt: 'festa na praia', author: 'Ana', pageUrl: 'https://www.pexels.com/photo/101/' },
    { id: '202', thumb: 'https://images.pexels.com/photos/202/b.jpeg?w=350', width: 1200, height: 800, alt: 'show de rock', author: 'Bia', pageUrl: 'https://www.pexels.com/photo/202/' },
  ];
  readonly files = new Map<string, { mime: string; data: Uint8Array }>([['101', { mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]) }]]);
  readonly calls: { q: string; page: number; perPage: number; locale: string }[] = [];

  async search(q: string, query: { page: number; perPage: number; locale: string }): Promise<WebImagePage> {
    this.calls.push({ q, ...query });
    return { items: this.items.filter((i) => i.alt.includes(q)), nextPage: query.page + 1 };
  }

  async download(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    return this.files.get(id);
  }
}

/** Agenda falsa dos testes: devolve o texto de `texts[url]` ou falha com `errors[url]`. */
export class FakeCalendarFetcher implements CalendarFetcher {
  readonly texts = new Map<string, string>();
  readonly errors = new Map<string, string>();
  readonly calls: string[] = [];

  async fetch(url: string): Promise<string> {
    this.calls.push(url);
    const error = this.errors.get(url);
    if (error !== undefined) throw new CalendarFetchError(error);
    const text = this.texts.get(url);
    if (text === undefined) throw new CalendarFetchError('Não foi possível abrir a agenda');
    return text;
  }
}

export class InMemoryVenueSignupRepository implements VenueSignupRepository {
  readonly signups = new Map<string, VenueSignupRecord>();

  async create(signup: VenueSignupRecord): Promise<void> {
    this.signups.set(signup.id, { ...signup });
  }

  async findById(id: string) {
    const r = this.signups.get(id);
    return r ? { ...r } : undefined;
  }

  async listByStatus(status: ClaimStatus, limit: number) {
    return [...this.signups.values()].filter((r) => r.status === status).map((r) => ({ ...r })).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1)).slice(0, limit);
  }

  async countByStatus(status: ClaimStatus) {
    return [...this.signups.values()].filter((r) => r.status === status).length;
  }

  async countByNetworkSince(networkKey: string, since: Date) {
    return [...this.signups.values()].filter((r) => r.networkKey === networkKey && r.createdAt >= since).length;
  }

  async findPendingDuplicate(email: string, venueName: string) {
    const name = venueName.toLowerCase();
    const r = [...this.signups.values()].find((x) => x.status === 'PENDING' && x.email === email && x.venueName.toLowerCase() === name);
    return r ? { ...r } : undefined;
  }

  async review(id: string, status: 'APPROVED' | 'REJECTED', reviewerId: string, reviewNote: string | null, at: Date) {
    const r = this.signups.get(id);
    if (!r || r.status !== 'PENDING') return false;
    this.signups.set(id, { ...r, status, reviewedBy: reviewerId, reviewNote, reviewedAt: at });
    return true;
  }
}

/** Contagem de acessos em memória. Os cadastros vêm do repositório de pessoas (data de criação da conta). */
export class InMemorySiteStatsRepository implements SiteStatsRepository {
  readonly rows = new Map<string, SiteVisitCount>();
  private readonly users: InMemoryUserRepository;

  constructor(users: InMemoryUserRepository) {
    this.users = users;
  }

  async addHit(site: string, day: string, keys: readonly { dim: SiteVisitCount['dim']; key: string }[], session: boolean) {
    for (const { dim, key } of keys) {
      const id = `${site}|${day}|${dim}|${key}`;
      const r = this.rows.get(id) ?? { site, day, dim, key, views: 0, sessions: 0 };
      this.rows.set(id, { ...r, views: r.views + 1, sessions: r.sessions + (session ? 1 : 0) });
    }
  }

  async listSince(site: string, fromDay: string) {
    return [...this.rows.values()].filter((r) => r.site === site && r.day >= fromDay).map((r) => ({ ...r }));
  }

  async firstDay(site: string) {
    return [...this.rows.values()].filter((r) => r.site === site).map((r) => r.day).sort()[0];
  }

  async signupsByDay(since: Date, timeZone: string) {
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const counts = new Map<string, number>();
    for (const u of this.users.users.values()) {
      if (u.createdAt < since) continue;
      const day = f.format(u.createdAt);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return [...counts.entries()].map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day));
  }
}

export class InMemoryVenueClaimRepository implements VenueClaimRepository {
  readonly claims = new Map<string, VenueClaimRecord>();
  readonly documents = new Map<string, { mime: string; data: Uint8Array }>();

  async create(claim: VenueClaimRecord, document: Uint8Array): Promise<void> {
    this.claims.set(claim.id, { ...claim });
    this.documents.set(claim.id, { mime: claim.documentMime, data: new Uint8Array(document) });
  }

  async findById(id: string) {
    const c = this.claims.get(id);
    return c ? { ...c } : undefined;
  }

  async listByUser(userId: string) {
    return [...this.claims.values()].filter((c) => c.userId === userId).map((c) => ({ ...c })).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  }

  async listByStatus(status: ClaimStatus, limit: number) {
    return [...this.claims.values()].filter((c) => c.status === status).map((c) => ({ ...c })).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)).slice(0, limit);
  }

  async hasPending(venueId: string, userId: string) {
    return [...this.claims.values()].some((c) => c.venueId === venueId && c.userId === userId && c.status === 'PENDING');
  }

  async review(id: string, status: 'APPROVED' | 'REJECTED', reviewerId: string, reviewNote: string | null, at: Date) {
    const c = this.claims.get(id);
    if (!c || c.status !== 'PENDING') return false;
    this.claims.set(id, { ...c, status, reviewedBy: reviewerId, reviewNote, reviewedAt: at });
    return true;
  }

  async findDocument(id: string) {
    const d = this.documents.get(id);
    return d ? { mime: d.mime, data: new Uint8Array(d.data) } : undefined;
  }
}

/**
 * Conta (exportar/apagar) em memória. Só apaga o que os testes conferem: conta, perfil, seguidores, bloqueios e região.
 * O comportamento completo (cascata em todas as tabelas) é conferido no teste com Postgres de verdade.
 */
export class InMemoryAccountRepository implements AccountRepository {
  readonly deleted: string[] = [];
  /** Impulsionamentos em andamento por pessoa (o teste define). */
  readonly activeBoosts = new Map<string, number>();
  private readonly users: InMemoryUserRepository;
  private readonly follows: InMemoryFollowRepository;
  private readonly blocks: InMemoryBlockRepository;
  private readonly regions: InMemoryRegionRepository;
  private readonly identities: InMemoryIdentityRepository;
  private readonly consents: InMemoryConsentRepository | undefined;

  constructor(users: InMemoryUserRepository, follows: InMemoryFollowRepository, blocks: InMemoryBlockRepository, regions: InMemoryRegionRepository, identities: InMemoryIdentityRepository, consents?: InMemoryConsentRepository) {
    this.consents = consents;
    this.users = users;
    this.follows = follows;
    this.blocks = blocks;
    this.regions = regions;
    this.identities = identities;
  }

  async exportData(userId: string): Promise<Record<string, unknown>> {
    const profile = this.users.profiles.get(userId);
    const user = this.users.users.get(userId);
    return {
      account: user ? { id: user.id, email: user.email } : null,
      profile: profile ? { username: profile.username, displayName: profile.displayName } : null,
      following: [...this.follows.rows.values()].filter((f) => f.followerId === userId).map((f) => ({ id: f.followeeId, status: f.status })),
    };
  }

  async hasExternalIdentity(userId: string): Promise<boolean> {
    return [...this.identities.rows.values()].includes(userId);
  }

  async activeBoostCount(userId: string): Promise<number> {
    return this.activeBoosts.get(userId) ?? 0;
  }

  async deleteAccount(userId: string): Promise<void> {
    this.deleted.push(userId);
    this.users.users.delete(userId);
    this.users.profiles.delete(userId);
    for (const [key, f] of this.follows.rows) if (f.followerId === userId || f.followeeId === userId) this.follows.rows.delete(key);
    for (const key of this.blocks.rows.keys()) if (key.startsWith(`${userId}>`) || key.endsWith(`>${userId}`)) this.blocks.rows.delete(key);
    this.regions.rows.delete(userId);
    if (this.consents) {
      const keep = this.consents.rows.filter((r) => r.userId !== userId);
      this.consents.rows.length = 0;
      this.consents.rows.push(...keep);
    }
    for (const [key, id] of this.identities.rows) if (id === userId) this.identities.rows.delete(key);
  }
}

/** Fonte de lugares falsa para testes: devolve o que for configurado. */
export class FakePlaceSource implements PlaceSource {
  places: ExternalPlace[] = [];
  available = true;
  calls = 0;

  /** Os tipos pedidos na última busca por perto. */
  lastKinds: readonly string[] | undefined;

  async nearby(_center?: unknown, _radiusM?: number, _limit?: number, opts?: { kinds?: readonly string[] }): Promise<{ available: boolean; places: ExternalPlace[] }> {
    this.calls += 1;
    this.lastKinds = opts?.kinds;
    return this.available ? { available: true, places: this.places.map((p) => ({ ...p })) } : { available: false, places: [] };
  }

  /** Busca por texto: lugares de `searchable` cujo nome ou endereço contém o texto. */
  searchable: ExternalPlace[] = [];
  searchCalls = 0;
  /** Finge ter uma fonte paga (Google) para a busca: o app mostra o botão "buscar mais no Google". */
  premiumSearch = false;
  /** Finge que o Google está sem cota hoje (a pessoa vê o aviso; `premiumSearch` deve estar `false` junto). */
  premiumPaused = false;
  premiumCalls = 0;
  /** Lugares que só a busca paga (Google) acha; a gratuita (OSM) não os vê. */
  premiumOnly: ExternalPlace[] = [];

  async search(text: string, _center?: unknown, _limit?: number, opts?: { premium?: boolean }): Promise<{ available: boolean; places: ExternalPlace[] }> {
    this.searchCalls += 1;
    if (opts?.premium) this.premiumCalls += 1;
    if (!this.available) return { available: false, places: [] };
    const needle = text.toLowerCase();
    const pool = opts?.premium ? [...this.searchable, ...this.premiumOnly] : this.searchable;
    return { available: true, places: pool.filter((p) => `${p.name} ${p.address ?? ''}`.toLowerCase().includes(needle)).map((p) => ({ ...p })) };
  }

  async lookup(externalId: string): Promise<ExternalPlace | undefined> {
    const found = [...this.searchable, ...this.places].find((p) => p.externalId === externalId);
    return found ? { ...found } : undefined;
  }
}

export class InMemoryProfileEventRepository implements ProfileEventRepository {
  readonly rows = new Map<string, { userId: string; eventId: string; createdAt: Date }>();

  private key(userId: string, eventId: string): string {
    return `${userId}|${eventId}`;
  }

  async add(userId: string, eventId: string, at: Date): Promise<boolean> {
    const key = this.key(userId, eventId);
    if (this.rows.has(key)) return false;
    this.rows.set(key, { userId, eventId, createdAt: at });
    return true;
  }

  async remove(userId: string, eventId: string): Promise<boolean> {
    return this.rows.delete(this.key(userId, eventId));
  }

  async has(userId: string, eventId: string): Promise<boolean> {
    return this.rows.has(this.key(userId, eventId));
  }

  readonly postRows = new Map<string, { userId: string; postId: string; createdAt: Date }>();

  async addPost(userId: string, postId: string, at: Date): Promise<boolean> {
    const key = this.key(userId, postId);
    if (this.postRows.has(key)) return false;
    this.postRows.set(key, { userId, postId, createdAt: at });
    return true;
  }

  async removePost(userId: string, postId: string): Promise<boolean> {
    return this.postRows.delete(this.key(userId, postId));
  }

  async hasPost(userId: string, postId: string): Promise<boolean> {
    return this.postRows.has(this.key(userId, postId));
  }

  async listPlaceReposts(userIds: string[], limit: number, before?: Date): Promise<{ userId: string; eventId: string; createdAt: Date }[]> {
    const who = new Set(userIds);
    return [...this.rows.values()]
      .filter((r) => who.has(r.userId) && (!before || r.createdAt < before))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.eventId < b.eventId ? 1 : a.eventId > b.eventId ? -1 : a.userId < b.userId ? 1 : -1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async listPostReposts(userIds: string[], limit: number, before?: Date): Promise<{ userId: string; postId: string; createdAt: Date }[]> {
    const who = new Set(userIds);
    return [...this.postRows.values()]
      .filter((r) => who.has(r.userId) && (!before || r.createdAt < before))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.postId < b.postId ? 1 : a.postId > b.postId ? -1 : a.userId < b.userId ? 1 : -1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async list(userId: string, page: Page): Promise<{ eventId: string; postId?: string; createdAt: Date }[]> {
    const places = [...this.rows.values()].filter((r) => r.userId === userId).map((r) => ({ eventId: r.eventId, createdAt: r.createdAt }));
    const people = [...this.postRows.values()].filter((r) => r.userId === userId).map((r) => ({ eventId: r.postId, postId: r.postId, createdAt: r.createdAt }));
    return [...places, ...people]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.eventId < b.eventId ? 1 : -1))
      .slice(page.offset ?? 0, (page.offset ?? 0) + (page.limit ?? 50));
  }

  async count(userId: string): Promise<number> {
    return [...this.rows.values()].filter((r) => r.userId === userId).length + [...this.postRows.values()].filter((r) => r.userId === userId).length;
  }
}

export class InMemoryNotificationRepository implements NotificationRepository {
  readonly rows: NotificationRecord[] = [];
  readonly muted = new Map<string, NotificationMuteSettings>();

  async getMuteSettings(userId: string): Promise<NotificationMuteSettings> {
    return { all: false, chats: false, events: false, nudges: false, ...this.muted.get(userId) };
  }

  async setMuteSettings(userId: string, settings: NotificationMuteSettings): Promise<void> {
    this.muted.set(userId, { ...settings });
  }

  readonly sounds = new Map<string, NotificationSoundSettings>();

  async getSoundSettings(userId: string): Promise<NotificationSoundSettings> {
    return { ...DEFAULT_SOUNDS, ...this.sounds.get(userId) };
  }

  async setSoundSettings(userId: string, settings: NotificationSoundSettings): Promise<void> {
    this.sounds.set(userId, { ...settings });
  }

  readonly eventReminders = new Map<string, import('../ports.ts').EventReminderSettings>();

  async getEventReminderSettings(userIds: string[]): Promise<Map<string, import('../ports.ts').EventReminderSettings>> {
    const out = new Map<string, import('../ports.ts').EventReminderSettings>();
    for (const id of userIds) {
      const saved = this.eventReminders.get(id);
      if (saved) out.set(id, { reminders: saved.reminders ? [...saved.reminders] : null, timeZone: saved.timeZone });
    }
    return out;
  }

  async setEventReminderSettings(userId: string, settings: import('../ports.ts').EventReminderSettings): Promise<void> {
    this.eventReminders.set(userId, { reminders: settings.reminders ? [...settings.reminders] : null, timeZone: settings.timeZone });
  }

  async create(record: NotificationRecord): Promise<void> {
    this.rows.push({ ...record });
  }

  async listForUser(userId: string, limit: number, filter?: NotificationFilter): Promise<NotificationRecord[]> {
    return this.rows
      .filter((n) => n.userId === userId && matchesNotificationFilter(n, filter))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((n) => ({ ...n }));
  }

  async unreadCount(userId: string, filter?: NotificationFilter): Promise<number> {
    return this.rows.filter((n) => n.userId === userId && n.readAt === null && matchesNotificationFilter(n, filter)).length;
  }

  async hasUnread(userId: string, dedupeKey: string): Promise<boolean> {
    return this.rows.some((n) => n.userId === userId && n.readAt === null && n.dedupeKey === dedupeKey);
  }

  async setNowUntil(dedupeKeys: string[], since: Date, until: Date): Promise<number> {
    let changed = 0;
    for (const n of this.rows) {
      if (n.type === 'FLASH_INVITE' && n.dedupeKey !== null && dedupeKeys.includes(n.dedupeKey) && n.createdAt.getTime() >= since.getTime()) {
        n.nowUntil = until;
        changed++;
      }
    }
    return changed;
  }

  async deleteByKey(userId: string, dedupeKey: string): Promise<number> {
    let removed = 0;
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const n = this.rows[i]!;
      if (n.userId === userId && n.dedupeKey === dedupeKey) {
        this.rows.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  async deleteByPaths(paths: string[]): Promise<number> {
    let removed = 0;
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if (urlLeadsTo(this.rows[i]!.url, paths)) {
        this.rows.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  async markRead(userId: string, now: Date, ids?: string[]): Promise<number> {
    let changed = 0;
    for (const n of this.rows) {
      if (n.userId !== userId || n.readAt !== null) continue;
      if (ids && !ids.includes(n.id)) continue;
      n.readAt = now;
      changed += 1;
    }
    return changed;
  }

  async deleteForUser(userId: string, ids: string[]): Promise<number> {
    let removed = 0;
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const n = this.rows[i]!;
      if (n.userId === userId && ids.includes(n.id)) {
        this.rows.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }
}

export class InMemoryPushSubscriptionRepository implements PushSubscriptionRepository {
  readonly rows = new Map<string, PushSubscriptionRecord>();

  async upsert(record: PushSubscriptionRecord): Promise<void> {
    const existing = this.rows.get(record.endpoint);
    this.rows.set(record.endpoint, { ...record, createdAt: existing?.createdAt ?? record.createdAt });
  }

  async remove(endpoint: string, userId?: string): Promise<void> {
    const row = this.rows.get(endpoint);
    if (row && (userId === undefined || row.userId === userId)) this.rows.delete(endpoint);
  }

  async listForUser(userId: string): Promise<PushSubscriptionRecord[]> {
    return [...this.rows.values()].filter((r) => r.userId === userId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((r) => ({ ...r }));
  }

  async listForUsers(userIds: string[]): Promise<PushSubscriptionRecord[]> {
    const wanted = new Set(userIds);
    return [...this.rows.values()].filter((r) => wanted.has(r.userId)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((r) => ({ ...r }));
  }

  async listByPrefixes(prefixes: string[], after: string | null, limit: number): Promise<PushSubscriptionRecord[]> {
    return [...this.rows.values()]
      .filter((r) => prefixes.some((p) => r.endpoint.startsWith(p)) && (after === null || r.endpoint > after))
      .sort((a, b) => (a.endpoint < b.endpoint ? -1 : 1))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}

export class InMemoryAdminPushRepository implements AdminPushRepository {
  readonly rows = new Map<string, AdminPushRecord>();
  readonly deliveries: AdminPushDeliveryRecord[] = [];
  /** Atividade extra (login, conteúdo visto) por pessoa, para os testes de "quem sumiu". */
  readonly activity = new Map<string, Date>();
  private readonly users: InMemoryUserRepository | undefined;

  constructor(users?: InMemoryUserRepository) {
    this.users = users;
  }

  async listInactive(before: Date, after: Date | null, limit: number): Promise<{ userId: string; lastActiveAt: Date }[]> {
    const out: { userId: string; lastActiveAt: Date }[] = [];
    for (const u of this.users?.users.values() ?? []) {
      if (u.status !== 'ACTIVE') continue;
      const times = [u.createdAt, u.lastAppOpenAt, this.activity.get(u.id)].filter((d): d is Date => d instanceof Date);
      const last = new Date(Math.max(...times.map((d) => d.getTime())));
      if (last < before && (!after || last >= after)) out.push({ userId: u.id, lastActiveAt: last });
    }
    return out.sort((a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime()).slice(0, limit);
  }

  async lastAppOpens(userIds: string[]): Promise<Map<string, Date>> {
    const out = new Map<string, Date>();
    for (const id of userIds) {
      const at = this.users?.users.get(id)?.lastAppOpenAt;
      if (at) out.set(id, at);
    }
    return out;
  }

  async create(record: AdminPushRecord): Promise<void> {
    this.rows.set(record.id, { ...record });
  }

  async list(limit: number): Promise<AdminPushRecord[]> {
    return [...this.rows.values()].sort((a, b) => b.sendAt.getTime() - a.sendAt.getTime()).slice(0, limit).map((r) => ({ ...r }));
  }

  async find(id: string): Promise<AdminPushRecord | undefined> {
    const row = this.rows.get(id);
    return row ? { ...row } : undefined;
  }

  async claimDue(now: Date, limit: number): Promise<AdminPushRecord[]> {
    const due = [...this.rows.values()].filter((r) => r.status === 'SCHEDULED' && r.sendAt <= now).slice(0, limit);
    for (const r of due) r.status = 'SENDING';
    return due.map((r) => ({ ...r }));
  }

  async finish(id: string, sentAt: Date, counts: { total: number; delivered: number; failed: number }): Promise<void> {
    const row = this.rows.get(id);
    if (row) Object.assign(row, { status: 'SENT', sentAt, ...counts });
  }

  async cancel(id: string): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.status !== 'SCHEDULED') return false;
    row.status = 'CANCELED';
    return true;
  }

  async addDeliveries(rows: AdminPushDeliveryRecord[]): Promise<void> {
    this.deliveries.push(...rows.map((r) => ({ ...r })));
  }

  async listDeliveries(pushId: string): Promise<AdminPushDeliveryRecord[]> {
    return this.deliveries.filter((d) => d.pushId === pushId).map((d) => ({ ...d }));
  }

  async markOpened(pushId: string, userId: string, at: Date): Promise<boolean> {
    const fresh = this.deliveries.filter((d) => d.pushId === pushId && d.userId === userId && !d.openedAt);
    if (fresh.length === 0) return false;
    for (const d of fresh) d.openedAt = at;
    const row = this.rows.get(pushId);
    if (row) row.opened += 1;
    return true;
  }
}

/** Guarda o que seria enviado; `results` permite simular inscrição vencida ou falha. */
export class FakePushSender implements PushSender {
  publicKey: string | null = 'chave-publica-de-teste';
  nativeEnabled = false;
  readonly sent: { subscription: PushSubscriptionRecord; message: PushMessage }[] = [];
  results = new Map<string, PushResult>();

  async send(subscription: PushSubscriptionRecord, message: PushMessage): Promise<PushResult> {
    this.sent.push({ subscription, message });
    return this.results.get(subscription.endpoint) ?? 'SENT';
  }

  /** Live Activity do iPhone: só existe quando o teste liga (`liveActivities = true`). */
  liveActivities = false;
  readonly activities: LiveActivityPush[] = [];
  get liveActivity(): ((push: LiveActivityPush) => Promise<PushResult>) | undefined {
    if (!this.liveActivities) return undefined;
    return async (push) => {
      this.activities.push(push);
      return this.results.get(`la:${push.token}`) ?? 'SENT';
    };
  }
}

export class InMemoryPostRepository implements PostRepository {
  readonly posts = new Map<string, PostRecord>();
  readonly images = new Map<string, PostImageRecord>();

  async create(post: PostRecord, images: PostImageRecord[]): Promise<void> {
    this.posts.set(post.id, { ...post });
    for (const i of images) this.images.set(i.id, { ...i, data: i.data ? new Uint8Array(i.data) : null });
  }

  private withImages(post: PostRecord): PostWithImages {
    const images = [...this.images.values()]
      .filter((i) => i.postId === post.id)
      .sort((a, b) => a.position - b.position)
      .map((i) => ({ id: i.id, position: i.position, isUpload: i.data !== null, placePhotoRef: i.placePhotoRef, placePhotoAuthor: i.placePhotoAuthor, videoMime: i.videoMime ?? null, uploadedById: i.uploadedById ?? null }));
    return { post: { ...post }, images };
  }

  async listUpcomingEventsByAuthors(authorIds: string[], from: Date, to: Date, limit: number): Promise<PostWithImages[]> {
    const ids = new Set(authorIds);
    return [...this.posts.values()]
      .filter((p) => ids.has(p.authorId) && p.archivedAt === null && !p.eventCancelledAt && !p.eventPrivate && p.eventTitle !== null && p.eventStartsAt !== null && p.eventEndsAt !== null && p.eventEndsAt > from && p.eventStartsAt <= to)
      .sort((a, b) => (a.eventStartsAt as Date).getTime() - (b.eventStartsAt as Date).getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((p) => this.withImages(p));
  }

  async listEventsStartingBetween(from: Date, to: Date, limit: number): Promise<PostWithImages[]> {
    return [...this.posts.values()]
      .filter((p) => p.archivedAt === null && p.eventStartsAt !== null && p.eventStartsAt > from && p.eventStartsAt <= to)
      .sort((a, b) => (a.eventStartsAt as Date).getTime() - (b.eventStartsAt as Date).getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((p) => this.withImages(p));
  }

  async findById(id: string): Promise<PostWithImages | undefined> {
    const post = this.posts.get(id);
    return post ? this.withImages(post) : undefined;
  }

  readonly tags = new Map<string, PostTagRecord>();

  readonly hidden = new Set<string>();
  readonly likes = new Map<string, Date>();
  readonly comments = new Map<string, PostCommentRecord>();
  readonly reports = new Map<string, PostReportRecord>();

  private visibleFor(authorIds: string[], taggedIds: string[], scope: PostScope = {}): PostRecord[] {
    const authors = new Set(authorIds);
    const tagged = new Set(taggedIds);
    const viaTag = new Set([...this.tags.values()].filter((t) => t.status === 'ACCEPTED' && tagged.has(t.userId)).map((t) => t.postId));
    const venues = new Set(scope.venueIds ?? []);
    return [...this.posts.values()].filter(
      (p) =>
        (p.venueId ? venues.has(p.venueId) : authors.has(p.authorId) || viaTag.has(p.id)) &&
        (scope.archived ? p.archivedAt !== null : p.archivedAt === null) &&
        !(scope.hideFor && this.hidden.has(`${p.id}|${scope.hideFor}`)) &&
        !(scope.before && p.createdAt >= scope.before),
    );
  }

  private newestFirst(posts: PostRecord[]): PostRecord[] {
    return posts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
  }

  private static matches(p: PostRecord, only?: PostKindFilter): boolean {
    return only === undefined || (only === 'EVENT') === (p.eventTitle !== null);
  }

  async listFor(authorIds: string[], taggedIds: string[], page: Page, only?: PostKindFilter, scope?: PostScope): Promise<PostWithImages[]> {
    return this.newestFirst(this.visibleFor(authorIds, taggedIds, scope).filter((p) => InMemoryPostRepository.matches(p, only)))
      .slice(page.offset, page.offset + page.limit)
      .map((p) => this.withImages(p));
  }

  async oldestFor(authorIds: string[], taggedIds: string[], scope?: PostScope): Promise<Date | undefined> {
    const all = this.newestFirst(this.visibleFor(authorIds, taggedIds, scope));
    return all.length > 0 ? new Date(all[all.length - 1]!.createdAt) : undefined;
  }

  async countFor(userId: string, only?: PostKindFilter): Promise<number> {
    return this.visibleFor([userId], [userId]).filter((p) => InMemoryPostRepository.matches(p, only)).length;
  }

  async createTags(postId: string, userIds: string[], at: Date): Promise<void> {
    for (const userId of userIds) {
      const key = `${postId}|${userId}`;
      if (!this.tags.has(key)) this.tags.set(key, { postId, userId, status: 'PENDING', createdAt: at });
    }
  }

  async tagsFor(postIds: string[]): Promise<PostTagRecord[]> {
    const set = new Set(postIds);
    return [...this.tags.values()].filter((t) => set.has(t.postId)).map((t) => ({ ...t }));
  }

  async respondTag(postId: string, userId: string, status: PostTagStatus): Promise<boolean> {
    const tag = this.tags.get(`${postId}|${userId}`);
    if (!tag) return false;
    tag.status = status;
    return true;
  }

  async setTagSpot(postId: string, userId: string, spot: PostTagSpot | null): Promise<boolean> {
    const tag = this.tags.get(`${postId}|${userId}`);
    if (!tag) return false;
    tag.spot = spot ? { ...spot } : null;
    return true;
  }

  async removeTag(postId: string, userId: string): Promise<boolean> {
    return this.tags.delete(`${postId}|${userId}`);
  }

  readonly autoTags = new Set<string>();

  async autoTagUsers(userIds: string[]): Promise<Set<string>> {
    return new Set(userIds.filter((id) => this.autoTags.has(id)));
  }

  async setAutoTags(userId: string, on: boolean): Promise<void> {
    if (on) this.autoTags.add(userId);
    else this.autoTags.delete(userId);
  }

  readonly invites = new Map<string, EventInviteRecord>();

  async addInvites(postId: string, userIds: string[], invitedById: string, at: Date): Promise<string[]> {
    const added: string[] = [];
    for (const userId of new Set(userIds)) {
      const key = `${postId}|${userId}`;
      if (this.invites.has(key)) continue;
      this.invites.set(key, { postId, userId, invitedById, createdAt: at });
      added.push(userId);
    }
    return added;
  }

  async listInvites(postId: string): Promise<EventInviteRecord[]> {
    return [...this.invites.values()].filter((i) => i.postId === postId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((i) => ({ ...i }));
  }

  async listByOriginGroup(conversationId: string): Promise<PostWithImages[]> {
    return [...this.posts.values()].filter((p) => p.originGroupId === conversationId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((p) => this.withImages(p));
  }

  async isInvited(postId: string, userId: string): Promise<boolean> {
    return this.invites.has(`${postId}|${userId}`);
  }

  async removeInvite(postId: string, userId: string): Promise<boolean> {
    const key = `${postId}|${userId}`;
    this.tags.delete(key);
    return this.invites.delete(key);
  }

  readonly eventAdmins = new Map<string, EventAdminRecord>();

  async listEventAdmins(postId: string): Promise<EventAdminRecord[]> {
    return [...this.eventAdmins.values()].filter((a) => a.postId === postId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((a) => ({ ...a }));
  }

  async isEventAdmin(postId: string, userId: string): Promise<boolean> {
    return this.eventAdmins.has(`${postId}|${userId}`);
  }

  async setEventPostponed(postId: string, state: PostponedState): Promise<boolean> {
    const post = this.posts.get(postId);
    if (!post) return false;
    post.eventPostponedAt = state.at;
    post.eventPostponedFrom = state.at ? state.from : null;
    return true;
  }

  async setEventCancelled(postId: string, at: Date | null): Promise<boolean> {
    const post = this.posts.get(postId);
    if (!post || !post.eventTitle) return false;
    post.eventCancelledAt = at;
    return true;
  }

  async addEventAdmin(postId: string, userId: string, addedById: string, at: Date): Promise<boolean> {
    const key = `${postId}|${userId}`;
    if (this.eventAdmins.has(key) || !this.posts.has(postId)) return false;
    this.eventAdmins.set(key, { postId, userId, addedById, createdAt: at });
    return true;
  }

  async removeEventAdmin(postId: string, userId: string): Promise<boolean> {
    return this.eventAdmins.delete(`${postId}|${userId}`);
  }

  async listPendingTags(userId: string, page: Page): Promise<PostWithImages[]> {
    const ids = new Set([...this.tags.values()].filter((t) => t.userId === userId && t.status === 'PENDING').map((t) => t.postId));
    return this.newestFirst([...this.posts.values()].filter((p) => ids.has(p.id)))
      .slice(page.offset, page.offset + page.limit)
      .map((p) => this.withImages(p));
  }

  async listAnsweredTags(userId: string, page: Page): Promise<PostWithImages[]> {
    const ids = new Set([...this.tags.values()].filter((t) => t.userId === userId && (t.status === 'ACCEPTED' || t.status === 'DECLINED')).map((t) => t.postId));
    return this.newestFirst([...this.posts.values()].filter((p) => ids.has(p.id) && !p.archivedAt))
      .slice(page.offset, page.offset + page.limit)
      .map((p) => this.withImages(p));
  }

  async delete(postId: string, authorId: string): Promise<boolean> {
    const post = this.posts.get(postId);
    if (!post || post.authorId !== authorId) return false;
    this.posts.delete(postId);
    for (const [key, t] of this.tags) if (t.postId === postId) this.tags.delete(key);
    for (const [id, i] of this.images) if (i.postId === postId) this.images.delete(id);
    for (const key of [...this.likes.keys()]) if (key.startsWith(`${postId}|`)) this.likes.delete(key);
    for (const [id, c] of this.comments) if (c.postId === postId) this.comments.delete(id);
    for (const [key, r] of this.reports) if (r.postId === postId) this.reports.delete(key);
    for (const key of [...this.hidden]) if (key.startsWith(`${postId}|`)) this.hidden.delete(key);
    return true;
  }

  async update(postId: string, authorId: string, patch: PostPatch): Promise<boolean> {
    const post = this.posts.get(postId);
    if (!post || post.authorId !== authorId) return false;
    Object.assign(post, patch);
    return true;
  }

  async setArchived(postId: string, authorId: string, at: Date | null): Promise<boolean> {
    const post = this.posts.get(postId);
    if (!post || post.authorId !== authorId) return false;
    post.archivedAt = at;
    return true;
  }

  async listArchived(authorId: string, page: Page): Promise<PostWithImages[]> {
    return this.newestFirst([...this.posts.values()].filter((p) => p.authorId === authorId && p.archivedAt !== null))
      .slice(page.offset, page.offset + page.limit)
      .map((p) => this.withImages(p));
  }

  async replaceImage(postId: string, imageId: string, newId: string, mime: string, data: Uint8Array): Promise<boolean> {
    const image = this.images.get(imageId);
    if (!image || image.postId !== postId || image.data === null) return false;
    this.images.delete(imageId);
    this.images.set(newId, { ...image, id: newId, mime, data: new Uint8Array(data) });
    return true;
  }

  async setCover(postId: string, newId: string, mime: string, data: Uint8Array, uploadedById: string | null = null): Promise<void> {
    const first = [...this.images.values()].filter((i) => i.postId === postId).sort((a, b) => a.position - b.position)[0];
    if (first) this.images.delete(first.id);
    this.images.set(newId, { id: newId, postId, position: first?.position ?? 0, mime, data: new Uint8Array(data), placePhotoRef: null, placePhotoAuthor: null, videoMime: null, videoData: null, uploadedById });
  }

  async setPlaceCover(postId: string, newId: string, placePhotoRef: string, placePhotoAuthor: string | null): Promise<void> {
    const first = [...this.images.values()].filter((i) => i.postId === postId).sort((a, b) => a.position - b.position)[0];
    if (first) this.images.delete(first.id);
    this.images.set(newId, { id: newId, postId, position: first?.position ?? 0, mime: null, data: null, placePhotoRef, placePhotoAuthor, videoMime: null, videoData: null, uploadedById: null });
  }

  async hide(postId: string, userId: string): Promise<void> {
    this.hidden.add(`${postId}|${userId}`);
  }

  async hiddenAmong(userId: string, postIds: string[]): Promise<string[]> {
    return [...new Set(postIds)].filter((id) => this.hidden.has(`${id}|${userId}`));
  }

  async like(postId: string, userId: string, at: Date): Promise<void> {
    const key = `${postId}|${userId}`;
    if (!this.likes.has(key)) this.likes.set(key, at);
  }

  async unlike(postId: string, userId: string): Promise<void> {
    this.likes.delete(`${postId}|${userId}`);
  }

  async likeStats(postIds: string[], viewerId: string): Promise<{ postId: string; count: number; liked: boolean }[]> {
    return postIds.map((postId) => ({
      postId,
      count: [...this.likes.keys()].filter((k) => k.startsWith(`${postId}|`)).length,
      liked: this.likes.has(`${postId}|${viewerId}`),
    }));
  }

  async listLikers(postId: string, page: Page): Promise<string[]> {
    return [...this.likes.entries()]
      .filter(([k]) => k.startsWith(`${postId}|`))
      .map(([k, at]) => ({ userId: k.slice(postId.length + 1), at }))
      .sort((a, b) => b.at.getTime() - a.at.getTime() || a.userId.localeCompare(b.userId))
      .slice(page.offset, page.offset + page.limit)
      .map((r) => r.userId);
  }

  async listEngagement(userId: string, since: Date, limit: number): Promise<EngagementRow[]> {
    const rows: EngagementRow[] = [];
    for (const [key, at] of this.likes) {
      const [postId, who] = key.split('|');
      if (who === userId && at >= since && this.posts.has(postId!)) rows.push({ postId: postId!, kind: 'LIKE', at });
    }
    for (const c of this.comments.values()) if (c.authorId === userId && c.createdAt >= since && this.posts.has(c.postId)) rows.push({ postId: c.postId, kind: 'COMMENT', at: c.createdAt });
    return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async addComment(comment: PostCommentRecord): Promise<void> {
    this.comments.set(comment.id, { ...comment });
  }

  async findComment(id: string): Promise<PostCommentRecord | undefined> {
    const c = this.comments.get(id);
    return c ? { ...c } : undefined;
  }

  async listComments(postId: string, page: Page): Promise<PostCommentRecord[]> {
    return [...this.comments.values()]
      .filter((c) => c.postId === postId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(page.offset, page.offset + page.limit)
      .map((c) => ({ ...c }));
  }

  readonly commentLikes = new Map<string, Date>();

  async deleteComment(id: string): Promise<void> {
    this.comments.delete(id);
    for (const key of [...this.commentLikes.keys()]) if (key.startsWith(`${id}|`)) this.commentLikes.delete(key);
    for (const c of this.comments.values()) if (c.parentId === id) c.parentId = null;
  }

  async likeComment(commentId: string, userId: string, at: Date): Promise<void> {
    const key = `${commentId}|${userId}`;
    if (!this.commentLikes.has(key)) this.commentLikes.set(key, at);
  }

  async unlikeComment(commentId: string, userId: string): Promise<void> {
    this.commentLikes.delete(`${commentId}|${userId}`);
  }

  async commentLikeStats(commentIds: string[], viewerId: string): Promise<{ commentId: string; count: number; liked: boolean }[]> {
    return commentIds.map((commentId) => ({
      commentId,
      count: [...this.commentLikes.keys()].filter((k) => k.startsWith(`${commentId}|`)).length,
      liked: this.commentLikes.has(`${commentId}|${viewerId}`),
    }));
  }

  async commentCounts(postIds: string[]): Promise<{ postId: string; count: number }[]> {
    return postIds.map((postId) => ({ postId, count: [...this.comments.values()].filter((c) => c.postId === postId).length }));
  }

  async report(report: PostReportRecord): Promise<void> {
    this.reports.set(`${report.postId}|${report.reporterId}`, { ...report });
  }

  async findImage(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    const i = this.images.get(imageId);
    return i && i.data && i.mime ? { mime: i.mime, data: new Uint8Array(i.data) } : undefined;
  }

  async attachVideo(postId: string, imageId: string, mime: string, data: Uint8Array): Promise<boolean> {
    const i = this.images.get(imageId);
    if (!i || i.postId !== postId || i.data === null) return false;
    this.images.set(imageId, { ...i, videoMime: mime, videoData: new Uint8Array(data) });
    return true;
  }

  async findVideo(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    const i = this.images.get(imageId);
    return i && i.videoData && i.videoMime ? { mime: i.videoMime, data: new Uint8Array(i.videoData) } : undefined;
  }
}

export class InMemoryEventRoomRepository implements EventRoomRepository {
  private readonly postsRepo: InMemoryPostRepository;
  /** Para saber quando começam os eventos dos locais (o banco faz isso com um join). */
  private readonly placesRepo: InMemoryPlaceRepository | undefined;
  readonly going = new Map<string, { ref: EventRef; userId: string; createdAt: Date; onProfile: boolean }>();
  readonly reminded = new Set<string>();
  readonly reminderChoices = new Map<string, { ref: EventRef; userId: string; reminders: EventReminderOption[] }>();

  constructor(postsRepo: InMemoryPostRepository, placesRepo?: InMemoryPlaceRepository) {
    this.postsRepo = postsRepo;
    this.placesRepo = placesRepo;
  }

  private static key(ref: EventRef): string {
    return `${ref.source}:${ref.id}`;
  }

  async addGoing(ref: EventRef, userId: string, at: Date, onProfile = false): Promise<boolean> {
    const key = `${InMemoryEventRoomRepository.key(ref)}|${userId}`;
    if (this.going.has(key)) return false;
    this.going.set(key, { ref: { ...ref }, userId, createdAt: at, onProfile });
    return true;
  }

  async setGoingOnProfile(ref: EventRef, userId: string, onProfile: boolean): Promise<boolean> {
    const row = this.going.get(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
    if (!row || !this.alive(ref)) return false;
    row.onProfile = onProfile;
    return true;
  }

  async goingOnProfile(ref: EventRef, userId: string): Promise<boolean | undefined> {
    const row = this.going.get(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
    return row && this.alive(ref) ? row.onProfile : undefined;
  }

  async markReminded(ref: EventRef, userId: string, kind: EventReminderOption): Promise<boolean> {
    const key = `${InMemoryEventRoomRepository.key(ref)}|${userId}|${kind}`;
    if (this.reminded.has(key)) return false;
    this.reminded.add(key);
    return true;
  }

  async listGoingStartingBetween(from: Date, to: Date, limit: number): Promise<{ ref: EventRef; userId: string; createdAt: Date; startsAt: Date }[]> {
    const out: { ref: EventRef; userId: string; createdAt: Date; startsAt: Date }[] = [];
    for (const g of this.going.values()) {
      let startsAt: Date | null | undefined;
      if (g.ref.source === 'PLACE') {
        const event = this.placesRepo?.events.get(g.ref.id);
        startsAt = event && !event.cancelledAt && !(event.postponedAt && !event.postponedFrom) ? event.startsAt : null;
      } else {
        const post = this.postsRepo.posts.get(g.ref.id);
        startsAt = post && post.archivedAt === null && !post.eventCancelledAt && !(post.eventPostponedAt && !post.eventPostponedFrom) ? post.eventStartsAt : null;
      }
      if (startsAt && startsAt > from && startsAt <= to) out.push({ ref: { ...g.ref }, userId: g.userId, createdAt: g.createdAt, startsAt });
    }
    return out.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, limit);
  }

  async listReminderChoices(refs: EventRef[]): Promise<{ ref: EventRef; userId: string; reminders: EventReminderOption[] }[]> {
    const wanted = new Set(refs.map((r) => InMemoryEventRoomRepository.key(r)));
    return [...this.reminderChoices.values()].filter((c) => wanted.has(InMemoryEventRoomRepository.key(c.ref))).map((c) => ({ ref: { ...c.ref }, userId: c.userId, reminders: [...c.reminders] }));
  }

  async getReminderChoice(ref: EventRef, userId: string): Promise<EventReminderOption[] | undefined> {
    const row = this.reminderChoices.get(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
    return row ? [...row.reminders] : undefined;
  }

  async setReminderChoice(ref: EventRef, userId: string, reminders: EventReminderOption[] | null): Promise<void> {
    const key = `${InMemoryEventRoomRepository.key(ref)}|${userId}`;
    if (reminders === null) this.reminderChoices.delete(key);
    else this.reminderChoices.set(key, { ref: { ...ref }, userId, reminders: [...reminders] });
  }

  async removeGoing(ref: EventRef, userId: string): Promise<boolean> {
    return this.going.delete(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
  }

  readonly missed = new Map<string, { ref: EventRef; userId: string; createdAt: Date }>();
  readonly placePositions = new Map<string, { userId: string; lat: number; lng: number; updatedAt: Date }>();

  async savePlacePosition(ref: EventRef, userId: string, position: { lat: number; lng: number }, at: Date): Promise<void> {
    this.placePositions.set(`${InMemoryEventRoomRepository.key(ref)}|${userId}`, { userId, lat: position.lat, lng: position.lng, updatedAt: at });
  }

  async deletePlacePosition(ref: EventRef, userId: string): Promise<void> {
    this.placePositions.delete(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
  }

  async listPlacePositions(ref: EventRef): Promise<{ userId: string; lat: number; lng: number; updatedAt: Date }[]> {
    const prefix = `${InMemoryEventRoomRepository.key(ref)}|`;
    return [...this.placePositions.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => ({ ...v })).sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
  }

  async setMissed(ref: EventRef, userId: string, missed: boolean, at: Date): Promise<void> {
    const key = `${InMemoryEventRoomRepository.key(ref)}|${userId}`;
    if (missed) this.missed.set(key, { ref, userId, createdAt: at });
    else this.missed.delete(key);
  }

  async isMissed(ref: EventRef, userId: string): Promise<boolean> {
    return this.missed.has(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
  }

  async listMissed(userId: string, limit: number): Promise<{ ref: EventRef; createdAt: Date }[]> {
    return [...this.missed.values()].filter((m) => m.userId === userId && this.alive(m.ref)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit).map((m) => ({ ref: m.ref, createdAt: m.createdAt }));
  }

  /** Evento de pessoa apagado leva a presença e os posts junto (como o ON DELETE CASCADE do banco). */
  private alive(ref: EventRef): boolean {
    return ref.source === 'PLACE' || this.postsRepo.posts.has(ref.id);
  }

  async isGoing(ref: EventRef, userId: string): Promise<boolean> {
    return this.alive(ref) && this.going.has(`${InMemoryEventRoomRepository.key(ref)}|${userId}`);
  }

  async listGoing(ref: EventRef): Promise<EventAttendanceRecord[]> {
    const key = InMemoryEventRoomRepository.key(ref);
    if (!this.alive(ref)) return [];
    return [...this.going.values()]
      .filter((r) => InMemoryEventRoomRepository.key(r.ref) === key)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.userId < b.userId ? -1 : 1))
      .map((r) => ({ userId: r.userId, createdAt: r.createdAt }));
  }

  async countGoing(refs: EventRef[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (const ref of refs) out.set(ref.id, 0);
    for (const r of this.going.values()) if (this.alive(r.ref) && out.has(r.ref.id) && refs.some((x) => x.source === r.ref.source && x.id === r.ref.id)) out.set(r.ref.id, (out.get(r.ref.id) ?? 0) + 1);
    return out;
  }

  async countGoingByUser(refs: EventRef[]): Promise<{ userId: string; count: number }[]> {
    const out = new Map<string, number>();
    for (const r of this.going.values()) {
      if (!this.alive(r.ref) || !refs.some((x) => x.source === r.ref.source && x.id === r.ref.id)) continue;
      out.set(r.userId, (out.get(r.userId) ?? 0) + 1);
    }
    return [...out].map(([userId, count]) => ({ userId, count }));
  }

  async listGoingByUser(userId: string, limit: number): Promise<{ ref: EventRef; createdAt: Date; onProfile: boolean }[]> {
    return [...this.going.values()]
      .filter((r) => r.userId === userId && this.alive(r.ref))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ref: { ...r.ref }, createdAt: r.createdAt, onProfile: r.onProfile }));
  }

  readonly stories = new Map<string, EventStoryRecord>();

  async addStory(story: EventStoryRecord): Promise<void> {
    this.stories.set(story.id, { ...story, ref: { ...story.ref }, data: new Uint8Array(story.data) });
  }

  async listStories(ref: EventRef, now: Date): Promise<EventStoryMeta[]> {
    if (!this.alive(ref)) return [];
    return [...this.stories.values()]
      .filter((s) => s.ref.source === ref.source && s.ref.id === ref.id && s.expiresAt.getTime() > now.getTime())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map(({ data: _data, ...meta }) => ({ ...meta, ref: { ...meta.ref } }));
  }

  async listProfileStories(userIds: string[], now: Date): Promise<EventStoryMeta[]> {
    const ids = new Set(userIds);
    return [...this.stories.values()]
      .filter((s) => ids.has(s.userId) && s.onProfile === true && this.alive(s.ref) && s.expiresAt.getTime() > now.getTime())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map(({ data: _data, ...meta }) => ({ ...meta, ref: { ...meta.ref } }));
  }

  async findStory(id: string): Promise<EventStoryMeta | undefined> {
    const s = this.stories.get(id);
    if (!s || !this.alive(s.ref)) return undefined;
    const { data: _data, ...meta } = s;
    return { ...meta, ref: { ...meta.ref } };
  }

  async listPastStoriesByUser(userId: string, now: Date, limit: number, before?: { createdAt: Date; id: string }): Promise<EventStoryMeta[]> {
    const after = (s: EventStoryRecord) => !before || s.createdAt.getTime() < before.createdAt.getTime() || (s.createdAt.getTime() === before.createdAt.getTime() && s.id < before.id);
    return [...this.stories.values()]
      .filter((s) => s.userId === userId && this.alive(s.ref) && s.expiresAt.getTime() <= now.getTime() && after(s))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map(({ data: _data, ...meta }) => ({ ...meta, ref: { ...meta.ref } }));
  }

  async findStoryMedia(id: string): Promise<{ mime: string; data: Uint8Array; expiresAt: Date } | undefined> {
    const s = this.stories.get(id);
    return s && this.alive(s.ref) ? { mime: s.mime, data: new Uint8Array(s.data), expiresAt: s.expiresAt } : undefined;
  }

  async deleteStory(id: string): Promise<void> {
    this.stories.delete(id);
    for (const [key, r] of this.storyReports) if (r.storyId === id) this.storyReports.delete(key);
  }

  readonly storyReports = new Map<string, EventStoryReportRecord>();

  async reportStory(report: EventStoryReportRecord): Promise<boolean> {
    const key = `${report.storyId}|${report.reporterId}`;
    if (this.storyReports.has(key) || !this.stories.has(report.storyId)) return false;
    this.storyReports.set(key, { ...report });
    return true;
  }

  async reportedStoryIds(userId: string, storyIds: string[]): Promise<Set<string>> {
    return new Set(storyIds.filter((id) => this.storyReports.has(`${id}|${userId}`)));
  }

  readonly storyLikes = new Set<string>();

  async setStoryLike(storyId: string, userId: string, liked: boolean): Promise<boolean> {
    const key = `${storyId}|${userId}`;
    if (liked === this.storyLikes.has(key) || (liked && !this.stories.has(storyId))) return false;
    if (liked) this.storyLikes.add(key);
    else this.storyLikes.delete(key);
    return true;
  }

  async likedStoryIds(userId: string, storyIds: string[]): Promise<Set<string>> {
    return new Set(storyIds.filter((id) => this.storyLikes.has(`${id}|${userId}`)));
  }

  readonly storyViews = new Set<string>();
  readonly storyViewAt = new Map<string, Date>();

  async recordStoryView(storyId: string, userId: string, at?: Date): Promise<boolean> {
    const key = `${storyId}|${userId}`;
    if (!this.stories.has(storyId) || this.storyViews.has(key)) return false;
    this.storyViews.add(key);
    this.storyViewAt.set(key, at ?? new Date(0));
    return true;
  }

  async listStoryViewers(storyId: string, limit: number): Promise<{ userId: string; at: Date; liked: boolean }[]> {
    return [...this.storyViews]
      .filter((key) => key.startsWith(`${storyId}|`))
      .map((key) => ({ userId: key.slice(storyId.length + 1), at: this.storyViewAt.get(key) ?? new Date(0), liked: this.storyLikes.has(key) }))
      .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.userId < b.userId ? -1 : 1))
      .slice(0, limit);
  }

  async storyViewCounts(storyIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const key of this.storyViews) {
      const id = key.split('|')[0]!;
      if (storyIds.includes(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  readonly storyHidden = new Map<string, StoryHiddenRecord>();

  async setStoryHidden(record: StoryHiddenRecord): Promise<void> {
    const key = `${record.ownerId}|${record.otherId}`;
    if (record.hideTheirs || record.hideMine) this.storyHidden.set(key, { ...record });
    else this.storyHidden.delete(key);
  }

  async listStoryHidden(userId: string): Promise<StoryHiddenRecord[]> {
    return [...this.storyHidden.values()].filter((r) => r.ownerId === userId || r.otherId === userId).map((r) => ({ ...r }));
  }

}

/** Feed em memória. Os alvos são conferidos nos repositórios de posts (evento de pessoa) e de locais. */
export class InMemoryFeedRepository implements FeedRepository {
  private readonly postsRepo: InMemoryPostRepository;
  private readonly places: InMemoryPlaceRepository;
  readonly policies = new Map<string, FeedPolicy>();
  readonly posts = new Map<string, FeedPostRecord>();
  readonly images = new Map<string, { postId: string; position: number; mime: string; data: Uint8Array }>();
  readonly reactions = new Map<string, { postId: string; userId: string; emoji: string; createdAt?: Date }>();
  readonly comments = new Map<string, FeedCommentRecord>();
  readonly commentReactions = new Map<string, { commentId: string; userId: string; emoji: string }>();

  constructor(postsRepo: InMemoryPostRepository, places: InMemoryPlaceRepository) {
    this.postsRepo = postsRepo;
    this.places = places;
  }

  private static key(target: FeedTarget): string {
    return `${target.type}:${target.id}`;
  }

  /** O alvo ainda existe (apagar o evento ou o local leva o feed junto, como no banco). */
  private exists(target: FeedTarget): boolean {
    if (target.type === 'USER_EVENT') return this.postsRepo.posts.get(target.id)?.eventTitle != null;
    if (target.type === 'PLACE_EVENT') return this.places.events.has(target.id);
    return this.places.venues.has(target.id);
  }

  async getPolicy(target: FeedTarget): Promise<FeedPolicy> {
    return this.policies.get(InMemoryFeedRepository.key(target)) ?? 'OWNER_ONLY';
  }

  async setPolicy(target: FeedTarget, policy: FeedPolicy): Promise<boolean> {
    if (!this.exists(target)) return false;
    this.policies.set(InMemoryFeedRepository.key(target), policy);
    return true;
  }

  async createPost(post: FeedPostRecord, images: FeedImageInput[]): Promise<void> {
    this.posts.set(post.id, { ...post, target: { ...post.target } });
    images.forEach((img, position) => this.images.set(img.id, { postId: post.id, position, mime: img.mime, data: new Uint8Array(img.data) }));
  }

  private withImages(post: FeedPostRecord): FeedPostWithImages {
    const imageIds = [...this.images.entries()]
      .filter(([, i]) => i.postId === post.id)
      .sort((a, b) => a[1].position - b[1].position)
      .map(([id]) => id);
    return { post: { ...post, target: { ...post.target } }, imageIds };
  }

  async setPostPublic(id: string, isPublic: boolean): Promise<boolean> {
    const post = this.posts.get(id);
    if (!post) return false;
    post.isPublic = isPublic;
    return true;
  }

  async listPublicEventPhotos(placeEventIds: string[], limit: number): Promise<PublicFeedPhoto[]> {
    const wanted = new Set(placeEventIds);
    const posts = [...this.posts.values()]
      .filter((p) => p.isPublic === true && p.status === 'PUBLISHED' && p.target.type === 'PLACE_EVENT' && wanted.has(p.target.id) && this.exists(p.target))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
    const out: PublicFeedPhoto[] = [];
    for (const post of posts) {
      for (const imageId of this.withImages(post).imageIds) out.push({ imageId, postId: post.id, authorId: post.authorId, placeEventId: post.target.id, createdAt: post.createdAt });
    }
    return out.slice(0, Math.max(0, limit));
  }

  async findPost(id: string): Promise<FeedPostWithImages | undefined> {
    const post = this.posts.get(id);
    return post && this.exists(post.target) ? this.withImages(post) : undefined;
  }

  async listPosts(target: FeedTarget, query: { status: FeedPostStatus; before?: FeedCursor; limit: number }): Promise<FeedPostWithImages[]> {
    if (!this.exists(target)) return [];
    const key = InMemoryFeedRepository.key(target);
    const before = query.before;
    return [...this.posts.values()]
      .filter((p) => InMemoryFeedRepository.key(p.target) === key && p.status === query.status)
      .filter((p) => !before || p.createdAt.getTime() < before.createdAt.getTime() || (p.createdAt.getTime() === before.createdAt.getTime() && p.id < before.id))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, query.limit)
      .map((p) => this.withImages(p));
  }

  async countPosts(target: FeedTarget, status: FeedPostStatus): Promise<number> {
    if (!this.exists(target)) return 0;
    const key = InMemoryFeedRepository.key(target);
    return [...this.posts.values()].filter((p) => InMemoryFeedRepository.key(p.target) === key && p.status === status).length;
  }

  async approvePost(id: string, at: Date): Promise<boolean> {
    const post = this.posts.get(id);
    if (!post || post.status !== 'PENDING') return false;
    post.status = 'PUBLISHED';
    post.reviewedAt = at;
    return true;
  }

  async deletePost(id: string): Promise<boolean> {
    if (!this.posts.delete(id)) return false;
    for (const [k, i] of this.images) if (i.postId === id) this.images.delete(k);
    for (const [k, r] of this.reactions) if (r.postId === id) this.reactions.delete(k);
    for (const c of [...this.comments.values()]) if (c.postId === id) await this.deleteComment(c.id);
    for (const [k, r] of this.reports) if (r.postId === id) this.reports.delete(k);
    return true;
  }

  async findImage(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    const img = this.images.get(id);
    return img && this.posts.has(img.postId) ? { mime: img.mime, data: new Uint8Array(img.data) } : undefined;
  }

  async setReaction(postId: string, userId: string, emoji: string, at?: Date): Promise<void> {
    if (this.posts.has(postId)) this.reactions.set(`${postId}|${userId}`, { postId, userId, emoji, ...(at ? { createdAt: at } : {}) });
  }

  async removeReaction(postId: string, userId: string): Promise<void> {
    this.reactions.delete(`${postId}|${userId}`);
  }

  private static stats(ids: string[], rows: { id: string; userId: string; emoji: string }[], viewerId: string): FeedReactionStats[] {
    return ids.map((id) => {
      const mine = rows.find((r) => r.id === id && r.userId === viewerId)?.emoji ?? null;
      const counts = new Map<string, number>();
      for (const r of rows) if (r.id === id) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
      return { id, mine, counts: [...counts].map(([emoji, count]) => ({ emoji, count })).sort((a, b) => b.count - a.count || (a.emoji < b.emoji ? -1 : 1)) };
    });
  }

  async reactionStats(postIds: string[], viewerId: string): Promise<FeedReactionStats[]> {
    return InMemoryFeedRepository.stats(postIds, [...this.reactions.values()].map((r) => ({ id: r.postId, userId: r.userId, emoji: r.emoji })), viewerId);
  }

  async commentCounts(postIds: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>(postIds.map((id) => [id, 0]));
    for (const c of this.comments.values()) if (out.has(c.postId)) out.set(c.postId, (out.get(c.postId) ?? 0) + 1);
    return out;
  }

  async addComment(comment: FeedCommentRecord): Promise<void> {
    this.comments.set(comment.id, { ...comment });
  }

  async findComment(id: string): Promise<FeedCommentRecord | undefined> {
    const c = this.comments.get(id);
    return c && this.posts.has(c.postId) ? { ...c } : undefined;
  }

  async listComments(postId: string, query: { after?: FeedCursor; limit: number }): Promise<FeedCommentRecord[]> {
    const after = query.after;
    return [...this.comments.values()]
      .filter((c) => c.postId === postId)
      .filter((c) => !after || c.createdAt.getTime() > after.createdAt.getTime() || (c.createdAt.getTime() === after.createdAt.getTime() && c.id > after.id))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, query.limit)
      .map((c) => ({ ...c }));
  }

  async deleteComment(id: string): Promise<boolean> {
    if (!this.comments.delete(id)) return false;
    for (const c of this.comments.values()) if (c.parentId === id) c.parentId = null;
    for (const [k, r] of this.commentReactions) if (r.commentId === id) this.commentReactions.delete(k);
    for (const [k, r] of this.reports) if (r.commentId === id) this.reports.delete(k);
    return true;
  }

  async setCommentReaction(commentId: string, userId: string, emoji: string): Promise<void> {
    if (this.comments.has(commentId)) this.commentReactions.set(`${commentId}|${userId}`, { commentId, userId, emoji });
  }

  async removeCommentReaction(commentId: string, userId: string): Promise<void> {
    this.commentReactions.delete(`${commentId}|${userId}`);
  }

  async commentReactionStats(commentIds: string[], viewerId: string): Promise<FeedReactionStats[]> {
    return InMemoryFeedRepository.stats(commentIds, [...this.commentReactions.values()].map((r) => ({ id: r.commentId, userId: r.userId, emoji: r.emoji })), viewerId);
  }

  // ---------- Denúncias ----------

  readonly reports = new Map<string, FeedReportRecord>();

  private static reportKey(r: { reporterId: string; postId: string; commentId: string | null }): string {
    return `${r.reporterId}|${r.postId}|${r.commentId ?? ''}`;
  }

  async addReport(report: FeedReportRecord): Promise<boolean> {
    const key = InMemoryFeedRepository.reportKey(report);
    if (this.reports.has(key) || !this.posts.has(report.postId)) return false;
    if (report.commentId !== null && !this.comments.has(report.commentId)) return false;
    this.reports.set(key, { ...report });
    return true;
  }

  async reportedPostIds(userId: string, postIds: string[]): Promise<Set<string>> {
    return new Set(postIds.filter((id) => this.reports.has(`${userId}|${id}|`)));
  }

  async reportedCommentIds(userId: string, commentIds: string[]): Promise<Set<string>> {
    const wanted = new Set(commentIds);
    const out = new Set<string>();
    for (const r of this.reports.values()) if (r.reporterId === userId && r.commentId !== null && wanted.has(r.commentId)) out.add(r.commentId);
    return out;
  }

  async listReports(open: boolean, page: Page): Promise<FeedReportRecord[]> {
    return [...this.reports.values()]
      .filter((r) => (open ? !r.resolvedAt : !!r.resolvedAt))
      .sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0)) || (a.id < b.id ? -1 : 1))
      .slice(page.offset, page.offset + page.limit)
      .map((r) => ({ ...r }));
  }

  async findReport(id: string): Promise<FeedReportRecord | undefined> {
    for (const r of this.reports.values()) if (r.id === id) return { ...r };
    return undefined;
  }

  async resolveReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean> {
    for (const [key, r] of this.reports) {
      if (r.id !== id) continue;
      if (r.resolvedAt) return false;
      this.reports.set(key, { ...r, resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note });
      return true;
    }
    return false;
  }

  async countOpenReports(): Promise<number> {
    return [...this.reports.values()].filter((r) => !r.resolvedAt).length;
  }

  async openReportCounts(postIds: string[], commentIds: string[]): Promise<{ posts: Map<string, number>; comments: Map<string, number> }> {
    const posts = new Map<string, number>(postIds.map((id) => [id, 0]));
    const comments = new Map<string, number>(commentIds.map((id) => [id, 0]));
    for (const r of this.reports.values()) {
      if (r.resolvedAt) continue;
      if (r.commentId === null && posts.has(r.postId)) posts.set(r.postId, (posts.get(r.postId) ?? 0) + 1);
      if (r.commentId !== null && comments.has(r.commentId)) comments.set(r.commentId, (comments.get(r.commentId) ?? 0) + 1);
    }
    return { posts, comments };
  }

  async countAdminPosts(query: { status?: FeedPostStatus; text: string }): Promise<number> {
    return (await this.adminListPosts({ ...query, page: { limit: Number.MAX_SAFE_INTEGER, offset: 0 } })).length;
  }

  async countReports(open: boolean): Promise<number> {
    return (await this.listReports(open, { limit: Number.MAX_SAFE_INTEGER, offset: 0 })).length;
  }

  async adminListPosts(query: { status?: FeedPostStatus; text: string; page: Page }): Promise<FeedPostWithImages[]> {
    const q = query.text.trim().toLowerCase();
    return [...this.posts.values()]
      .filter((p) => this.exists(p.target) && (!query.status || p.status === query.status) && (!q || (p.body ?? '').toLowerCase().includes(q)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(query.page.offset, query.page.offset + query.page.limit)
      .map((p) => this.withImages(p));
  }

  async countAllPosts(status: FeedPostStatus): Promise<number> {
    return [...this.posts.values()].filter((p) => this.exists(p.target) && p.status === status).length;
  }

  /** Sininho por evento: quem ligou, na ordem em que ligou. */
  readonly bells = new Map<string, string[]>();

  async setBell(target: FeedTarget, userId: string, on: boolean): Promise<boolean> {
    if (target.type === 'VENUE' || !this.exists(target)) return false;
    const key = InMemoryFeedRepository.key(target);
    const users = (this.bells.get(key) ?? []).filter((u) => u !== userId);
    if (on) users.push(userId);
    this.bells.set(key, users);
    return true;
  }

  async hasBell(target: FeedTarget, userId: string): Promise<boolean> {
    return this.exists(target) && (this.bells.get(InMemoryFeedRepository.key(target)) ?? []).includes(userId);
  }

  async listBellUsers(target: FeedTarget, limit: number): Promise<string[]> {
    if (!this.exists(target)) return [];
    return (this.bells.get(InMemoryFeedRepository.key(target)) ?? []).slice(0, limit);
  }
}

/** Gestão em memória: lê e age direto nos outros repositórios em memória. */
export class InMemoryAdminRepository implements AdminRepository {
  readonly audit = new Map<string, AuditRecord>();
  private readonly users: InMemoryUserRepository;
  private readonly posts: InMemoryPostRepository;
  private readonly conversations: InMemoryConversationRepository;
  private readonly places: InMemoryPlaceRepository;
  private readonly claims: InMemoryVenueClaimRepository;
  private readonly eventRoom: InMemoryEventRoomRepository;
  private readonly identities: InMemoryIdentityRepository | undefined;
  private readonly follows: InMemoryFollowRepository | undefined;

  constructor(parts: { users: InMemoryUserRepository; posts: InMemoryPostRepository; conversations: InMemoryConversationRepository; places: InMemoryPlaceRepository; claims: InMemoryVenueClaimRepository; eventRoom: InMemoryEventRoomRepository; identities?: InMemoryIdentityRepository; follows?: InMemoryFollowRepository }) {
    this.follows = parts.follows;
    this.eventRoom = parts.eventRoom;
    this.identities = parts.identities;
    this.users = parts.users;
    this.posts = parts.posts;
    this.conversations = parts.conversations;
    this.places = parts.places;
    this.claims = parts.claims;
  }

  private username(id: string): string {
    return this.users.profiles.get(id)?.username ?? '(removido)';
  }

  private reportsAgainst(userId: string): number {
    let n = 0;
    for (const r of this.posts.reports.values()) if (this.posts.posts.get(r.postId)?.authorId === userId) n += 1;
    for (const r of this.conversations.reports.values()) if (r.reportedUserId === userId) n += 1;
    return n;
  }

  async stats() {
    const posts = [...this.posts.posts.values()];
    return {
      users: this.users.users.size,
      suspendedUsers: [...this.users.users.values()].filter((u) => u.status === 'SUSPENDED').length,
      venues: this.places.venues.size,
      venuesWithOwner: [...this.places.venues.values()].filter((v) => v.ownerId).length,
      placeEvents: this.places.events.size,
      userEvents: posts.filter((p) => p.eventTitle !== null).length,
      posts: posts.length,
      pendingClaims: [...this.claims.claims.values()].filter((c) => c.status === 'PENDING').length,
      approvedClaims: [...this.claims.claims.values()].filter((c) => c.status === 'APPROVED').length,
      openPostReports: [...this.posts.reports.values()].filter((r) => !r.resolvedAt).length,
      openConversationReports: [...this.conversations.reports.values()].filter((r) => !r.resolvedAt).length,
      openStoryReports: [...this.eventRoom.storyReports.values()].filter((r) => !r.resolvedAt).length,
      openUserReports: [...this.users.reports.values()].filter((r) => !r.resolvedAt).length,
    };
  }

  async searchUsers(text: string, status: UserStatus | undefined, page: Page) {
    const q = fold(text.trim());
    const rows: AdminUserRow[] = [];
    for (const u of this.users.users.values()) {
      const p = this.users.profiles.get(u.id);
      if (!p) continue;
      if (status && u.status !== status) continue;
      if (q && !fold(`${u.email} ${p.username} ${p.displayName}`).includes(q)) continue;
      rows.push({ id: u.id, email: u.email, username: p.username, displayName: p.displayName, status: u.status, role: u.role, createdAt: u.createdAt, postsCount: [...this.posts.posts.values()].filter((x) => x.authorId === u.id).length, reportsCount: this.reportsAgainst(u.id), birthDate: u.birthDate ?? null, loginProviders: this.providersOf(u.id), lastAppOpenAt: u.lastAppOpenAt ?? null });
    }
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
    sortRows(rows, page, { username: (r) => r.username, email: (r) => r.email, status: (r) => r.status, posts: (r) => r.postsCount, birthDate: (r) => r.birthDate, createdAt: (r) => r.createdAt.getTime(), lastAppOpen: (r) => r.lastAppOpenAt?.getTime() ?? null });
    return rows.slice(page.offset, page.offset + page.limit);
  }

  private providersOf(userId: string): ExternalProvider[] {
    const set = new Set<ExternalProvider>();
    for (const [key, id] of this.identities?.rows ?? []) if (id === userId) set.add(key.split('|')[0] as ExternalProvider);
    return [...set].sort();
  }

  async setUserStatus(userId: string, status: UserStatus) {
    const u = this.users.users.get(userId);
    if (!u) return false;
    this.users.users.set(userId, { ...u, status });
    return true;
  }

  async searchVenues(text: string, page: Page, filter: AdminVenueFilter = {}) {
    const q = fold(text.trim());
    const rows: AdminVenueRow[] = [];
    const pending = new Set([...this.claims.claims.values()].filter((c) => c.status === 'PENDING').map((c) => c.venueId));
    for (const v of this.places.venues.values()) {
      if (q && !fold(`${v.name} ${v.address ?? ''}`).includes(q)) continue;
      const eventsCount = [...this.places.events.values()].filter((e) => e.venueId === v.id).length;
      const f = filter;
      if (f.owner !== undefined && Boolean(v.ownerId) !== f.owner) continue;
      if (f.category !== undefined && (f.category === '' ? Boolean(v.category) : v.category !== f.category)) continue;
      if (f.source === 'GOOGLE' && !v.externalKey?.startsWith('google:')) continue;
      if (f.source === 'OSM' && !v.externalKey?.startsWith('osm:')) continue;
      if (f.source === 'MANUAL' && v.externalKey) continue;
      if (f.events !== undefined && eventsCount > 0 !== f.events) continue;
      if (f.pendingClaim && !pending.has(v.id)) continue;
      if (f.sample !== undefined && v.isSample !== f.sample) continue;
      if (f.kind === 'ORGANIZATION' && !v.isOrganization) continue;
      if (f.kind === 'USER_CREATED' && !v.isUserCreated) continue;
      rows.push({ id: v.id, name: v.name, address: v.address, category: v.category, isSample: v.isSample, owner: v.ownerId ? { id: v.ownerId, username: this.username(v.ownerId) } : null, eventsCount });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
    sortRows(rows, page, { name: (r) => r.name, category: (r) => r.category, owner: (r) => r.owner?.username ?? null, events: (r) => r.eventsCount });
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async countVenues(text: string, filter: AdminVenueFilter = {}) {
    return (await this.searchVenues(text, { limit: Number.MAX_SAFE_INTEGER, offset: 0 }, filter)).length;
  }

  async venueCategories() {
    const counts = new Map<string, number>();
    for (const v of this.places.venues.values()) if (v.category?.trim()) counts.set(v.category, (counts.get(v.category) ?? 0) + 1);
    return [...counts].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'pt-BR'));
  }

  async searchPlaceEvents(text: string, page: Page) {
    const q = fold(text.trim());
    const rows: AdminPlaceEventRow[] = [];
    for (const e of this.places.events.values()) {
      const v = this.places.venues.get(e.venueId);
      if (!v) continue;
      if (q && !fold(`${e.title} ${v.name}`).includes(q)) continue;
      rows.push({ id: e.id, source: 'PLACE', title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, kind: e.kind, isSample: e.isSample, isFree: e.isFree, venue: { id: v.id, name: v.name, address: v.address }, author: null, createdAt: new Date(0), origin: placeEventOrigin({ hunterRef: null, fromCalendar: false, isSample: e.isSample, description: e.description }) });
    }
    rows.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime() || (a.id < b.id ? -1 : 1));
    sortRows(rows, page, { title: (r) => r.title, venue: (r) => r.venue.name, kind: (r) => r.kind, startsAt: (r) => r.startsAt.getTime(), createdAt: (r) => r.createdAt.getTime() });
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async searchUserEvents(text: string, page: Page) {
    const q = fold(text.trim());
    const rows: AdminPlaceEventRow[] = [];
    for (const p of this.posts.posts.values()) {
      if (p.eventTitle === null || p.eventStartsAt === null) continue;
      const username = this.username(p.authorId);
      if (q && !fold(`${p.eventTitle} ${p.placeName ?? ''} ${username}`).includes(q)) continue;
      rows.push({
        id: p.id, source: 'USER', title: p.eventTitle, startsAt: p.eventStartsAt, endsAt: p.eventEndsAt ?? p.eventStartsAt, kind: p.eventKind, isSample: false, isFree: false,
        venue: { id: p.placeVenueId ?? null, name: p.placeName ?? '', address: p.placeAddress ?? null }, author: { id: p.authorId, username },
        createdAt: p.createdAt, origin: userEventOrigin({ originGroupId: p.originGroupId ?? null, venueId: p.venueId ?? null }),
      });
    }
    rows.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime() || (a.id < b.id ? -1 : 1));
    sortRows(rows, page, { title: (r) => r.title, venue: (r) => r.venue.name || null, kind: (r) => r.kind, startsAt: (r) => r.startsAt.getTime(), createdAt: (r) => r.createdAt.getTime() });
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async deletePlaceEvent(id: string) {
    this.places.covers.delete(id);
    return this.places.events.delete(id);
  }

  private postRow(p: PostRecord): AdminPostRow {
    const images = [...this.posts.images.values()].filter((i) => i.postId === p.id).sort((a, b) => a.position - b.position);
    return {
      id: p.id, caption: p.caption, author: { id: p.authorId, username: this.username(p.authorId) }, imagesCount: images.length,
      firstImageId: images.find((i) => i.data !== null)?.id ?? null, eventTitle: p.eventTitle, eventStartsAt: p.eventStartsAt, archived: p.archivedAt !== null,
      reportsCount: [...this.posts.reports.values()].filter((r) => r.postId === p.id).length, createdAt: p.createdAt,
    };
  }

  async searchPosts(text: string, onlyEvents: boolean, page: Page) {
    const q = fold(text.trim());
    const rows: AdminPostRow[] = [];
    for (const p of this.posts.posts.values()) {
      if (onlyEvents && p.eventTitle === null) continue;
      if (q && !fold(`${p.caption ?? ''} ${p.eventTitle ?? ''} ${p.placeName ?? ''} ${this.username(p.authorId)}`).includes(q)) continue;
      rows.push(this.postRow(p));
    }
    rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
    sortRows(rows, page, { caption: (r) => r.caption, author: (r) => r.author.username, reports: (r) => r.reportsCount, createdAt: (r) => r.createdAt.getTime() });
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async findPostRow(id: string) {
    const p = this.posts.posts.get(id);
    return p ? this.postRow(p) : undefined;
  }

  async deletePost(id: string) {
    const p = this.posts.posts.get(id);
    return p ? this.posts.delete(id, p.authorId) : false;
  }

  async listPostReports(open: boolean, page: Page) {
    const rows: AdminPostReportRow[] = [];
    for (const r of this.posts.reports.values()) {
      if (open === (r.resolvedAt !== null && r.resolvedAt !== undefined)) continue;
      const p = this.posts.posts.get(r.postId);
      if (!p) continue;
      rows.push({ id: r.id, reason: r.reason, details: r.details, createdAt: r.createdAt, reporter: { id: r.reporterId, username: this.username(r.reporterId) }, post: this.postRow(p), resolvedAt: r.resolvedAt ?? null, resolution: r.resolution ?? null, resolutionNote: r.resolutionNote ?? null });
    }
    rows.sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0)) || (a.id < b.id ? -1 : 1));
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async listConversationReports(open: boolean, page: Page) {
    const rows: AdminConversationReportRow[] = [];
    for (const r of this.conversations.reports.values()) {
      if (open === (r.resolvedAt !== null && r.resolvedAt !== undefined)) continue;
      const reported = r.reportedUserId ? this.users.users.get(r.reportedUserId) : undefined;
      rows.push({
        id: r.id, conversationId: r.conversationId, messageId: r.messageId || null, reason: r.reason, details: r.details, evidence: r.evidence, createdAt: r.createdAt,
        media: (r.media ?? []).map(({ messageId, kind, mime, fileName, sender, sentAt }) => ({ messageId, kind, mime, fileName, sender, sentAt })),
        reporter: { id: r.reporterId, username: this.username(r.reporterId) },
        reported: r.reportedUserId && reported ? { id: r.reportedUserId, username: this.username(r.reportedUserId), status: reported.status } : null,
        resolvedAt: r.resolvedAt ?? null, resolution: r.resolution ?? null, resolutionNote: r.resolutionNote ?? null,
      });
    }
    rows.sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0)) || (a.id < b.id ? -1 : 1));
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async listUserReports(open: boolean, page: Page) {
    const rows: AdminUserReportRow[] = [];
    for (const r of this.users.reports.values()) {
      if (open === (r.resolvedAt !== null && r.resolvedAt !== undefined)) continue;
      const reported = this.users.users.get(r.reportedUserId);
      if (!reported) continue;
      const commentId = r.kind === 'COMMENT' ? r.commentId ?? null : null;
      rows.push({
        id: r.id, kind: r.kind, commentId, commentExists: commentId !== null && this.posts.comments.has(commentId), reason: r.reason, details: r.details, evidence: r.evidence, createdAt: r.createdAt,
        reporter: { id: r.reporterId, username: this.username(r.reporterId) },
        reported: { id: r.reportedUserId, username: this.username(r.reportedUserId), status: reported.status },
        resolvedAt: r.resolvedAt ?? null, resolution: r.resolution ?? null, resolutionNote: r.resolutionNote ?? null,
      });
    }
    rows.sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0)) || (a.id < b.id ? -1 : 1));
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async findUserReport(id: string) {
    for (const r of this.users.reports.values()) if (r.id === id) return { id: r.id, reportedUserId: r.reportedUserId, resolvedAt: r.resolvedAt ?? null };
    return undefined;
  }

  async resolveUserReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date) {
    for (const [key, r] of this.users.reports) {
      if (r.id !== id) continue;
      if (r.resolvedAt) return false;
      this.users.reports.set(key, { ...r, resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note });
      return true;
    }
    return false;
  }

  async listStoryReports(open: boolean, page: Page) {
    const rows: AdminStoryReportRow[] = [];
    for (const r of this.eventRoom.storyReports.values()) {
      if (open === (r.resolvedAt !== null && r.resolvedAt !== undefined)) continue;
      const s = this.eventRoom.stories.get(r.storyId);
      if (!s) continue;
      const title = s.ref.source === 'PLACE' ? this.places.events.get(s.ref.id)?.title ?? null : this.posts.posts.get(s.ref.id)?.eventTitle ?? null;
      const reportsCount = [...this.eventRoom.storyReports.values()].filter((x) => x.storyId === s.id).length;
      rows.push({
        id: r.id, reason: r.reason, details: r.details, createdAt: r.createdAt, reporter: { id: r.reporterId, username: this.username(r.reporterId) },
        story: { id: s.id, kind: s.video ? 'VIDEO' : 'IMAGE', caption: s.caption ?? null, author: { id: s.userId, username: this.username(s.userId) }, eventId: s.ref.id, eventTitle: title, createdAt: s.createdAt, expiresAt: s.expiresAt, reportsCount },
        resolvedAt: r.resolvedAt ?? null, resolution: r.resolution ?? null, resolutionNote: r.resolutionNote ?? null,
      });
    }
    rows.sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : (b.resolvedAt?.getTime() ?? 0) - (a.resolvedAt?.getTime() ?? 0)) || (a.id < b.id ? -1 : 1));
    return rows.slice(page.offset, page.offset + page.limit);
  }

  async findStoryReport(id: string) {
    for (const r of this.eventRoom.storyReports.values()) if (r.id === id) return { id: r.id, storyId: r.storyId, resolvedAt: r.resolvedAt ?? null };
    return undefined;
  }

  async resolveStoryReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date) {
    for (const [key, r] of this.eventRoom.storyReports) {
      if (r.id !== id) continue;
      if (r.resolvedAt) return false;
      this.eventRoom.storyReports.set(key, { ...r, resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note });
      return true;
    }
    return false;
  }

  async findStoryMedia(id: string) {
    const s = this.eventRoom.stories.get(id);
    return s ? { mime: s.mime, data: new Uint8Array(s.data) } : undefined;
  }

  async deleteStory(id: string) {
    if (!this.eventRoom.stories.has(id)) return false;
    await this.eventRoom.deleteStory(id);
    return true;
  }

  async findPostReport(id: string) {
    for (const r of this.posts.reports.values()) if (r.id === id) return { id: r.id, postId: r.postId, resolvedAt: r.resolvedAt ?? null };
    return undefined;
  }

  async findConversationReport(id: string) {
    for (const r of this.conversations.reports.values()) if (r.id === id) return { id: r.id, conversationId: r.conversationId, reporterId: r.reporterId, messageId: r.messageId || null, reportedUserId: r.reportedUserId, evidence: r.evidence, createdAt: r.createdAt, resolvedAt: r.resolvedAt ?? null, mediaIds: (r.media ?? []).map((m) => m.messageId) };
    return undefined;
  }

  async fillConversationReportEvidence(id: string, previous: string, evidence: string, media: ReportMediaRecord[]) {
    for (const [key, r] of this.conversations.reports) {
      if (r.id !== id) continue;
      if (r.evidence !== previous) return false;
      const had = r.media ?? [];
      this.conversations.reports.set(key, { ...r, evidence, media: [...had, ...media.filter((m) => !had.some((x) => x.messageId === m.messageId))] });
      return true;
    }
    return false;
  }

  async findConversationReportMedia(id: string, messageId: string) {
    for (const r of this.conversations.reports.values()) {
      if (r.id !== id) continue;
      const m = r.media?.find((x) => x.messageId === messageId);
      return m ? { mime: m.mime, data: m.data } : undefined;
    }
    return undefined;
  }

  async resolvePostReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date) {
    for (const [key, r] of this.posts.reports) {
      if (r.id !== id) continue;
      if (r.resolvedAt) return false;
      this.posts.reports.set(key, { ...r, resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note });
      return true;
    }
    return false;
  }

  async resolveConversationReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date) {
    for (const [key, r] of this.conversations.reports) {
      if (r.id !== id) continue;
      if (r.resolvedAt) return false;
      this.conversations.reports.set(key, { ...r, resolvedAt: at, resolvedBy: adminId, resolution, resolutionNote: note });
      return true;
    }
    return false;
  }

  async auditByTargets(targetIds: string[], actions: AuditAction[]): Promise<AuditRecord[]> {
    return [...this.audit.values()].filter((r) => targetIds.includes(r.targetId) && actions.includes(r.action)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((r) => ({ ...r }));
  }

  async addAudit(record: AuditRecord) {
    this.audit.set(record.id, { ...record, actorKind: record.actorKind ?? 'ADMIN', targetLabel: record.targetLabel ?? null, changes: record.changes ?? null });
  }

  async countAudit(filter: AuditFilter = {}) {
    return (await this.listAudit({ limit: Number.MAX_SAFE_INTEGER, offset: 0 }, filter)).length;
  }

  async countList(kind: AdminCountKind, filter: { text?: string; status?: UserStatus; onlyEvents?: boolean; open?: boolean } = {}): Promise<number> {
    const all = { limit: Number.MAX_SAFE_INTEGER, offset: 0 };
    const text = filter.text ?? '';
    const open = filter.open !== false;
    switch (kind) {
      case 'USERS': return (await this.searchUsers(text, filter.status, all)).length;
      case 'VENUES': return (await this.searchVenues(text, all)).length;
      case 'PLACE_EVENTS': return (await this.searchPlaceEvents(text, all)).length;
      case 'USER_EVENTS': return (await this.searchUserEvents(text, all)).length;
      case 'POSTS': return (await this.searchPosts(text, filter.onlyEvents === true, all)).length;
      case 'POST_REPORTS': return (await this.listPostReports(open, all)).length;
      case 'CONVERSATION_REPORTS': return (await this.listConversationReports(open, all)).length;
      case 'STORY_REPORTS': return (await this.listStoryReports(open, all)).length;
      case 'USER_REPORTS': return (await this.listUserReports(open, all)).length;
      case 'AUDIT': return this.countAudit();
    }
  }

  async listAudit(page: Page, filter: AuditFilter = {}) {
    const name = (id: string | null) => (id ? this.username(id) : 'sistema');
    const text = filter.text?.toLowerCase();
    const rows = [...this.audit.values()]
      .filter((r) => (!filter.action || r.action === filter.action)
        && (!filter.actorKind || (r.actorKind ?? 'ADMIN') === filter.actorKind)
        && (!filter.targetType || r.targetType === filter.targetType)
        && (!filter.actorId || r.adminId === filter.actorId)
        && (!filter.targetId || r.targetId === filter.targetId)
        && (!filter.from || r.createdAt.getTime() >= filter.from.getTime())
        && (!filter.to || r.createdAt.getTime() < filter.to.getTime())
        && (!text || [r.note, r.targetLabel, r.targetId, name(r.adminId)].some((v) => v?.toLowerCase().includes(text))))
      .map((r, i) => ({ r, i }))
      .sort((a, b) => b.r.createdAt.getTime() - a.r.createdAt.getTime() || b.i - a.i)
      .map((x) => x.r);
    sortRows(rows, page, { action: (r) => r.action, targetType: (r) => r.targetType, createdAt: (r) => r.createdAt.getTime() });
    return rows
      .slice(page.offset, page.offset + page.limit)
      .map((r) => ({ ...r, actorKind: r.actorKind ?? 'ADMIN', targetLabel: r.targetLabel ?? null, changes: r.changes ?? null, adminUsername: name(r.adminId) }));
  }

  /** O que só a gestão troca e o registro em memória não guarda (quem publica no feed). */
  readonly feedPolicies = new Map<string, FeedPolicy>();

  private personRef(id: string, at: Date): AdminPersonRef {
    const p = this.users.profiles.get(id);
    return { id, username: p?.username ?? '(removido)', displayName: p?.displayName ?? '', at };
  }

  private eventPerson(id: string, at: Date): AdminEventPerson {
    return { ...this.personRef(id, at), avatarUrl: this.users.profiles.get(id)?.avatarUrl ?? null };
  }

  async userExtras(userId: string): Promise<AdminUserExtras | undefined> {
    const u = this.users.users.get(userId);
    if (!u) return undefined;
    const profile = this.users.profiles.get(userId);
    const follows = [...(this.follows?.rows.values() ?? [])];
    const accepted = (f: { status: string }) => f.status === 'ACCEPTED';
    const following = follows.filter((f) => f.followerId === userId && accepted(f));
    const followers = follows.filter((f) => f.followeeId === userId && accepted(f));
    const friends = following.filter((f) => followers.some((g) => g.followerId === f.followeeId));
    const requests = follows.filter((f) => f.followeeId === userId && f.status === 'PENDING');
    const newest = <T extends { createdAt: Date }>(rows: T[]) => [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const posts = newest([...this.posts.posts.values()].filter((p) => p.authorId === userId));
    const events = posts.filter((p) => p.eventTitle !== null);
    const going = [...this.eventRoom.going.values()].filter((g) => g.userId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const venues = [...this.places.venues.values()];
    const owned = venues.filter((v) => v.ownerId === userId);
    const managed = [...this.places.venueManagers.values()].filter((m) => m.userId === userId && m.status === 'ACCEPTED');
    const followedVenues = [...this.places.venueFollows.keys()].filter((k) => k.startsWith(`${userId}|`)).map((k) => k.split('|')[1]!);
    const claims = newest([...this.claims.claims.values()].filter((c) => c.userId === userId));
    const venueName = (id: string) => this.places.venues.get(id)?.name ?? '(removido)';
    return {
      updatedAt: u.createdAt, termsAcceptedAt: u.termsAcceptedAt ?? null, termsVersion: u.termsVersion ?? null, onboardedAt: u.onboardedAt ?? null, tastes: u.tastes ?? [],
      profilePending: u.profilePending === true, passwordless: u.passwordless === true, phone: u.phone ?? null, phoneVerifiedAt: u.phoneVerifiedAt ?? null,
      avatarUrl: profile?.avatarUrl ?? null, isPrivate: profile?.isPrivate ?? false, mfaEnabled: false, settings: null, region: null, invitedBy: null, loginProviders: this.providersOf(userId),
      counts: {
        friends: friends.length, followers: followers.length, following: following.length, followRequests: requests.length, posts: posts.length, eventsCreated: events.length, eventsGoing: going.length,
        feedPosts: 0, postComments: [...this.posts.comments.values()].filter((c) => c.authorId === userId).length, postLikes: [...this.posts.likes.keys()].filter((k) => k.includes(userId)).length,
        stories: 0, venuesFollowed: followedVenues.length, venuesOwned: owned.length, venuesManaged: managed.length, claims: claims.length,
        reportsMade: 0, reportsReceived: this.reportsAgainst(userId), blocksMade: 0, blockedBy: 0, groups: 0, conversations: 0, messages: 0, referrals: 0,
      },
      friends: newest(friends).slice(0, 50).map((f) => this.personRef(f.followeeId, f.createdAt)),
      followers: newest(followers).slice(0, 50).map((f) => this.personRef(f.followerId, f.createdAt)),
      following: newest(following).slice(0, 50).map((f) => this.personRef(f.followeeId, f.createdAt)),
      followRequests: newest(requests).slice(0, 50).map((f) => this.personRef(f.followerId, f.createdAt)),
      eventsCreated: events.slice(0, 50).map((p) => ({ id: p.id, title: p.eventTitle ?? '', startsAt: p.eventStartsAt, endsAt: p.eventEndsAt, private: p.eventPrivate === true, createdAt: p.createdAt })),
      eventsGoing: going.slice(0, 50).map((g) => {
        if (g.ref.source === 'PLACE') {
          const e = this.places.events.get(g.ref.id);
          return { id: g.ref.id, source: 'PLACE' as const, title: e?.title ?? '(removido)', startsAt: e?.startsAt ?? null, venueName: e ? venueName(e.venueId) : null, at: g.createdAt };
        }
        const p = this.posts.posts.get(g.ref.id);
        return { id: g.ref.id, source: 'USER' as const, title: p?.eventTitle ?? '(removido)', startsAt: p?.eventStartsAt ?? null, venueName: p?.placeName ?? null, at: g.createdAt };
      }),
      posts: posts.slice(0, 20).map((p) => ({ id: p.id, caption: p.caption, eventTitle: p.eventTitle, archived: p.archivedAt !== null, createdAt: p.createdAt })),
      venues: [
        ...owned.map((v) => ({ id: v.id, name: v.name, role: 'OWNER' as const })),
        ...managed.map((m) => ({ id: m.venueId, name: venueName(m.venueId), role: 'MANAGER' as const })),
        ...followedVenues.map((id) => ({ id, name: venueName(id), role: 'FOLLOWER' as const })),
      ],
      claims: claims.slice(0, 50).map((c) => ({ id: c.id, venueId: c.venueId, venueName: venueName(c.venueId), status: c.status, createdAt: c.createdAt })),
      groups: [],
    };
  }

  /** Versão simples para os testes: conta o que o registro em memória guarda (posts, quem segue, presenças) e zera o resto. */
  async userStats(userId: string, createdAt: Date, now: Date): Promise<AdminUserStats | undefined> {
    const x = await this.userExtras(userId);
    if (!x) return undefined;
    const DAY = 24 * 60 * 60 * 1000;
    const since30 = now.getTime() - 30 * DAY;
    const since7 = now.getTime() - 7 * DAY;
    const posts = [...this.posts.posts.values()].filter((p) => p.authorId === userId);
    const going = [...this.eventRoom.going.values()].filter((g) => g.userId === userId);
    const follows = [...(this.follows?.rows.values() ?? [])].filter((f) => f.followerId === userId);
    const dates = [...posts, ...going, ...follows].map((r) => r.createdAt).filter((d) => d.getTime() >= since30);
    const lastSeen = [...posts, ...going, ...follows].map((r) => r.createdAt).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const c = x.counts;
    return {
      lastSeenAt: lastSeen,
      accountAgeDays: Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / DAY)),
      activeDays30: new Set(dates.map((d) => d.toISOString().slice(0, 10))).size,
      actions7: dates.filter((d) => d.getTime() >= since7).length,
      actions30: dates.length,
      social: { friends: c.friends, followers: c.followers, following: c.following, followersGained30: 0, likesReceived: 0, commentsReceived: 0 },
      content: { posts: c.posts, stories: c.stories, feedPosts: c.feedPosts, comments: c.postComments, likes: c.postLikes },
      events: { created: c.eventsCreated, going: c.eventsGoing, checkins: 0, invitesSent: 0, invitesReceived: 0, datePolls: 0, cloakroomTickets: 0 },
      now: { sessions: 0, sessions30: 0, lastAt: null, invitesSent: 0, invitesReceived: 0, meetups: 0, hiddenBy: 0 },
      messages: { conversations: 0, sent: 0, sent30: 0 },
      moderation: { reportsReceived: c.reportsReceived, reportsOpen: c.reportsReceived, reportsActioned: 0, reportsMade: 0, reportsMadeActioned: 0, blockedBy: 0, blocksMade: 0, suspensions: 0, lastSuspendedAt: null },
      purchases: { boostsPaid: 0, spentCents: 0, lastPaidAt: null, boostsPending: 0 },
      referrals: { invited: 0, qualified: 0 },
    };
  }

  async venueExtras(venueId: string): Promise<AdminVenueExtras | undefined> {
    const v = this.places.venues.get(venueId);
    if (!v) return undefined;
    const managers = [...this.places.venueManagers.values()].filter((m) => m.venueId === venueId);
    const claims = [...this.claims.claims.values()].filter((c) => c.venueId === venueId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const followers = [...this.places.venueFollows.entries()].filter(([k]) => k.endsWith(`|${venueId}`)).map(([k, at]) => this.personRef(k.split('|')[0]!, at));
    const ratings = [...this.places.venueRatings.entries()].filter(([k]) => k.endsWith(`|${venueId}`)).map(([, stars]) => stars);
    return {
      createdAt: new Date(0), updatedAt: new Date(0), externalKey: v.externalKey ?? null, photoRef: v.photoRef ?? null, photoAuthor: v.photoAuthor ?? null,
      hoursJson: v.hours ? JSON.stringify(v.hours) : null, feedPolicy: this.feedPolicies.get(venueId) ?? 'OWNER_ONLY',
      rating: { count: ratings.length, average: ratings.length === 0 ? null : Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 },
      counts: { checkins: 0, posts: [...this.posts.posts.values()].filter((p) => p.venueId === venueId).length, feedPosts: 0, stories: 0, claims: claims.length, offers: 0, boosts: 0, conversations: 0 },
      managers: managers.map((m) => ({ ...this.personRef(m.userId, m.acceptedAt ?? m.createdAt), status: m.status })),
      claims: claims.map((c) => ({ id: c.id, userId: c.userId, username: this.username(c.userId), status: c.status, createdAt: c.createdAt, reviewedAt: c.reviewedAt })),
      followersSample: followers.slice(0, 50),
    };
  }

  async placeEventExtras(eventId: string): Promise<AdminPlaceEventExtras | undefined> {
    if (!this.places.events.has(eventId)) return undefined;
    return {
      createdAt: new Date(0), updatedAt: new Date(0), feedPolicy: this.feedPolicies.get(eventId) ?? 'OWNER_ONLY',
      counts: { stories: 0, feedPosts: 0, meetings: 0, posts: [...this.posts.posts.values()].filter((p) => p.linkedEventId === eventId).length, cloakroomTickets: 0 },
      hunterRef: null, origin: placeEventOrigin({ hunterRef: null, fromCalendar: false, isSample: this.places.events.get(eventId)!.isSample, description: this.places.events.get(eventId)!.description }), cloakroom: null, guestList: null,
    };
  }

  async postDetail(postId: string): Promise<AdminPostDetail | undefined> {
    const p = this.posts.posts.get(postId);
    if (!p) return undefined;
    const images = [...this.posts.images.values()].filter((i) => i.postId === postId).sort((a, b) => a.position - b.position);
    const comments = [...this.posts.comments.values()].filter((c) => c.postId === postId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const author = this.personRef(p.authorId, p.createdAt);
    const venue = (id: string | null | undefined) => (id && this.places.venues.get(id) ? { id, name: this.places.venues.get(id)!.name } : null);
    const going = [...this.eventRoom.going.values()].filter((g) => g.ref.source === 'USER' && g.ref.id === postId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const goingIds = new Set(going.map((g) => g.userId));
    const invites = await this.posts.listInvites(postId);
    const pending = invites.filter((i) => !goingIds.has(i.userId));
    return {
      id: p.id, caption: p.caption, author: { id: author.id, username: author.username, displayName: author.displayName },
      placeName: p.placeName, placeAddress: p.placeAddress, eventTitle: p.eventTitle, eventStartsAt: p.eventStartsAt, eventEndsAt: p.eventEndsAt, eventKind: p.eventKind,
      eventPrivate: p.eventPrivate === true, feedPolicy: this.feedPolicies.get(postId) ?? 'OWNER_ONLY', archivedAt: p.archivedAt, editedAt: p.editedAt, createdAt: p.createdAt,
      venue: venue(p.venueId), placeVenue: venue(p.placeVenueId), linkedEventId: p.linkedEventId ?? null,
      images: images.map((i) => ({ id: i.id, uploaded: i.mime !== null && i.placePhotoRef === null })),
      tagged: [...this.posts.tags.values()].filter((t) => t.postId === postId).map((t) => this.personRef(t.userId, t.createdAt)),
      going: going.slice(0, 50).map((g) => this.eventPerson(g.userId, g.createdAt)),
      invitedPending: pending.slice(0, 50).map((i) => ({ ...this.eventPerson(i.userId, i.createdAt), invitedBy: i.invitedById ? { id: i.invitedById, username: this.username(i.invitedById) } : null })),
      invitedPendingCount: pending.length,
      counts: {
        likes: [...this.posts.likes.keys()].filter((k) => k.includes(postId)).length, comments: comments.length,
        reports: [...this.posts.reports.values()].filter((r) => r.postId === postId).length,
        attendees: going.length,
        invites: invites.length, stories: 0, feedPosts: 0, reposts: 0,
      },
      recentComments: comments.slice(0, 20).map((c) => ({ id: c.id, username: this.username(c.authorId), body: c.body, createdAt: c.createdAt })),
    };
  }

  async updateVenueAdminFields(venueId: string, fields: { lat: number; lng: number; isSample: boolean; feedPolicy: FeedPolicy }): Promise<boolean> {
    const v = this.places.venues.get(venueId);
    if (!v) return false;
    this.places.venues.set(venueId, { ...v, lat: fields.lat, lng: fields.lng, isSample: fields.isSample });
    this.feedPolicies.set(venueId, fields.feedPolicy);
    return true;
  }

  async updatePlaceEventAdminFields(eventId: string, fields: { isSample: boolean; feedPolicy: FeedPolicy }): Promise<boolean> {
    const e = this.places.events.get(eventId);
    if (!e) return false;
    this.places.events.set(eventId, { ...e, isSample: fields.isSample });
    this.feedPolicies.set(eventId, fields.feedPolicy);
    return true;
  }
}

/**
 * Ordena (estável) pela coluna que a gestão pediu, como o Prisma: vazios no fim, empates na ordem de sempre.
 * Sem `page.sort` não mexe.
 */
function sortRows<T>(rows: T[], page: Page, by: Record<string, (r: T) => string | number | null>): void {
  const get = page.sort ? by[page.sort.key] : undefined;
  if (!get || !page.sort) return;
  const sign = page.sort.dir === 'desc' ? -1 : 1;
  rows.sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : 1) * sign;
  });
}

export class InMemorySchedulingRepository implements SchedulingRepository {
  private readonly polls = new Map<string, PollRecord>();
  private readonly participants = new Map<string, Map<string, Date | null>>();
  private readonly votes = new Map<string, Map<string, PollVoteRecord>>(); // pollId -> "user|date"
  private readonly proposals = new Map<string, PollProposalRecord>();
  private readonly confirmations = new Map<string, Map<string, PollConfirmationRecord>>();

  async create(poll: PollRecord, participantIds: string[], at: Date): Promise<void> {
    void at;
    this.polls.set(poll.id, { ...poll });
    this.participants.set(poll.id, new Map(participantIds.map((id) => [id, null] as const)));
    this.votes.set(poll.id, new Map());
  }

  async find(id: string): Promise<PollRecord | undefined> {
    const p = this.polls.get(id);
    return p ? { ...p } : undefined;
  }

  async findByEventPost(postId: string): Promise<PollRecord | undefined> {
    const all = [...this.polls.values()].filter((x) => x.eventPostId === postId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const p = all.find((x) => x.status !== 'CANCELLED') ?? all[0];
    return p ? { ...p } : undefined;
  }

  async listForConversation(conversationId: string): Promise<PollRecord[]> {
    return [...this.polls.values()]
      .filter((p) => p.conversationId === conversationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((p) => ({ ...p }));
  }

  async listDeadlinePassed(now: Date, limit: number): Promise<PollRecord[]> {
    return [...this.polls.values()]
      .filter((p) => p.status === 'VOTING' && p.votingDeadline !== null && p.votingDeadline <= now && !p.votingClosedAt && !p.deadlineNotifiedAt)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((p) => ({ ...p }));
  }

  async listOpenForUser(userId: string, limit: number): Promise<PollRecord[]> {
    return [...this.polls.values()]
      .filter((p) => (p.status === 'VOTING' || p.status === 'CONFIRMING') && this.participants.get(p.id)?.has(userId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((p) => ({ ...p }));
  }

  async listParticipants(pollId: string): Promise<PollParticipantRecord[]> {
    return [...(this.participants.get(pollId) ?? new Map<string, Date | null>()).entries()].map(([userId, finishedAt]) => ({ userId, finishedAt })).sort((a, b) => (a.userId < b.userId ? -1 : 1));
  }

  async listVotes(pollId: string): Promise<PollVoteRecord[]> {
    return [...(this.votes.get(pollId)?.values() ?? [])].map((v) => ({ ...v })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.userId < b.userId ? -1 : 1));
  }

  async setVotes(pollId: string, userId: string, dates: string[], status: 'YES' | 'MAYBE' | 'NO' | null, at: Date): Promise<void> {
    void at;
    const m = this.votes.get(pollId);
    if (!m) return;
    for (const date of dates) {
      if (status === null) m.delete(`${userId}|${date}`);
      else m.set(`${userId}|${date}`, { userId, date, status });
    }
  }

  async addParticipant(pollId: string, userId: string, at: Date): Promise<void> {
    void at;
    const m = this.participants.get(pollId);
    if (m && !m.has(userId)) m.set(userId, null);
  }

  async removeParticipant(pollId: string, userId: string): Promise<void> {
    this.participants.get(pollId)?.delete(userId);
    const votes = this.votes.get(pollId);
    if (votes) for (const [key, v] of votes) if (v.userId === userId) votes.delete(key);
  }

  async setFinished(pollId: string, userId: string, at: Date | null): Promise<void> {
    const m = this.participants.get(pollId);
    if (m?.has(userId)) m.set(userId, at);
  }

  async updatePoll(pollId: string, patch: { status?: PollStatus; title?: string; rangeStart?: string; rangeEnd?: string; confirmationPolicy?: 'UNANIMITY' | 'MAJORITY' | 'MANUAL'; finalProposalId?: string | null; meetupId?: string | null; votingClosedAt?: Date | null; eventPostId?: string | null; deadlineNotifiedAt?: Date | null }): Promise<void> {
    const p = this.polls.get(pollId);
    if (p) this.polls.set(pollId, { ...p, ...patch });
  }

  async createProposal(proposal: PollProposalRecord): Promise<void> {
    if (proposal.status === 'OPEN' && [...this.proposals.values()].some((p) => p.pollId === proposal.pollId && p.status === 'OPEN')) throw conflict('Já existe uma proposta aberta');
    this.proposals.set(proposal.id, { ...proposal });
    this.confirmations.set(proposal.id, new Map());
  }

  async findProposal(id: string): Promise<PollProposalRecord | undefined> {
    const p = this.proposals.get(id);
    return p ? { ...p } : undefined;
  }

  async listProposals(pollId: string): Promise<PollProposalRecord[]> {
    return [...this.proposals.values()]
      .filter((p) => p.pollId === pollId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((p) => ({ ...p }));
  }

  async updateProposal(id: string, patch: { status: PollProposalStatus }): Promise<void> {
    const p = this.proposals.get(id);
    if (p) this.proposals.set(id, { ...p, ...patch });
  }

  async setConfirmation(proposalId: string, pollId: string, userId: string, status: 'CONFIRMED' | 'ADJUST' | 'DECLINED', at: Date): Promise<void> {
    void pollId;
    this.confirmations.get(proposalId)?.set(userId, { userId, status, respondedAt: at });
  }

  async listConfirmations(proposalId: string): Promise<PollConfirmationRecord[]> {
    return [...(this.confirmations.get(proposalId)?.values() ?? [])].map((c) => ({ ...c })).sort((a, b) => (a.userId < b.userId ? -1 : 1));
  }
}

/** Lê o registro de atividades direto das tabelas dos outros repositórios em memória (como o Prisma faz no banco). */
export class InMemoryActivityRepository implements ActivityRepository {
  private readonly parts: { posts: InMemoryPostRepository; feed: InMemoryFeedRepository; eventRoom: InMemoryEventRoomRepository; follows: InMemoryFollowRepository; places: InMemoryPlaceRepository };

  constructor(parts: { posts: InMemoryPostRepository; feed: InMemoryFeedRepository; eventRoom: InMemoryEventRoomRepository; follows: InMemoryFollowRepository; places: InMemoryPlaceRepository }) {
    this.parts = parts;
  }

  private postInfo(postId: string): { target: ActivityTarget; ownerId: string; title: string | null; hidden: boolean } | undefined {
    const p = this.parts.posts.posts.get(postId);
    if (!p) return undefined;
    return { target: { type: p.eventTitle ? 'USER_EVENT' : 'POST', id: p.id }, ownerId: p.authorId, title: p.eventTitle ?? (p.caption ? p.caption.slice(0, 120) : null), hidden: p.archivedAt !== null };
  }

  /** Onde fica o feed (evento ou local) e o nome dele; undefined se o alvo sumiu. */
  private feedPlace(target: FeedTarget): { target: ActivityTarget; title: string | null } | undefined {
    if (target.type === 'PLACE_EVENT') {
      const e = this.parts.places.events.get(target.id);
      return e ? { target: { type: 'PLACE_EVENT', id: e.id }, title: e.title } : undefined;
    }
    if (target.type === 'USER_EVENT') {
      const p = this.parts.posts.posts.get(target.id);
      return p ? { target: { type: 'USER_EVENT', id: p.id }, title: p.eventTitle } : undefined;
    }
    const v = this.parts.places.venues.get(target.id);
    return v ? { target: { type: 'VENUE', id: v.id }, title: v.name } : undefined;
  }

  async listByUser(userId: string, query: { actions: readonly ActivityAction[]; before?: { at: Date; id: string }; limit: number }): Promise<ActivityRecord[]> {
    const want = new Set(query.actions);
    const out: ActivityRecord[] = [];
    const push = (r: Omit<ActivityRecord, 'hidden' | 'pending'> & { hidden?: boolean; pending?: boolean }) => out.push({ hidden: false, pending: false, ...r });
    const { posts, feed, eventRoom, follows, places } = this.parts;

    if (want.has('POST_LIKE')) {
      for (const [key, at] of posts.likes) {
        const [postId, who] = key.split('|');
        if (who !== userId || !postId) continue;
        const info = this.postInfo(postId);
        if (info) push({ id: `like:${postId}`, action: 'POST_LIKE', at, ...info, text: null });
      }
    }
    if (want.has('POST_COMMENT')) {
      for (const c of posts.comments.values()) {
        if (c.authorId !== userId) continue;
        const info = this.postInfo(c.postId);
        if (info) push({ id: `comment:${c.id}`, action: 'POST_COMMENT', at: c.createdAt, ...info, text: c.body || (c.gifId ? 'GIF' : c.body) });
      }
    }
    if (want.has('POST_CREATED') || want.has('EVENT_CREATED')) {
      for (const p of posts.posts.values()) {
        if (p.authorId !== userId) continue;
        const action: ActivityAction = p.eventTitle ? 'EVENT_CREATED' : 'POST_CREATED';
        if (!want.has(action)) continue;
        push({ id: `post:${p.id}`, action, at: p.createdAt, target: { type: p.eventTitle ? 'USER_EVENT' : 'POST', id: p.id }, ownerId: userId, title: p.eventTitle, text: p.caption ? p.caption.slice(0, 280) : null });
      }
    }
    if (want.has('FEED_POST')) {
      for (const f of feed.posts.values()) {
        if (f.authorId !== userId) continue;
        const place = this.feedPlace(f.target);
        if (place) push({ id: `feedpost:${f.id}`, action: 'FEED_POST', at: f.createdAt, target: place.target, ownerId: userId, title: place.title, text: f.body ? f.body.slice(0, 280) : null, pending: f.status === 'PENDING' });
      }
    }
    if (want.has('FEED_REACTION')) {
      for (const r of feed.reactions.values()) {
        if (r.userId !== userId || !r.createdAt) continue;
        const f = feed.posts.get(r.postId);
        const place = f ? this.feedPlace(f.target) : undefined;
        if (f && place) push({ id: `reaction:${f.id}`, action: 'FEED_REACTION', at: r.createdAt, target: place.target, ownerId: f.authorId, title: place.title, text: r.emoji });
      }
    }
    if (want.has('FEED_COMMENT')) {
      for (const c of feed.comments.values()) {
        if (c.authorId !== userId) continue;
        const f = feed.posts.get(c.postId);
        const place = f ? this.feedPlace(f.target) : undefined;
        if (f && place) push({ id: `feedcomment:${c.id}`, action: 'FEED_COMMENT', at: c.createdAt, target: place.target, ownerId: f.authorId, title: place.title, text: c.body || (c.gifId ? 'GIF' : c.body) });
      }
    }
    if (want.has('EVENT_GOING')) {
      for (const g of eventRoom.going.values()) {
        if (g.userId !== userId) continue;
        if (g.ref.source === 'PLACE') {
          const e = places.events.get(g.ref.id);
          if (e) push({ id: `going:${e.id}`, action: 'EVENT_GOING', at: g.createdAt, target: { type: 'PLACE_EVENT', id: e.id }, ownerId: null, title: e.title, text: null });
        } else {
          const p = posts.posts.get(g.ref.id);
          if (p) push({ id: `going:${p.id}`, action: 'EVENT_GOING', at: g.createdAt, target: { type: 'USER_EVENT', id: p.id }, ownerId: p.authorId, title: p.eventTitle, text: null, hidden: p.archivedAt !== null });
        }
      }
    }
    if (want.has('FOLLOW_USER')) {
      for (const f of follows.rows.values()) {
        if (f.followerId !== userId) continue;
        push({ id: `follow:${f.followeeId}`, action: 'FOLLOW_USER', at: f.createdAt, target: { type: 'USER', id: f.followeeId }, ownerId: f.followeeId, title: null, text: null, pending: f.status === 'PENDING' });
      }
    }
    if (want.has('FOLLOW_VENUE')) {
      for (const [key, at] of places.venueFollows) {
        const [who, venueId] = key.split('|');
        if (who !== userId || !venueId) continue;
        const v = places.venues.get(venueId);
        if (v) push({ id: `venue:${v.id}`, action: 'FOLLOW_VENUE', at, target: { type: 'VENUE', id: v.id }, ownerId: null, title: v.name, text: null });
      }
    }

    const b = query.before;
    return out
      .filter((r) => !b || r.at.getTime() < b.at.getTime() || (r.at.getTime() === b.at.getTime() && r.id < b.id))
      .sort((x, y) => y.at.getTime() - x.at.getTime() || (x.id < y.id ? 1 : x.id > y.id ? -1 : 0))
      .slice(0, query.limit);
  }
}

export class InMemoryAlbumRepository implements AlbumRepository {
  readonly albums = new Map<string, AlbumRecord>();
  readonly members = new Map<string, Map<string, Date>>();
  readonly photos = new Map<string, AlbumPhotoRecord>();
  readonly summarized = new Set<string>();
  readonly videos = new Map<string, { mime: string; data: Uint8Array }>();
  readonly tags = new Map<string, AlbumPhotoTag>();
  readonly likes = new Map<string, AlbumPhotoLike>();
  /** `albumId|userId` de quem tirou o álbum da lista. */
  readonly hidden = new Set<string>();
  /** `albumId|userId` de quem abriu o rolê pelo cartão "Seus últimos rolês". */
  readonly recapOpened = new Set<string>();

  async ensure(album: AlbumRecord): Promise<AlbumRecord> {
    const existing = [...this.albums.values()].find((a) => a.kind === album.kind && a.refId === album.refId);
    if (existing) return { ...existing };
    this.albums.set(album.id, { ...album });
    return { ...album };
  }

  async find(id: string): Promise<AlbumRecord | undefined> {
    const a = this.albums.get(id);
    return a && !a.deletedAt ? { ...a } : undefined;
  }

  async findByRef(kind: AlbumRecord['kind'], refId: string): Promise<AlbumRecord | undefined> {
    const a = [...this.albums.values()].find((x) => x.kind === kind && x.refId === refId);
    return a && !a.deletedAt ? { ...a } : undefined;
  }

  async addMembers(albumId: string, userIds: string[], at: Date): Promise<void> {
    if (!this.albums.has(albumId)) return;
    const map = this.members.get(albumId) ?? new Map<string, Date>();
    for (const id of userIds) if (!map.has(id)) map.set(id, at);
    this.members.set(albumId, map);
  }

  async listMembers(albumId: string): Promise<string[]> {
    return [...(this.members.get(albumId) ?? new Map<string, Date>()).entries()].sort((a, b) => a[1].getTime() - b[1].getTime() || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
  }

  async isMember(albumId: string, userId: string): Promise<boolean> {
    return this.members.get(albumId)?.has(userId) ?? false;
  }

  async listForUser(userId: string, since: Date, limit: number): Promise<AlbumRecord[]> {
    return [...this.albums.values()]
      .filter((a) => a.startedAt > since && !a.deletedAt && this.members.get(a.id)?.has(userId) && !this.hidden.has(`${a.id}|${userId}`))
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(0, limit)
      .map((a) => ({ ...a }));
  }

  async hideForUser(albumId: string, userId: string, _at: Date): Promise<boolean> {
    if (!this.members.get(albumId)?.has(userId)) return false;
    this.hidden.add(`${albumId}|${userId}`);
    return true;
  }

  async markRecapOpened(albumId: string, userId: string, _at: Date): Promise<boolean> {
    if (!this.members.get(albumId)?.has(userId)) return false;
    this.recapOpened.add(`${albumId}|${userId}`);
    return true;
  }

  async listRecapOpened(userId: string, albumIds: string[]): Promise<string[]> {
    return [...new Set(albumIds)].filter((id) => this.recapOpened.has(`${id}|${userId}`));
  }

  async deleteAlbum(albumId: string, at: Date): Promise<void> {
    const album = this.albums.get(albumId);
    if (!album) return;
    for (const [id, p] of this.photos) {
      if (p.albumId !== albumId) continue;
      this.photos.delete(id);
      this.videos.delete(id);
      for (const [k, tag] of this.tags) if (tag.photoId === id) this.tags.delete(k);
      for (const [k, like] of this.likes) if (like.photoId === id) this.likes.delete(k);
    }
    this.albums.set(albumId, { ...album, deletedAt: at });
  }

  async listStartedBetween(from: Date, to: Date, limit: number): Promise<AlbumRecord[]> {
    return [...this.albums.values()]
      .filter((a) => a.startedAt > from && a.startedAt <= to && !a.deletedAt)
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
      .slice(0, limit)
      .map((a) => ({ ...a }));
  }

  async addPhoto(photo: AlbumPhotoRecord): Promise<void> {
    if (this.albums.has(photo.albumId)) this.photos.set(photo.id, { ...photo });
  }

  async listPhotos(albumId: string): Promise<AlbumPhotoMeta[]> {
    return [...this.photos.values()]
      .filter((p) => p.albumId === albumId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((p) => ({ id: p.id, albumId: p.albumId, authorId: p.authorId, isPublic: p.isPublic === true, visibility: p.visibility ?? 'FRIENDS', visibleGroupId: p.visibleGroupId ?? null, reel: this.videos.has(p.id), contentHash: p.contentHash ?? null, perceptualHash: p.perceptualHash ?? null, width: p.width ?? null, height: p.height ?? null, hd: !!p.hdData, caption: p.caption ?? null, sourceFeedPostId: p.sourceFeedPostId ?? null, createdAt: p.createdAt }));
  }

  async setPhotoVisibility(albumId: string, photoId: string, authorId: string, visibility: AlbumPhotoVisibility, visibleGroupId: string | null, isPublic: boolean): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId || p.authorId !== authorId) return false;
    p.visibility = visibility;
    p.visibleGroupId = visibleGroupId;
    p.isPublic = isPublic;
    return true;
  }

  async replacePhotoImage(albumId: string, photoId: string, image: AlbumPhotoImage): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId) return false;
    this.photos.set(photoId, { ...p, ...image });
    return true;
  }

  async setPhotoPublic(albumId: string, photoId: string, authorId: string, isPublic: boolean): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId || p.authorId !== authorId) return false;
    p.isPublic = isPublic;
    return true;
  }

  async listPublicPhotos(refIds: string[], limit: number): Promise<PublicAlbumPhoto[]> {
    const wanted = new Set(refIds);
    return [...this.photos.values()]
      .flatMap((p) => {
        const album = this.albums.get(p.albumId);
        return p.isPublic === true && album && album.kind === 'EVENT' && wanted.has(album.refId) ? [{ id: p.id, albumId: p.albumId, authorId: p.authorId, isPublic: true, reel: this.videos.has(p.id), createdAt: p.createdAt, refId: album.refId }] : [];
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, Math.max(0, limit));
  }

  async findPublicPhoto(photoId: string): Promise<AlbumPhotoRecord | undefined> {
    const p = this.photos.get(photoId);
    return p && p.isPublic === true ? { ...p, data: new Uint8Array(p.data) } : undefined;
  }

  async countPhotos(albumId: string, authorId?: string): Promise<number> {
    return [...this.photos.values()].filter((p) => p.albumId === albumId && (authorId === undefined || p.authorId === authorId)).length;
  }

  async findPhoto(albumId: string, photoId: string): Promise<AlbumPhotoRecord | undefined> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId) return undefined;
    const { hdMime: _m, hdData: _d, ...rest } = p;
    return { ...rest };
  }

  async findPhotoHd(albumId: string, photoId: string): Promise<{ authorId: string; mime: string; data: Uint8Array } | undefined> {
    const p = this.photos.get(photoId);
    return p && p.albumId === albumId && p.hdMime && p.hdData ? { authorId: p.authorId, mime: p.hdMime, data: new Uint8Array(p.hdData) } : undefined;
  }

  async deletePhoto(albumId: string, photoId: string, authorId: string): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId || p.authorId !== authorId) return false;
    this.photos.delete(photoId);
    for (const [k, v] of this.tags) if (v.photoId === photoId) this.tags.delete(k);
    for (const [k, v] of this.likes) if (v.photoId === photoId) this.likes.delete(k);
    return true;
  }

  async deletePhotosFromFeedPost(feedPostId: string): Promise<number> {
    let n = 0;
    for (const p of [...this.photos.values()]) {
      if (p.sourceFeedPostId !== feedPostId) continue;
      if (await this.deletePhoto(p.albumId, p.id, p.authorId)) n += 1;
    }
    return n;
  }

  async setPhotoCaption(albumId: string, photoId: string, authorId: string, caption: string | null): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId || p.authorId !== authorId) return false;
    p.caption = caption;
    return true;
  }

  async setCover(albumId: string, photoId: string | null): Promise<void> {
    const album = this.albums.get(albumId);
    if (album) album.coverPhotoId = photoId;
  }

  async markSummarized(albumId: string, userId: string): Promise<boolean> {
    const key = `${albumId}|${userId}`;
    if (this.summarized.has(key)) return false;
    this.summarized.add(key);
    return true;
  }

  async setStartedAt(albumId: string, at: Date): Promise<void> {
    const album = this.albums.get(albumId);
    if (album) album.startedAt = at;
  }

  async setLimit(albumId: string, limit: AlbumLimit, showPublic: boolean): Promise<void> {
    const album = this.albums.get(albumId);
    if (!album) return;
    album.limit = limit;
    for (const p of this.photos.values()) if (p.albumId === albumId && p.visibility === 'PUBLIC') p.isPublic = showPublic;
  }

  async attachVideo(albumId: string, photoId: string, authorId: string, mime: string, data: Uint8Array): Promise<boolean> {
    const p = this.photos.get(photoId);
    if (!p || p.albumId !== albumId || p.authorId !== authorId || this.videos.has(photoId)) return false;
    this.videos.set(photoId, { mime, data: new Uint8Array(data) });
    return true;
  }

  async findVideo(photoId: string, publicOnly: boolean): Promise<{ albumId: string; authorId: string; mime: string; data: Uint8Array } | undefined> {
    const p = this.photos.get(photoId);
    const v = this.videos.get(photoId);
    if (!p || !v || (publicOnly && p.isPublic !== true)) return undefined;
    return { albumId: p.albumId, authorId: p.authorId, mime: v.mime, data: v.data };
  }

  async setTag(photoId: string, userId: string, status: AlbumTagStatus, at: Date, spot?: TagSpot): Promise<void> {
    if (!this.photos.has(photoId)) return;
    const key = `${photoId}|${userId}`;
    const old = this.tags.get(key);
    this.tags.set(key, { photoId, userId, status, x: spot ? spot.x : (old?.x ?? null), y: spot ? spot.y : (old?.y ?? null), createdAt: old?.createdAt ?? at });
  }

  async removeTag(photoId: string, userId: string): Promise<boolean> {
    return this.tags.delete(`${photoId}|${userId}`);
  }

  async listTags(photoIds: string[]): Promise<AlbumPhotoTag[]> {
    const wanted = new Set(photoIds);
    return [...this.tags.values()].filter((t) => wanted.has(t.photoId)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.userId < b.userId ? -1 : 1)).map((t) => ({ ...t }));
  }

  async setLike(photoId: string, userId: string, liked: boolean, at: Date): Promise<boolean> {
    const key = `${photoId}|${userId}`;
    if (!liked) return this.likes.delete(key);
    if (this.likes.has(key) || !this.photos.has(photoId)) return false;
    this.likes.set(key, { photoId, userId, createdAt: at });
    return true;
  }

  async listLikes(photoIds: string[]): Promise<AlbumPhotoLike[]> {
    const wanted = new Set(photoIds);
    return [...this.likes.values()].filter((l) => wanted.has(l.photoId)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.userId < b.userId ? -1 : 1)).map((l) => ({ ...l }));
  }
}

export class InMemoryVenueReelRepository implements VenueReelRepository {
  readonly reels = new Map<string, VenueReelRecord & { cover: { mime: string; data: Uint8Array }; video?: { mime: string; data: Uint8Array } }>();

  async add(reel: VenueReelRecord, cover: { mime: string; data: Uint8Array }): Promise<void> {
    this.reels.set(reel.id, { ...reel, hasVideo: false, cover });
  }

  async find(id: string): Promise<VenueReelRecord | undefined> {
    const r = this.reels.get(id);
    return r ? { id: r.id, venueId: r.venueId, authorId: r.authorId, caption: r.caption, createdAt: r.createdAt, hasVideo: r.video !== undefined } : undefined;
  }

  async listByVenue(venueId: string, limit: number): Promise<VenueReelRecord[]> {
    return [...this.reels.values()]
      .filter((r) => r.venueId === venueId && r.video)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ id: r.id, venueId: r.venueId, authorId: r.authorId, caption: r.caption, createdAt: r.createdAt, hasVideo: true }));
  }

  async attachVideo(id: string, mime: string, data: Uint8Array): Promise<boolean> {
    const r = this.reels.get(id);
    if (!r || r.video) return false;
    r.video = { mime, data };
    return true;
  }

  async cover(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    return this.reels.get(id)?.cover;
  }

  async video(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    return this.reels.get(id)?.video;
  }

  async delete(id: string): Promise<boolean> {
    return this.reels.delete(id);
  }
}

export class InMemoryVenueStoryRepository implements VenueStoryRepository {
  readonly stories = new Map<string, VenueStoryRecord>();
  readonly reports = new Map<string, VenueStoryReportRecord>();
  readonly muted = new Set<string>();
  readonly prefs = new Map<string, VenueStoryPrefs>();

  async add(story: VenueStoryRecord): Promise<void> {
    this.stories.set(story.id, { ...story, data: new Uint8Array(story.data) });
  }

  private static meta(s: VenueStoryRecord): VenueStoryMeta {
    const { data: _data, ...meta } = s;
    return { ...meta };
  }

  async find(id: string): Promise<VenueStoryMeta | undefined> {
    const s = this.stories.get(id);
    return s ? InMemoryVenueStoryRepository.meta(s) : undefined;
  }

  async findMedia(id: string): Promise<{ mime: string; data: Uint8Array; expiresAt: Date } | undefined> {
    const s = this.stories.get(id);
    return s ? { mime: s.mime, data: new Uint8Array(s.data), expiresAt: s.expiresAt } : undefined;
  }

  async listLive(venueIds: string[], now: Date): Promise<VenueStoryMeta[]> {
    const wanted = new Set(venueIds);
    return [...this.stories.values()]
      .filter((s) => wanted.has(s.venueId) && s.expiresAt.getTime() > now.getTime())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map(InMemoryVenueStoryRepository.meta);
  }

  async delete(id: string): Promise<boolean> {
    for (const [key, r] of this.reports) if (r.storyId === id) this.reports.delete(key);
    return this.stories.delete(id);
  }

  async report(report: VenueStoryReportRecord): Promise<boolean> {
    const key = `${report.storyId}|${report.reporterId}`;
    if (this.reports.has(key) || !this.stories.has(report.storyId)) return false;
    this.reports.set(key, { ...report });
    return true;
  }

  async reportedIds(userId: string, storyIds: string[]): Promise<Set<string>> {
    return new Set(storyIds.filter((id) => this.reports.has(`${id}|${userId}`)));
  }

  async countReports(open: boolean): Promise<number> {
    return [...this.reports.values()].filter((r) => (r.resolvedAt === null) === open).length;
  }

  async listReports(open: boolean, page: Page): Promise<VenueStoryReportRecord[]> {
    const rows = [...this.reports.values()].filter((r) => (r.resolvedAt === null) === open);
    rows.sort((a, b) => (open ? a.createdAt.getTime() - b.createdAt.getTime() : b.createdAt.getTime() - a.createdAt.getTime()) || (a.id < b.id ? -1 : 1));
    return rows.slice(page.offset, page.offset + page.limit).map((r) => ({ ...r }));
  }

  async findReport(id: string): Promise<VenueStoryReportRecord | undefined> {
    const r = [...this.reports.values()].find((x) => x.id === id);
    return r ? { ...r } : undefined;
  }

  async resolveReport(id: string, _adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean> {
    for (const [key, r] of this.reports) {
      if (r.id === id && r.resolvedAt === null) {
        this.reports.set(key, { ...r, resolvedAt: at, resolution, resolutionNote: note });
        return true;
      }
    }
    return false;
  }

  async countOpenReporters(venueId: string, since: Date): Promise<number> {
    const reporters = new Set<string>();
    for (const r of this.reports.values()) {
      if (r.resolvedAt === null && r.createdAt.getTime() >= since.getTime() && this.stories.get(r.storyId)?.venueId === venueId) reporters.add(r.reporterId);
    }
    return reporters.size;
  }

  async setMuted(userId: string, venueId: string, muted: boolean): Promise<void> {
    if (muted) this.muted.add(`${userId}|${venueId}`);
    else this.muted.delete(`${userId}|${venueId}`);
  }

  async listMuted(userId: string): Promise<string[]> {
    return [...this.muted].filter((k) => k.startsWith(`${userId}|`)).map((k) => k.slice(userId.length + 1)).sort();
  }

  async getPrefs(userId: string): Promise<VenueStoryPrefs> {
    return { ...(this.prefs.get(userId) ?? { hideAll: false }) };
  }

  async setPrefs(userId: string, prefs: VenueStoryPrefs): Promise<void> {
    if (prefs.hideAll) this.prefs.set(userId, { ...prefs });
    else this.prefs.delete(userId);
  }
}

/** Lista VIP em memória. Quem confere se o evento existe é o repositório de locais. */
export class InMemoryGuestListRepository implements GuestListRepository {
  private readonly places: InMemoryPlaceRepository;
  readonly lists = new Map<string, GuestListRecord>();
  readonly entries = new Map<string, GuestListEntryRecord>();

  constructor(places: InMemoryPlaceRepository) {
    this.places = places;
  }

  private static key(eventId: string, userId: string): string {
    return `${eventId}|${userId}`;
  }

  async get(eventId: string): Promise<GuestListRecord | undefined> {
    return this.places.events.has(eventId) ? this.lists.get(eventId) : undefined;
  }

  async upsert(list: GuestListRecord): Promise<boolean> {
    if (!this.places.events.has(list.eventId)) return false;
    const before = this.lists.get(list.eventId);
    this.lists.set(list.eventId, { ...list, createdAt: before?.createdAt ?? list.createdAt });
    return true;
  }

  async remove(eventId: string): Promise<boolean> {
    for (const [key, e] of this.entries) if (e.eventId === eventId) this.entries.delete(key);
    return this.lists.delete(eventId);
  }

  async join(entry: { eventId: string; userId: string; companions: number; at: Date }, limit: number | null): Promise<'created' | 'updated' | 'full'> {
    const key = InMemoryGuestListRepository.key(entry.eventId, entry.userId);
    const before = this.entries.get(key);
    if (before) {
      this.entries.set(key, { ...before, companions: entry.companions });
      return 'updated';
    }
    if (limit !== null && (await this.count(entry.eventId)) >= limit) return 'full';
    this.entries.set(key, { eventId: entry.eventId, userId: entry.userId, companions: entry.companions, checkedInAt: null, createdAt: entry.at });
    return 'created';
  }

  async leave(eventId: string, userId: string): Promise<boolean> {
    return this.entries.delete(InMemoryGuestListRepository.key(eventId, userId));
  }

  async find(eventId: string, userId: string): Promise<GuestListEntryRecord | undefined> {
    return this.entries.get(InMemoryGuestListRepository.key(eventId, userId));
  }

  async list(eventId: string): Promise<GuestListEntryRecord[]> {
    return [...this.entries.values()].filter((e) => e.eventId === eventId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.userId.localeCompare(b.userId));
  }

  async count(eventId: string): Promise<number> {
    return (await this.list(eventId)).length;
  }

  async setCheckedIn(eventId: string, userId: string, at: Date | null): Promise<boolean> {
    const key = InMemoryGuestListRepository.key(eventId, userId);
    const e = this.entries.get(key);
    if (!e) return false;
    this.entries.set(key, { ...e, checkedInAt: at });
    return true;
  }
}

/** Lista de compras e divisão em memória. Quem confere se o evento existe é o repositório de posts. */
export class InMemoryEventShoppingRepository implements EventShoppingRepository {
  private readonly posts: InMemoryPostRepository;
  readonly records = new Map<string, EventShoppingRecord>();
  readonly items = new Map<string, ShoppingItemRecord>();
  readonly expenses = new Map<string, EventExpenseRecord>();
  readonly files = new Map<string, Uint8Array>();

  constructor(posts: InMemoryPostRepository) {
    this.posts = posts;
  }

  async get(eventPostId: string): Promise<EventShoppingRecord | undefined> {
    const r = this.posts.posts.has(eventPostId) ? this.records.get(eventPostId) : undefined;
    return r ? { ...r, splitExcludedIds: [...r.splitExcludedIds] } : undefined;
  }

  async upsert(record: EventShoppingRecord): Promise<boolean> {
    const post = this.posts.posts.get(record.eventPostId);
    if (!post || post.eventTitle === null) return false;
    const before = this.records.get(record.eventPostId);
    this.records.set(record.eventPostId, { ...record, splitExcludedIds: [...record.splitExcludedIds], createdAt: before?.createdAt ?? record.createdAt });
    return true;
  }

  async remove(eventPostId: string): Promise<boolean> {
    for (const [id, i] of this.items) if (i.eventPostId === eventPostId) this.items.delete(id);
    for (const [id, e] of this.expenses) {
      if (e.eventPostId !== eventPostId) continue;
      this.expenses.delete(id);
      this.files.delete(id);
    }
    return this.records.delete(eventPostId);
  }

  async listItems(eventPostId: string): Promise<ShoppingItemRecord[]> {
    return [...this.items.values()].filter((i) => i.eventPostId === eventPostId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map((i) => ({ ...i }));
  }

  async findItem(id: string): Promise<ShoppingItemRecord | undefined> {
    const i = this.items.get(id);
    return i ? { ...i } : undefined;
  }

  async addItem(item: ShoppingItemRecord): Promise<void> {
    this.items.set(item.id, { ...item });
  }

  async updateItem(id: string, patch: Partial<Pick<ShoppingItemRecord, 'title' | 'quantity' | 'boughtById' | 'boughtAt'>>): Promise<boolean> {
    const i = this.items.get(id);
    if (!i) return false;
    this.items.set(id, { ...i, ...patch });
    return true;
  }

  async deleteItem(id: string): Promise<boolean> {
    return this.items.delete(id);
  }

  async listExpenses(eventPostId: string): Promise<EventExpenseRecord[]> {
    return [...this.expenses.values()].filter((e) => e.eventPostId === eventPostId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map((e) => ({ ...e }));
  }

  async findExpense(id: string): Promise<EventExpenseRecord | undefined> {
    const e = this.expenses.get(id);
    return e ? { ...e } : undefined;
  }

  async addExpense(expense: EventExpenseRecord, data: Uint8Array | null): Promise<void> {
    this.expenses.set(expense.id, { ...expense });
    if (data) this.files.set(expense.id, new Uint8Array(data));
  }

  async updateExpense(id: string, patch: Partial<Pick<EventExpenseRecord, 'amountCents' | 'payerId' | 'note'>>): Promise<boolean> {
    const e = this.expenses.get(id);
    if (!e) return false;
    this.expenses.set(id, { ...e, ...patch });
    return true;
  }

  async deleteExpense(id: string): Promise<boolean> {
    this.files.delete(id);
    return this.expenses.delete(id);
  }

  async expenseFile(id: string): Promise<{ mime: string; name: string; data: Uint8Array } | undefined> {
    const e = this.expenses.get(id);
    const data = this.files.get(id);
    if (!e || !data || e.mime === null || e.fileName === null) return undefined;
    return { mime: e.mime, name: e.fileName, data: new Uint8Array(data) };
  }
}

export class InMemoryAutoPushRepository implements AutoPushRepository {
  readonly rows: AutoPushRecord[] = [];

  async add(record: AutoPushRecord): Promise<void> {
    this.rows.push({ ...record, deliveries: record.deliveries.map((d) => ({ ...d })) });
  }

  private matching(f: AutoPushFilter): AutoPushRecord[] {
    const text = f.text?.toLowerCase();
    return this.rows
      .filter((r) => (!f.userId || r.userId === f.userId) && (!f.type || r.type === f.type) && (!f.status || r.status === f.status))
      .filter((r) => (!f.from || r.createdAt >= f.from) && (!f.to || r.createdAt < f.to))
      .filter((r) => !text || (!r.title.startsWith('enc:') && r.title.toLowerCase().includes(text)) || (!r.body.startsWith('enc:') && r.body.toLowerCase().includes(text)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
  }

  async list(filter: AutoPushFilter, offset: number, limit: number): Promise<AutoPushRecord[]> {
    return this.matching(filter).slice(offset, offset + limit);
  }

  async count(filter: AutoPushFilter): Promise<number> {
    return this.matching(filter).length;
  }

  async purgeBefore(at: Date): Promise<number> {
    const before = this.rows.length;
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i]!.createdAt < at) this.rows.splice(i, 1);
    return before - this.rows.length;
  }

  async listUnsealed(types: string[], prefix: string, limit: number): Promise<AutoPushRecord[]> {
    return this.rows
      .filter((r) => types.includes(r.type) && (!r.title.startsWith(prefix) || !r.body.startsWith(prefix)))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r, deliveries: r.deliveries.map((d) => ({ ...d })) }));
  }

  async setText(id: string, title: string, body: string): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) Object.assign(row, { title, body });
  }
}

export class InMemoryLoginEventRepository implements LoginEventRepository {
  readonly rows: LoginEventRecord[] = [];

  async add(record: LoginEventRecord): Promise<void> {
    this.rows.push({ ...record });
  }

  async summaries(userIds: string[]): Promise<Map<string, LoginSummary>> {
    const out = new Map<string, LoginSummary>();
    for (const id of new Set(userIds)) {
      const mine = this.rows.filter((r) => r.userId === id).sort((a, b) => b.at.getTime() - a.at.getTime());
      if (mine.length === 0) continue;
      const l = mine[0]!;
      out.set(id, { count: mine.length, lastAt: l.at, lastDevice: l.device, lastMethod: l.method, lastSurface: l.surface });
    }
    return out;
  }

  async recent(userId: string, limit: number): Promise<LoginEventRecord[]> {
    return this.rows.filter((r) => r.userId === userId).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async appActivity(since: Date, until: Date): Promise<AppPlatformDay[]> {
    const days = new Map<string, { row: AppPlatformDay; ios: Set<string>; android: Set<string> }>();
    for (const r of this.rows) {
      if (r.surface !== 'APP' || r.at < since || r.at >= until) continue;
      const platform = appPlatformOf(r.device);
      if (!platform) continue;
      const day = new Date(r.at.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
      const d = days.get(day) ?? { row: { day, iosSignups: 0, androidSignups: 0, iosUsers: 0, androidUsers: 0 }, ios: new Set<string>(), android: new Set<string>() };
      days.set(day, d);
      if (platform === 'IOS') {
        d.ios.add(r.userId);
        if (r.method === 'SIGNUP') d.row.iosSignups += 1;
      } else {
        d.android.add(r.userId);
        if (r.method === 'SIGNUP') d.row.androidSignups += 1;
      }
    }
    return [...days.values()].map((d) => ({ ...d.row, iosUsers: d.ios.size, androidUsers: d.android.size })).sort((a, b) => a.day.localeCompare(b.day));
  }
}

/** "Quero ir", dicas e contas do Top 10 em memória. Lê locais, notas e check-ins do repositório de locais. */
export class InMemoryDiscoveryRepository implements DiscoveryRepository {
  readonly wishes = new Map<string, VenueWishRecord>();
  readonly matches = new Set<string>();
  readonly been = new Map<string, Date>();
  readonly tips = new Map<string, VenueTipRecord>();
  readonly tipPhotos = new Map<string, { mime: string; data: Uint8Array }>();
  private readonly places: InMemoryPlaceRepository;

  constructor(places: InMemoryPlaceRepository) {
    this.places = places;
  }

  async addWish(userId: string, venueId: string, at: Date) {
    const key = `${userId}|${venueId}`;
    if (this.wishes.has(key) || !this.places.venues.has(venueId)) return false;
    this.wishes.set(key, { userId, venueId, createdAt: at });
    return true;
  }

  async removeWish(userId: string, venueId: string) {
    return this.wishes.delete(`${userId}|${venueId}`);
  }

  async addBeen(userId: string, venueId: string, at: Date) {
    const key = `${userId}|${venueId}`;
    if (this.been.has(key) || !this.places.venues.has(venueId)) return false;
    this.been.set(key, at);
    return true;
  }

  async removeBeen(userId: string, venueId: string) {
    return this.been.delete(`${userId}|${venueId}`);
  }

  async hasBeen(userId: string, venueId: string) {
    return this.been.has(`${userId}|${venueId}`);
  }

  async hasWish(userId: string, venueId: string) {
    return this.wishes.has(`${userId}|${venueId}`);
  }

  async listWishes(userId: string, limit: number) {
    return [...this.wishes.values()]
      .filter((w) => w.userId === userId && this.places.venues.has(w.venueId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.venueId < b.venueId ? -1 : 1))
      .slice(0, limit)
      .map((w) => ({ ...w }));
  }

  async countWishes(userId: string) {
    return [...this.wishes.values()].filter((w) => w.userId === userId && this.places.venues.has(w.venueId)).length;
  }

  async listWishersAmong(venueId: string, userIds: readonly string[]) {
    return userIds.filter((id) => this.wishes.has(`${id}|${venueId}`));
  }

  async claimWishMatch(venueId: string, a: string, b: string) {
    const key = `${venueId}|${[a, b].sort().join('|')}`;
    if (this.matches.has(key)) return false;
    this.matches.add(key);
    return true;
  }

  async createTip(tip: VenueTipRecord, photo: { mime: string; data: Uint8Array } | null) {
    if (!this.places.venues.has(tip.venueId)) return;
    this.tips.set(tip.id, { ...tip });
    if (photo) this.tipPhotos.set(tip.id, { mime: photo.mime, data: new Uint8Array(photo.data) });
  }

  async listTips(venueId: string, limit: number) {
    return [...this.tips.values()]
      .filter((t) => t.venueId === venueId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit)
      .map((t) => ({ ...t }));
  }

  async findTip(id: string) {
    const t = this.tips.get(id);
    return t ? { ...t } : undefined;
  }

  async deleteTip(id: string) {
    this.tipPhotos.delete(id);
    return this.tips.delete(id);
  }

  async findTipPhoto(id: string) {
    return this.tipPhotos.get(id);
  }

  async countTipsSince(authorId: string, since: Date) {
    return [...this.tips.values()].filter((t) => t.authorId === authorId && t.createdAt >= since).length;
  }

  async listVenuesWithHoursNear(center: { lat: number; lng: number }, radiusM: number, limit: number) {
    return [...this.places.venues.values()].filter((v) => !v.isSample && v.hours && distanceMeters(center, v) <= radiusM).slice(0, limit).map((v) => ({ ...v }));
  }

  async listVenuesNear(center: { lat: number; lng: number }, radiusM: number, limit: number) {
    return [...this.places.venues.values()].filter((v) => !v.isSample && !v.isOrganization && distanceMeters(center, v) <= radiusM).slice(0, limit).map((v) => ({ ...v }));
  }

  async listVenueAddresses(limit: number) {
    return [...this.places.venues.values()].filter((v) => !v.isSample && !v.isOrganization && v.address).map((v) => ({ address: v.address as string, lat: v.lat, lng: v.lng })).slice(0, limit);
  }

  async topCandidates(since: Date, limit: number) {
    const rows = new Map<string, VenueTopCandidate>();
    const row = (venueId: string) => {
      const venue = this.places.venues.get(venueId);
      if (!venue || venue.isSample || venue.isOrganization) return undefined;
      let r = rows.get(venueId);
      if (!r) rows.set(venueId, (r = { venue: { ...venue }, ratingCount: 0, ratingSum: 0, checkins: 0, wishes: 0 }));
      return r;
    };
    for (const [key, stars] of this.places.venueRatings) {
      const r = row(key.split('|')[1] as string);
      if (r) {
        r.ratingCount += 1;
        r.ratingSum += stars;
      }
    }
    for (const c of this.places.venueCheckins) if (c.createdAt >= since) { const r = row(c.venueId); if (r) r.checkins += 1; }
    for (const w of this.wishes.values()) { const r = row(w.venueId); if (r) r.wishes += 1; }
    return [...rows.values()].sort((a, b) => b.ratingCount - a.ratingCount || (a.venue.id < b.venue.id ? -1 : 1)).slice(0, limit);
  }

  async listCheckinUserIds(venueId: string, from: Date, to: Date, limit: number) {
    const out: string[] = [];
    for (const c of this.places.venueCheckins) {
      if (c.venueId === venueId && c.createdAt >= from && c.createdAt <= to && !out.includes(c.userId)) out.push(c.userId);
    }
    return out.slice(0, Math.max(0, limit));
  }

  async listCheckinsOf(userId: string, since: Date, limit: number) {
    return this.places.venueCheckins
      .filter((c) => c.userId === userId && c.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.max(0, limit))
      .map((c) => ({ venueId: c.venueId, createdAt: new Date(c.createdAt) }));
  }

  async listVenueCheckinsSince(venueId: string, since: Date, limit: number) {
    return this.places.venueCheckins
      .filter((c) => c.venueId === venueId && c.createdAt >= since)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, Math.max(0, limit))
      .map((c) => ({ userId: c.userId, createdAt: new Date(c.createdAt) }));
  }

  readonly menus = new Map<string, { text: string | null; updatedAt: Date }>();
  readonly menuFiles = new Map<string, VenueMenuFileRecord & { data: Uint8Array }>();

  async getMenu(venueId: string) {
    const menu = this.menus.get(venueId);
    if (!menu || !this.places.venues.has(venueId)) return undefined;
    const files = [...this.menuFiles.values()]
      .filter((f) => f.venueId === venueId)
      .sort((a, b) => a.position - b.position)
      .map(({ data: _data, ...f }) => ({ ...f, createdAt: new Date(f.createdAt) }));
    return { venueId, text: menu.text, updatedAt: new Date(menu.updatedAt), files };
  }

  async setMenuText(venueId: string, text: string | null, at: Date) {
    if (!this.places.venues.has(venueId)) return;
    this.menus.set(venueId, { text, updatedAt: at });
  }

  async addMenuFile(file: Omit<VenueMenuFileRecord, 'position' | 'size'>, data: Uint8Array, max: number) {
    if (!this.places.venues.has(file.venueId)) return false;
    const mine = [...this.menuFiles.values()].filter((f) => f.venueId === file.venueId);
    if (mine.length >= max) return false;
    const position = mine.reduce((top, f) => Math.max(top, f.position), 0) + 1;
    this.menuFiles.set(file.id, { ...file, position, size: data.length, data: new Uint8Array(data) });
    this.menus.set(file.venueId, { text: this.menus.get(file.venueId)?.text ?? null, updatedAt: file.createdAt });
    return true;
  }

  async deleteMenuFile(venueId: string, fileId: string, at: Date) {
    const file = this.menuFiles.get(fileId);
    if (!file || file.venueId !== venueId) return false;
    this.menuFiles.delete(fileId);
    const menu = this.menus.get(venueId);
    if (menu) menu.updatedAt = at;
    return true;
  }

  async findMenuFile(fileId: string) {
    const file = this.menuFiles.get(fileId);
    return file ? { venueId: file.venueId, mime: file.mime, data: new Uint8Array(file.data) } : undefined;
  }

  readonly visits = new Map<string, { venueId: string; userId: string; day: string; at: Date; closed: boolean }>();

  async recordVenueVisit(visit: { venueId: string; userId: string; day: string; at: Date; closed: boolean }) {
    const key = `${visit.venueId}|${visit.userId}|${visit.day}`;
    if (this.visits.has(key) || !this.places.venues.has(visit.venueId)) return false;
    this.visits.set(key, { ...visit, at: new Date(visit.at) });
    return true;
  }

  async listVenueVisitsSince(venueId: string, since: Date, limit: number) {
    return [...this.visits.values()]
      .filter((v) => v.venueId === venueId && v.at >= since)
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, Math.max(0, limit))
      .map((v) => ({ userId: v.userId, at: new Date(v.at), closed: v.closed }));
  }

  async countVenueWishers(venueId: string) {
    return [...this.wishes.values()].filter((w) => w.venueId === venueId).length;
  }
}

/** Corridas até o evento em memória. A regra "uma por grupo por dia" é a mesma chave única do banco. */
export class InMemoryEventRaceRepository implements EventRaceRepository {
  readonly races = new Map<string, RaceRecord>();
  readonly runners: RaceRunnerRecord[] = [];

  private taken(runner: RaceRunnerRecord): boolean {
    return this.runners.some((r) => r.userId === runner.userId && r.conversationId === runner.conversationId && r.day === runner.day);
  }

  async create(race: RaceRecord, firstRunner: RaceRunnerRecord): Promise<boolean> {
    if (this.taken(firstRunner)) return false;
    this.races.set(race.id, { ...race });
    this.runners.push({ ...firstRunner });
    return true;
  }

  async find(id: string): Promise<RaceRecord | undefined> {
    const r = this.races.get(id);
    return r ? { ...r } : undefined;
  }

  async listForConversation(conversationId: string, since: Date): Promise<RaceRecord[]> {
    return [...this.races.values()]
      .filter((r) => r.conversationId === conversationId && (r.createdAt >= since || r.status === 'PROPOSED' || r.status === 'RUNNING'))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => ({ ...r }));
  }

  async listOpen(limit: number): Promise<RaceRecord[]> {
    return [...this.races.values()].filter((r) => r.status === 'PROPOSED' || r.status === 'RUNNING').slice(0, limit).map((r) => ({ ...r }));
  }

  async updateStatus(id: string, from: RaceStatus, patch: Partial<Pick<RaceRecord, 'status' | 'startedAt' | 'finishedAt' | 'endedById'>>): Promise<boolean> {
    const r = this.races.get(id);
    if (!r || r.status !== from) return false;
    Object.assign(r, patch);
    return true;
  }

  async listRunners(raceId: string): Promise<RaceRunnerRecord[]> {
    return this.runners.filter((r) => r.raceId === raceId).sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime()).map((r) => ({ ...r }));
  }

  async addRunner(runner: RaceRunnerRecord): Promise<boolean> {
    if (!this.races.has(runner.raceId) || this.taken(runner)) return false;
    this.runners.push({ ...runner });
    return true;
  }

  async updateRunner(raceId: string, userId: string, patch: Partial<Pick<RaceRunnerRecord, 'status' | 'startDistanceM' | 'lastDistanceM' | 'lastFixAt' | 'arrivedAt' | 'place'>>): Promise<boolean> {
    const r = this.runners.find((x) => x.raceId === raceId && x.userId === userId);
    if (!r) return false;
    Object.assign(r, patch);
    return true;
  }

  async removeRunner(raceId: string, userId: string): Promise<boolean> {
    const index = this.runners.findIndex((x) => x.raceId === raceId && x.userId === userId);
    if (index < 0) return false;
    this.runners.splice(index, 1);
    return true;
  }

  async listForUser(userId: string, limit: number): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }[]> {
    const ids = new Set(this.runners.filter((r) => r.userId === userId).map((r) => r.raceId));
    const races = [...this.races.values()].filter((r) => ids.has(r.id)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit);
    return Promise.all(races.map(async (race) => ({ race: { ...race }, runners: await this.listRunners(race.id) })));
  }
}
