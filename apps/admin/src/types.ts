export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'DELETION_REQUESTED';
export type UserRole = 'USER' | 'VENUE_OWNER' | 'ADMIN';
export type ReportReason = 'SPAM' | 'OFFENSIVE' | 'NUDITY' | 'VIOLENCE' | 'FALSE_INFO' | 'OTHER';
export type Resolution = 'DISMISSED' | 'ACTIONED';
export type ClaimStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Page<T> {
  items: T[];
  limit: number;
  offset: number;
  hasMore: boolean;
  /** Quantos registros a lista tem com o mesmo filtro. */
  total: number;
}

export interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
  profile: { username: string; displayName: string };
}

export interface AuthResult {
  token: string;
  user: SessionUser;
}

/** Senha conferida, mas a conta tem verificação em duas etapas: falta o código do app autenticador. */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
  expiresInSeconds: number;
}

export interface Stats {
  users: number;
  suspendedUsers: number;
  venues: number;
  venuesWithOwner: number;
  placeEvents: number;
  userEvents: number;
  posts: number;
  pendingClaims: number;
  /** Inscrições de bares pelo site esperando decisão. */
  pendingVenueSignups?: number;
  approvedClaims: number;
  openPostReports: number;
  openConversationReports: number;
  openUserReports: number;
  openStoryReports: number;
  openFeedReports?: number;
  pendingFeedPosts?: number;
}

