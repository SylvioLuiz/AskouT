import { mediaSrc } from './image.ts';
import { getPageSize } from './page-size.ts';
import { query } from './labels.ts';
import { sortParams } from './sort.ts';
import type { Sort } from './sort.ts';
import type {
  ReportMediaItem,
  GrowthReport,
  VenueFilter,
  AuditFilter, AuditRow, AuthResult, EventEdit, PostDetail, UserDetail, VenueEdit, VenueImportResult, GeocodeHit, GoogleSuggestion, GooglePlaceFill, GoogleVenueHit, GoogleVenueSaveResult, HunterLogState, HunterOverview, VenueDetail, EventDetail, EventExtra, EventExtraInput, EventType, EventTypeInput, Taste, TasteInput, AlertWord, AlertWordMode, ContentAlert, MfaChallenge, FeedCommentRow, FeedPostRow, FeedReportRow, PaymentsState, RecoExperimentState, RetentionReport, TopInviter, Claim, ClaimStatus, VenueSignup, ConversationReportRow, UserReportRow, Page, PlaceEventRow, PostReportRow, PostRow, Resolution, StoryReportRow, VenueStoryReportRow, SessionUser, Stats, UserActivityItem, TasteProfile, UserRow, UserStats, UserStatus, VenueRow, AdminPushDetail, AdminPushInput, AdminPushItem, AutoPushFilter, AutoPushRow, PushArea, PushPreview, JudicialExportInput, JudicialExportResult, JudicialOverview, PreservedAccount, ReportDecision, NowNudgeConfig, NowNudgeState, AppVersionConfig, VenueTopView, StoreReport, SiteSpeedReport, SpeedSite, SpeedSiteView, SpeedStrategy, SocialAccount, SocialNetwork, SocialPost, SocialPostInput, BlogCollectState, BlogNewsItem, BlogOverview, BlogPost, BlogPostInput, BlogSiteUpdate, BlogSource, FeedPollsState } from './types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Problema por campo, quando a API conta qual campo recusou (`error.details`). */
  readonly fields: Record<string, string> | undefined;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Em produção o portal fica em outro endereço que a API (VITE_API_URL); em desenvolvimento usa o proxy `/api`. */
const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '/api').replace(/\/+$/, '');

const TOKEN_KEY = 'askout.admin.token';

/**
 * O token fica guardado no navegador (continua logado ao fechar e reabrir) e, se o navegador bloquear, na memória.
 * A sessão é renovada a cada abertura e só cai depois de muito tempo sem uso, troca de senha ou perda do acesso.
 */
let memoryToken: string | undefined;
export const session = {
  get(): string | undefined {
    try {
      return window.localStorage.getItem(TOKEN_KEY) ?? memoryToken;
    } catch {
      return memoryToken;
    }
  },
  set(token: string): void {
    memoryToken = token;
    try {
      window.localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* só na memória */
    }
  },
  clear(): void {
    memoryToken = undefined;
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* nada */
    }
  },
};

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

function messageFor(status: number, body: unknown): { code: string; message: string; fields?: Record<string, string> } {
  const err = typeof body === 'object' && body !== null ? (body as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error : undefined;
  const code = typeof err?.code === 'string' ? err.code : status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : 'INTERNAL';
  if (status >= 500) return { code, message: 'A API está com problemas agora. Tente de novo em instantes.' };
  const base = typeof err?.message === 'string' && err.message.trim() !== '' ? err.message : 'Algo deu errado. Tente de novo.';
  const details = typeof err?.details === 'object' && err.details !== null ? (err.details as Record<string, unknown>) : undefined;
  const fields = details ? Object.fromEntries(Object.entries(details).filter((e): e is [string, string] => typeof e[1] === 'string')) : undefined;
  // "Dados inválidos" sozinho não ajuda: junta o primeiro problema por campo.
  const first = fields ? Object.values(fields)[0] : undefined;
  return { code, message: first && first !== base ? `${base}: ${first}` : base, ...(fields && Object.keys(fields).length > 0 ? { fields } : {}) };
}

async function send(method: string, path: string, body?: unknown, auth = true): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = auth ? session.get() : undefined;
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Não foi possível falar com a API. Confira se ela está rodando.');
  }
  if (!response.ok) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
    const { code, message, fields } = messageFor(response.status, payload);
    // Só derruba a sessão se o token recusado ainda é o atual (outra chamada pode já ter trocado por um novo).
    if (response.status === 401 && token && token === session.get()) onUnauthorized();
    throw new ApiError(response.status, code, message, fields);
  }
  return response;
}

