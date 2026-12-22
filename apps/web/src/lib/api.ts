import { trackSearches } from './track.ts';
import type { AppVersionConfig } from './app-update.ts';
import type { EventTypeDefinition } from './event-types.ts';
import { errorFromResponse, networkError } from './errors.ts';
import type { ConfirmationAnswer, PollInput, PollSummary, PollView, VoteStatus } from './date-poll.ts';
import type { RaceBoardView, RaceFix, RaceHistoryView } from './event-race.ts';
import type { BusyBlock, CalendarChoice, CalendarConnection, CalendarOverview } from './calendar-sync.ts';
import type { DwellEntry } from './dwell.ts';
import type { EventWeather, PollWeather } from './weather.ts';
import type { BoostStatEntry } from './boost-stats.ts';
import type { ActivityFilter, ActivityPage } from './activity-log.ts';
import type { PastFlashPage } from './past-flashes.ts';
import type { SuggestedPerson } from './suggested-people.ts';
import type { MyReport } from './my-reports.ts';
import type { DiscoverAnswer, DiscoverCity, DiscoverResult, OpenNowItem, RoulettePick, TopNiche, VenueInsights, VenueMenu, VenueTip, WhoWasThere, WishItem, WishStatus } from './discovery.ts';
import type {
  LinkedAccounts,
  UsernameCheck,
  ConsentPurpose,
  ConsentStatus,
  BoostPricing,
  Recommendations,
  BoostView,
  BoostReport,
  NearbyOffer,
  OfferView,
  VenueOffers,
  MatchReach,
  RegionView,
  ClaimableVenue,
  CalendarPanel,
  CalendarDraft,
  ExploreEvent,
  MyVenues,
  VenueTeam,
  VenueClaim,
  VenueEvent,
  VenueEventBody,
  VenueProfile,
  VenueBell,
  VenueCheckinCode,
  VenueCheckinResult,
  OrganizationRequestBody,
  VenueRequestBody,
  VenueRating,
  VenueProfileBody,
  VenuePanel,
  AuthResult,
  MfaChallenge,
  MfaSetup,
  MfaStatus,
  PasswordResetStarted,
  AvailableFriend,
  AvailableList,
  AvailableOrder,
  ChatMessage,
  ChatReaction,
  ChatView,
  ConversationItem,
  MessageRequestRole,
  SuggestionCard,
  Suggestions,
  FlashInvite,
  FlashInvites,
  FlashMatch,
  FlashRoutes,
  FlashStatus,
  FlashVisibility,
  FlashBroadcastList,
  StoryVisibility,
  SharedView,
  Slot,
  SlotInput,
  ConnectionsPage,
  FollowedVenuesPage,
  EventKind,
  EventPage,
  EventInvite,
  NotificationMute,
  NotificationSounds,
  EventReminderChoice,
  EventReminderEventChoice,
  EventReminderOption,
  EventStoryGroup,
  CommentGif,
  RollingNowItem,
  VenueStoryGroup,
  VenueStoryItem,
  VenueStoryOwnerView,
  VenueStorySettings,
  FeedComment,
  GifResults,
  WebImageResults,
  GuestListOwnerView,
  GuestListView,
  EventShoppingView,
  EventPlacesView,
  FeedPage,
  FeedPolicy,
  FeedPost,
  FeedReactions,
  FeedSettings,
  GroupDetails,
  CommunityDetails,
  CommunityInvite,
  CommunitySummary,
  GoingEvent,
  MeetupView,
  AlbumDetail,
  AlbumPhoto,
  AlbumPhotoVisibility,
  AlbumLimit,
  VenueEventPhoto,
  AlbumRecap,
  AlbumSummary,
  NotificationCategory,
  NotificationList,
  PushTestResult,
  PostedEventsPage,
  AttendedEvent,
  AttendedEventsPage,
  PostComment,
  PostCommentsPage,
  PostLikersPage,
  PostEdit,
  PostImageInput,
  ReportReason,
  PostsPage,
  HomeFeedPage,
  FeedFillItem,
  FeedPollView,
  PostView,
  ExploreParams,
  ExploreSuggest,
  SuggestedVenue,
  ExploreResult,
  ExplorePlace,
  PlaceSearchResult,
  PageRequest,
  Profile,
  ProfilePatch,
  ProfileView,
  BadgeId,
  ReferralOverview,
  PublicProfile,
  SessionUser,
  SignupInput,
  AgeStatus,
  TermsStatus,
  SignupStarted,
  SocialNeedsProfile,
  SocialProvider,
  SocialProviderId,
} from './types.ts';
import type { CloakroomOwnTicket, CloakroomPanel, CloakroomPublic, CloakroomSettingBody, CloakroomStaffTicket } from './cloakroom.ts';
import type { EventExtraAnswer, EventExtraOption, StoryOverlay } from './types.ts';
import type { TasteDefinition } from './themes.ts';
import { overlaysHeader } from './story-overlays.ts';
import { t } from '../lib/i18n/index.ts';

/** O mínimo de `fetch` que o cliente usa (facilita testar sem navegador). */
export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string | Blob },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  blob(): Promise<Blob>;
}>;

export interface ApiDeps {
  baseUrl: string;
  fetch: FetchLike;
  getToken: () => string | undefined;
  /** Chamado quando uma chamada autenticada recebe 401 (sessão expirada ou inválida). */
  onUnauthorized: () => void;
  /** Token novo emitido pelo servidor (renovação ou troca de senha): guarde no lugar do atual. */
  onToken?: (token: string) => void;
  /** Cache das respostas GET neste aparelho: cada resposta é guardada pelo caminho, e `replayFromCache` as reaproveita. */
  cache?: { read: (path: string) => unknown; write: (path: string, payload: unknown) => void };
  /** Sem login: o visitante respondeu que tem 18 anos ou mais (vai no cabeçalho; sem ele, a API esconde os eventos +18). */
  visitorAdult?: () => boolean;
}

/** Resultado de `replayFromCache`: a mesma carga da tela, respondida só com o que estava no cache. */
export type CacheReplay<T> = Promise<T> | undefined;

interface RequestOptions {
  body?: unknown;
  /** Falso nas rotas públicas (cadastro e login): não envia o token. */
  auth?: boolean;
}

/** Posição e opção de personalização para ordenar as seções da Home. */
export interface SectionRank {
  personalize: boolean;
  position?: { lat: number; lng: number };
}
/** Muda a cada abertura do app: a ordem das seções só gira quando o app é aberto de novo. */
export const SESSION_SEED = Math.random().toString(36).slice(2, 10);
function sectionQuery(rank?: SectionRank): string {
  if (!rank) return '';
  const q = new URLSearchParams({ seed: SESSION_SEED, personalize: rank.personalize ? 'true' : 'false' });
  if (rank.position) {
    q.set('lat', String(rank.position.lat));
    q.set('lng', String(rank.position.lng));
  }
  return `?${q.toString()}`;
}

function pageQuery(page: PageRequest | undefined): string {
  const params: string[] = [];
  if (page?.limit !== undefined) params.push(`limit=${page.limit}`);
  if (page?.offset !== undefined) params.push(`offset=${page.offset}`);
  return params.length > 0 ? `?${params.join('&')}` : '';
}

const id = encodeURIComponent;

function connectionsQuery(page: PageRequest | undefined, q: string | undefined): string {
  const base = pageQuery(page);
  const term = q?.trim();
  if (!term) return base;
  return `${base}${base ? '&' : '?'}q=${encodeURIComponent(term)}`;
}

/** De qual página é o feed: de um evento ou de um rolê (o trecho da rota na API). */
export type FeedWhere = 'events' | 'venues';

/** Query string só com o que veio preenchido. */
function toQuery(values: Record<string, string | number | undefined>): string {
  const params = Object.entries(values).flatMap(([key, value]) => (value === undefined || value === '' ? [] : [`${key}=${encodeURIComponent(String(value))}`]));
  return params.length > 0 ? `?${params.join('&')}` : '';
}

