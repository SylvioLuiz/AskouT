import type { ReferralService } from './referral-service.ts';
import type { BadgeService, ProfileBadgeView } from './badge-service.ts';
import { decodeImageDataUrl } from './image.ts';
import { normalizePhone } from './phone.ts';
import { forbidden, notFound, validationError } from './errors.ts';
import { parseReportInput } from './report-input.ts';
import { evaluateFriendship } from './friendship.ts';
import { directBetween, messageDelivery } from './message-requests.ts';
import type { MessageDelivery } from './message-requests.ts';
import type { CoreDeps } from './ports.ts';
import type { FollowStatus, Profile, PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';
import {
  asString,
  assertNoProblems,
  avatarUrlProblem,
  bioProblem,
  displayNameProblem,
  normalizeBio,
  normalizeDisplayName,
  normalizeUsername,
} from './validation.ts';

export type RelationState = 'NONE' | FollowStatus;

export const PROFILE_PHOTO_MAX_BYTES = 60 * 1024;

export interface ProfileView {
  profile: Profile;
  /** `events`: quantos eventos a pessoa postou no perfil. */
  counts: { followers: number; following: number; events: number };
  relationship: {
    isSelf: boolean;
    /** O visitante segue este perfil? */
    following: RelationState;
    /** Este perfil segue o visitante? PENDING = pediu para seguir e aguarda aprovação do visitante. */
    followsYou: RelationState;
    isFriend: boolean;
    blockedByViewer: boolean;
    /** Mensagem do visitante para este perfil: DIRECT (caixa de conversas), REQUEST (solicitação) ou NONE (precisa seguir). */
    message: MessageDelivery;
  };
  /** Fonte única para liberar conteúdo (publicações etc.): perfil público, próprio ou seguidor aprovado. */
  canViewContent: boolean;
  /** Selo de quem trouxe amigos: quantos amigos confirmados, ou null sem selo (não alcançou ou escondeu). */
  referralBadge: number | null;
  /** Selos do perfil (Trouxe a galera, Organizador, Figurinha carimbada, Bora agora, Explorador). No próprio perfil vêm também os escondidos. */
  badges: ProfileBadgeView[];
}

export interface ProfilePatch {
  displayName?: unknown;
  bio?: unknown;
  avatarUrl?: unknown;
}

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LIMIT = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Quantas vezes, no máximo, o app pede para cadastrar o celular. */
export const PHONE_PROMPT_MAX = 3;
/** Dias entre um pedido de cadastro do celular e o próximo. */
export const PHONE_PROMPT_GAP_DAYS = 5;

export class ProfileService {
  private readonly deps: CoreDeps;
  private readonly referrals: ReferralService;
  private readonly badges: BadgeService;

  constructor(deps: CoreDeps, referrals: ReferralService, badges: BadgeService) {
    this.deps = deps;
    this.referrals = referrals;
    this.badges = badges;
  }

  async getByUsername(viewerId: string, rawUsername: unknown): Promise<ProfileView> {
    const { users, follows, blocks } = this.deps;
    const profile = await users.findProfileByUsername(normalizeUsername(asString(rawUsername)));
    const target = profile ? await users.findById(profile.userId) : undefined;
    if (!profile || !target || target.status === 'SUSPENDED') throw notFound('Usuário não encontrado');

    const [followers, following, events] = await Promise.all([
      follows.count(profile.userId, 'followers', 'ACCEPTED'),
      follows.count(profile.userId, 'following', 'ACCEPTED'),
      this.deps.profileEvents.count(profile.userId),
    ]);
    const counts = { followers, following, events };
    const referralBadge = await this.referrals.badgeFor(profile.userId);

    if (viewerId === profile.userId) {
      const badges = await this.badges.forProfile(profile.userId, viewerId);
      return {
        profile,
        counts,
        relationship: { isSelf: true, following: 'NONE', followsYou: 'NONE', isFriend: false, blockedByViewer: false, message: 'NONE' },
        canViewContent: true,
        referralBadge,
        badges,
      };
    }

    // Quem bloqueou o visitante some para ele.
    if (await blocks.exists(profile.userId, viewerId)) throw notFound('Usuário não encontrado');

    const [viewerFollows, targetFollows, blockedByViewer] = await Promise.all([
      follows.get(viewerId, profile.userId),
      follows.get(profile.userId, viewerId),
      blocks.exists(viewerId, profile.userId),
    ]);

    return {
      profile,
      counts,
      relationship: {
        isSelf: false,
        following: viewerFollows?.status ?? 'NONE',
        followsYou: targetFollows?.status ?? 'NONE',
        isFriend: evaluateFriendship(viewerFollows, targetFollows, blockedByViewer),
        blockedByViewer,
        message: blockedByViewer ? 'NONE' : await messageDelivery(this.deps, viewerId, profile.userId, await directBetween(this.deps, viewerId, profile.userId)),
      },
      canViewContent: !blockedByViewer && (!profile.isPrivate || viewerFollows?.status === 'ACCEPTED'),
      referralBadge,
      badges: await this.badges.forProfile(profile.userId, viewerId),
    };
  }

  /** Denunciar o perfil de outra pessoa (nome, foto ou descrição). Quem denuncia não vê perfil bloqueado ou suspenso, e a equipe recebe o texto como estava. */
  async report(viewerId: string, rawUsername: unknown, reason: unknown, details?: unknown): Promise<{ reported: true }> {
    const view = await this.getByUsername(viewerId, rawUsername);
    if (view.profile.userId === viewerId) throw forbidden('Você não pode denunciar o seu próprio perfil');
    const input = parseReportInput(reason, details);
    const evidence = `${view.profile.displayName} (@${view.profile.username})${view.profile.bio ? ` — ${view.profile.bio}` : ''}`.slice(0, 600);
    await this.deps.users.addReport({ id: this.deps.ids.next(), kind: 'PROFILE', reporterId: viewerId, reportedUserId: view.profile.userId, commentId: null, evidence, reason: input.reason, details: input.details, createdAt: this.deps.clock.now() });
    return { reported: true };
  }

  async updateOwn(userId: string, patch: ProfilePatch): Promise<Profile> {
    const { users } = this.deps;
    const current = await users.findProfileById(userId);
    if (!current) throw notFound('Perfil não encontrado');

    const next: Profile = { ...current };
    const problems: Record<string, string | undefined> = {};

    if (patch.displayName !== undefined) {
      if (typeof patch.displayName !== 'string') {
        problems.displayName = 'Informe um nome';
      } else {
        next.displayName = normalizeDisplayName(patch.displayName);
        problems.displayName = displayNameProblem(next.displayName);
      }
    }
    if (patch.bio !== undefined) {
      if (patch.bio !== null && typeof patch.bio !== 'string') {
        problems.bio = 'Biografia inválida';
      } else {
        next.bio = normalizeBio(patch.bio);
        problems.bio = bioProblem(next.bio);
      }
    }
    if (patch.avatarUrl !== undefined) {
      if (patch.avatarUrl !== null && typeof patch.avatarUrl !== 'string') {
        problems.avatarUrl = 'URL da foto inválida';
      } else {
        next.avatarUrl = patch.avatarUrl === null ? null : patch.avatarUrl.trim() || null;
        problems.avatarUrl = avatarUrlProblem(next.avatarUrl);
      }
    }

    assertNoProblems(problems);
    await users.updateProfile(next);
    return next;
  }

  /** Troca (ou, com `null`, remove) a foto de perfil. A imagem chega já reduzida pelo app (até 60 KB). */
  async setPhoto(userId: string, image: unknown): Promise<Profile> {
    const { users, clock } = this.deps;
    const current = await users.findProfileById(userId);
    if (!current) throw notFound('Perfil não encontrado');
    if (image === null) {
      await users.setPhoto(userId, null);
      const next = { ...current, avatarUrl: null };
      await users.updateProfile(next);
      return next;
    }
    const decoded = decodeImageDataUrl(image, PROFILE_PHOTO_MAX_BYTES, '60 KB');
    const updatedAt = clock.now();
    await users.setPhoto(userId, { mime: decoded.mime, data: decoded.bytes, updatedAt });
    const next = { ...current, avatarUrl: `/users/${userId}/avatar?v=${updatedAt.getTime()}` };
    await users.updateProfile(next);
    return next;
  }

  /** O próprio celular (privado: só a dona da conta vê). */
  async getPhone(userId: string): Promise<{ phone: string | null; verified: boolean }> {
    const user = await this.deps.users.findById(userId);
    if (!user) throw notFound('Perfil não encontrado');
    return { phone: user.phone ?? null, verified: Boolean(user.phone && user.phoneVerifiedAt) };
  }

  /**
   * Se o app deve pedir agora para a pessoa cadastrar o celular: só para quem não tem, depois do primeiro dia de conta,
   * no máximo {@link PHONE_PROMPT_MAX} vezes e com pelo menos {@link PHONE_PROMPT_GAP_DAYS} dias entre um pedido e outro.
   * Fica na conta (não no aparelho), então trocar de celular ou entrar pelo site não faz aparecer de novo.
   */
  async phonePrompt(userId: string): Promise<{ show: boolean }> {
    const { users, clock } = this.deps;
    const user = await users.findById(userId);
    if (!user || user.phone || user.profilePending) return { show: false };
    const now = clock.now().getTime();
    if (now - user.createdAt.getTime() < DAY_MS) return { show: false };
    const asked = await users.getPhonePrompt(userId);
    if (asked.count >= PHONE_PROMPT_MAX) return { show: false };
    if (asked.lastAt && now - asked.lastAt.getTime() < PHONE_PROMPT_GAP_DAYS * DAY_MS) return { show: false };
    return { show: true };
  }

  /** O app mostrou o pedido de cadastro do celular: conta mais um e recomeça o intervalo. */
  async markPhonePrompted(userId: string): Promise<{ ok: true }> {
    await this.deps.users.markPhonePrompted(userId, this.deps.clock.now());
    return { ok: true };
  }

  /** Guarda o celular (qualquer formato; sem código do país, entende Brasil) ou, com `null` ou vazio, apaga. */
  async setPhone(userId: string, raw: unknown): Promise<{ phone: string | null; verified?: boolean }> {
    if (raw !== null && typeof raw !== 'string') throw validationError('Celular inválido', { phone: 'Informe o celular com DDD' });
    const user = await this.deps.users.findById(userId);
    if (!user) throw notFound('Perfil não encontrado');
    if (raw === null || raw.trim() === '') {
      await this.deps.users.setPhone(userId, null);
      return { phone: null, verified: false };
    }
    const phone = normalizePhone(raw);
    if (!phone) throw validationError('Celular inválido', { phone: 'Informe o celular com DDD, ex.: (11) 98765-4321' });
    // Número novo começa sem confirmação (o repositório apaga a data junto).
    if (phone !== user.phone) await this.deps.users.setPhone(userId, phone);
    return { phone, verified: phone === user.phone && Boolean(user.phoneVerifiedAt) };
  }

  /** Bytes da foto de perfil (rota pública, usada em <img>). */
  async photo(userId: unknown): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (typeof userId !== 'string' || userId.length === 0 || userId.length > 64) return undefined;
    const found = await this.deps.users.findPhoto(userId);
    return found ? { mime: found.mime, data: found.data } : undefined;
  }

  /**
   * Ao tornar o perfil público, as solicitações pendentes são aceitas automaticamente
   * (comportamento padrão de redes sociais). Ao tornar privado, seguidores atuais permanecem.
   */
  async setPrivacy(userId: string, isPrivate: unknown): Promise<{ isPrivate: boolean; acceptedPending: number }> {
    if (typeof isPrivate !== 'boolean') throw validationError('Valor inválido', { isPrivate: 'Use true ou false' });
    const { users, follows } = this.deps;
    const current = await users.findProfileById(userId);
    if (!current) throw notFound('Perfil não encontrado');

    if (current.isPrivate === isPrivate) return { isPrivate, acceptedPending: 0 };

    await users.updateProfile({ ...current, isPrivate });
    const acceptedPending = isPrivate ? 0 : await follows.acceptAllPending(userId);
    return { isPrivate, acceptedPending };
  }

  /** Busca por username (prefixo) ou nome. Não retorna o próprio usuário nem bloqueios em qualquer sentido. */
  async search(viewerId: string, rawQuery: unknown, limit = 20): Promise<PublicProfile[]> {
    const query = normalizeUsername(asString(rawQuery));
    if (query.length < SEARCH_MIN_LENGTH) {
      throw validationError('Busca muito curta', { query: `Digite ao menos ${SEARCH_MIN_LENGTH} caracteres` });
    }
    const cappedLimit = Math.min(Math.max(Math.trunc(limit) || 1, 1), SEARCH_MAX_LIMIT);
    const related = await this.deps.blocks.listRelatedIds(viewerId);
    const found = await this.deps.users.searchProfiles(query, cappedLimit, [viewerId, ...related]);
    return found.map(toPublicProfile);
  }
}