async function request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const response = await send(method, path, body, auth);
  return (await response.json()) as T;
}

export const api = {
  /** Redes sociais da marca: contas conectadas, conectar (devolve o endereço da rede), desconectar e posts. */
  socialAccounts: () => request<{ accounts: SocialAccount[]; available: boolean }>('GET', '/admin/social'),
  socialConnect: (network: SocialNetwork) => request<{ url: string }>('POST', `/admin/social/${network.toLowerCase()}/connect`, { returnTo: window.location.origin }),
  socialDisconnect: (network: SocialNetwork) => request<{ accounts: SocialAccount[]; available: boolean }>('DELETE', `/admin/social/${network.toLowerCase()}`),
  /** Sem período: os mais recentes. Com período: a agenda daquele intervalo. */
  socialPosts: (range?: { from: Date; to: Date }) =>
    request<{ posts: SocialPost[] }>('GET', range ? `/admin/social-posts?${new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() }).toString()}` : '/admin/social-posts'),
  socialSave: (id: string | null, input: SocialPostInput) => request<SocialPost>(id ? 'PUT' : 'POST', id ? `/admin/social-posts/${encodeURIComponent(id)}` : '/admin/social-posts', input),
  socialPublish: (id: string) => request<SocialPost>('POST', `/admin/social-posts/${encodeURIComponent(id)}/publish`),
  socialDelete: async (id: string): Promise<void> => {
    await send('DELETE', `/admin/social-posts/${encodeURIComponent(id)}`);
  },
  login: (identifier: string, password: string) => request<AuthResult | MfaChallenge>('POST', '/admin/login', { identifier, password }, false),
  mfaVerify: (mfaToken: string, code: string) => request<AuthResult>('POST', '/admin/mfa/verify', { mfaToken, code }, false),
  blogOverview: () => request<BlogOverview>('GET', '/admin/blog'),
  blogSetSources: (sources: BlogSource[]) => request<{ sources: BlogSource[] }>('PUT', '/admin/blog/sources', { sources }),
  blogSearch: (input: { query: string; days: number; sources?: string[]; kind?: 'SITE' | 'NEWSLETTER' }) => request<{ items: BlogNewsItem[]; failures: { source: string; error: string }[]; collect: BlogCollectState | null }>('POST', '/admin/blog/search', input),
  blogCollect: () => request<BlogCollectState>('POST', '/admin/blog/collect'),
  blogGenerate: (input: { items: BlogNewsItem[]; angle: string; notes: string }) => request<BlogPost>('POST', '/admin/blog/generate', input),
  blogSuggestions: () => request<{ suggestions: BlogPost[]; snoozed: number; target: number; canGenerate: boolean }>('GET', '/admin/blog/suggestions'),
  blogSuggestMore: (want: number) => request<{ suggestion: BlogPost | null; reason: 'CREATED' | 'ENOUGH' | 'NO_NEWS' | 'NO_AI' | 'LIMIT' }>('POST', '/admin/blog/suggestions/more', { want }),
  blogDecide: (id: string, action: 'APPROVE' | 'SNOOZE' | 'DISCARD') => request<BlogPost>('POST', `/admin/blog/posts/${encodeURIComponent(id)}/decide`, { action }),
  blogRewrite: (id: string, angle: string, notes: string) => request<BlogPost>('POST', `/admin/blog/posts/${encodeURIComponent(id)}/rewrite`, { angle, notes }),
  blogPosts: () => request<{ posts: BlogPost[] }>('GET', '/admin/blog/posts'),
  blogSave: (id: string | null, input: BlogPostInput) => request<{ post: BlogPost; siteUpdate: BlogSiteUpdate }>(id ? 'PUT' : 'POST', id ? `/admin/blog/posts/${encodeURIComponent(id)}` : '/admin/blog/posts', input),
  blogPublish: (id: string) => request<{ post: BlogPost; siteUpdate: BlogSiteUpdate }>('POST', `/admin/blog/posts/${encodeURIComponent(id)}/publish`),
  blogUnpublish: (id: string) => request<{ post: BlogPost; siteUpdate: BlogSiteUpdate }>('POST', `/admin/blog/posts/${encodeURIComponent(id)}/unpublish`),
  blogDelete: (id: string) => request<{ siteUpdate: BlogSiteUpdate }>('DELETE', `/admin/blog/posts/${encodeURIComponent(id)}`),
  socialProviders: () => request<{ items: { provider: string; clientId: string }[] }>('GET', '/auth/providers', undefined, false),
  appleLogin: (idToken: string) => request<AuthResult | MfaChallenge>('POST', '/admin/social', { provider: 'APPLE', idToken }, false),
  /** Os outros aparelhos saem; este recebe um token novo e continua logado. */
  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    const response = await send('POST', '/admin/password', { currentPassword, newPassword });
    const payload = (await response.json().catch(() => undefined)) as { token?: unknown } | undefined;
    if (typeof payload?.token === 'string') session.set(payload.token);
  },
  /** Renova o token: a sessão só expira depois de muito tempo sem abrir a gestão. */
  refreshSession: async (): Promise<void> => {
    const { token } = await request<{ token: string }>('POST', '/auth/refresh');
    session.set(token);
  },
  me: () => request<SessionUser>('GET', '/auth/me'),
  /** Verificação em duas etapas da própria conta (a mesma rota do app). */
  myMfa: () => request<{ enabled: boolean; pendingSetup: boolean; recoveryCodesLeft: number }>('GET', '/auth/mfa'),
  /** Desliga a verificação em duas etapas de uma conta (ou da própria); apaga o segredo e os códigos de recuperação. */
  disableUserMfa: (id: string, note: string) => request<{ id: string; mfaEnabled: false }>('POST', `/admin/users/${encodeURIComponent(id)}/mfa/disable`, { note }),
  linkUserInviter: (id: string, inviter: string, note: string) =>
    request<{ id: string; invitedBy: { id: string; username: string }; confirmed: boolean }>('POST', `/admin/users/${encodeURIComponent(id)}/inviter`, { inviter, note }),
  stats: () => request<Stats>('GET', '/admin/stats'),
  venueTop: () => request<VenueTopView>('GET', '/admin/venue-top'),
  setVenueTopPublic: (value: boolean) => request<VenueTopView>('PUT', '/admin/venue-top/visibility', { public: value }),
  hunter: (limit = 50, offset = 0) => request<HunterOverview>('GET', `/admin/hunter?limit=${limit}&offset=${offset}`),
  setHunter: (enabled: boolean) => request<{ enabled: boolean }>('POST', '/admin/hunter/enabled', { enabled }),
  removeHunterEvent: (ref: string) => request<{ removed: number }>('DELETE', `/admin/hunter/events/${encodeURIComponent(ref)}`),
  syncHunter: () => request<{ at?: string; seen?: number; published?: number; review?: number; rejected?: number; error?: string }>('POST', '/admin/hunter/sync'),
  removeAllHunterEvents: () => request<{ removed: number }>('DELETE', '/admin/hunter/events'),
  hunterLog: () => request<HunterLogState>('GET', '/admin/hunter/log'),
  hunterGoogleSearch: (text: string, venueId?: string) => request<{ available: boolean; reason?: 'NO_KEY' | 'LIMIT' | 'ERROR'; items: GoogleVenueHit[]; venue?: { id: string; name: string; address: string | null } }>('POST', '/admin/hunter/google/search', venueId ? { venueId } : { text }),
  hunterGoogleLink: (venueId: string, placeId: string) => request<{ venue: { id: string; name: string }; placeId: string }>('POST', '/admin/hunter/google/link', { venueId, placeId }),
  hunterGoogleSave: (places: GoogleVenueHit[]) => request<GoogleVenueSaveResult>('POST', '/admin/hunter/google/save', { places: places.map(({ placeId, name, address, category, lat, lng }) => ({ placeId, name, address, category, lat, lng })) }),
  payments: () => request<PaymentsState>('GET', '/admin/payments'),
  setPayments: (enabled: boolean, note: string) => request<PaymentsState>('PUT', '/admin/payments', { enabled, note }),
  setBoostDays: (days: number[], note: string) => request<PaymentsState>('PUT', '/admin/payments/packages', { days, note }),
  pushes: () => request<AdminPushItem[]>('GET', '/admin/pushes'),
  autoPushes: (offset: number, filter: AutoPushFilter = {}, limit = getPageSize()) =>
    request<Page<AutoPushRow>>('GET', `/admin/auto-pushes${query({ offset, limit, ...filter })}`),
  pushDetail: (id: string) => request<AdminPushDetail>('GET', `/admin/pushes/${encodeURIComponent(id)}`),
  schedulePush: (input: AdminPushInput) => request<AdminPushItem>('POST', '/admin/pushes', input),
  pushAreas: (q: string) => request<{ items: Extract<PushArea, { kind: 'CITY' | 'STATE' }>[] }>('GET', `/admin/pushes/areas?q=${encodeURIComponent(q)}`),
  previewPush: (input: Pick<AdminPushInput, 'audience' | 'userIds' | 'areas' | 'platforms' | 'inactive'>) => request<PushPreview>('POST', '/admin/pushes/preview', input),
  appVersion: () => request<AppVersionConfig>('GET', '/admin/app-version'),
  saveAppVersion: (config: AppVersionConfig) => request<AppVersionConfig>('PUT', '/admin/app-version', config),
  feedPolls: () => request<FeedPollsState>('GET', '/admin/feed-polls'),
  createFeedPoll: (input: { question: string; options: string[] }) => request<FeedPollsState>('POST', '/admin/feed-polls', input),
  updateFeedPoll: (id: string, input: { question: string; options: string[] }) => request<FeedPollsState>('PUT', `/admin/feed-polls/${encodeURIComponent(id)}`, input),
  moveFeedPoll: (id: string, direction: 'up' | 'down') => request<FeedPollsState>('POST', `/admin/feed-polls/${encodeURIComponent(id)}/move`, { direction }),
  deleteFeedPoll: (id: string) => request<FeedPollsState>('DELETE', `/admin/feed-polls/${encodeURIComponent(id)}`),
  nowNudge: () => request<NowNudgeState>('GET', '/admin/now-nudge'),
  saveNowNudge: (config: NowNudgeConfig) => request<NowNudgeState>('PUT', '/admin/now-nudge', config),
  cancelPush: (id: string) => request<AdminPushItem>('POST', `/admin/pushes/${encodeURIComponent(id)}/cancel`),
  topInviters: (limit = 20) => request<TopInviter[]>('GET', `/admin/referrals/top${query({ limit })}`),
  recoExperiment: () => request<RecoExperimentState>('GET', '/admin/reco-experiment'),
  setRecoExperiment: (enabled: boolean, controlPercent: number, note: string) => request<RecoExperimentState>('PUT', '/admin/reco-experiment', { enabled, controlPercent, note }),
  growth: (days: number, site?: string) => request<GrowthReport>('GET', `/admin/growth${query({ days, site })}`),
  retention: (days: number) => request<RetentionReport>('GET', `/admin/retention${query({ days })}`),
  stores: (days: number) => request<StoreReport>('GET', `/admin/stores${query({ days })}`),
  /** Velocidade dos sites (PageSpeed Insights): lista, troca da lista e medição na hora (10 a 60 s). */
  siteSpeed: () => request<SiteSpeedReport>('GET', '/admin/site-speed'),
  saveSpeedSites: (sites: (Omit<SpeedSite, 'id'> & { id?: string })[]) => request<SiteSpeedReport>('PUT', '/admin/site-speed/sites', { sites }),
  measureSite: (id: string, strategy: SpeedStrategy) => request<SpeedSiteView>('POST', `/admin/site-speed/${encodeURIComponent(id)}/measure`, { strategy }),

  claims: (status: ClaimStatus) => request<Claim[]>('GET', `/admin/claims${query({ status })}`),
  /** Baixa o documento com o token e devolve um endereço temporário para exibir. */
  async claimDocument(id: string): Promise<{ url: string; mime: string }> {
    const response = await send('GET', `/admin/claims/${encodeURIComponent(id)}/document`);
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), mime: blob.type };
  },
  reviewClaim: (id: string, decision: 'APPROVED' | 'REJECTED', note: string) => request<unknown>('POST', `/admin/claims/${encodeURIComponent(id)}/review`, { decision, note }),
  venueSignups: (status: ClaimStatus) => request<VenueSignup[]>('GET', `/admin/venue-signups${query({ status })}`),
  reviewVenueSignup: (id: string, decision: 'APPROVED' | 'REJECTED', note: string) => request<unknown>('POST', `/admin/venue-signups/${encodeURIComponent(id)}/review`, { decision, note }),

  users: (p: { q: string; status?: UserStatus; offset: number; sort?: Sort }) => request<Page<UserRow>>('GET', `/admin/users${query({ q: p.q, status: p.status, offset: p.offset, limit: getPageSize(), ...sortParams(p.sort) })}`),
  setUserBirthDate: (id: string, birthDate: string, note: string) => request<unknown>('PUT', `/admin/users/${encodeURIComponent(id)}/birth-date`, { birthDate, note }),
  userDetail: (id: string) => request<UserDetail>('GET', `/admin/users/${encodeURIComponent(id)}`),
  judicial: (id: string) => request<JudicialOverview>('GET', `/admin/users/${encodeURIComponent(id)}/judicial`),
  setLegalHold: (id: string, on: boolean, reason: string) => request<{ legalHold: boolean }>('PUT', `/admin/users/${encodeURIComponent(id)}/legal-hold`, { on, reason }),
  judicialExport: (id: string, input: JudicialExportInput) => request<JudicialExportResult>('POST', `/admin/users/${encodeURIComponent(id)}/judicial-export`, input),
  preservedAccounts: () => request<PreservedAccount[]>('GET', '/admin/judicial/preserved'),
  editUser: (id: string, body: { displayName?: string; username?: string; bio?: string | null; note: string }) => request<unknown>('PUT', `/admin/users/${encodeURIComponent(id)}/profile`, body),
  usernameAvailableFor: (id: string, username: string) =>
    request<{ username: string; available: boolean; problem?: string }>('GET', `/admin/users/${encodeURIComponent(id)}/username-available${query({ username })}`),
  userTasteProfile: (id: string) => request<TasteProfile>('GET', `/admin/users/${encodeURIComponent(id)}/taste-profile`),
  userStats: (id: string) => request<UserStats>('GET', `/admin/users/${encodeURIComponent(id)}/stats`),
  userActivity: (id: string, p: { kind: string; cursor: string | null }) =>
    request<{ items: UserActivityItem[]; nextCursor: string | null }>('GET', `/admin/users/${encodeURIComponent(id)}/activity${query({ kind: p.kind || undefined, cursor: p.cursor ?? undefined })}`),
  setUserStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED', note: string) => request<unknown>('PUT', `/admin/users/${encodeURIComponent(id)}/status`, { status, note }),

  venues: (p: { q: string; offset: number; sort?: Sort; filter?: VenueFilter }) => request<Page<VenueRow>>('GET', `/admin/venues${query({ q: p.q, ...p.filter, offset: p.offset, limit: getPageSize(), ...sortParams(p.sort) })}`),
  venueCategories: () => request<{ items: { category: string; count: number }[] }>('GET', '/admin/venues/categories'),
  venue: (id: string) => request<VenueDetail>('GET', `/admin/venues/${encodeURIComponent(id)}`),
  createVenue: (body: VenueEdit, note: string) => request<VenueDetail>('POST', '/admin/venues', { ...body, note }),
  googleSuggest: (text: string, sessionToken: string) => request<{ available: boolean; items: GoogleSuggestion[] }>('POST', '/admin/venues/google/suggest', { text, sessionToken }),
  googlePlace: (placeId: string, name: string, sessionToken: string) => request<GooglePlaceFill>('POST', '/admin/venues/google/place', { placeId, name, sessionToken }),
  geocode: (address: string) => request<{ items: GeocodeHit[]; googlePaused?: true }>('POST', '/admin/venues/geocode', { address }),
  importVenues: (body: { rows: Record<string, string>[]; dryRun: boolean; fileName?: string; note?: string }) => request<VenueImportResult>('POST', '/admin/venues/import', body),
  editVenue: (id: string, body: VenueEdit, note: string) => request<VenueDetail>('PUT', `/admin/venues/${encodeURIComponent(id)}`, { ...body, note }),
  deleteVenue: (id: string, note: string) => request<{ deleted: true }>('DELETE', `/admin/venues/${encodeURIComponent(id)}`, { note }),
  mergeVenues: (fromId: string, intoId: string, note: string) => request<{ moved: number; skipped: number }>('POST', `/admin/venues/${encodeURIComponent(fromId)}/merge`, { intoId, note }),
  removeOwner: (venueId: string, note: string) => request<unknown>('DELETE', `/admin/venues/${encodeURIComponent(venueId)}/owner`, { note }),

  placeEvents: (p: { q: string; offset: number; sort?: Sort; source?: 'PLACE' | 'USER' }) => request<Page<PlaceEventRow>>('GET', `/admin/place-events${query({ q: p.q, offset: p.offset, limit: getPageSize(), ...(p.source ? { source: p.source } : {}), ...sortParams(p.sort) })}`),
  placeEvent: (id: string) => request<EventDetail>('GET', `/admin/place-events/${encodeURIComponent(id)}`),
  editPlaceEvent: (id: string, body: EventEdit, note: string) => request<EventDetail>('PUT', `/admin/place-events/${encodeURIComponent(id)}`, { ...body, note }),
  deletePlaceEvent: (id: string, note: string) => request<unknown>('DELETE', `/admin/place-events/${encodeURIComponent(id)}`, { note }),

  posts: (p: { q: string; events: boolean; offset: number; sort?: Sort }) => request<Page<PostRow>>('GET', `/admin/posts${query({ q: p.q, events: p.events, offset: p.offset, limit: getPageSize(), ...sortParams(p.sort) })}`),
  post: (id: string) => request<PostDetail>('GET', `/admin/posts/${encodeURIComponent(id)}`),
  deletePost: (id: string, note: string) => request<unknown>('DELETE', `/admin/posts/${encodeURIComponent(id)}`, { note }),

  postReports: (p: { resolved: boolean; offset: number }) => request<Page<PostReportRow>>('GET', `/admin/reports/posts${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  conversationReports: (p: { resolved: boolean; offset: number }) => request<Page<ConversationReportRow>>('GET', `/admin/reports/conversations${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  storyReports: (p: { resolved: boolean; offset: number }) => request<Page<StoryReportRow>>('GET', `/admin/reports/stories${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  resolveStoryReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/stories/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),
  deleteStory: (id: string, note: string) => request<unknown>('DELETE', `/admin/stories/${encodeURIComponent(id)}`, { note }),
  /** Baixa a mídia do story com o token e devolve um endereço temporário para exibir. */
  async storyMedia(id: string): Promise<{ url: string; mime: string }> {
    const response = await send('GET', `/admin/stories/${encodeURIComponent(id)}/media`);
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), mime: blob.type };
  },
  venueStoryReports: (p: { resolved: boolean; offset: number }) => request<Page<VenueStoryReportRow>>('GET', `/admin/reports/venue-stories${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  resolveVenueStoryReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/venue-stories/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),
  deleteVenueStory: (id: string, note: string) => request<unknown>('DELETE', `/admin/venue-stories/${encodeURIComponent(id)}`, { note }),
  async venueStoryMedia(id: string): Promise<{ url: string; mime: string }> {
    const response = await send('GET', `/admin/venue-stories/${encodeURIComponent(id)}/media`);
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), mime: blob.type };
  },
  resolvePostReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/posts/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),
  userReports: (p: { resolved: boolean; offset: number }) => request<Page<UserReportRow>>('GET', `/admin/reports/users${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  resolveUserReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/users/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),
  recoverConversationReportEvidence: (id: string) => request<{ evidence: string; media: ReportMediaItem[] }>('POST', `/admin/reports/conversations/${encodeURIComponent(id)}/recover-evidence`),
  async conversationReportMedia(id: string, messageId: string): Promise<{ url: string; mime: string }> {
    const response = await send('GET', `/admin/reports/conversations/${encodeURIComponent(id)}/media/${encodeURIComponent(messageId)}`);
    const blob = await response.blob();
    return { url: URL.createObjectURL(blob), mime: blob.type };
  },
  resolveConversationReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/conversations/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),

  feedPosts: (p: { q: string; status?: 'pending' | 'published'; offset: number }) => request<Page<FeedPostRow>>('GET', `/admin/feed/posts${query({ ...p, limit: getPageSize() })}`),
  feedComments: (postId: string) => request<{ items: FeedCommentRow[] }>('GET', `/admin/feed/posts/${encodeURIComponent(postId)}/comments`),
  deleteFeedPost: (id: string, note: string) => request<unknown>('DELETE', `/admin/feed/posts/${encodeURIComponent(id)}`, { note }),
  deleteFeedComment: (id: string, note: string) => request<unknown>('DELETE', `/admin/feed/comments/${encodeURIComponent(id)}`, { note }),
  feedReports: (p: { resolved: boolean; offset: number }) => request<Page<FeedReportRow>>('GET', `/admin/reports/feed${query({ status: p.resolved ? 'resolved' : undefined, offset: p.offset, limit: getPageSize() })}`),
  /** Quem decidiu cada denúncia e a resposta enviada a quem denunciou (pela auditoria). */
  reportDecisions: (ids: string[]) => request<{ items: ReportDecision[] }>('GET', `/admin/reports/decisions${query({ ids: ids.join(',') })}`),
  resolveFeedReport: (id: string, resolution: Resolution, note: string, reply = '') => request<unknown>('POST', `/admin/reports/feed/${encodeURIComponent(id)}/resolve`, { resolution, note, ...(reply ? { reply } : {}) }),

  deleteComment: (id: string, note: string) => request<unknown>('DELETE', `/admin/comments/${encodeURIComponent(id)}`, { note }),

  eventTypes: () => request<{ items: EventType[]; icons: string[] }>('GET', '/admin/event-types'),
  createEventType: (input: EventTypeInput) => request<{ items: EventType[] }>('POST', '/admin/event-types', input),
  updateEventType: (id: string, input: EventTypeInput) => request<{ items: EventType[] }>('PUT', `/admin/event-types/${encodeURIComponent(id)}`, input),
  moveEventType: (id: string, direction: 'up' | 'down') => request<{ items: EventType[] }>('POST', `/admin/event-types/${encodeURIComponent(id)}/move`, { direction }),
  eventExtras: () => request<{ items: EventExtra[]; icons: string[] }>('GET', '/admin/event-extras'),
  createEventExtra: (input: EventExtraInput) => request<{ items: EventExtra[] }>('POST', '/admin/event-extras', input),
  updateEventExtra: (id: string, input: EventExtraInput) => request<{ items: EventExtra[] }>('PUT', `/admin/event-extras/${encodeURIComponent(id)}`, input),
  moveEventExtra: (id: string, direction: 'up' | 'down') => request<{ items: EventExtra[] }>('POST', `/admin/event-extras/${encodeURIComponent(id)}/move`, { direction }),
  tastes: () => request<{ items: Taste[] }>('GET', '/admin/tastes'),
  createTaste: (input: TasteInput) => request<{ items: Taste[] }>('POST', '/admin/tastes', input),
  updateTaste: (id: string, input: TasteInput) => request<{ items: Taste[] }>('PUT', `/admin/tastes/${encodeURIComponent(id)}`, input),
  moveTaste: (id: string, direction: 'up' | 'down') => request<{ items: Taste[] }>('POST', `/admin/tastes/${encodeURIComponent(id)}/move`, { direction }),
  deleteTaste: (id: string) => request<{ items: Taste[] }>('DELETE', `/admin/tastes/${encodeURIComponent(id)}`),
  alertWords: () => request<{ items: AlertWord[] }>('GET', '/admin/alert-words'),
  createAlertWord: (term: string, mode: AlertWordMode) => request<{ items: AlertWord[] }>('POST', '/admin/alert-words', { term, mode }),
  updateAlertWord: (id: string, term: string, mode: AlertWordMode) => request<{ items: AlertWord[] }>('PUT', `/admin/alert-words/${encodeURIComponent(id)}`, { term, mode }),
  deleteAlertWord: (id: string) => request<{ items: AlertWord[] }>('DELETE', `/admin/alert-words/${encodeURIComponent(id)}`),
  contentAlerts: (status: 'open' | 'reviewed' | 'all', limit: number, offset: number) =>
    request<{ items: ContentAlert[]; total: number; limit: number; offset: number; open: number }>('GET', `/admin/content-alerts?status=${status}&limit=${limit}&offset=${offset}`),
  reviewContentAlert: (id: string, reviewed: boolean) => request<unknown>('POST', `/admin/content-alerts/${encodeURIComponent(id)}/review`, { reviewed }),
  deleteEventExtra: (id: string) => request<{ items: EventExtra[] }>('DELETE', `/admin/event-extras/${encodeURIComponent(id)}`),

  audit: (offset: number, sort?: Sort, filter: AuditFilter = {}, limit = getPageSize()) =>
    request<Page<AuditRow>>('GET', `/admin/audit${query({ offset, limit, ...sortParams(sort), ...filter })}`),
};

/** Capa/logo do local para o <img>: https, data URL ou caminho da API (imagem enviada pelo app). */
export const venueMediaUrl = (value: string | null | undefined) => mediaSrc(API_BASE, value);

/** Foto de uma publicação do feed (endereço público, como no app). */
/** Imagem do post das redes (caminho público da API); `v` evita a prévia antiga depois de trocar a imagem. */
export const socialImageUrl = (path: string, v: string) => `${API_BASE}${path}?v=${encodeURIComponent(v)}`;
export const feedImageUrl = (imageId: string) => `${API_BASE}/feed/images/${encodeURIComponent(imageId)}`;

/** Endereço do app para abrir a página de um evento ou rolê. */
const APP_SITE = ((import.meta.env.VITE_APP_URL as string | undefined) ?? 'https://askout.com.br').replace(/\/+$/, '');
export const appUrl = (path: string) => `${APP_SITE}${path}`;

/** Endereço público da foto de um post (o id é aleatório, como no app). */
/** Foto de perfil: a enviada pela pessoa vem como caminho da API (`/users/:id/avatar`); as externas já vêm com o endereço inteiro. */
export const avatarSrc = (url: string) => (url.startsWith('/') ? `${API_BASE}${url}` : url);
export const postImageUrl = (imageId: string) => `${API_BASE}/posts/images/${encodeURIComponent(imageId)}`;