export function createApi(deps: ApiDeps) {
  // Pedidos GET idênticos feitos ao mesmo tempo (ex.: duas telas pedindo a mesma lista) viram uma só ida à rede.
  const inFlight = new Map<string, Promise<unknown>>();
  // Durante `replayFromCache`, os pedidos feitos de imediato são respondidos com o cache, sem ir à rede.
  let replaying: { hits: number; misses: number } | undefined;

  function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    if (replaying) {
      const cached = method === 'GET' ? deps.cache?.read(path) : undefined;
      if (cached === undefined) {
        replaying.misses += 1;
        return Promise.reject(new Error('cache-miss'));
      }
      replaying.hits += 1;
      return Promise.resolve(cached as T);
    }
    if (method !== 'GET') return send<T>(method, path, options);
    const key = `${options.auth === false ? '' : (deps.getToken() ?? '')}|${path}`;
    const running = inFlight.get(key);
    if (running) return running as Promise<T>;
    const started = send<T>(method, path, options);
    inFlight.set(key, started);
    const done = () => {
      if (inFlight.get(key) === started) inFlight.delete(key);
    };
    started.then(done, done);
    return started;
  }

  async function send<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const useAuth = options.auth !== false;
    const token = useAuth ? deps.getToken() : undefined;

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
    else if (deps.visitorAdult?.()) headers['X-Askout-Adult'] = '1';
    let body: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await deps.fetch(`${deps.baseUrl}${path}`, { method, headers, body });
    } catch {
      throw networkError();
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }

    if (response.ok) {
      if (method === 'GET' && payload !== undefined) deps.cache?.write(path, payload);
      return payload as T;
    }

    const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
    // Só derruba a sessão se o token recusado ainda é o atual (outra chamada pode já ter trocado por um novo).
    if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
    throw error;
  }

  /** Sem login (modo visitante): Explorar, mapa, evento e local vêm das leituras públicas, sem dados de pessoas. */
  const visitor = () => deps.getToken() === undefined;

  /**
   * Roda a carga de uma tela respondendo com o cache do aparelho (sem rede). Só vale se todos os pedidos que ela fez
   * de imediato estavam guardados; senão devolve `undefined` e a tela segue como sempre.
   */
  function replayFromCache<T>(load: () => Promise<T>): CacheReplay<T> {
    if (!deps.cache || replaying) return undefined;
    const counts = { hits: 0, misses: 0 };
    replaying = counts;
    let result: Promise<T>;
    try {
      result = load();
    } catch {
      return undefined;
    } finally {
      replaying = undefined;
    }
    if (counts.misses > 0 || counts.hits === 0) {
      result.catch(() => undefined);
      return undefined;
    }
    return result;
  }

  return {
    replayFromCache,
    // Cadastro e sessão
    /** Versões das lojas informadas pela gestão (aviso de atualização ao abrir o app). Sem login. */
    appVersion: () => request<AppVersionConfig>('GET', '/public/app-version', { auth: false }),
    startSignup: (input: SignupInput) => request<SignupStarted>('POST', '/auth/signup', { body: input, auth: false }),
    resendSignupCode: (email: string) =>
      request<SignupStarted>('POST', '/auth/signup/resend', { body: { email }, auth: false }),
    confirmSignup: (email: string, code: string) =>
      request<AuthResult>('POST', '/auth/signup/confirm', { body: { email, code }, auth: false }),
    requestPasswordReset: (identifier: string) =>
      request<PasswordResetStarted>('POST', '/auth/password-reset', { body: { identifier }, auth: false }),
    confirmPasswordReset: (identifier: string, code: string, password: string) =>
      request<AuthResult | MfaChallenge>('POST', '/auth/password-reset/confirm', { body: { identifier, code, password }, auth: false }),
    login: (identifier: string, password: string) =>
      request<AuthResult | MfaChallenge>('POST', '/auth/login', { body: { identifier, password }, auth: false }),
    socialProviders: () => request<{ items: SocialProvider[]; phone?: { authenticator: boolean; sms: boolean } }>('GET', '/auth/providers', { auth: false }),
    /** Entrar pelo celular, sem senha, etapa 1: devolve o desafio; a etapa 2 é `mfaVerify` com o código do app autenticador. */
    phoneLogin: (phone: string) => request<MfaChallenge>('POST', '/auth/phone/login', { body: { phone }, auth: false }),
    socialLogin: (input: { provider: SocialProviderId; idToken: string; username?: string; displayName?: string; birthDate?: string; acceptTerms?: boolean; marketingEmail?: boolean }) =>
      request<AuthResult | MfaChallenge | SocialNeedsProfile>('POST', '/auth/social', { body: input, auth: false }),
    mfaVerify: (mfaToken: string, code: string) =>
      request<AuthResult>('POST', '/auth/mfa/verify', { body: { mfaToken, code }, auth: false }),
    mfaStatus: () => request<MfaStatus>('GET', '/auth/mfa'),
    mfaSetup: () => request<MfaSetup>('POST', '/auth/mfa/setup'),
    mfaEnable: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/auth/mfa/enable', { body: { code } }),
    mfaDisable: (code: string) => request<{ enabled: false }>('POST', '/auth/mfa/disable', { body: { code } }),
    mfaRecoveryCodes: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/auth/mfa/recovery-codes', { body: { code } }),
    me: () => request<SessionUser>('GET', '/auth/me'),
    /** Renova o token (o app chama ao abrir): a sessão só expira depois de muito tempo sem uso. */
    refreshSession: async () => {
      const { token } = await request<{ token: string }>('POST', '/auth/refresh');
      deps.onToken?.(token);
    },
    completeOnboarding: () => request<{ onboarded: true }>('POST', '/auth/me/onboarding'),
    setTastes: (tastes: readonly string[], musicGenres?: readonly string[]) => request<{ tastes: string[]; musicGenres?: string[] }>('PUT', '/auth/me/tastes', { body: musicGenres ? { tastes, musicGenres } : { tastes } }),
    /** "Complete seu cadastro" de quem entrou pela primeira vez com Google/Apple. */
    completeProfile: (input: { username: string; birthDate: string; acceptTerms: boolean; marketingEmail?: boolean }) =>
      request<SessionUser>('POST', '/auth/me/profile', { body: input }),
    usernameAvailable: (username: string) => request<UsernameCheck>('GET', `/auth/me/username-available?username=${id(username)}`),
    linkedAccounts: () => request<LinkedAccounts>('GET', '/auth/me/linked-accounts'),
    linkAccount: (provider: SocialProviderId, idToken: string) => request<LinkedAccounts>('POST', '/auth/me/linked-accounts', { body: { provider, idToken } }),
    unlinkAccount: (provider: SocialProviderId) => request<LinkedAccounts>('DELETE', `/auth/me/linked-accounts/${id(provider)}`),

    // Perfis
    searchProfiles: (query: string, limit?: number) =>
      request<PublicProfile[]>(
        'GET',
        `/profiles/search?q=${id(query)}${limit !== undefined ? `&limit=${limit}` : ''}`,
      ),
    claimReferral: (inviter: string) => request<{ counted: boolean }>('POST', '/me/referral', { body: { inviter } }),
    referrals: () => request<ReferralOverview>('GET', '/me/referrals'),
    /** Página do convite no celular sem o app, antes da loja: guarda quem convidou para sugerir depois da instalação. */
    recordInviteClick: (inviter: string) => request<{ ok: true }>('POST', '/referrals/click', { body: { inviter }, auth: false }),
    /** Convite sugerido para quem acabou de entrar pelo app sem o convite junto (mesma rede do toque no link). */
    pendingReferral: () => request<{ inviter: PublicProfile | null }>('GET', '/me/referral/pending'),
    setReferralBadgeHidden: (hidden: boolean) => request<{ badgeHidden: boolean }>('PUT', '/me/referral-badge', { body: { hidden } }),
    setBadgeHidden: (badge: BadgeId, hidden: boolean) => request<{ id: BadgeId; hidden: boolean }>('PUT', `/profiles/me/badges/${id(badge)}`, { body: { hidden } }),
    getProfile: (username: string) => request<ProfileView>('GET', `/profiles/${id(username)}`),
    setProfilePhoto: (image: string | null) => request<Profile>('PUT', '/profiles/me/photo', { body: { image } }),
    getPhone: () => request<{ phone: string | null; verified?: boolean }>('GET', '/profiles/me/phone'),
    setPhone: (phone: string | null) => request<{ phone: string | null; verified?: boolean }>('PUT', '/profiles/me/phone', { body: { phone } }),
    phonePrompt: () => request<{ show: boolean }>('GET', '/profiles/me/phone/prompt'),
    markPhonePrompted: () => request<{ ok: true }>('POST', '/profiles/me/phone/prompt'),
    /** Denúncias que você fez, com a situação e a resposta da equipe. */
    myReports: () => request<{ items: MyReport[] }>('GET', '/profiles/me/reports'),
    /** Respostas da equipe às suas denúncias que você ainda não viu. */
    reportReplies: () => request<{ items: MyReport[] }>('GET', '/profiles/me/reports/replies'),
    markReportRepliesSeen: (ids?: string[]) => request<{ ok: true }>('POST', '/profiles/me/reports/replies/seen', { body: ids ? { ids } : {} }),
    profileEvents: (username: string, page?: PageRequest) => request<PostedEventsPage>('GET', `/profiles/${id(username)}/events${pageQuery(page)}`),
    attendedEvents: (username: string, page?: PageRequest) => request<AttendedEventsPage>('GET', `/profiles/${id(username)}/attended${pageQuery(page)}`),
    shownGoingEvents: (username: string, page?: PageRequest) => request<AttendedEventsPage>('GET', `/profiles/${id(username)}/going${pageQuery(page)}`),
    postEvent: (eventId: string) => request<{ posted: true }>('POST', `/events/${id(eventId)}/post`),
    unpostEvent: (eventId: string) => request<{ posted: false }>('DELETE', `/events/${id(eventId)}/post`),
    sendGif: (conversationId: string, gif: CommentGif, replyToId?: string) =>
      request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { gif, ...(replyToId ? { replyToId } : {}) } }),
    sendEvent: (conversationId: string, eventId: string) => request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { eventId } }),
    /** Compartilha um perfil: a conversa mostra o cartão do perfil (o servidor aplica privado e bloqueio). */
    sendProfile: (conversationId: string, username: string) => request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { profileUsername: username } }),
    createPost: (input: { images: PostImageInput[]; caption?: string; placeName?: string; placeAddress?: string; placeVenueId?: string; linkedEventId?: string; tagUserIds?: string[]; event?: { title: string; kind?: EventKind; startsAt?: string | null; endsAt?: string | null; dateByPoll?: boolean; private?: boolean; extras?: EventExtraAnswer[]; playlistUrl?: string; ticketUrl?: string; entryUntil?: string; lateJoin?: boolean }; datePollId?: string; groupId?: string }) => request<PostView>('POST', '/posts', { body: input }),
    /** Configurações de evento cadastradas pela gestão, para responder ao criar ou editar um evento. */
    eventExtras: () => request<{ items: EventExtraOption[] }>('GET', '/event-extras'),
    /** Tipos de evento cadastrados pela gestão (com os desativados, que eventos antigos ainda usam). */
    eventTypes: () => request<{ items: EventTypeDefinition[] }>('GET', '/event-types', { auth: false }),
    /** Gostos de rolê cadastrados pela gestão (cadastro, configurações e filtro do Explorar). */
    tastes: () => request<{ items: TasteDefinition[] }>('GET', '/tastes', { auth: false }),
    post: (postId: string) => request<PostView>('GET', `/posts/${id(postId)}`),
    /** Anexa o vídeo ao item de foto que serve de capa: o arquivo vai cru no corpo, com o tipo no Content-Type. */
    attachPostVideo: async (postId: string, imageId: string, file: Blob, onProgress?: (sent: number, total: number) => void): Promise<PostView> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': file.type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      const url = `${deps.baseUrl}/posts/${id(postId)}/images/${id(imageId)}/video`;
      let status: number;
      let payload: unknown;
      let retryAfter: string | null = null;
      if (onProgress && typeof XMLHttpRequest !== 'undefined') {
        // O fetch não informa quanto já foi enviado; o XMLHttpRequest informa, e a tela mostra a porcentagem.
        try {
          const result = await new Promise<{ status: number; body: string; retryAfter: string | null }>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', url);
            for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
            xhr.upload.onprogress = (e) => onProgress(e.lengthComputable ? e.loaded : 0, e.lengthComputable ? e.total : file.size);
            xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText, retryAfter: xhr.getResponseHeader('Retry-After') });
            xhr.onerror = () => reject(new Error('rede'));
            xhr.ontimeout = () => reject(new Error('rede'));
            xhr.onabort = () => reject(new Error('rede'));
            xhr.send(file);
          });
          status = result.status;
          retryAfter = result.retryAfter;
          try {
            payload = JSON.parse(result.body);
          } catch {
            payload = undefined;
          }
        } catch {
          throw networkError();
        }
      } else {
        let response;
        try {
          response = await deps.fetch(url, { method: 'POST', headers, body: file });
        } catch {
          throw networkError();
        }
        status = response.status;
        retryAfter = response.headers.get('Retry-After');
        try {
          payload = await response.json();
        } catch {
          payload = undefined;
        }
      }
      if (status >= 200 && status < 300) return payload as PostView;
      const error = errorFromResponse(status, payload, retryAfter);
      // Só derruba a sessão se o token recusado ainda é o atual (outra chamada pode já ter trocado por um novo).
      if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
      throw error;
    },
    deletePost: (postId: string) => request<{ deleted: true }>('DELETE', `/posts/${id(postId)}`),
    pendingTags: (page?: PageRequest) => request<PostsPage>('GET', `/posts/pending-tags${pageQuery(page)}`),
    /** Publicações marcadas (Configurações): marcações já aceitas, no perfil (`myTag` ACCEPTED) ou ocultas (DECLINED). */
    taggedPosts: (page?: PageRequest) => request<PostsPage>('GET', `/posts/tagged${pageQuery(page)}`),
    /** Quem publicou marca alguém num ponto de uma foto (como no álbum); já marcado, muda o lugar. */
    tagPostPhoto: (postId: string, userId: string, imageId: string, spot: { x: number; y: number }) => request<PostView>('POST', `/posts/${id(postId)}/tags`, { body: { userId, imageId, x: spot.x, y: spot.y } }),
    /** Quem publicou tira uma marcação. */
    untagPost: (postId: string, userId: string) => request<PostView>('DELETE', `/posts/${id(postId)}/tags/${id(userId)}`),
    respondTag: (postId: string, action: 'accept' | 'decline') => request<{ status: 'ACCEPTED' | 'DECLINED' }>('POST', `/posts/${id(postId)}/tag`, { body: { action } }),
    likePost: (postId: string) => request<{ liked: true; likeCount: number }>('POST', `/posts/${id(postId)}/like`),
    unlikePost: (postId: string) => request<{ liked: false; likeCount: number }>('DELETE', `/posts/${id(postId)}/like`),
    /** Quem curtiu, mais recente primeiro. */
    postLikes: (postId: string, page?: PageRequest) => request<PostLikersPage>('GET', `/posts/${id(postId)}/likes${pageQuery(page)}`),
    postComments: (postId: string, page?: PageRequest) => request<PostCommentsPage>('GET', `/posts/${id(postId)}/comments${pageQuery(page)}`),
    addComment: (postId: string, body: string, gif?: CommentGif, replyTo?: string) => request<PostComment>('POST', `/posts/${id(postId)}/comments`, { body: { body, ...(gif ? { gif } : {}), ...(replyTo ? { replyTo } : {}) } }),
    gifStatus: () => request<{ enabled: boolean }>('GET', '/gifs/status'),
    gifs: (q: string, offset: number, lang: string) => request<GifResults>('GET', `/gifs${toQuery({ q: q.trim() || undefined, offset: offset || undefined, lang })}`),
    webImageStatus: () => request<{ enabled: boolean }>('GET', '/web-images/status'),
    webImages: (q: string, page: number, lang: string) => request<WebImageResults>('GET', `/web-images${toQuery({ q: q.trim() || undefined, page: page > 1 ? page : undefined, lang })}`),
    /** Baixa a foto escolhida na busca da web (o servidor busca no Pexels): vira arquivo e segue como foto da galeria. */
    webImageFile: async (photoId: string): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/web-images/${id(photoId)}/file`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },
    likeComment: (postId: string, commentId: string, liked: boolean) =>
      request<{ liked: boolean; likeCount: number }>(liked ? 'POST' : 'DELETE', `/posts/${id(postId)}/comments/${id(commentId)}/like`),
    deleteComment: (postId: string, commentId: string) => request<{ deleted: true }>('DELETE', `/posts/${id(postId)}/comments/${id(commentId)}`),
    reportProfile: (username: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/profiles/${id(username)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    reportComment: (postId: string, commentId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/posts/${id(postId)}/comments/${id(commentId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    reportPost: (postId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/posts/${id(postId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    notInterested: (postId: string) => request<{ hidden: true }>('POST', `/posts/${id(postId)}/not-interested`),
    editPost: (postId: string, patch: PostEdit) => request<PostView>('PATCH', `/posts/${id(postId)}`, { body: patch }),
    inviteToEvent: (postId: string, userIds: string[]) => request<{ invited: string[] }>('POST', `/posts/${id(postId)}/invites`, { body: { userIds } }),
    cancelEventInvite: (postId: string, userId: string) => request<{ cancelled: true }>('DELETE', `/posts/${id(postId)}/invites/${id(userId)}`),
    /** O dono torna admin do evento quem vai ou aceitou o convite. */
    /** Marca ou tira o "Adiado" do evento (dono ou admin). A nova data vem pela edição, que tira o adiado. */
    setEventPostponed: (postId: string, postponed: boolean, dateSet?: boolean) => request<PostView>('PUT', `/posts/${id(postId)}/postponed`, { body: { postponed, ...(dateSet === undefined ? {} : { dateSet }) } }),
    /** Cancela ou desfaz o cancelamento do evento (só quem criou). O evento não é excluído. */
    setEventCancelled: (postId: string, cancelled: boolean) => request<PostView>('PUT', `/posts/${id(postId)}/cancelled`, { body: { cancelled } }),
    addEventAdmin: (postId: string, userId: string) => request<{ admins: PublicProfile[] }>('POST', `/posts/${id(postId)}/admins`, { body: { userId } }),
    /** O dono tira um admin; o próprio admin também pode sair. */
    removeEventAdmin: (postId: string, userId: string) => request<{ admins: PublicProfile[] }>('DELETE', `/posts/${id(postId)}/admins/${id(userId)}`),
    setPostCover: (postId: string, image: string) => request<PostView>('PUT', `/posts/${id(postId)}/cover`, { body: { image } }),
    /** Capa do evento com a foto de um local (do Google, com o crédito), como na criação. */
    setPostPlaceCover: (postId: string, photoPath: string, photoAuthor: string | null) => request<PostView>('PUT', `/posts/${id(postId)}/cover`, { body: { photoPath, photoAuthor } }),
    adjustPostImage: (postId: string, imageId: string, image: string) => request<PostView>('PUT', `/posts/${id(postId)}/images/${id(imageId)}`, { body: { image } }),
    archivePost: (postId: string) => request<{ archived: true }>('POST', `/posts/${id(postId)}/archive`),
    unarchivePost: (postId: string) => request<{ archived: false }>('DELETE', `/posts/${id(postId)}/archive`),
    archivedPosts: (page?: PageRequest) => request<PostsPage>('GET', `/posts/archived${pageQuery(page)}`),
    postsFeed: (page?: PageRequest) => request<PostsPage>('GET', `/posts/feed${pageQuery(page)}`),
    /** Início com eventos de bares repostados misturados (`type: 'PLACE_EVENT'`). */
    /** Posts automáticos do AskouT (convite, enquete do dia, lugar e notícia). */
    feedFill: (place: { lat?: number; lng?: number; radiusKm?: number }) => request<{ enough: boolean; items: FeedFillItem[] }>('GET', `/feed/fill${toQuery(place)}`),
    voteFeedPoll: (pollId: string, option: string, position?: { lat: number; lng: number }) => request<FeedPollView>('POST', `/feed/polls/${id(pollId)}/vote`, { body: { option, ...(position ? { lat: position.lat, lng: position.lng } : {}) } }),
    homeFeed: (page?: PageRequest, before?: string, rank?: { personalize: boolean; position?: { lat: number; lng: number } }) => request<HomeFeedPage>('GET', `/posts/feed${pageQuery(page)}${pageQuery(page) ? '&' : '?'}mixed=1${before ? `&before=${encodeURIComponent(before)}` : ''}${rank ? `&order=relevance&personalize=${rank.personalize ? 'true' : 'false'}${rank.position ? `&lat=${rank.position.lat}&lng=${rank.position.lng}` : ''}` : ''}`),
    userPosts: (username: string, page?: PageRequest, kind?: 'event' | 'post') => request<PostsPage>('GET', `/profiles/${id(username)}/posts${pageQuery(page)}${kind ? `${page ? '&' : '?'}kind=${kind}` : ''}`),
    myMeetups: () => request<{ items: MeetupView[] }>('GET', '/meetups'),
    /** `recentDays`: inclui também os que acabaram há até tantos dias (escolher o evento de um post). */
    myGoingEvents: (recentDays?: number) => request<{ items: GoingEvent[] }>('GET', `/me/events/going${recentDays ? `?recentDays=${recentDays}` : ''}`),
    updateProfile: (patch: ProfilePatch) => request<Profile>('PATCH', '/profiles/me', { body: patch }),
    setPrivacy: (isPrivate: boolean) =>
      request<{ isPrivate: boolean; acceptedPending: number }>('PATCH', '/profiles/me/privacy', {
        body: { isPrivate },
      }),

    // Seguir
    follow: (userId: string) =>
      request<{ status: 'PENDING' | 'ACCEPTED'; isFriend: boolean }>('POST', `/users/${id(userId)}/follow`),
    unfollow: (userId: string) => request<{ removed: boolean }>('DELETE', `/users/${id(userId)}/follow`),
    /** `q` filtra por nome ou @ (no servidor, para achar quem ainda não foi carregado). */
    followers: (userId: string, page?: PageRequest, q?: string) =>
      request<ConnectionsPage>('GET', `/users/${id(userId)}/followers${connectionsQuery(page, q)}`),
    following: (userId: string, page?: PageRequest, q?: string) =>
      request<ConnectionsPage>('GET', `/users/${id(userId)}/following${connectionsQuery(page, q)}`),
    /** Locais que a pessoa segue (aba Locais de Seguindo). */
    followingVenues: (userId: string, page?: PageRequest) => request<FollowedVenuesPage>('GET', `/users/${id(userId)}/following-venues${connectionsQuery(page, undefined)}`),
    mutualFriends: (userId: string) => request<{ items: PublicProfile[]; total: number }>('GET', `/users/${id(userId)}/mutual-friends`),
    followRequests: (page?: PageRequest) =>
      request<ConnectionsPage>('GET', `/me/follow-requests${pageQuery(page)}`),
    approveRequest: (userId: string) =>
      request<{ isFriend: boolean }>('POST', `/me/follow-requests/${id(userId)}/approve`),
    rejectRequest: (userId: string) => request<{ ok: true }>('POST', `/me/follow-requests/${id(userId)}/reject`),
    removeFollower: (userId: string) => request<{ ok: true }>('DELETE', `/me/followers/${id(userId)}`),
    contactMatches: (hashes: string[], phoneHashes: string[] = []) => request<{ items: PublicProfile[] }>('POST', '/me/contact-matches', { body: { hashes, phoneHashes } }),
    suggestedPeople: () => request<{ items: SuggestedPerson[]; followingCount: number }>('GET', '/me/suggested-people'),
    friends: () => request<PublicProfile[]>('GET', '/me/friends'),

    // Agenda
    mySlots: (from: string, to: string) =>
      request<Slot[]>('GET', `/me/availability?from=${id(from)}&to=${id(to)}`),
    addSlot: (input: SlotInput) => request<Slot>('POST', '/me/availability', { body: input }),
    removeSlot: (slotId: string) => request<{ removed: boolean }>('DELETE', `/me/availability/${id(slotId)}`),

    // Sincronizar agendas (celular, Google Agenda, links iCal): só horários ocupados
    calendarOverview: () => request<CalendarOverview>('GET', '/me/calendars'),
    calendarBusy: (from: string, to: string) => request<BusyBlock[]>('GET', `/me/calendars/busy?from=${id(from)}&to=${id(to)}`),
    saveDeviceCalendars: (input: { calendars: CalendarChoice[]; intervals: { start: string; end: string }[] }) => request<CalendarConnection>('PUT', '/me/calendars/device', { body: input }),
    startGoogleCalendar: (from: 'web' | 'app') => request<{ url: string }>('POST', '/me/calendars/google/start', { body: { from } }),
    startMicrosoftCalendar: (from: 'web' | 'app') => request<{ url: string }>('POST', '/me/calendars/microsoft/start', { body: { from } }),
    setCalendarSelection: (connectionId: string, calendarIds: string[]) => request<CalendarConnection>('PUT', `/me/calendars/${id(connectionId)}/selection`, { body: { calendarIds } }),
    syncMyCalendar: (connectionId: string) => request<CalendarConnection>('POST', `/me/calendars/${id(connectionId)}/sync`),
    removeMyCalendar: (connectionId: string) => request<void>('DELETE', `/me/calendars/${id(connectionId)}`),

    // Flash
    flashStatus: () => request<FlashStatus>('GET', '/me/flash'),
    /** `area`: posição do aparelho (o servidor arredonda para ~1 km e só usa para ordenar "mais perto"). */
    flashOn: (minutes: number, note: string, area?: { lat: number; lng: number }) =>
      request<FlashStatus>('POST', '/me/flash', { body: { minutes, ...(note === '' ? {} : { note }), ...(area ?? {}) } }),
    flashExtend: (minutes: 30 | 60) => request<FlashStatus>('POST', '/me/flash/extend', { body: { minutes } }),
    flashSetNote: (note: string) => request<FlashStatus>('PUT', '/me/flash/note', { body: { note } }),
    flashOff: () => request<{ ended: boolean }>('DELETE', '/me/flash'),
    flashActive: () => request<{ userIds: string[] }>('GET', '/flash/active'),
    /** Também avisa o servidor de que estou com o app aberto (chamar só com a tela visível). */
    presenceOnline: () => request<{ userIds: string[] }>('GET', '/presence/online'),
    presenceAway: () => request<void>('POST', '/presence/away'),
    tagSettings: () => request<{ autoTags: boolean; isPrivate: boolean }>('GET', '/posts/tag-settings'),
    setTagSettings: (autoTags: boolean) => request<{ autoTags: boolean; isPrivate: boolean }>('PUT', '/posts/tag-settings', { body: { autoTags } }),
    presenceSettings: () => request<{ showOnline: boolean }>('GET', '/presence/settings'),
    setPresenceSettings: (showOnline: boolean) => request<{ showOnline: boolean }>('PUT', '/presence/settings', { body: { showOnline } }),
    flashVisibility: (userId: string) => request<FlashVisibility>('GET', `/flash/visibility/${id(userId)}`),
    setFlashVisibility: (userId: string, body: Partial<FlashVisibility>) => request<FlashVisibility>('PUT', `/flash/visibility/${id(userId)}`, { body }),
    storyVisibility: (userId: string) => request<StoryVisibility>('GET', `/stories/visibility/${id(userId)}`),
    setStoryVisibility: (userId: string, body: Partial<StoryVisibility>) => request<StoryVisibility>('PUT', `/stories/visibility/${id(userId)}`, { body }),
    flashAvailable: (order?: AvailableOrder) => request<AvailableList>('GET', `/flash/available${order ? `?ordem=${order === 'near' ? 'perto' : 'interacao'}` : ''}`),
    flashInvites: () => request<FlashInvites>('GET', '/flash/invites'),
    /** "Perguntar se está livre": cada amigo recebe um aviso que abre o NOW dele. */
    flashAsk: (userIds: string[]) => request<{ asked: string[]; skipped: string[] }>('POST', '/flash/ask', { body: { userIds } }),
    /** Listas de transmissão do NOW (só você vê). */
    flashLists: () => request<FlashBroadcastList[]>('GET', '/flash/lists'),
    createFlashList: (name: string, userIds: string[]) => request<FlashBroadcastList>('POST', '/flash/lists', { body: { name, userIds } }),
    updateFlashList: (listId: string, body: { name?: string; userIds?: string[] }) => request<FlashBroadcastList>('PUT', `/flash/lists/${id(listId)}`, { body }),
    deleteFlashList: (listId: string) => request<{ deleted: boolean }>('DELETE', `/flash/lists/${id(listId)}`),
    /** Aviso extra para a lista de que você está disponível (precisa do NOW ligado). */
    sendFlashList: (listId: string, message: string) => request<{ sent: number; skipped: number; cooldownUntil: string }>('POST', `/flash/lists/${id(listId)}/send`, { body: { message } }),
    /** `fix`: sua posição agora; quem aceitar já vê você no mapa (ninguém vê antes do aceite). */
    flashInvite: (userId: string, approx = false, fix?: { lat: number; lng: number; accuracyM: number }, place?: SuggestionCard) =>
      request<FlashInvite>('POST', '/flash/invites', { body: { userId, approx, ...(fix ?? {}), ...(place ? { place } : {}) } }),
    flashRespond: (inviteId: string, action: 'accept' | 'decline', approx = false, fix?: { lat: number; lng: number; accuracyM: number }) =>
      request<{ status: 'ACCEPTED' | 'DECLINED'; conversationId: string | null; meetId?: string }>('POST', `/flash/invites/${id(inviteId)}/respond`, { body: action === 'accept' ? { action, approx, ...(fix ?? {}) } : { action } }),
    /** Encontro em grupo: chama mais amigos para o encontro. */
    flashMeetInvite: (meetId: string, userIds: string[]) => request<{ invited: string[]; skipped: string[]; awaitingApproval: boolean }>('POST', `/flash/matches/${id(meetId)}/invites`, { body: { userIds } }),
    /** Encontro com aprovação: aprova (ou recusa) a entrada de quem foi chamado. */
    flashMeetReview: (inviteId: string, approve: boolean) => request<{ status: 'WAITING' | 'SENT' | 'DECLINED' }>('POST', `/flash/meet-invites/${id(inviteId)}/review`, { body: { approve } }),
    /** Quem começou o encontro liga ou desliga "Pedir aprovação para entrar". */
    flashMeetApproval: (meetId: string, required: boolean) => request<{ requireApproval: boolean }>('PUT', `/flash/matches/${id(meetId)}/approval`, { body: { required } }),
    flashSetPrecision: (inviteId: string, approx: boolean) => request<{ approx: boolean }>('PUT', `/flash/matches/${id(inviteId)}/precision`, { body: { approx } }),
    /** Liberar (ou parar) a outra pessoa de acompanhar a sua chegada nas notificações do celular. */
    flashSetArrival: (inviteId: string, share: boolean) => request<{ share: boolean }>('PUT', `/flash/matches/${id(inviteId)}/arrival`, { body: { share } }),
    flashReopenArrival: (inviteId: string) => request<{ reopened: boolean }>('POST', `/flash/matches/${id(inviteId)}/arrival/reopen`),
    /** `album`: cria o álbum do encontro (sem isso, o encontro não ganha álbum). */
    flashEnd: (inviteId: string, album = false) => request<{ ended: boolean; albumId?: string }>('DELETE', `/flash/invites/${id(inviteId)}${album ? '?album=1' : ''}`),
    /** Cancela o encontro: ele não aconteceu (sem álbum) e o outro recebe "cancelou o encontro". */
    flashCancel: (inviteId: string) => request<{ ended: boolean; albumId?: string }>('DELETE', `/flash/invites/${id(inviteId)}?cancelar=1`),
    flashMatch: (inviteId: string) => request<FlashMatch>('GET', `/flash/matches/${id(inviteId)}`),
    flashShareLocation: (inviteId: string, position: { lat: number; lng: number; accuracyM?: number }) =>
      request<{ ok: true }>('PUT', `/flash/matches/${id(inviteId)}/location`, { body: position }),

    flashChooseDestination: (inviteId: string, place: { name: string; lat: number; lng: number }) => request<{ ok: true }>('PUT', `/flash/matches/${id(inviteId)}/destination`, { body: place }),
    flashClearDestination: (inviteId: string) => request<{ ok: true }>('DELETE', `/flash/matches/${id(inviteId)}/destination`),
    /** Hora do encontro: marca/troca (ISO) ou tira (null). */
    flashProposeMeetAt: (inviteId: string, at: string | null) => request<{ ok: true }>('PUT', `/flash/matches/${id(inviteId)}/meet-at`, { body: { at } }),
    flashConfirmMeetAt: (inviteId: string) => request<{ ok: true }>('POST', `/flash/matches/${id(inviteId)}/meet-at/confirm`),
    flashRoutes: (inviteId: string, mode: 'foot' | 'driving') => request<FlashRoutes>('GET', `/flash/matches/${id(inviteId)}/routes?modo=${mode === 'driving' ? 'carro' : 'a-pe'}`),
    flashSuggestions: (inviteId: string, radiusKm?: number | null, innerKm?: number) =>
      request<Suggestions>('GET', `/flash/matches/${id(inviteId)}/suggestions${radiusKm ? `?raioKm=${radiusKm}${innerKm ? `&desdeKm=${innerKm}` : ''}` : ''}`),

    notificationMute: () => request<NotificationMute>('GET', '/notifications/settings'),
    setNotificationMute: (patch: Partial<NotificationMute>) => request<NotificationMute>('PUT', '/notifications/settings', { body: patch }),
    notificationSounds: () => request<NotificationSounds>('GET', '/notifications/sounds'),
    setNotificationSounds: (patch: Partial<NotificationSounds>) => request<NotificationSounds>('PUT', '/notifications/sounds', { body: patch }),
    eventReminderSettings: () => request<EventReminderChoice>('GET', '/notifications/event-reminders'),
    /** `null` volta ao padrão. O fuso vai junto para o "É hoje!" sair de manhã na hora da pessoa. */
    setEventReminderSettings: (reminders: EventReminderOption[] | null, timeZone?: string) => request<EventReminderChoice>('PUT', '/notifications/event-reminders', { body: { reminders, ...(timeZone ? { timeZone } : {}) } }),
    eventReminders: (eventId: string) => request<EventReminderEventChoice>('GET', `/events/${id(eventId)}/reminders`),
    /** `null` volta a seguir a escolha geral. */
    setEventReminders: (eventId: string, reminders: EventReminderOption[] | null) => request<EventReminderEventChoice>('PUT', `/events/${id(eventId)}/reminders`, { body: { reminders } }),

    // Explorar
    exploreSuggest: (q: string, position?: { lat: number; lng: number }) =>
      request<ExploreSuggest>('GET', `/explore/suggest${toQuery({ q, lat: position?.lat, lng: position?.lng })}`),
    explore: (params: ExploreParams) => {
      const query = new URLSearchParams();
      if (params.q) query.set('q', params.q);
      if (params.lat !== undefined && params.lng !== undefined) {
        query.set('lat', String(params.lat));
        query.set('lng', String(params.lng));
      }
      if (params.radiusKm !== undefined) query.set('radiusKm', String(params.radiusKm));
      if (params.from) query.set('from', params.from);
      if (params.to) query.set('to', params.to);
      if (params.kind) query.set('kind', params.kind);
      if (params.free) query.set('free', 'true');
      if (params.hot) query.set('hot', 'true');
      if (params.offset) query.set('offset', String(params.offset));
      if (params.google) query.set('google', '1');
      if (params.area) query.set('area', 'true');
      if (params.anyDate) query.set('anyDate', 'true');
      if (params.q && !trackSearches()) query.set('track', 'false');
      const text = query.toString();
      return visitor() ? request<ExploreResult>('GET', `/public/explore${text ? `?${text}` : ''}`, { auth: false }) : request<ExploreResult>('GET', `/explore${text ? `?${text}` : ''}`);
    },
    /** Locais perto (AskouT + Google/OSM) para os pins do mapa do Explorar. */
    explorePlaces: (params: { lat: number; lng: number; radiusKm?: number }) => {
      const query = new URLSearchParams({ lat: String(params.lat), lng: String(params.lng) });
      if (params.radiusKm !== undefined) query.set('radiusKm', String(params.radiusKm));
      return request<{ places: ExplorePlace[]; placesAvailable: boolean }>('GET', `${visitor() ? '/public' : ''}/explore/places?${query.toString()}`, visitor() ? { auth: false } : {});
    },
    /** Vincular um rolê: locais do AskouT e lugares do Google pelo nome ou endereço, em qualquer lugar. */
    searchPlaces: (params: { q: string; lat?: number | undefined; lng?: number | undefined; google?: boolean }) => {
      const query = new URLSearchParams({ q: params.q });
      if (params.lat !== undefined && params.lng !== undefined) {
        query.set('lat', String(params.lat));
        query.set('lng', String(params.lng));
      }
      // O Google cobra por busca: só vai quando a pessoa aperta "Buscar mais no Google".
      if (params.google) query.set('google', 'true');
      return request<PlaceSearchResult>('GET', `/explore/place-search?${query.toString()}`);
    },
    /** `position`: onde a pessoa está, para pesar eventos perto. Vai arredondada (~1 km); o servidor não guarda. */
    recommendations: (personalize: boolean, position?: { lat: number; lng: number }) =>
      request<Recommendations>('GET', `/me/recommendations?personalize=${personalize ? 'true' : 'false'}${position ? `&lat=${position.lat.toFixed(2)}&lng=${position.lng.toFixed(2)}` : ''}`),
    recordDwell: (items: DwellEntry[]) => request<{ saved: number }>('POST', '/me/dwell', { body: { items } }),
    eraseDwell: () => request<{ removed: number }>('DELETE', '/me/dwell'),
    boostPricing: () => request<BoostPricing>('GET', '/boosts/pricing'),
    venueBoosts: (venueId: string) => request<{ items: BoostView[] }>('GET', `/me/venues/${id(venueId)}/boosts`),
    createBoost: (venueId: string, body: { target: 'VENUE' | 'EVENT'; eventId?: string; days: number; audience?: 'ALL' | 'MATCH'; radiusKm?: number; tags?: string[]; channel?: 'WEB' | 'APPLE' | 'GOOGLE' }) => request<BoostView>('POST', `/me/venues/${id(venueId)}/boosts`, { body }),
    matchReach: (venueId: string, q: { eventId: string; radiusKm: number; tags: string[] }) =>
      request<MatchReach>('GET', `/me/venues/${id(venueId)}/boosts/estimate?eventId=${encodeURIComponent(q.eventId)}&radiusKm=${q.radiusKm}&tags=${q.tags.map(encodeURIComponent).join(',')}`),
    region: () => request<{ region: RegionView | null }>('GET', '/me/region'),
    saveRegion: (lat: number, lng: number) => request<{ region: RegionView }>('PUT', '/me/region', { body: { lat, lng } }),
    /** Cópia dos meus dados (LGPD). */
    /** Se já informei a data de nascimento e se tenho 18 anos ou mais (libera o Flash). */
    ageStatus: () => request<AgeStatus>('GET', '/me/age'),
    /** Corrige a data de nascimento (não vale para quem consta como menor de 18 anos). */
    correctBirthDate: (birthDate: string) => request<AgeStatus>('PUT', '/me/age', { body: { birthDate } }),
    /** Informa a data de nascimento (AAAA-MM-DD). Só vale uma vez. */
    declareAge: (birthDate: string) => request<AgeStatus>('POST', '/me/age', { body: { birthDate } }),
    termsStatus: () => request<TermsStatus>('GET', '/me/terms'),
    acceptTerms: (version: string) => request<TermsStatus>('POST', '/me/terms', { body: { version } }),
    /** Consentimentos opcionais, aceite dos Termos e histórico. */
    consents: () => request<ConsentStatus>('GET', '/me/consents'),
    setConsent: (purpose: ConsentPurpose, granted: boolean) => request<ConsentStatus>('PUT', '/me/consents', { body: { purpose, granted } }),
    exportMyData: () => request<{ filename: string; data: Record<string, unknown> }>('GET', '/me/export'),
    /** Se a minha conta tem senha própria (quem entra só com Google/Apple não tem). */
    passwordStatus: () => request<{ hasPassword: boolean }>('GET', '/me/password'),
    /** Troca a minha senha, conferindo a atual. */
    createPassword: async (newPassword: string) => {
      const result = await request<{ hasPassword: true; token?: string }>('POST', '/me/password/create', { body: { newPassword } });
      if (result.token) deps.onToken?.(result.token);
      return { hasPassword: true as const };
    },
    /** Os outros aparelhos saem; este recebe um token novo e continua logado. */
    changePassword: async (input: { currentPassword: string; newPassword: string }) => {
      const result = await request<{ token?: string } | undefined>('POST', '/me/password', { body: input });
      if (result?.token) deps.onToken?.(result.token);
    },
    /** Apaga a minha conta de vez. Conta que entra com Google/Apple não manda senha. */
    deleteMyAccount: (input: { username: string; password?: string }) => request<{ deleted: true }>('DELETE', '/me', { body: input }),
    clearRegion: () => request<{ removed: boolean }>('DELETE', '/me/region'),
    /** Relatório do anúncio (só para quem pagou). */
    boostReport: (boostId: string) => request<BoostReport>('GET', `/me/boosts/${id(boostId)}/report`),
    /** O que apareceu como "Patrocinado" (o servidor decide a qual anúncio pertence). */
    trackBoostStats: (items: BoostStatEntry[]) => request<{ counted: number }>('POST', '/me/boost-stats', { body: { items } }),
    nearbyOffers: () => request<{ items: NearbyOffer[] }>('GET', '/offers/nearby'),
    venueOffers: (venueId: string) => request<VenueOffers>('GET', `/me/venues/${id(venueId)}/offers`),
    createOffer: (venueId: string, body: { text: string; minutes: number }) => request<OfferView>('POST', `/me/venues/${id(venueId)}/offers`, { body }),
    endOffer: (offerId: string) => request<OfferView>('POST', `/me/offers/${id(offerId)}/end`),
    cancelBoost: (boostId: string) => request<BoostView>('POST', `/me/boosts/${id(boostId)}/cancel`),
    simulateBoostPayment: (boostId: string) => request<BoostView>('POST', `/me/boosts/${id(boostId)}/simulate-payment`),
    confirmStorePurchase: (boostId: string, receipt: string) => request<BoostView>('POST', `/me/boosts/${id(boostId)}/store-purchase`, { body: { receipt } }),
    sponsoredEvents: () => request<{ events: ExploreEvent[] }>('GET', '/explore/sponsored'),
    followedEvents: (rank?: SectionRank) => request<{ events: ExploreEvent[] }>('GET', `/explore/followed-events${sectionQuery(rank)}`),
    /** Topo da Home: eventos criados pelos amigos que ainda não acabaram. */
    friendsEvents: (rank?: SectionRank) => request<{ events: ExploreEvent[] }>('GET', `/explore/friends-events${sectionQuery(rank)}`),
    /** "Veja mais" da Home: eventos públicos que ainda não acabaram, os mais perto primeiro. */
    discoverEvents: (params: { lat?: number; lng?: number; radiusKm?: number; offset?: number; others?: 'last' | 'hide'; sort?: 'recent'; personalize?: boolean }) => {
      const query = new URLSearchParams();
      if (params.lat !== undefined && params.lng !== undefined) {
        query.set('lat', String(params.lat));
        query.set('lng', String(params.lng));
        if (params.radiusKm !== undefined) query.set('radiusKm', String(params.radiusKm));
      }
      if (params.offset) query.set('offset', String(params.offset));
      if (params.others) query.set('others', params.others);
      if (params.sort) query.set('sort', params.sort);
      if (params.sort !== 'recent') query.set('seed', SESSION_SEED);
      if (params.personalize === false) query.set('personalize', 'false');
      const text = query.toString();
      return request<{ events: ExploreEvent[]; hasMore: boolean; offset: number; located: boolean }>('GET', `/explore/discover${text ? `?${text}` : ''}`);
    },
    /** "Para você" da Home: locais para seguir perto da pessoa. */
    suggestedVenues: (params: { lat?: number; lng?: number }) => {
      const query = new URLSearchParams();
      if (params.lat !== undefined && params.lng !== undefined) {
        query.set('lat', String(params.lat));
        query.set('lng', String(params.lng));
      }
      const text = query.toString();
      return request<{ venues: SuggestedVenue[]; located: boolean }>('GET', `/explore/suggested-venues${text ? `?${text}` : ''}`);
    },
    eventPage: (eventId: string, position?: { lat: number; lng: number }) =>
      request<EventPage>('GET', `${visitor() ? '/public' : ''}/events/${id(eventId)}${position ? `?lat=${position.lat}&lng=${position.lng}` : ''}`, visitor() ? { auth: false } : {}),
    /** Previsão do tempo para o dia e o lugar do evento (só quando a data já está no alcance da previsão). */
    /** Previsão do tempo de cada dia/horário de uma votação de data, no lugar do evento (só com a votação aberta). */
    pollWeather: (pollId: string) => request<PollWeather>('GET', `/date-polls/${id(pollId)}/weather`),
    eventWeather: (eventId: string) => request<EventWeather>('GET', `/events/${id(eventId)}/weather`),
    /** Quem já foi convidado para o evento (marcado ou recebeu o cartão). O dono vê todos; os demais, quem eles convidaram. */
    eventInvites: (eventId: string) => request<{ invites: EventInvite[] }>('GET', `/events/${id(eventId)}/invites`),
    /** Cria o grupo do evento (só quem criou o evento) ou devolve o que já existe em que você está. */
    createEventGroup: (eventId: string) => request<{ id: string; created: boolean }>('POST', `/events/${id(eventId)}/group`),
    /** Aba Álbum do evento: SOON antes de começar, OPEN com o álbum (quem não foi vê só as fotos que deixam). */
    eventAlbum: (eventId: string) => request<{ state: 'SOON'; startsAt: string | null; limit?: AlbumLimit; canSetLimit?: boolean } | { state: 'OPEN'; album: AlbumDetail } | { state: 'DELETED' }>('GET', `/events/${id(eventId)}/album`),
    /** Quem organiza limita quem vê as fotos do álbum do evento. */
    setEventAlbumLimit: (eventId: string, limit: AlbumLimit) => request<{ limit: AlbumLimit }>('PUT', `/events/${id(eventId)}/album/limit`, { body: { limit } }),
    eventStories: (eventId: string) => request<{ groups: EventStoryGroup[] }>('GET', `/events/${id(eventId)}/stories`),
    /**
     * `onProfile`: publica também no perfil, para os amigos verem na página inicial.
     * `overlays`: textos e figurinhas por cima, num cabeçalho (o corpo é a mídia crua).
     */
    createEventStory: async (eventId: string, file: Blob, onProfile = false, overlays: readonly StoryOverlay[] = []): Promise<EventStoryGroup> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': file.type };
      const overlayHeader = overlaysHeader(overlays);
      if (overlayHeader) headers['X-Story-Overlays'] = overlayHeader;
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      let response;
      try {
        const query = new URLSearchParams();
        if (onProfile) query.set('profile', '1');
        const qs = query.toString();
        response = await deps.fetch(`${deps.baseUrl}/events/${id(eventId)}/stories${qs ? `?${qs}` : ''}`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as EventStoryGroup;
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      // Só derruba a sessão se o token recusado ainda é o atual (outra chamada pode já ter trocado por um novo).
      if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
      throw error;
    },
    deleteEventStory: (eventId: string, storyId: string) => request<{ deleted: true }>('DELETE', `/events/${id(eventId)}/stories/${id(storyId)}`),
    reportEventStory: (eventId: string, storyId: string, reason: ReportReason, details?: string) =>
      request<{ reported: true }>('POST', `/events/${id(eventId)}/stories/${id(storyId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    /** Página inicial: os seus stories e os dos amigos publicados também no perfil. */
    profileStories: () => request<{ groups: EventStoryGroup[] }>('GET', '/stories/friends'),
    deleteProfileStory: (storyId: string) => request<{ deleted: true }>('DELETE', `/stories/${id(storyId)}`),
    reportProfileStory: (storyId: string, reason: ReportReason, details?: string) =>
      request<{ reported: true }>('POST', `/stories/${id(storyId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    /** Reage a um story: entre amigos vira mensagem na conversa; sem amizade (story de evento), um aviso para quem publicou. */
    reactProfileStory: (storyId: string, emoji: string) => request<{ sent: true; conversationId: string | null }>('POST', `/stories/${id(storyId)}/react`, { body: { emoji } }),
    reactEventStory: (eventId: string, storyId: string, emoji: string) => request<{ sent: true; conversationId: string | null }>('POST', `/events/${id(eventId)}/stories/${id(storyId)}/react`, { body: { emoji } }),
    /** Responde ao story com texto: entre amigos vai direto para a conversa; senão, chega como aviso. Sem `eventId`, pela página inicial. */
    replyStory: (storyId: string, text: string, eventId?: string) =>
      request<{ sent: true; conversationId: string | null }>('POST', eventId ? `/events/${id(eventId)}/stories/${id(storyId)}/reply` : `/stories/${id(storyId)}/reply`, { body: { text } }),
    /** Coração do story (fica guardado; quem publicou recebe um aviso). */
    likeStory: (storyId: string, liked: boolean, eventId?: string) =>
      request<{ liked: boolean }>('POST', eventId ? `/events/${id(eventId)}/stories/${id(storyId)}/like` : `/stories/${id(storyId)}/like`, { body: { liked } }),
    /** Marca o story de outra pessoa como visto (uma vez por pessoa; quem publicou vê só a contagem). */
    storyViewers: (storyId: string) => request<{ items: { profile: PublicProfile; viewedAt: string; liked: boolean }[] }>('GET', `/stories/${id(storyId)}/viewers`),
    viewStory: (storyId: string, eventId?: string) =>
      request<{ viewed: true }>('POST', eventId ? `/events/${id(eventId)}/stories/${id(storyId)}/view` : `/stories/${id(storyId)}/view`, { body: {} }),
    storyMediaUrl: (storyId: string) => `${deps.baseUrl}/stories/media/${id(storyId)}`,
    eventGo: (eventId: string, onProfile?: boolean) => request<EventPage>('POST', `/events/${id(eventId)}/going`, onProfile === undefined ? {} : { body: { onProfile } }),
    setGoingOnProfile: (eventId: string, onProfile: boolean) => request<EventPage>('PATCH', `/events/${id(eventId)}/going`, { body: { onProfile } }),

    // Stories públicos de locais verificados
    venueStoriesHome: () => request<{ groups: VenueStoryGroup[] }>('GET', '/venue-stories/home'),
    /** A posição vale só nesta consulta (o servidor arredonda e não guarda). */
    rollingNow: (position?: { lat: number; lng: number }) => request<{ items: RollingNowItem[] }>('GET', `/venue-stories/rolling-now${position ? `?lat=${position.lat}&lng=${position.lng}` : ''}`),
    venueStoryMediaUrl: (storyId: string) => `${deps.baseUrl}/venue-stories/${id(storyId)}/media`,
    reportVenueStory: (storyId: string, reason: ReportReason, details?: string) =>
      request<{ reported: true }>('POST', `/venue-stories/${id(storyId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    muteVenueStories: (venueId: string, muted: boolean) => request<{ muted: boolean }>('PUT', `/venue-stories/venues/${id(venueId)}/mute`, { body: { muted } }),
    venueStorySettings: () => request<VenueStorySettings>('GET', '/venue-stories/settings'),
    setVenueStorySettings: (hideVenueStories: boolean) => request<VenueStorySettings>('PUT', '/venue-stories/settings', { body: { hideVenueStories } }),
    ownerVenueStories: (venueId: string) => request<VenueStoryOwnerView>('GET', `/me/venues/${id(venueId)}/stories`),
    publishVenueStory: async (venueId: string, file: Blob): Promise<VenueStoryItem> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': file.type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/me/venues/${id(venueId)}/stories`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as VenueStoryItem;
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      if (error.code === 'UNAUTHORIZED' && token !== undefined) deps.onUnauthorized();
      throw error;
    },
    deleteVenueStory: (venueId: string, storyId: string) => request<{ deleted: true }>('DELETE', `/me/venues/${id(venueId)}/stories/${id(storyId)}`),
    eventAttended: (eventId: string, went: boolean) => request<EventPage>('PUT', `/events/${id(eventId)}/attended`, { body: { went } }),
    myMissedEvents: () => request<{ items: AttendedEvent[] }>('GET', '/me/events/missed'),
    /** `deleteStories`: apaga junto os flashes da pessoa no evento (depois de ela confirmar). */
    eventCancel: (eventId: string, deleteStories = false) => request<EventPage>('DELETE', `/events/${id(eventId)}/going${deleteStories ? '?deleteStories=1' : ''}`),

    // Feed das páginas de evento (`events`) e de rolê (`venues`)
    feed: (where: FeedWhere, targetId: string, query: { cursor?: string | null; limit?: number } = {}) =>
      request<FeedPage>('GET', `/${where}/${id(targetId)}/feed${toQuery({ cursor: query.cursor ?? undefined, limit: query.limit })}`),
    createFeedPost: (where: FeedWhere, targetId: string, input: { kind: 'POST' | 'NOTICE'; body?: string; images?: string[]; public?: boolean; album?: boolean }) => request<FeedPost>('POST', `/${where}/${id(targetId)}/feed`, { body: input }),
    setFeedPolicy: (where: FeedWhere, targetId: string, policy: FeedPolicy) => request<FeedSettings>('PUT', `/${where}/${id(targetId)}/feed/policy`, { body: { policy } }),
    setFeedBell: (eventId: string, on: boolean) => request<FeedSettings>('PUT', `/events/${id(eventId)}/feed/bell`, { body: { on } }),
    feedPending: (where: FeedWhere, targetId: string) => request<{ items: FeedPost[] }>('GET', `/${where}/${id(targetId)}/feed/pending`),
    feedPost: (postId: string) => request<FeedPost>('GET', `/feed/posts/${id(postId)}`),
    setFeedPostPublic: (postId: string, value: boolean) => request<FeedPost>('PUT', `/feed/posts/${id(postId)}/public`, { body: { public: value } }),
    deleteFeedPost: (postId: string) => request<{ deleted: true }>('DELETE', `/feed/posts/${id(postId)}`),
    approveFeedPost: (postId: string) => request<FeedPost>('POST', `/feed/posts/${id(postId)}/approve`),
    rejectFeedPost: (postId: string) => request<{ rejected: true }>('POST', `/feed/posts/${id(postId)}/reject`),
    reactFeedPost: (postId: string, emoji: string | null) => request<FeedReactions>('PUT', `/feed/posts/${id(postId)}/reaction`, { body: { emoji } }),
    feedComments: (postId: string, cursor?: string | null) => request<{ items: FeedComment[]; nextCursor: string | null }>('GET', `/feed/posts/${id(postId)}/comments${toQuery({ cursor: cursor ?? undefined })}`),
    addFeedComment: (postId: string, body: string, gif?: CommentGif, replyTo?: string) => request<FeedComment>('POST', `/feed/posts/${id(postId)}/comments`, { body: { body, ...(gif ? { gif } : {}), ...(replyTo ? { replyTo } : {}) } }),
    deleteFeedComment: (commentId: string) => request<{ deleted: true }>('DELETE', `/feed/comments/${id(commentId)}`),
    reactFeedComment: (commentId: string, emoji: string | null) => request<FeedReactions>('PUT', `/feed/comments/${id(commentId)}/reaction`, { body: { emoji } }),
    reportFeedPost: (postId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/feed/posts/${id(postId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    reportFeedComment: (commentId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/feed/comments/${id(commentId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),

    // Lista VIP (nome na lista) dos eventos de locais
    guestList: (eventId: string) => request<GuestListView>('GET', `/events/${id(eventId)}/guest-list`),
    joinGuestList: (eventId: string, companions: number) => request<GuestListView>('POST', `/events/${id(eventId)}/guest-list/join`, { body: { companions } }),
    leaveGuestList: (eventId: string) => request<GuestListView>('DELETE', `/events/${id(eventId)}/guest-list/join`),
    configureGuestList: (eventId: string, input: { enabled: boolean; limit?: number | null; closesAt?: string | null; maxCompanions?: number }) => request<GuestListView>('PUT', `/events/${id(eventId)}/guest-list`, { body: input }),
    guestListEntries: (eventId: string) => request<GuestListOwnerView>('GET', `/events/${id(eventId)}/guest-list/entries`),
    checkInGuest: (eventId: string, userId: string, checkedIn: boolean) => request<GuestListOwnerView>('PUT', `/events/${id(eventId)}/guest-list/entries/${id(userId)}/check-in`, { body: { checkedIn } }),
    exportGuestList: (eventId: string) => request<{ filename: string; csv: string }>('GET', `/events/${id(eventId)}/guest-list/export`),
    /** Lista de compras e divisão de gastos (evento criado por uma pessoa; só quem está no grupo do evento usa). */
    /** "Lugares bons para todos": sugestões que atendem a localização de quem vai ao evento. */
    eventPlaces: (eventId: string, filters: { vibes?: readonly string[]; tastes?: readonly string[] } = {}) => {
      const q = new URLSearchParams();
      if (filters.vibes && filters.vibes.length > 0) q.set('climas', filters.vibes.join(','));
      if (filters.tastes && filters.tastes.length > 0) q.set('tipos', filters.tastes.join(','));
      const qs = q.toString();
      return request<EventPlacesView>('GET', `/events/${id(eventId)}/places${qs ? `?${qs}` : ''}`);
    },
    shareEventPlacePosition: (eventId: string, position: { lat: number; lng: number }) => request<{ shared: true }>('PUT', `/events/${id(eventId)}/places/position`, { body: position }),
    stopEventPlacePosition: (eventId: string) => request<{ shared: false }>('DELETE', `/events/${id(eventId)}/places/position`),
    eventShopping: (eventId: string) => request<EventShoppingView>('GET', `/events/${id(eventId)}/shopping`),
    configureShopping: (eventId: string, input: { enabled?: boolean; membersCanAdd?: boolean; membersCanCheck?: boolean }) => request<EventShoppingView>('PUT', `/events/${id(eventId)}/shopping`, { body: input }),
    addShoppingItem: (eventId: string, input: { title: string; quantity?: string | null }) => request<EventShoppingView>('POST', `/events/${id(eventId)}/shopping/items`, { body: input }),
    updateShoppingItem: (eventId: string, itemId: string, input: { title?: string; quantity?: string | null; bought?: boolean }) => request<EventShoppingView>('PATCH', `/events/${id(eventId)}/shopping/items/${id(itemId)}`, { body: input }),
    deleteShoppingItem: (eventId: string, itemId: string) => request<EventShoppingView>('DELETE', `/events/${id(eventId)}/shopping/items/${id(itemId)}`),
    addExpense: (eventId: string, input: { amountCents: number; payerId: string; note?: string | null }) => request<EventShoppingView>('POST', `/events/${id(eventId)}/shopping/expenses`, { body: input }),
    updateExpense: (eventId: string, expenseId: string, input: { amountCents?: number | null; payerId?: string | null; note?: string | null }) => request<EventShoppingView>('PATCH', `/events/${id(eventId)}/shopping/expenses/${id(expenseId)}`, { body: input }),
    deleteExpense: (eventId: string, expenseId: string) => request<EventShoppingView>('DELETE', `/events/${id(eventId)}/shopping/expenses/${id(expenseId)}`),
    setSplitMember: (eventId: string, userId: string, included: boolean) => request<EventShoppingView>('PUT', `/events/${id(eventId)}/shopping/split/${id(userId)}`, { body: { included } }),
    /** Anexo da divisão (nota fiscal, recibo): o arquivo vai cru no corpo, com o tipo no Content-Type e o nome em `?nome=`. */
    attachExpense: async (eventId: string, file: Blob, name: string, type: string, note?: string): Promise<EventShoppingView> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      const query = new URLSearchParams({ nome: name, ...(note ? { nota: note } : {}) });
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/events/${id(eventId)}/shopping/expenses/file?${query.toString()}`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as EventShoppingView;
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
      throw error;
    },
    /** Baixa o anexo de um gasto (a rota exige o token). */
    expenseFile: async (eventId: string, expenseId: string): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/events/${id(eventId)}/shopping/expenses/${id(expenseId)}/file`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },

    // Locais (painel do local)
    myVenues: () => request<MyVenues>('GET', '/me/venues'),
    claimableVenues: (q: string) => request<ClaimableVenue[]>('GET', `/venues/claimable?q=${encodeURIComponent(q)}`),
    claimVenue: (venueId: string, input: { document: string; note?: string }) => request<VenueClaim>('POST', `/venues/${id(venueId)}/claims`, { body: input }),
    cancelClaim: (claimId: string) => request<{ cancelled: true }>('DELETE', `/venue-claims/${id(claimId)}`),
    venuePanel: (venueId: string) => request<VenuePanel>('GET', `/me/venues/${id(venueId)}`),
    calendarPanel: (venueId: string) => request<CalendarPanel>('GET', `/me/venues/${id(venueId)}/calendar`),
    saveCalendar: (venueId: string, body: { url?: string; leadDays?: number; enabled?: boolean }) => request<CalendarPanel>('PUT', `/me/venues/${id(venueId)}/calendar`, { body }),
    removeCalendar: (venueId: string) => request<{ removed: true }>('DELETE', `/me/venues/${id(venueId)}/calendar`),
    syncCalendar: (venueId: string) => request<CalendarPanel>('POST', `/me/venues/${id(venueId)}/calendar/sync`),
    editCalendarDraft: (venueId: string, draftId: string, body: VenueEventBody) => request<CalendarDraft>('PUT', `/me/venues/${id(venueId)}/calendar/drafts/${id(draftId)}`, { body }),
    approveCalendarDraft: (venueId: string, draftId: string) => request<CalendarDraft | { published: true; eventId: string }>('POST', `/me/venues/${id(venueId)}/calendar/drafts/${id(draftId)}/approve`),
    dismissCalendarDraft: (venueId: string, draftId: string) => request<{ dismissed: true }>('POST', `/me/venues/${id(venueId)}/calendar/drafts/${id(draftId)}/dismiss`),
    createVenueEvent: (venueId: string, body: VenueEventBody) => request<VenueEvent>('POST', `/me/venues/${id(venueId)}/events`, { body }),
    updateVenueEvent: (venueId: string, eventId: string, body: VenueEventBody) => request<VenueEvent>('PUT', `/me/venues/${id(venueId)}/events/${id(eventId)}`, { body }),
    venueTeam: (venueId: string) => request<VenueTeam>('GET', `/me/venues/${id(venueId)}/team`),
    inviteVenueManager: (venueId: string, username: string) => request<VenueTeam>('POST', `/me/venues/${id(venueId)}/team`, { body: { username } }),
    removeVenueManager: (venueId: string, userId: string) => request<VenueTeam>('DELETE', `/me/venues/${id(venueId)}/team/${id(userId)}`),
    respondVenueInvite: (venueId: string, accept: boolean) => request<{ accepted: boolean }>('POST', `/me/venues/${id(venueId)}/team/invite`, { body: { accept } }),
    leaveVenueTeam: (venueId: string) => request<{ left: true }>('DELETE', `/me/venues/${id(venueId)}/team`),
    // A API ainda sem equipe não manda canManage/role: o responsável continua administrando.
    venueProfile: (venueId: string) => request<VenueProfile>('GET', visitor() ? `/public/venues/${id(venueId)}` : `/venues/${id(venueId)}/profile`, visitor() ? { auth: false } : {}).then((v) => ({ ...v, canManage: v.canManage ?? v.isOwner, role: v.role ?? (v.isOwner ? ('OWNER' as const) : null) })),
    updateVenueProfile: (venueId: string, body: VenueProfileBody) => request<VenueProfile>('PUT', `/me/venues/${id(venueId)}/profile`, { body }),
    followVenue: (venueId: string) => request<{ following: true; followerCount: number }>('POST', `/venues/${id(venueId)}/follow`),
    /** QR do local: o código atual (gerado na primeira vez) e a troca, que invalida o QR impresso. */
    venueCheckinCode: (venueId: string) => request<VenueCheckinCode>('GET', `/me/venues/${id(venueId)}/checkin`),
    rotateVenueCheckinCode: (venueId: string) => request<VenueCheckinCode>('POST', `/me/venues/${id(venueId)}/checkin/rotate`),
    /** "Estive aqui": o código vem do link do QR. */
    venueCheckin: (venueId: string, code: string) => request<VenueCheckinResult>('POST', `/venues/${id(venueId)}/checkin`, { body: { code } }),
    rateVenue: (venueId: string, stars: number) => request<VenueRating>('PUT', `/venues/${id(venueId)}/rating`, { body: { stars } }),
    clearVenueRating: (venueId: string) => request<VenueRating>('DELETE', `/venues/${id(venueId)}/rating`),
    /* Dias sem evento: Quero ir, dicas, Aberto agora, roleta, Descobrir, Top 10, Quem estava lá, cardápio e números do dono. */
    myWishes: () => request<{ items: WishItem[]; max: number }>('GET', '/me/wishes'),
    wishStatus: (venueId: string) => request<WishStatus>('GET', `/venues/${id(venueId)}/wish`),
    wishVenue: (venueId: string) => request<WishStatus>('PUT', `/venues/${id(venueId)}/wish`),
    unwishVenue: (venueId: string) => request<WishStatus>('DELETE', `/venues/${id(venueId)}/wish`),
    markBeenVenue: (venueId: string) => request<WishStatus>('PUT', `/venues/${id(venueId)}/been`),
    unmarkBeenVenue: (venueId: string) => request<WishStatus>('DELETE', `/venues/${id(venueId)}/been`),
    venueTips: (venueId: string) => request<{ items: VenueTip[]; textMax: number; photoMaxBytes: number }>('GET', `/venues/${id(venueId)}/tips`),
    /** `photo`: data URL (JPEG/PNG/WebP até 300 KB). */
    createVenueTip: (venueId: string, text: string, photo?: string) => request<VenueTip>('POST', `/venues/${id(venueId)}/tips`, { body: { text, ...(photo ? { photo } : {}) } }),
    deleteVenueTip: (tipId: string) => request<{ deleted: true }>('DELETE', `/venue-tips/${id(tipId)}`),
    venueTipPhotoUrl: (path: string) => `${deps.baseUrl}${path}`,
    openNow: (position: { lat: number; lng: number }, radiusKm?: number) => request<{ items: OpenNowItem[] }>('GET', `/discovery/open-now${toQuery({ lat: position.lat, lng: position.lng, radiusKm })}`),
    roulette: (position: { lat: number; lng: number }, exclude: string[] = []) => request<{ pick: RoulettePick | null; candidates: number }>('GET', `/discovery/roulette${toQuery({ lat: position.lat, lng: position.lng, exclude: exclude.join(',') })}`),
    discoverCities: () => request<{ items: DiscoverCity[] }>('GET', '/discovery/cities'),
    discover: (input: { answers: DiscoverAnswer[]; lat?: number; lng?: number; radiusKm?: number; city?: string; exclude?: string[] }) => request<DiscoverResult>('POST', '/discovery/discover', { body: input }),
    topAvailable: () => request<{ available: boolean }>('GET', '/discovery/top/available'),
    venueTop: () => request<{ niches: TopNiche[] }>('GET', '/discovery/top'),
    whoWasThere: (eventId: string) => request<WhoWasThere>('GET', `/events/${id(eventId)}/who-was-there`),
    whoWasThereSetting: () => request<{ visible: boolean }>('GET', '/me/who-was-there'),
    setWhoWasThereSetting: (visible: boolean) => request<{ visible: boolean }>('PUT', '/me/who-was-there', { body: { visible } }),
    togetherWith: (userId: string) => request<{ count: number }>('GET', `/profiles/${id(userId)}/together`),
    venueMenu: (venueId: string) => request<{ menu: VenueMenu | null }>('GET', `/venues/${id(venueId)}/menu`),
    setVenueMenuText: (venueId: string, text: string) => request<{ menu: VenueMenu | null }>('PUT', `/venues/${id(venueId)}/menu/text`, { body: { text } }),
    addVenueMenuFile: async (venueId: string, file: Blob): Promise<{ menu: VenueMenu | null }> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': file.type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/venues/${id(venueId)}/menu/files`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as { menu: VenueMenu | null };
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      if (error.code === 'UNAUTHORIZED' && token !== undefined) deps.onUnauthorized();
      throw error;
    },
    removeVenueMenuFile: (venueId: string, fileId: string) => request<{ menu: VenueMenu | null }>('DELETE', `/venues/${id(venueId)}/menu/files/${id(fileId)}`),
    venueMenuFileUrl: (path: string) => `${deps.baseUrl}${path}`,
    recordVenueVisit: (venueId: string) => request<{ ok: true }>('POST', `/venues/${id(venueId)}/visit`),
    venueInsights: (venueId: string, days: 7 | 30 | 90) => request<VenueInsights>('GET', `/venues/${id(venueId)}/insights?days=${days}`),
    unfollowVenue: (venueId: string) => request<{ following: false; followerCount: number }>('DELETE', `/venues/${id(venueId)}/follow`),
    /** Sininho: liga (e já segue) ou desliga o aviso de cada evento novo. */
    setVenueNotify: (venueId: string, notify: boolean) => request<VenueBell>('PUT', `/venues/${id(venueId)}/notify`, { body: { notify } }),
    requestVenue: (body: VenueRequestBody) => request<VenueClaim>('POST', '/venues/requests', { body }),
    requestOrganization: (body: OrganizationRequestBody) => request<VenueClaim>('POST', '/organizations/requests', { body }),
    venueEventPhotos: (venueId: string, page?: PageRequest) => request<{ items: VenueEventPhoto[]; hasMore: boolean }>('GET', `/venues/${id(venueId)}/event-photos${pageQuery(page)}`),
    venuePosts: (venueId: string, page?: PageRequest) => request<PostsPage>('GET', `/venues/${id(venueId)}/posts${pageQuery(page)}`),
    createVenuePost: (venueId: string, input: { images: string[]; caption?: string }) => request<PostView>('POST', `/me/venues/${id(venueId)}/posts`, { body: input }),
    openExternalVenue: (input: { key: string; lat: number; lng: number; number?: string }) => request<{ venueId: string }>('POST', '/venues/external', { body: input }),
    cloakroom: (eventId: string) => request<CloakroomPublic>('GET', `/events/${id(eventId)}/cloakroom`),
    requestCloakroomTicket: (eventId: string, body: { description: string; itemCount: number; pay?: boolean }) => request<CloakroomOwnTicket>('POST', `/events/${id(eventId)}/cloakroom/tickets`, { body }),
    cancelCloakroomTicket: (ticketId: string) => request<CloakroomOwnTicket>('DELETE', `/cloakroom/tickets/${id(ticketId)}`),
    payCloakroomTicket: (ticketId: string) => request<CloakroomOwnTicket>('POST', `/cloakroom/tickets/${id(ticketId)}/pay`),
    simulateCloakroomPayment: (ticketId: string) => request<CloakroomOwnTicket>('POST', `/cloakroom/tickets/${id(ticketId)}/simulate-payment`),
    cloakroomPanel: (venueId: string, eventId: string) => request<CloakroomPanel>('GET', `/me/venues/${id(venueId)}/events/${id(eventId)}/cloakroom`),
    saveCloakroom: (venueId: string, eventId: string, body: CloakroomSettingBody) => request<CloakroomPanel>('PUT', `/me/venues/${id(venueId)}/events/${id(eventId)}/cloakroom`, { body }),
    cloakroomLookup: (venueId: string, eventId: string, code: string) => request<CloakroomStaffTicket>('POST', `/me/venues/${id(venueId)}/events/${id(eventId)}/cloakroom/lookup`, { body: { code } }),
    cloakroomReceive: (venueId: string, eventId: string, code: string) => request<CloakroomStaffTicket>('POST', `/me/venues/${id(venueId)}/events/${id(eventId)}/cloakroom/receive`, { body: { code } }),
    cloakroomReturn: (venueId: string, eventId: string, code: string) => request<CloakroomStaffTicket>('POST', `/me/venues/${id(venueId)}/events/${id(eventId)}/cloakroom/return`, { body: { code } }),
    setVenueEventPostponed: (venueId: string, eventId: string, postponed: boolean, dateSet?: boolean) => request<VenueEvent>('PUT', `/me/venues/${id(venueId)}/events/${id(eventId)}/postponed`, { body: { postponed, ...(dateSet === undefined ? {} : { dateSet }) } }),
    setVenueEventCancelled: (venueId: string, eventId: string, cancelled: boolean) => request<VenueEvent>('PUT', `/me/venues/${id(venueId)}/events/${id(eventId)}/cancelled`, { body: { cancelled } }),
    deleteVenueEvent: (venueId: string, eventId: string) => request<{ deleted: true }>('DELETE', `/me/venues/${id(venueId)}/events/${id(eventId)}`),

    // Conversas
    /** `requestCount`/`requestUnread`: solicitações de mensagem esperando (servidor antigo não manda). */
    conversations: () => request<{ items: ConversationItem[]; requestCount?: number; requestUnread?: number }>('GET', '/conversations'),
    /** Mensagem pela página de um local com dono: abre (ou cria) a conversa com o local. */
    openVenueConversation: (venueId: string) => request<{ id: string }>('POST', '/conversations/venue', { body: { venueId } }),
    messageRequests: () => request<{ items: ConversationItem[] }>('GET', '/conversations/requests'),
    acceptMessageRequest: (conversationId: string) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/request/accept`),
    declineMessageRequest: (conversationId: string) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/request/decline`),
    messageSettings: () => request<{ openDms: boolean; isPrivate: boolean }>('GET', '/conversations/settings'),
    setMessageSettings: (openDms: boolean) => request<{ openDms: boolean; isPrivate: boolean }>('PUT', '/conversations/settings', { body: { openDms } }),
    createGroup: (name: string, memberIds: string[]) => request<{ id: string }>('POST', '/conversations/groups', { body: { name, memberIds } }),
    openConversation: (userId: string) => request<{ id: string; request?: MessageRequestRole }>('POST', '/conversations', { body: { userId } }),
    messages: (conversationId: string, options: { before?: string; limit?: number; peek?: boolean } = {}) => {
      const params: string[] = [];
      if (options.peek) params.push('peek=1');
      if (options.before !== undefined) params.push(`before=${id(options.before)}`);
      if (options.limit !== undefined) params.push(`limit=${options.limit}`);
      return request<ChatView>('GET', `/conversations/${id(conversationId)}/messages${params.length > 0 ? `?${params.join('&')}` : ''}`);
    },
    sendText: (conversationId: string, body: string, replyToId?: string) =>
      request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { body, ...(replyToId ? { replyToId } : {}) } }),
    sendAudio: (conversationId: string, audio: string, audioMs: number, replyToId?: string, audioWave?: number[]) =>
      request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { audio, audioMs, ...(audioWave ? { audioWave } : {}), ...(replyToId ? { replyToId } : {}) } }),
    /** Foto ou vídeo: o arquivo vai cru no corpo (sem base64), com o tipo no Content-Type. */
    sendMedia: async (conversationId: string, file: Blob, replyToId?: string): Promise<ChatMessage> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': file.type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/conversations/${id(conversationId)}/media${replyToId ? `?replyTo=${id(replyToId)}` : ''}`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as ChatMessage;
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      // Só derruba a sessão se o token recusado ainda é o atual (outra chamada pode já ter trocado por um novo).
      if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
      throw error;
    },
    /** Documento (PDF, Word...): o arquivo vai cru no corpo, com o tipo no Content-Type e o nome em `?nome=`. */
    sendFile: async (conversationId: string, file: Blob, name: string, type: string, replyToId?: string): Promise<ChatMessage> => {
      const token = deps.getToken();
      const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': type };
      if (token !== undefined) headers['Authorization'] = t('Bearer {token}', { token });
      const query = new URLSearchParams({ nome: name, ...(replyToId ? { replyTo: replyToId } : {}) });
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/conversations/${id(conversationId)}/files?${query.toString()}`, { method: 'POST', headers, body: file });
      } catch {
        throw networkError();
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (response.ok) return payload as ChatMessage;
      const error = errorFromResponse(response.status, payload, response.headers.get('Retry-After'));
      if (error.code === 'UNAUTHORIZED' && token !== undefined && token === deps.getToken()) deps.onUnauthorized();
      throw error;
    },
    /** Baixa a foto ou o vídeo de uma mensagem (a rota exige o token, então não dá para usar <img src>). */
    messageMedia: async (conversationId: string, messageId: string): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/conversations/${id(conversationId)}/messages/${id(messageId)}/media`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },
    /** Reage com um emoji; o mesmo emoji de novo (ou `null`) tira a reação. */
    reactMessage: (conversationId: string, messageId: string, emoji: string | null) =>
      request<{ reactions: ChatReaction[] }>('PUT', `/conversations/${id(conversationId)}/messages/${id(messageId)}/reaction`, { body: { emoji } }),
    /** Apaga a própria mensagem para todos. */
    deleteMessage: (conversationId: string, messageId: string) => request<ChatMessage>('DELETE', `/conversations/${id(conversationId)}/messages/${id(messageId)}`),
    /** Fixar no topo, silenciar os avisos e a cor da conversa (só para você). */
    setChatPrefs: (conversationId: string, prefs: { pinned?: boolean; muted?: boolean; color?: string | null; archived?: boolean }) =>
      request<{ pinned: boolean; muted: boolean; color: string | null; archived?: boolean }>('PUT', `/conversations/${id(conversationId)}/preferences`, { body: prefs }),
    /** Sinal de "digitando…". */
    sendTyping: (conversationId: string) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/typing`),
    /** Baixa o áudio de uma mensagem de voz (a rota exige o token, então não dá para usar <audio src>). */
    messageAudio: async (conversationId: string, messageId: string): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/conversations/${id(conversationId)}/messages/${id(messageId)}/audio`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },
    /** Avisa que você ouviu a mensagem de voz (quem enviou vê o "ouvido"). */
    markAudioPlayed: (conversationId: string, messageId: string) => request<{ played: true }>('POST', `/conversations/${id(conversationId)}/messages/${id(messageId)}/audio/played`),
    sendSuggestion: (conversationId: string, suggestion: SuggestionCard) =>
      request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages`, { body: { suggestion } }),
    respondSuggestion: (conversationId: string, messageId: string, action: 'accept' | 'decline' | 'cancel' | 'withdraw') =>
      request<ChatMessage>('POST', `/conversations/${id(conversationId)}/messages/${id(messageId)}/respond`, { body: { action } }),
    /** Endereço completo de um recurso da API (a foto do lugar), a partir do caminho que ela devolveu. */
    assetUrl: (path: string) => `${deps.baseUrl}${path}`,
    clearConversation: (conversationId: string) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/clear`),
    reportConversation: (conversationId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/conversations/${id(conversationId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    reportMessage: (conversationId: string, messageId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/conversations/${id(conversationId)}/messages/${id(messageId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    shared: (conversationId: string) => request<SharedView>('GET', `/conversations/${id(conversationId)}/shared`),
    group: (conversationId: string) => request<GroupDetails>('GET', `/conversations/${id(conversationId)}/group`),
    deleteGroup: (conversationId: string) => request<{ deleted: true }>('DELETE', `/conversations/${id(conversationId)}/group`),
    leaveGroup: (conversationId: string, deleteChat = false) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/leave`, { body: { deleteChat } }),
    /** Exclui da sua lista a conversa de um grupo de que você saiu (ou que foi excluído). */
    forgetConversation: (conversationId: string) => request<{ deleted: true }>('POST', `/conversations/${id(conversationId)}/forget`),
    /** Grupos de amigos: seus grupos e os convites que você recebeu. */
    communities: () => request<{ items: CommunitySummary[]; invites: CommunityInvite[] }>('GET', '/groups'),
    community: (conversationId: string) => request<CommunityDetails>('GET', `/groups/${id(conversationId)}`),
    createCommunity: (name: string, memberIds: string[]) => request<{ id: string; invited: number }>('POST', '/groups', { body: { name, memberIds } }),
    inviteToCommunity: (conversationId: string, userIds: string[], shareHistory: boolean) => request<{ invited: number }>('POST', `/groups/${id(conversationId)}/invites`, { body: { userIds, shareHistory } }),
    cancelCommunityInvite: (conversationId: string, userId: string) => request<{ cancelled: true }>('DELETE', `/groups/${id(conversationId)}/invites/${id(userId)}`),
    acceptCommunity: (conversationId: string) => request<{ id: string }>('POST', `/groups/${id(conversationId)}/accept`),
    declineCommunity: (conversationId: string) => request<{ declined: true }>('POST', `/groups/${id(conversationId)}/decline`),
    setGroupAdmin: (conversationId: string, userId: string, admin: boolean) =>
      request<{ role: 'ADMIN' | 'MEMBER' }>('PUT', `/conversations/${id(conversationId)}/members/${id(userId)}/admin`, { body: { admin } }),
    addGroupMembers: (conversationId: string, userIds: string[], shareHistory = true) => request<{ added: number }>('POST', `/conversations/${id(conversationId)}/members`, { body: { userIds, shareHistory } }),
    removeMember: (conversationId: string, userId: string) => request<{ ok: true }>('DELETE', `/conversations/${id(conversationId)}/members/${id(userId)}`),
    renameGroup: (conversationId: string, name: string) => request<{ name: string }>('PUT', `/conversations/${id(conversationId)}/group/name`, { body: { name } }),
    setGroupPhoto: (conversationId: string, image: string | null) => request<{ imageUrl: string | null }>('PUT', `/conversations/${id(conversationId)}/group/photo`, { body: { image } }),
    markRead: (conversationId: string) => request<{ ok: true }>('POST', `/conversations/${id(conversationId)}/read`),

    // Encontros
    createMeetup: (input: { eventId: string; guestIds: string[]; name?: string }) => request<MeetupView>('POST', '/meetups', { body: input }),
    meetup: (meetupId: string) => request<MeetupView>('GET', `/meetups/${id(meetupId)}`),
    inviteMeetup: (meetupId: string, guestIds: string[]) => request<MeetupView>('POST', `/meetups/${id(meetupId)}/invite`, { body: { guestIds } }),
    renameMeetup: (meetupId: string, title: string) => request<MeetupView>('PATCH', `/meetups/${id(meetupId)}`, { body: { title } }),
    cancelMeetup: (meetupId: string) => request<MeetupView>('POST', `/meetups/${id(meetupId)}/cancel`),
    /** Quem criou apaga o encontro de vez (limpar encontros repetidos). */
    deleteMeetup: (meetupId: string) => request<{ ok: true }>('DELETE', `/meetups/${id(meetupId)}`),
    datePolls: () => request<{ items: PollSummary[] }>('GET', '/date-polls'),
    /** Corrida até o evento (grupo de evento particular). */
    raceBoard: (conversationId: string) => request<RaceBoardView>('GET', `/conversations/${id(conversationId)}/races`),
    proposeRace: (conversationId: string, fix: RaceFix) => request<RaceBoardView>('POST', `/conversations/${id(conversationId)}/races`, { body: fix }),
    joinRace: (raceId: string, fix: RaceFix) => request<RaceBoardView>('POST', `/races/${id(raceId)}/join`, { body: fix }),
    leaveRace: (raceId: string) => request<RaceBoardView>('POST', `/races/${id(raceId)}/leave`),
    startRace: (raceId: string) => request<RaceBoardView>('POST', `/races/${id(raceId)}/start`),
    giveUpRace: (raceId: string) => request<RaceBoardView>('POST', `/races/${id(raceId)}/give-up`),
    endRace: (raceId: string) => request<RaceBoardView>('POST', `/races/${id(raceId)}/end`),
    racePosition: (raceId: string, fix: RaceFix) => request<{ distanceM: number; arrived: boolean; ignored: boolean; place: number | null }>('PUT', `/races/${id(raceId)}/position`, { body: fix }),
    raceHistory: () => request<RaceHistoryView>('GET', '/me/races'),
    conversationPolls: (conversationId: string) => request<{ items: PollSummary[] }>('GET', `/date-polls/conversation/${id(conversationId)}`),
    createPoll: (input: PollInput) => request<PollView>('POST', '/date-polls', { body: input }),
    updatePoll: (pollId: string, input: { title?: string; rangeStart?: string; rangeEnd?: string; confirmationPolicy?: 'MAJORITY' | 'UNANIMITY' | 'MANUAL' }) => request<PollView>('PATCH', `/date-polls/${id(pollId)}`, { body: input }),
    poll: (pollId: string) => request<PollView>('GET', `/date-polls/${id(pollId)}`),
    votePoll: (pollId: string, status: VoteStatus | 'CLEAR', dates: string[]) => request<PollView>('POST', `/date-polls/${id(pollId)}/votes`, { body: { status, dates } }),
    finishPoll: (pollId: string, finished: boolean) => request<PollView>('POST', `/date-polls/${id(pollId)}/finish`, { body: { finished } }),
    closePoll: (pollId: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/close`),
    proposePoll: (pollId: string, date: string, time?: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/propose`, { body: time ? { date, time } : { date } }),
    confirmBestPoll: (pollId: string, date?: string, time?: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/confirm-best`, { body: { ...(date ? { date } : {}), ...(time ? { time } : {}) } }),
    withdrawPoll: (pollId: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/withdraw`),
    respondPoll: (pollId: string, status: ConfirmationAnswer) => request<PollView>('POST', `/date-polls/${id(pollId)}/respond`, { body: { status } }),
    finalizePoll: (pollId: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/finalize`),
    cancelPoll: (pollId: string) => request<PollView>('POST', `/date-polls/${id(pollId)}/cancel`),
    respondMeetup: (meetupId: string, action: 'accept' | 'decline') => request<MeetupView>('POST', `/meetups/${id(meetupId)}/respond`, { body: { action } }),

    /** Registro de atividades (o que eu fiz), do mais recente ao mais antigo. `cursor`: o `nextCursor` da página anterior. */
    /** Seus flashes que já saíram do ar, por evento (só você vê). */
    pastFlashes: (cursor?: string | null) => request<PastFlashPage>('GET', `/me/stories/past${toQuery({ cursor: cursor ?? undefined })}`),
    /** Baixa a foto ou o vídeo de um flash seu, mesmo fora do ar (a rota exige o token, então não dá para usar <img src>). */
    pastFlashMedia: async (storyId: string): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/me/stories/${id(storyId)}/media`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },
    myActivity: (kind: ActivityFilter = 'ALL', cursor?: string | null) => request<ActivityPage>('GET', `/me/activity${toQuery({ kind: kind === 'ALL' ? undefined : kind, cursor: cursor ?? undefined })}`),

    // Avisos
    notifications: (category: NotificationCategory = 'all') => request<NotificationList>('GET', `/notifications${toQuery({ category: category === 'all' ? undefined : category })}`),
    removeNotifications: (ids: string[]) => request<{ unread: number }>('POST', '/notifications/remove', { body: { ids } }),
    unreadNotifications: () => request<{ unread: number; latestUnreadAt: string | null }>('GET', '/notifications/unread'),
    /** Um aviso (id), os selecionados (lista de ids) ou todos (sem argumento). */
    markNotificationsRead: (notificationId?: string | string[]) => request<{ unread: number }>('POST', '/notifications/read', { body: Array.isArray(notificationId) ? { ids: notificationId } : notificationId ? { id: notificationId } : {} }),
    /** Manda um aviso de teste para os aparelhos da própria pessoa. */
    pushTest: () => request<PushTestResult>('POST', '/notifications/push/test'),
    pushKey: () => request<{ publicKey: string | null; native?: boolean }>('GET', '/notifications/push-key'),
    // Aparelho do app (iPhone/Android): manda junto o nome do aparelho, para a gestão ver onde cada notificação chegou.
    pushSubscribe: (input: { endpoint: string; keys?: { p256dh: string; auth: string }; reply?: boolean; sounds?: boolean }) => request<{ ok: true }>('POST', '/notifications/push', { body: /^(apns|fcm):/.test(input.endpoint) ? { ...input, device: deviceLabel() } : input }),
    pushUnsubscribe: (endpoint: string) => request<{ ok: true }>('POST', '/notifications/push/remove', { body: { endpoint } }),
    /** Tocou numa notificação da gestão (o `pn` do link). */
    pushOpened: (id: string) => request<void>('POST', '/notifications/push/opened', { body: { id } }),

    // Álbuns dos encontros
    albums: () => request<{ items: AlbumSummary[] }>('GET', '/albums'),
    /** Apaga para todos (quem pode) ou tira da sua lista. */
    /** `onlyMine`: tira só da sua lista, mesmo podendo apagar para todos. */
    deleteAlbum: (albumId: string, onlyMine = false) => request<{ removed: 'ALL' | 'MINE' }>('DELETE', `/albums/${id(albumId)}${onlyMine ? '?so=mim' : ''}`),
    /** Home: rolês dos últimos dias em que você foi, com fotos para pôr ou curtir. */
    recentAlbums: () => request<{ items: AlbumRecap[] }>('GET', '/albums/recent'),
    /** Abriu o rolê pelo cartão "Seus últimos rolês" (com todos abertos, a seção aparece recolhida). */
    markRecapOpened: (albumId: string) => request<{ ok: true }>('POST', `/albums/${id(albumId)}/recap-opened`),
    album: (albumId: string) => request<AlbumDetail>('GET', `/albums/${id(albumId)}`),
    /** Foto nova no álbum com quem vê (com GROUP, o grupo do evento). */
    addAlbumPhoto: (albumId: string, image: string, choice: { visibility: AlbumPhotoVisibility; groupId?: string }, hd?: string, look?: { phash: string; width: number; height: number }) => request<AlbumPhoto>('POST', `/albums/${id(albumId)}/photos`, { body: { image, visibility: choice.visibility, ...(choice.groupId ? { groupId: choice.groupId } : {}), ...(hd ? { hd } : {}), ...(look ? { look } : {}) } }),
    setAlbumPhotoVisibility: (albumId: string, photoId: string, choice: { visibility: AlbumPhotoVisibility; groupId?: string }) => request<AlbumPhoto>('PUT', `/albums/${id(albumId)}/photos/${id(photoId)}/visibility`, { body: { visibility: choice.visibility, ...(choice.groupId ? { groupId: choice.groupId } : {}) } }),
    setAlbumPhotoPublic: (albumId: string, photoId: string, value: boolean) => request<{ isPublic: boolean }>('PUT', `/albums/${id(albumId)}/photos/${id(photoId)}/public`, { body: { public: value } }),
    setAlbumPhotoCaption: (albumId: string, photoId: string, caption: string) => request<AlbumPhoto>('PUT', `/albums/${id(albumId)}/photos/${id(photoId)}/caption`, { body: { caption: caption.trim() === '' ? null : caption } }),
    setAlbumCover: (albumId: string, photoId: string | null) => request<AlbumDetail>('PUT', `/albums/${id(albumId)}/cover`, { body: { photoId } }),
    deleteAlbumPhoto: (albumId: string, photoId: string) => request<{ ok: true }>('DELETE', `/albums/${id(albumId)}/photos/${id(photoId)}`),
    tagAlbumPhoto: (albumId: string, photoId: string, userId: string, spot?: { x: number; y: number }) => request<AlbumPhoto>('PUT', `/albums/${id(albumId)}/photos/${id(photoId)}/tags/${id(userId)}`, { body: spot ?? {} }),
    untagAlbumPhoto: (albumId: string, photoId: string, userId: string) => request<AlbumPhoto>('DELETE', `/albums/${id(albumId)}/photos/${id(photoId)}/tags/${id(userId)}`),
    requestAlbumTag: (albumId: string, photoId: string, spot?: { x: number; y: number }) => request<AlbumPhoto>('POST', `/albums/${id(albumId)}/photos/${id(photoId)}/tag-request`, { body: spot ?? {} }),
    likeAlbumPhoto: (albumId: string, photoId: string, liked: boolean) => request<AlbumPhoto>('PUT', `/albums/${id(albumId)}/photos/${id(photoId)}/like`, { body: { liked } }),
    albumPhotoLikes: (albumId: string, photoId: string) => request<{ items: PublicProfile[] }>('GET', `/albums/${id(albumId)}/photos/${id(photoId)}/likes`),
    reportAlbumPhoto: (albumId: string, photoId: string, reason: ReportReason, details?: string) => request<{ reported: true }>('POST', `/albums/${id(albumId)}/photos/${id(photoId)}/report`, { body: { reason, ...(details ? { details } : {}) } }),
    postAlbumPhoto: (albumId: string, photoId: string, caption?: string) => request<{ id: string }>('POST', `/albums/${id(albumId)}/photos/${id(photoId)}/post`, { body: caption === undefined || caption.trim() === '' ? {} : { caption } }),
    /** Baixa a foto do álbum (a rota exige o token, então não dá para usar <img src>). */
    /** Com `hd`, a versão em HD (quando a foto tem; senão vem a leve). */
    albumPhoto: async (albumId: string, photoId: string, hd = false): Promise<Blob> => {
      const token = deps.getToken();
      let response;
      try {
        response = await deps.fetch(`${deps.baseUrl}/albums/${id(albumId)}/photos/${id(photoId)}${hd ? '?hd=1' : ''}`, { method: 'GET', headers: token !== undefined ? { Authorization: t('Bearer {token}', { token }) } : {} });
      } catch {
        throw networkError();
      }
      if (!response.ok) throw errorFromResponse(response.status, undefined, response.headers.get('Retry-After'));
      return response.blob();
    },

    // Bloqueios
    block: (userId: string) => request<{ ok: true }>('POST', `/users/${id(userId)}/block`),
    unblock: (userId: string) => request<{ removed: boolean }>('DELETE', `/users/${id(userId)}/block`),
    blocks: () => request<PublicProfile[]>('GET', '/me/blocks'),
  };
}

export type Api = ReturnType<typeof createApi>;

/** "iPhone · iOS 18.1", "Android 14 · SM-S918B": o que o navegador do app diz do aparelho. */
export function deviceLabel(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): string | undefined {
  const apple = /(iPhone|iPad|iPod)[^)]*?OS (\d+)[_.](\d+)/.exec(ua);
  if (apple) return `${apple[1]} · iOS ${apple[2]}.${apple[3]}`;
  const android = /Android (\d+(?:\.\d+)?);\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/.exec(ua);
  if (android) {
    const model = android[2]!.trim();
    return model && model !== 'K' && model !== 'wv' ? `Android ${android[1]} · ${model}` : `Android ${android[1]}`;
  }
  return undefined;
}