/** Inscrição de bar pelo formulário do site (sem conta no app). */
export interface VenueSignup {
  id: string;
  venueName: string;
  city: string;
  address: string | null;
  instagram: string | null;
  contactName: string;
  email: string;
  phone: string;
  message: string | null;
  status: ClaimStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface Claim {
  id: string;
  status: ClaimStatus;
  note: string | null;
  documentMime: string;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  venue: { id: string; name: string; address: string | null; isSample: boolean; ownerId: string | null; isOrganization?: boolean; isUserCreated?: boolean; category?: string | null; description?: string | null };
  user: { id: string; username: string; displayName: string; email: string };
}

export interface UserRow {
  id: string;
  email: string;
  username: string;
  displayName: string;
  status: UserStatus;
  role: UserRole;
  createdAt: string;
  postsCount: number;
  reportsCount: number;
  /** AAAA-MM-DD, ou null se a pessoa ainda não informou. */
  birthDate: string | null;
  /** Contas Google/Apple ligadas; vazio = só e-mail e senha. */
  loginProviders: ('GOOGLE' | 'APPLE')[];
  /** Logins registrados: quantos, o último e o aparelho dele. */
  logins?: UserLogins;
  /** Começo da última vez que abriu o app (web ou celular); null se ainda não abriu desde que o registro começou. Ausente em servidor antigo. */
  lastAppOpenAt?: string | null;
}

export interface UserLogins {
  count: number;
  lastAt: string | null;
  lastDevice: string | null;
  lastMethod: string | null;
  lastSurface: 'APP' | 'ADMIN' | null;
}

export interface UserLoginItem {
  at: string;
  method: string;
  surface: 'APP' | 'ADMIN';
  device: string;
  ip: string | null;
  userAgent: string | null;
}

export type AutoPushStatus = 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_DEVICE' | 'MUTED';

/** Notificação que o próprio sistema mandou: para quem, a situação e os aparelhos. */
export interface AutoPushRow {
  id: string;
  user: { id: string; username: string; displayName: string } | null;
  type: string;
  title: string;
  body: string;
  url: string;
  status: AutoPushStatus;
  deliveries: { platform: 'IOS' | 'ANDROID' | 'WEB'; device: string | null; tokenTail: string; result: 'SENT' | 'GONE' | 'FAILED' }[];
  createdAt: string;
  /** Texto de conversa: cifrado, a gestão não vê (título e texto vêm vazios). */
  encrypted?: boolean;
}

export interface AutoPushFilter {
  q?: string;
  userId?: string;
  type?: string;
  status?: AutoPushStatus;
  from?: string;
  to?: string;
}

/** Números de uma pessoa para moderar e gerenciar (datas em ISO). Nada do conteúdo das mensagens. */
export interface UserStats {
  /** Última ação ou visualização registrada no app (o app não grava cada login). */
  lastSeenAt: string | null;
  accountAgeDays: number;
  activeDays30: number;
  actions7: number;
  actions30: number;
  social: { friends: number; followers: number; following: number; followersGained30: number; likesReceived: number; commentsReceived: number };
  content: { posts: number; stories: number; feedPosts: number; comments: number; likes: number };
  events: { created: number; going: number; checkins: number; invitesSent: number; invitesReceived: number; datePolls: number; cloakroomTickets: number };
  now: { sessions: number; sessions30: number; lastAt: string | null; invitesSent: number; invitesReceived: number; meetups: number; hiddenBy: number };
  messages: { conversations: number; sent: number; sent30: number };
  moderation: {
    reportsReceived: number; reportsOpen: number; reportsActioned: number; reportsMade: number; reportsMadeActioned: number;
    blockedBy: number; blocksMade: number; suspensions: number; lastSuspendedAt: string | null;
  };
  purchases: { boostsPaid: number; spentCents: number; lastPaidAt: string | null; boostsPending: number };
  referrals: { invited: number; qualified: number };
}

/** Um item da atividade de uma pessoa (curtiu, comentou, publicou, foi, seguiu). */
export interface UserActivityItem {
  id: string;
  kind: string;
  action: string;
  at: string;
  available: boolean;
  person: { userId: string; username: string; displayName: string } | null;
  title: string | null;
  text: string | null;
  pending: boolean;
}

/** Filtros da lista de locais (vão na query; ausente = todos). */
export interface VenueFilter {
  owner?: 'yes' | 'no';
  /** Tipo exato; `-` = sem tipo. */
  category?: string;
  source?: 'GOOGLE' | 'OSM' | 'MANUAL';
  events?: 'yes' | 'no';
  claim?: 'pending';
  sample?: 'yes' | 'no';
  kind?: 'ORGANIZATION' | 'USER_CREATED';
}

export interface VenueRow {
  id: string;
  name: string;
  address: string | null;
  category: string | null;
  isSample: boolean;
  owner: { id: string; username: string } | null;
  eventsCount: number;
}

export type FeedPolicy = 'OPEN' | 'MODERATED' | 'OWNER_ONLY';

/** Pessoa numa lista ligada de um detalhe (amigos, seguidores, equipe), com a data do vínculo. */
export interface PersonRef {
  id: string;
  username: string;
  displayName: string;
  at: string;
}

/** Uma pessoa inteira (o detalhe da gestão). */
export interface UserDetail {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio: string | null;
  status: UserStatus;
  role: UserRole;
  createdAt: string;
  birthDate: string | null;
  extra: UserExtras | null;
  /** Começo da última vez que abriu o app. Ausente em servidor antigo. */
  lastAppOpenAt?: string | null;
  /** Ausente em servidor antigo. */
  logins?: UserLogins & { recent: UserLoginItem[] };
}

export interface UserExtras {
  updatedAt: string;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  onboardedAt: string | null;
  tastes: string[];
  profilePending: boolean;
  passwordless: boolean;
  phone: string | null;
  phoneVerifiedAt: string | null;
  avatarUrl: string | null;
  isPrivate: boolean;
  mfaEnabled: boolean;
  settings: { timeZone: string; shareAvailability: boolean; openDms: boolean } | null;
  region: { lat: number; lng: number; updatedAt: string } | null;
  invitedBy: { id: string; username: string } | null;
  loginProviders: ('GOOGLE' | 'APPLE')[];
  counts: {
    friends: number; followers: number; following: number; followRequests: number;
    posts: number; eventsCreated: number; eventsGoing: number; feedPosts: number; postComments: number; postLikes: number; stories: number;
    venuesFollowed: number; venuesOwned: number; venuesManaged: number; claims: number;
    reportsMade: number; reportsReceived: number; blocksMade: number; blockedBy: number;
    groups: number; conversations: number; messages: number; referrals: number;
  };
  friends: PersonRef[];
  followers: PersonRef[];
  following: PersonRef[];
  followRequests: PersonRef[];
  eventsCreated: { id: string; title: string; startsAt: string | null; endsAt: string | null; private: boolean; createdAt: string }[];
  eventsGoing: { id: string; source: 'PLACE' | 'USER'; title: string; startsAt: string | null; venueName: string | null; at: string }[];
  posts: { id: string; caption: string | null; eventTitle: string | null; archived: boolean; createdAt: string }[];
  venues: { id: string; name: string; role: 'OWNER' | 'MANAGER' | 'FOLLOWER' }[];
  claims: { id: string; venueId: string; venueName: string; status: ClaimStatus; createdAt: string }[];
  groups: { id: string; name: string; role: string; joinedAt: string }[];
}

export interface VenueExtras {
  createdAt: string;
  updatedAt: string;
  externalKey: string | null;
  photoRef: string | null;
  photoAuthor: string | null;
  hoursJson: string | null;
  feedPolicy: FeedPolicy;
  rating: { count: number; average: number | null };
  counts: { checkins: number; posts: number; feedPosts: number; stories: number; claims: number; offers: number; boosts: number; conversations: number };
  managers: (PersonRef & { status: 'PENDING' | 'ACCEPTED' })[];
  claims: { id: string; userId: string; username: string; status: ClaimStatus; createdAt: string; reviewedAt: string | null }[];
  followersSample: PersonRef[];
}

export interface EventExtras {
  createdAt: string;
  updatedAt: string;
  feedPolicy: FeedPolicy;
  counts: { stories: number; feedPosts: number; meetings: number; posts: number; cloakroomTickets: number };
  hunterRef: string | null;
  origin?: EventOrigin;
  cloakroom: { enabled: boolean; priceMode?: 'ITEM' | 'PERSON' | 'BAG'; priceCents: number | null; capacity: number | null } | null;
  guestList: { limit: number | null; closesAt: string | null; maxCompanions: number } | null;
}

/** Um post inteiro (o detalhe da gestão). */
export interface PostDetail {
  id: string;
  caption: string | null;
  author: { id: string; username: string; displayName: string };
  placeName: string | null;
  placeAddress: string | null;
  eventTitle: string | null;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  eventKind: string;
  eventPrivate: boolean;
  feedPolicy: FeedPolicy;
  archivedAt: string | null;
  editedAt: string | null;
  createdAt: string;
  venue: { id: string; name: string } | null;
  placeVenue: { id: string; name: string } | null;
  linkedEventId: string | null;
  images: { id: string; uploaded: boolean }[];
  tagged: PersonRef[];
  /** Evento: quem confirmou "Eu vou" (os primeiros 50; o total está em `counts.attendees`). */
  going: (PersonRef & { avatarUrl: string | null })[];
  /** Evento: convidados que ainda não confirmaram (os primeiros 50). */
  invitedPending: (PersonRef & { avatarUrl: string | null; invitedBy: { id: string; username: string } | null })[];
  invitedPendingCount: number;
  counts: { likes: number; comments: number; reports: number; attendees: number; invites: number; stories: number; feedPosts: number; reposts: number };
  recentComments: { id: string; username: string; body: string; createdAt: string }[];
}

/** O que a gestão muda num local (motivo à parte). */
/** Uma linha da importação de locais, como a API conferiu. */
export interface VenueImportLine {
  line: number;
  status: 'OK' | 'ERROR' | 'DUPLICATE' | 'CREATED';
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  located: 'SHEET' | 'FREE' | 'GOOGLE' | null;
  problems: Record<string, string>;
  duplicateOf: { id: string | null; name: string; line?: number } | null;
  venueId?: string;
}

export interface VenueImportResult {
  dryRun: boolean;
  lines: VenueImportLine[];
  counts: { ok: number; errors: number; duplicates: number; created: number };
}

export interface GoogleSuggestion {
  placeId: string;
  name: string;
  address: string | null;
}

/** O que o Google entrega de graça para o cadastro: endereço, posição e tipo. */
export interface GooglePlaceFill {
  placeId: string;
  address: string | null;
  lat: number;
  lng: number;
  category: string | null;
  linked: { id: string; name: string } | null;
  duplicate: { id: string; name: string } | null;
}

export interface GeocodeHit {
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  source: 'FREE' | 'GOOGLE';
}

export interface VenueEdit {
  name?: string;
  address?: string | null;
  category?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  /** Capa anexada (data URL JPEG/PNG/WebP), no lugar do endereço. */
  imageData?: string;
  logoUrl?: string | null;
  /** Logo anexada (data URL JPEG/PNG/WebP), no lugar do endereço. */
  logoData?: string;
  /** "@bar", "bar" ou o link do perfil; vazio/nulo remove. */
  instagram?: string | null;
  lat?: number;
  lng?: number;
  isSample?: boolean;
  feedPolicy?: FeedPolicy;
  /** Cadastro a partir do Google: vincula o local ao lugar de lá. */
  googlePlaceId?: string;
}

/** O que a gestão muda num evento de local. A API pede nome e início sempre (as mesmas regras de quem administra). */
export interface EventEdit {
  title: string;
  startsAt: string;
  endsAt: string;
  kind: string;
  isFree: boolean;
  description?: string | null;
  imageUrl?: string | null;
  tags?: string[];
  ticketUrl?: string | null;
  isSample?: boolean;
  feedPolicy?: FeedPolicy;
}

/** Detalhe de um local (a gestão abre ao clicar no local da lista). */
export interface VenueDetail {
  id: string;
  name: string;
  address: string | null;
  category: string | null;
  lat: number;
  lng: number;
  isSample: boolean;
  isOrganization: boolean;
  isUserCreated: boolean;
  source: 'GOOGLE' | 'OSM' | 'IMPORT' | null;
  description: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
  /** @ do Instagram, sem "@". */
  instagram: string | null;
  owner: { id: string; username: string; displayName: string } | null;
  followers: number;
  eventsTotal: number;
  upcomingCount: number;
  events: { id: string; title: string; startsAt: string; endsAt: string; kind: string; isFree: boolean; isSample: boolean; upcoming: boolean }[];
  extra: VenueExtras | null;
}

/** Detalhe de um evento de local (a gestão abre ao clicar no evento da lista). */
export interface EventDetail {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  kind: string;
  isFree: boolean;
  isSample: boolean;
  imageUrl: string | null;
  tags: string[];
  ticketUrl: string | null;
  status: 'UPCOMING' | 'LIVE' | 'PAST';
  venue: { id: string; name: string; address: string | null; owner: { id: string; username: string } | null };
  goingCount: number;
  going: { id: string; username: string; displayName: string; avatarUrl: string | null; at: string }[];
  /** Outras datas: eventos do mesmo local com o mesmo nome (sem este). */
  sameTitle: { id: string; startsAt: string; endsAt: string; upcoming: boolean }[];
  /** Quantos eventos o local tem com esse nome, contando este. */
  sameTitleTotal: number;
  extra: EventExtras | null;
}

export interface PlaceEventRow {
  id: string;
  /** PLACE: evento de local. USER: evento criado por uma pessoa (o id é o do post). */
  source: 'PLACE' | 'USER';
  title: string;
  startsAt: string;
  endsAt: string;
  kind: string;
  isSample: boolean;
  isFree: boolean;
  goingCount: number;
  /** Evento de pessoa: o lugar escrito no post (id só quando ligado a um local; nome vazio quando não tem lugar). */
  venue: { id: string | null; name: string; address: string | null };
  /** Quem criou (só nos eventos de pessoa). */
  author: { id: string; username: string } | null;
  /** Quando o evento foi cadastrado no AskouT. */
  createdAt?: string;
  /** Ausente enquanto a API publicada for anterior à origem. */
  origin?: EventOrigin;
}

export type EventOriginKind = 'VENUE' | 'CALENDAR' | 'HUNTER' | 'IMPORT' | 'SAMPLE' | 'PERSON' | 'GROUP';
/** De onde o evento veio; `detail` é a referência do Hunter ou o nome da fonte importada. */
export interface EventOrigin {
  kind: EventOriginKind;
  detail: string | null;
  /** Só no Hunter: o motor que achou o evento ("Instagram dos locais"). */
  source?: string | null;
}

export interface PostRow {
  id: string;
  caption: string | null;
  author: { id: string; username: string };
  imagesCount: number;
  firstImageId: string | null;
  eventTitle: string | null;
  eventStartsAt: string | null;
  archived: boolean;
  reportsCount: number;
  createdAt: string;
}

export interface PostReportRow {
  id: string;
  reason: ReportReason;
  details: string | null;
  createdAt: string;
  reporter: { id: string; username: string };
  post: PostRow;
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
}

/** Publicação do feed de um evento ou rolê. */
export interface FeedPostRow {
  id: string;
  kind: 'POST' | 'NOTICE';
  status: 'PUBLISHED' | 'PENDING';
  body: string | null;
  createdAt: string;
  author: { id: string; username: string };
  place: { type: 'PLACE_EVENT' | 'USER_EVENT' | 'VENUE'; id: string; title: string; url: string };
  imageIds: string[];
  commentsCount: number;
  openReportsCount: number;
}

export interface FeedCommentRow {
  id: string;
  postId: string;
  body: string;
  gifUrl?: string | null;
  createdAt: string;
  author: { id: string; username: string };
  openReportsCount: number;
}

export interface FeedReportRow {
  id: string;
  kind: 'POST' | 'COMMENT';
  reason: ReportReason;
  details: string | null;
  evidence: string;
  createdAt: string;
  reporter: { id: string; username: string };
  reported: { id: string; username: string; status: UserStatus };
  post: FeedPostRow | null;
  commentId: string | null;
  commentAlive: boolean;
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
}

export interface VenueStoryReportRow {
  id: string;
  reason: ReportReason;
  details: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
  reporter: { id: string; username: string };
  story: { id: string; kind: 'IMAGE' | 'VIDEO'; venueId: string; venueName: string | null; author: { id: string; username: string } | null; createdAt: string; expiresAt: string };
  /** Pessoas diferentes com denúncia aberta contra o local; a partir de 3 a publicação do local fica suspensa. */
  venueOpenReporters: number;
}

export interface StoryReportRow {
  id: string;
  reason: ReportReason;
  details: string | null;
  createdAt: string;
  reporter: { id: string; username: string };
  story: { id: string; kind: 'IMAGE' | 'VIDEO'; caption?: string | null; author: { id: string; username: string }; eventId: string; eventTitle: string | null; createdAt: string; expiresAt: string; reportsCount: number };
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
}

export interface ConversationReportRow {
  id: string;
  conversationId: string;
  /** Mensagem denunciada; null = a conversa toda. */
  messageId: string | null;
  reason: ReportReason;
  details: string | null;
  /** Mensagens guardadas na hora da denúncia. */
  evidence: string;
  /** Fotos, vídeos e áudios copiados junto (ficam mesmo se a mensagem for apagada). */
  media: ReportMediaItem[];
  createdAt: string;
  reporter: { id: string; username: string };
  reported: { id: string; username: string; status: UserStatus } | null;
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
}

export interface ReportMediaItem {
  messageId: string;
  kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
  mime: string;
  /** Nome do arquivo (só em FILE). */
  fileName: string | null;
  /** "@usuário" ou "quem denunciou". */
  sender: string;
  sentAt: string;
}

export interface UserReportRow {
  id: string;
  kind: 'PROFILE' | 'COMMENT';
  /** Comentário de post denunciado (null em perfil). */
  commentId?: string | null;
  /** O comentário ainda existe. */
  commentExists?: boolean;
  reason: ReportReason;
  details: string | null;
  /** O texto denunciado como estava quando a pessoa denunciou. */
  evidence: string;
  createdAt: string;
  reporter: { id: string; username: string };
  reported: { id: string; username: string; status: UserStatus };
  resolvedAt: string | null;
  resolution: Resolution | null;
  resolutionNote: string | null;
}

export type AuditActorKind = 'ADMIN' | 'USER' | 'SYSTEM';

export interface AuditChange {
  field: string;
  before: string | null;
  after: string | null;
}

export interface AuditRow {
  id: string;
  /** Nulo quando foi o sistema. */
  adminId: string | null;
  adminUsername: string;
  actorKind: AuditActorKind;
  action: string;
  targetType: string;
  targetId: string;
  /** Nome do alvo no momento (continua legível se o alvo for apagado). */
  targetLabel: string | null;
  changes: AuditChange[] | null;
  note: string | null;
  createdAt: string;
}

export interface AuditFilter {
  q?: string;
  action?: string;
  actorKind?: AuditActorKind;
  targetType?: string;
  actorId?: string;
  targetId?: string;
  /** AAAA-MM-DD */
  from?: string;
  to?: string;
}

// ---------- Pagamentos ----------

export interface PaymentsState {
  /** O que vale agora: ligado só se escolhido E com um jeito de cobrar (provedor na web ou lojas). */
  enabled: boolean;
  /** O que a gestão escolheu; null se ainda não escolheu (vale o valor inicial do servidor). */
  chosen: boolean | null;
  initial: boolean;
  provider: 'sandbox' | 'stripe' | 'none';
  canEnable: boolean;
  blocker: string | null;
  storeAvailable: boolean;
  /** Quais lojas têm conferente de recibos no servidor (ausente em servidor antigo). */
  stores?: { apple: boolean; google: boolean };
  /** Pacotes de dias à venda agora. */
  offeredDays?: number[];
  /** Todos os pacotes possíveis e o produto de cada um nas lojas. */
  packages?: { days: number; productId: string }[];
  updatedAt: string | null;
  updatedBy: string | null;
}

// ---------- Hunter ----------

export interface HunterOverview {
  enabled: boolean;
  /** O servidor tem o token de serviço (HUNTER_SERVICE_TOKEN)? Sem ele o Hunter não liga. */
  serviceConfigured: boolean;
  total: number;
  items: { ref: string; eventId: string; title: string; venueId: string; venueName: string; startsAt: string; createdAt: string }[];
  /** O servidor sabe onde buscar no Hunter (HUNTER_URL e HUNTER_EXPORT_TOKEN)? */
  feedConfigured: boolean;
  lastSync: { at: string; seen: number; published: number; review: number; rejected: number; stoppedDisabled: boolean; error?: string } | null;
}

/** Lugar da busca de locais no Google (aba Hunter). */
export interface GoogleVenueHit {
  placeId: string;
  name: string;
  address: string | null;
  category: string | null;
  lat: number;
  lng: number;
  mapsUri: string | null;
  /** Novo, já vinculado a um local do AskouT ou com o mesmo nome a menos de 250 m. */
  status: 'NEW' | 'LINKED' | 'DUPLICATE';
  existing: { id: string; name: string } | null;
}

export interface GoogleVenueSaveResult {
  results: { placeId: string; name: string; status: 'CREATED' | 'SKIPPED'; venueId?: string; reason?: string }[];
  created: number;
  skipped: number;
}

/** Registro das buscas da aba Hunter: as da gestão e as rodadas do próprio Hunter. */
export interface HunterLogState {
  entries: { at: string; kind: 'SYNC' | 'GOOGLE_SEARCH' | 'GOOGLE_SAVE'; trigger: 'AUTO' | 'MANUAL'; summary: string; error?: string }[];
  hunter: {
    runs: { startedAt: string; finishedAt: string; trigger: 'agendada' | 'manual'; engine: string; found: number; skippedNiche: number; skippedArea: number; byDecision: Record<string, number>; error?: string; note?: string }[];
    lastRun: string | null;
    schedule: { enabled: boolean; hours: number[] } | null;
  } | null;
  hunterError: string | null;
}

// ---------- Retenção ----------

export interface RetentionSource {
  impressions: number;
  clicks: number;
  ctr: number | null;
  avgDwellMs: number | null;
  users: number;
}

export interface RetentionDay {
  day: string;
  activeUsers: number;
  feedImpressions: number;
  recoImpressions: number;
  recoClicks: number;
  feedAvgDwellMs: number | null;
  recoAvgDwellMs: number | null;
}

export interface ReturnRate {
  sample: number;
  returned: number;
  rate: number | null;
}

export interface ReturnGroup {
  all: ReturnRate;
  withReco: ReturnRate;
  withoutReco: ReturnRate;
}

export interface RecoExperimentState {
  enabled: boolean;
  controlPercent: number;
  maxPercent: number;
  startedAt: string | null;
  endedAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ProportionDiff {
  diff: number;
  low: number;
  high: number;
  significant: boolean;
}

export interface GroupReturn {
  users: number;
  d1: ReturnRate;
  d7: ReturnRate;
}

export interface ExperimentReport {
  enabled: boolean;
  controlPercent: number;
  from: string;
  to: string;
  control: GroupReturn;
  treatment: GroupReturn;
  d1Diff: ProportionDiff | null;
  d7Diff: ProportionDiff | null;
  lowData: boolean;
  minSample: number;
}

export interface RetentionReport {
  experiment: ExperimentReport | null;
  days: number;
  from: string;
  to: string;
  truncated: boolean;
  sources: { FEED: RetentionSource; RECO: RetentionSource };
  daily: RetentionDay[];
  d1: ReturnGroup;
  d7: ReturnGroup;
  minSample: number;
  uniqueUsers: number;
  avgDailyActive: number;
  activeDaysPerUser: number | null;
  frequency: { once: number; few: number; often: number };
  /** Pessoas ativas por hora do dia (0 a 23, Brasília). */
  byHour: number[];
  /** Mesmo tamanho, logo antes do período. null quando faltam dados para comparar. */
  previous: RetentionPrevious | null;
  flow: { stayed: number; lost: number; arrived: number } | null;
}

export interface RetentionPrevious {
  from: string;
  to: string;
  d1: ReturnRate;
  d7: ReturnRate;
  uniqueUsers: number;
  avgDailyActive: number;
  activeDaysPerUser: number | null;
  recoCtr: number | null;
  feedCtr: number | null;
}

/** Configuração de evento ("Pode fumar?" sim/não, "Estacionamento" texto) que quem cria evento pode responder. */
export interface EventType {
  /** Fica gravado nos eventos (SHOW, PARTY...): não muda depois de criado. */
  id: string;
  label: string;
  icon: string;
  active: boolean;
}

export interface EventTypeInput {
  label: string;
  icon: string;
  active: boolean;
}

export interface EventExtra {
  id: string;
  icon: string;
  label: string;
  type: 'YES_NO' | 'TEXT';
}

export interface EventExtraInput {
  icon: string;
  label: string;
  type: EventExtra['type'];
}

/** Gosto de rolê (Bares, Baladas...) que a pessoa escolhe no app. */
export interface Taste {
  id: string;
  icon: string;
  label: string;
  hint: string;
  keywords: string[];
  kinds: string[];
}

export interface TasteInput {
  icon: string;
  label: string;
  hint: string;
  keywords: string;
  kinds: string[];
}

/** Palavra do filtro: bloqueia a publicação ou só avisa a equipe. */
export type AlertWordMode = 'BLOCK' | 'ALERT';
export interface AlertWord {
  id: string;
  term: string;
  mode: AlertWordMode;
  createdAt: string;
}

export type ContentAlertKind = 'POST' | 'POST_COMMENT' | 'FEED_POST' | 'FEED_COMMENT';
/** Post ou comentário que caiu no filtro de palavras. */
export interface ContentAlert {
  id: string;
  kind: ContentAlertKind;
  contentId: string | null;
  postId: string | null;
  authorId: string;
  authorUsername: string | null;
  text: string;
  terms: string[];
  blocked: boolean;
  contentExists: boolean;
  createdAt: string;
  reviewedAt: string | null;
  reviewedById: string | null;
  reviewedByUsername: string | null;
}

/** Quem mais trouxe gente pelo convite (entraram = todos; confirmados = voltaram ao app em outro dia). */
export interface TopInviter {
  profile: { userId: string; username: string; displayName: string; avatarUrl: string | null };
  brought: number;
  confirmed: number;
}

export type PushPlatform = 'IOS' | 'ANDROID';
export type PushAudience = 'ALL' | 'USERS' | 'AREA' | 'INACTIVE';
/** Quem sumiu: sem abrir o app há pelo menos minDays (e no máximo maxDays); controlPct% fica de fora para comparar. */
export interface PushInactive {
  minDays: number;
  maxDays: number | null;
  controlPct: number;
}
/** Área da notificação por localização: município ou estado (IBGE), ou um círculo em volta de um ponto. */
export type PushArea = { kind: 'CITY' | 'STATE'; code: string; label: string } | { kind: 'RADIUS'; lat: number; lng: number; radiusKm: number; label: string };
export interface PushPreview {
  audience: PushAudience;
  people: number;
  withApp: number;
  devices: number;
  truncated: boolean;
  items: { id: string; username: string; displayName: string; platforms: PushPlatform[]; place: string | null; lastActiveAt?: string }[];
  /** Só em INACTIVE: quantas pessoas ficam de fora para comparar. */
  control?: number;
}
export interface AdminPushItem {
  id: string;
  title: string;
  body: string;
  url: string;
  audience: PushAudience;
  /** Só em USERS. */
  users: { id: string; username: string; displayName: string }[];
  /** Quantas pessoas na lista (USERS e AREA); null em ALL. */
  recipients: number | null;
  areaLabel: string | null;
  /** Só em INACTIVE. */
  inactive: { minDays: number; maxDays: number | null; control: number } | null;
  platforms: PushPlatform[];
  sendAt: string;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELED';
  createdAt: string;
  sentAt: string | null;
  total: number;
  delivered: number;
  failed: number;
  /** Pessoas que tocaram na notificação (cada uma conta uma vez). */
  opened: number;
}
export interface AdminPushDetail extends AdminPushItem {
  /** Pessoas com pelo menos um aparelho que recebeu (base da taxa de abertura). */
  reached: number;
  deliveries: { user: { id: string; username: string; displayName: string } | null; platform: PushPlatform; device: string | null; tokenTail: string; result: 'SENT' | 'GONE' | 'FAILED'; at: string; openedAt: string | null; returnedAt?: string | null }[];
  /** Só em INACTIVE já enviada. */
  comeback?: PushComeback;
}
export interface PushComebackGroup {
  people: number;
  returned: number;
  rate: number | null;
}
export interface PushComeback {
  sent: PushComebackGroup & { reached: number; viaPush: number; afterPush: number };
  control: PushComebackGroup | null;
  /** Pontos percentuais a mais de volta de quem recebeu sobre quem ficou de fora. */
  lift: number | null;
  people: { user: { id: string; username: string; displayName: string } | null; returnedAt: string; viaPush: boolean }[];
}
export interface AdminPushInput {
  title: string;
  body: string;
  url: string;
  audience: PushAudience;
  userIds: string[];
  areas: PushArea[];
  platforms: PushPlatform[];
  inactive?: PushInactive;
  sendAt?: string;
}

/** Quem decidiu a denúncia e a resposta enviada a quem denunciou (vem da auditoria). */
export interface ReportDecision {
  reportId: string;
  decidedBy: { id: string; username: string } | null;
  decidedAt: string | null;
  reply: { message: string; at: string; by: { id: string; username: string } | null } | null;
}

// ---------- Proteção judicial ----------

export type JudicialScope = 'PROFILE' | 'MESSAGES' | 'CONTENT' | 'ACCESS_LOGS';

export interface JudicialOverview {
  legalHold: { since: string; reason: string; by: string | null; byUsername: string | null } | null;
  accessLogs: { count: number; oldest: string | null; newest: string | null; retentionDays: number };
  accountDeleted: boolean;
  preservedMessages: number;
  scopes: { value: JudicialScope; label: string }[];
}

export interface JudicialExportInput {
  caseNumber: string;
  court: string;
  authority?: string;
  documentRef?: string;
  legalBasis?: string;
  reason: string;
  /** AAAA-MM-DD (horário de Brasília). */
  from: string;
  to: string;
  scopes: JudicialScope[];
}

export interface JudicialExportResult {
  filename: string;
  sha256: string;
  bytes: number;
  files: { name: string; sha256: string; bytes: number }[];
  zipBase64: string;
}

export interface PreservedAccount {
  userId: string;
  label: string | null;
  deletedAt: string;
  legalHold: boolean;
}

/** "Quem topa hoje?": dia da semana (0 = domingo) e hora cheia, no horário de Brasília. */
export interface NowNudgeSlot {
  day: number;
  hour: number;
}

export interface NowNudgeConfig {
  enabled: boolean;
  title: string;
  body: string;
  slots: NowNudgeSlot[];
  platforms: ('IOS' | 'ANDROID')[];
}

export interface NowNudgeRun {
  pushId: string;
  slot: string;
  at: string;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELED' | 'MISSING';
  delivered: number;
  reached: number;
  opened: number;
  turnedOn: number;
  counting: boolean;
}

export interface NowNudgeState {
  config: NowNudgeConfig;
  next: string | null;
  peaks: { weeks: number; activity: number[][]; nowOn: number[][]; suggested: NowNudgeSlot[]; fromData: boolean; truncated: boolean };
  runs: NowNudgeRun[];
}

/** Aviso de atualização ao abrir o app: por loja, a versão mais recente e a mínima (vazio = sem aviso). */
export interface PlatformVersion {
  latest: string | null;
  minimum: string | null;
}
export type AppVersionConfig = { ios: PlatformVersion; android: PlatformVersion };

/** Top 10 por nicho (gestão). */
export interface VenueTopRow {
  rank: number;
  venue: { id: string; name: string; address: string | null; category: string | null; lat: number; lng: number; coverUrl: string | null; logoUrl: string | null };
  rating: number;
  ratingCount: number;
  checkins: number;
  wishes: number;
  score: number;
}

export interface VenueTopView {
  public: boolean;
  /** Top 10 geral (todos os nichos juntos). */
  overall: VenueTopRow[];
  niches: { niche: { id: string; label: string }; venues: VenueTopRow[] }[];
}

/** Perfil de gosto de uma pessoa: tipo de local, gênero musical e locais (0 a 1, satura). */
export interface TasteProfileAxis {
  id: string;
  label: string;
  score: number;
  declared: boolean;
  searches: number;
  going: number;
}
export interface TasteProfileVenue {
  id: string;
  name: string;
  score: number;
  searches: number;
  confirmed: number;
  checkins: number;
  follows: boolean;
  wish: boolean;
}
export interface TasteProfile {
  venueTypes: TasteProfileAxis[];
  genres: TasteProfileAxis[];
  venues: TasteProfileVenue[];
  searches: number;
}

// ---------- Redes sociais (Instagram e LinkedIn da marca) ----------

export type SocialNetwork = 'INSTAGRAM' | 'LINKEDIN';
export type SocialAccountStatus = 'NOT_CONFIGURED' | 'DISCONNECTED' | 'CONNECTED' | 'EXPIRED';

export interface SocialAccount {
  network: SocialNetwork;
  status: SocialAccountStatus;
  name: string | null;
  handle: string | null;
  profileUrl: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
  warning: string | null;
}

export type SocialPostStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHING' | 'PUBLISHED' | 'PARTIAL' | 'FAILED';

export interface SocialPostResult {
  status: 'PUBLISHED' | 'FAILED';
  externalId: string | null;
  url: string | null;
  error: string | null;
  at: string;
}

export interface SocialPost {
  id: string;
  text: string;
  link: string | null;
  altText: string | null;
  hasImage: boolean;
  imagePath: string | null;
  networks: SocialNetwork[];
  status: SocialPostStatus;
  scheduledAt: string | null;
  results: Partial<Record<SocialNetwork, SocialPostResult>>;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface SocialPostInput {
  text: string;
  link: string;
  altText: string;
  /** data URL JPEG nova, `null` para tirar, ausente para manter. */
  image?: string | null;
  networks: SocialNetwork[];
  action: 'DRAFT' | 'SCHEDULE' | 'PUBLISH';
  scheduledAt?: string;
}

/** Análise das lojas (GET /admin/stores). Cada bloco: pronto, desligado (falta credencial) ou com erro. */
export type StorePiece<T> = { state: 'ok'; data: T } | { state: 'off'; need: string } | { state: 'error'; error: string };

export interface StoreReview {
  id: string;
  store: 'APPLE' | 'GOOGLE';
  rating: number;
  title: string | null;
  text: string;
  author: string | null;
  at: string;
  version: string | null;
  where: string | null;
  replied: boolean;
}

export interface StoreReport {
  days: number;
  from: string;
  to: string;
  generatedAt: string;
  apple: {
    listing: StorePiece<{ rating: number | null; ratingCount: number; ratingCurrentVersion: number | null; ratingCountCurrentVersion: number | null; version: string | null; versionDate: string | null; url: string | null }>;
    reviews: StorePiece<StoreReview[]>;
    downloads: StorePiece<{ daily: { day: string; downloads: number | null; redownloads: number | null; updates: number | null }[]; byCountry: { country: string; downloads: number }[] }>;
  };
  google: {
    reviews: StorePiece<StoreReview[]>;
    installs: StorePiece<{ daily: { day: string; installs: number | null; uninstalls: number | null; updates: number | null; activeDevices: number | null; rating: number | null }[]; rating: number | null; activeDevices: number | null }>;
    vitals: StorePiece<{ daily: { day: string; crashRate: number | null; anrRate: number | null }[]; crashRate: number | null; anrRate: number | null; crashLimit: number; anrLimit: number }>;
  };
  app: StorePiece<{ day: string; iosSignups: number; androidSignups: number; iosUsers: number; androidUsers: number }[]>;
}

/** Velocidade dos sites (igual ao PageSpeed Insights). Espelha `core/site-speed.ts` da API. */
export type SpeedStrategy = 'mobile' | 'desktop';
export type SpeedScoreId = 'performance' | 'accessibility' | 'bestPractices' | 'seo';
export type SpeedScores = Record<SpeedScoreId, number | null>;
export type LabMetricId = 'FCP' | 'LCP' | 'TBT' | 'CLS' | 'SI';
export type FieldMetricId = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
export type FieldCategory = 'FAST' | 'AVERAGE' | 'SLOW';
export interface SpeedResult {
  finalUrl: string;
  fetchedAt: string;
  lighthouseVersion: string | null;
  scores: SpeedScores;
  metrics: { id: LabMetricId; value: number | null; display: string | null; score: number | null }[];
  field: { category: FieldCategory | null; scope: 'page' | 'origin'; metrics: { id: FieldMetricId; p75: number; category: FieldCategory }[] } | null;
  opportunities: { id: string; title: string; display: string | null; savingsMs: number; score: number | null }[];
  screenshot: string | null;
}
export interface SpeedHistoryPoint {
  at: string;
  scores: SpeedScores;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
}
export interface SpeedRunState {
  last: SpeedResult | null;
  error: { at: string; message: string } | null;
  history: SpeedHistoryPoint[];
}
export interface SpeedSite {
  id: string;
  name: string;
  url: string;
}
export interface SpeedSiteView extends SpeedSite {
  runs: Record<SpeedStrategy, SpeedRunState>;
}
export interface SiteSpeedReport {
  sites: SpeedSiteView[];
  keyConfigured: boolean;
}

export interface VisitTotals {
  views: number;
  sessions: number;
}

/** Gestão > Acessos e cadastros: acessos do site (contagem anônima) e contas novas no app, contra o período anterior. */
export interface GrowthReport {
  sites: { key: string; label: string }[];
  site: string;
  days: number;
  from: string;
  to: string;
  previousFrom: string;
  trackingSince: string | null;
  visits: { current: VisitTotals; previous: VisitTotals; previousIncomplete: boolean; daily: ({ day: string } & VisitTotals)[] };
  topPages: ({ key: string } & VisitTotals)[];
  topSources: ({ key: string } & VisitTotals)[];
  signups: { current: number; previous: number; daily: { day: string; count: number }[] };
}

/** Blog do site (Gestão > Blog do site). */
export interface BlogSource {
  name: string;
  feedUrl: string;
  kind?: 'SITE' | 'NEWSLETTER';
}

export interface BlogCollectState {
  at: string;
  found: number;
  added: number;
  removed: number;
  total: number;
  failures: { source: string; error: string }[];
}

export interface BlogNewsItem {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  summary: string;
  kind?: 'SITE' | 'NEWSLETTER';
  collectedAt?: string;
}

export interface BlogPostSource {
  title: string;
  url: string;
  source: string;
  publishedAt?: string | null;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  html: string;
  sources: BlogPostSource[];
  angle: string | null;
  status: 'SUGGESTED' | 'DRAFT' | 'PUBLISHED' | 'DISCARDED';
  pitch: string | null;
  snoozedUntil: string | null;
  aiModel: string | null;
  words: number;
  url: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export type BlogSiteUpdate = 'REQUESTED' | 'NOT_CONFIGURED' | 'FAILED' | 'NONE';

export interface BlogOverview {
  available: boolean;
  writer: { model: string } | null;
  siteRebuild: boolean;
  siteUrl: string | null;
  sources: BlogSource[];
  collect: BlogCollectState | null;
  collectEveryHours: number;
  keepDays: number;
  limits: { titleMin: number; titleMax: number; summaryMin: number; summaryMax: number; bodyMin: number; bodyMax: number; angleMin: number; angleMax: number; notesMax: number };
}

export interface BlogPostInput {
  title: string;
  summary: string;
  body: string;
  slug?: string;
  sources?: BlogPostSource[];
}

/** Gestão > Enquetes: a enquete do dia no feed. */
export interface FeedPollRow {
  id: string;
  question: string;
  status: 'TODAY' | 'QUEUED' | 'PAST';
  /** Dia em que saiu ou, na fila, o previsto (AAAA-MM-DD). */
  day: string;
  options: { id: string; label: string; votes: number }[];
  votes: number;
  follows: number;
  friendships: number;
}

export interface FeedPollsState {
  today: string;
  polls: FeedPollRow[];
  friendships: { total: number; last7Days: number; recent: { pollId: string; question: string; at: string; people: [string, string] }[] };
}
