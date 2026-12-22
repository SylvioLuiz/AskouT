import type { VenueDetails } from './discovery.ts';
// Formatos que a API devolve (ver apps/api/src/core). Só tipos: nada aqui roda.

export type Role = 'USER' | 'VENUE_OWNER' | 'ADMIN';

export interface PublicProfile {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isPrivate: boolean;
}

export interface Profile extends PublicProfile {
  bio: string | null;
}

export type RelationState = 'NONE' | 'PENDING' | 'ACCEPTED';

export interface Relationship {
  isSelf: boolean;
  /** O visitante segue este perfil? */
  following: RelationState;
  /** Este perfil segue o visitante? PENDING = pediu para seguir e espera aprovação. */
  followsYou: RelationState;
  isFriend: boolean;
  blockedByViewer: boolean;
  /** Mensagem para este perfil: DIRECT (caixa de conversas), REQUEST (vira solicitação) ou NONE (precisa seguir). Servidor antigo não manda. */
  message?: MessageDelivery;
}

export type MessageDelivery = 'DIRECT' | 'REQUEST' | 'NONE';
/** Conversa pela página de um local: quem escreveu (CUSTOMER) vê o local; o dono (OWNER) vê a pessoa e por qual local ela escreveu. */
export interface VenueChat {
  id: string;
  name: string;
  logoUrl: string | null;
  role: 'CUSTOMER' | 'OWNER';
}
/** Solicitação de mensagem pendente: INCOMING = alguém que você não segue escreveu; OUTGOING = você escreveu e espera aceitarem. */
export type MessageRequestRole = 'INCOMING' | 'OUTGOING' | null;

export interface ProfileView {
  profile: Profile;
  counts: { followers: number; following: number; events: number };
  relationship: Relationship;
  canViewContent: boolean;
  /** Selo de quem trouxe amigos: quantos, ou null sem selo (não alcançou ou escondeu). Ausente em versões antigas da API. */
  referralBadge?: number | null;
  /** Selos do perfil. No próprio perfil vêm também os escondidos (`hidden`). Ausente em versões antigas da API. */
  badges?: ProfileBadge[];
}

export type BadgeId = 'REFERRAL' | 'ORGANIZER' | 'REGULAR' | 'NOW' | 'EXPLORER' | 'NIGHT_OWL' | 'LOCAL' | 'PHOTOGRAPHER' | 'RACE_WINNER' | 'RACE_LATE';

export interface ProfileBadge {
  id: BadgeId;
  /** Amigos (REFERRAL), eventos (ORGANIZER, REGULAR, NIGHT_OWL e LOCAL), pessoas (NOW), locais (EXPLORER) ou rolês com fotos (PHOTOGRAPHER). */
  count: number;
  /** Mínimo para ganhar o selo. */
  threshold: number;
  hidden: boolean;
}

/** Convite com contagem: quem entrou pelo seu link e o progresso do selo. */
export interface ReferralOverview {
  brought: number;
  confirmed: number;
  badgeThreshold: number;
  badgeEarned: boolean;
  badgeHidden: boolean;
  people: { profile: PublicProfile; joinedAt: string; confirmed: boolean }[];
}

export interface SessionUser {
  id: string;
  email: string;
  role: Role;
  profile: PublicProfile;
  /** Já passou pelo tutorial inicial (guardado na conta). Ausente em versões antigas da API. */
  onboarded?: boolean;
  /**
   * Conta criada agora pelo Google/Apple: falta escolher o nome de usuário e informar a data de nascimento.
   * Enquanto for true, o app só mostra a etapa "Complete seu cadastro" (mesmo depois de sair e entrar de novo).
   */
  profilePending?: boolean;
  /** Gostos de rolê guardados na conta (ids de THEMES). Vazio = gosta de tudo. Ausente em versões antigas da API. */
  tastes?: string[];
  /** Gêneros musicais escolhidos no cadastro (ids de MUSIC_GENRES). Vazio = gosta de tudo. */
  musicGenres?: string[];
}

/** Conta do Google ou da Apple ligada ao perfil. */
export interface LinkedAccount {
  provider: SocialProviderId;
  linkedAt: string;
}

export interface LinkedAccounts {
  items: LinkedAccount[];
  /** false = conta criada pelo Google/Apple sem senha: a última conta ligada só sai depois de criar uma senha. */
  hasPassword: boolean;
}

export interface UsernameCheck {
  username: string;
  available: boolean;
  problem?: string;
}

export interface AuthResult {
  user: SessionUser;
  token: string;
}

/** Senha (ou Google/Apple) conferida, mas a conta tem verificação em duas etapas: falta o código do app autenticador. */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
  expiresInSeconds: number;
}

export interface MfaStatus {
  enabled: boolean;
  pendingSetup: boolean;
  recoveryCodesLeft: number;
}

export interface MfaSetup {
  secret: string;
  otpauthUrl: string;
  issuer: string;
  account: string;
}

export type SocialProviderId = 'GOOGLE' | 'APPLE';

export interface SocialProvider {
  provider: SocialProviderId;
  /** ID público do aplicativo na plataforma. */
  clientId: string;
  /** Google: cliente nativo do iPhone, quando configurado na API. */
  iosClientId?: string;
}

/** A conta da plataforma é nova: falta escolher o nome de usuário. */
export interface SocialNeedsProfile {
  needsProfile: true;
  suggestedUsername: string;
  displayName: string;
}

export interface PasswordResetStarted {
  expiresInMinutes: number;
  resendAvailableAt: string;
}

export interface SignupStarted {
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
}

export interface FollowedVenue {
  id: string;
  name: string;
  category: string | null;
  address: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
}

export interface FollowedVenuesPage {
  items: FollowedVenue[];
  total: number;
  limit: number;
  offset: number;
}

export interface ConnectionsPage {
  items: PublicProfile[];
  total: number;
  limit: number;
  offset: number;
}

export interface PageRequest {
  limit?: number;
  offset?: number;
}

/** Situação da data de nascimento da própria pessoa (libera o Flash a maiores de 18 anos). */
export interface AgeStatus {
  declared: boolean;
  adult: boolean;
  birthDate: string | null;
  /** Consta como menor de 18 anos: não dá para corrigir por aqui, só pelo suporte. */
  locked: boolean;
}

/** Versão dos Termos que a pessoa aceitou. `upToDate: false` pede um novo aceite. */
export interface TermsStatus {
  currentVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  upToDate: boolean;
}

export interface SignupInput {
  email: string;
  username: string;
  displayName?: string;
  password: string;
  birthDate: string;
  acceptTerms: true;
  /** Opcional: aceita receber novidades por e-mail. */
  marketingEmail?: boolean;
}

/** Usos opcionais dos dados que a pessoa liga e desliga. */
export type ConsentPurpose = 'MARKETING_EMAIL' | 'MARKETING_PUSH';

export interface ConsentStatus {
  terms: { currentVersion: string; acceptedVersion: string | null; acceptedAt: string | null };
  consents: { purpose: ConsentPurpose; granted: boolean; updatedAt: string | null }[];
  history: { purpose: ConsentPurpose; granted: boolean; source: 'SIGNUP' | 'SETTINGS'; at: string }[];
}

export interface ProfilePatch {
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
}

// ---------- Agenda ----------

export type SlotState = 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE';

export interface Slot {
  id: string;
  /** Instantes ISO 8601 em UTC. */
  start: string;
  end: string;
  state: SlotState;
}

export interface SlotInput {
  start: string;
  end: string;
  state: SlotState;
}

export interface FriendAvailability {
  profile: PublicProfile;
  slots: Slot[];
}

export type CompatibilityLevel = 'green' | 'orange' | 'red' | 'awaiting';
export type ParticipantStatus = 'available' | 'partial' | 'unavailable' | 'unknown';

export interface Compatibility {
  start: string;
  end: string;
  level: CompatibilityLevel;
  counts: { total: number; available: number; partial: number; unavailable: number; unknown: number };
  participants: { profile: PublicProfile; status: ParticipantStatus; isMe: boolean }[];
}

export interface BestDatesInput {
  friendIds: string[];
  fromDate: string;
  toDate: string;
  durationMinutes: number;
  earliestStart: string;
  latestStart: string;
  timeZone: string;
  limit: number;
}

// ---------- Flash ----------

/** Escolhas minhas sobre o Flash entre mim e uma pessoa. */
/** Ocultação de stories com uma pessoa (mesma ideia do Flash). */
export interface StoryVisibility {
  /** Eu não vejo os stories dela. */
  hideTheirs: boolean;
  /** Ela não vê os meus stories. */
  hideMine: boolean;
}

/** Lista de transmissão do NOW: amigos que recebem um aviso extra, com mensagem, de que você está disponível. */
export interface FlashBroadcastList {
  id: string;
  name: string;
  members: PublicProfile[];
  lastSentAt: string | null;
  /** Até quando não dá para avisar a lista de novo (null: já pode). */
  cooldownUntil: string | null;
}

export interface FlashVisibility {
  /** Eu não vejo o Flash dela. */
  hideTheirs: boolean;
  /** Ela não me vê disponível no Flash. */
  hideMine: boolean;
}

export interface FlashStatus {
  active: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  note: string | null;
}

export type InviteDirection = 'SENT' | 'RECEIVED' | 'MATCHED';

/** Algo que você já aceitou e bate com o horário do convite do NOW recebido. */
export interface FlashInviteConflict {
  kind: 'NOW' | 'MEETUP';
  title: string | null;
  /** Com quem; nulo quando você mesmo organiza. */
  withName: string | null;
  startsAt: string;
  endsAt: string;
}

export interface FlashInvite {
  id: string;
  direction: InviteDirection;
  other: PublicProfile;
  createdAt: string;
  expiresAt: string;
  /** Só nos recebidos: compromissos já aceitos no mesmo horário. */
  conflicts?: FlashInviteConflict[];
  /** Lugar que quem convidou já sugeriu: vira sugestão na conversa quando o convite é aceito. */
  place?: SuggestionCard;
  /** Encontro em grupo: o id do encontro e quem já está nele (sem você). Ausente no encontro de dois. */
  meet?: { id: string; members: PublicProfile[] };
}

/** Ordem de "Livres agora": quem está mais perto ou com quem você mais interage. */
export type AvailableOrder = 'near' | 'interaction';

export interface AvailableList {
  items: AvailableFriend[];
  order: AvailableOrder;
  /** Você ligou o NOW com localização (dá para ordenar por distância). */
  nearAvailable: boolean;
}

export interface AvailableFriend {
  profile: PublicProfile;
  note: string | null;
  expiresAt: string;
  /** Convite aberto com essa pessoa. A lista nunca traz localização. */
  invite: { id: string; direction: InviteDirection } | null;
  /** Distância e tempo aproximados (regiões de ~1 km). Nulo se algum dos dois ligou o NOW sem localização. */
  approx?: ApproxTrip | null;
  /** Ponto aproximado para o mapa (grade de ~3 km). Nulo se a pessoa ligou o NOW sem localização. */
  point?: { lat: number; lng: number } | null;
}

/** "~3 km · 15 min de carro": arredondado de propósito pelo servidor. */
export interface ApproxTrip {
  /** Quilômetros inteiros; 0 quer dizer "menos de 1 km". */
  km: number;
  /** Minutos, de 5 em 5. */
  minutes: number;
  mode: 'walk' | 'car';
}

export interface FlashInvites {
  received: FlashInvite[];
  sent: FlashInvite[];
  matches: FlashInvite[];
}

export interface FlashPosition {
  lat: number;
  lng: number;
  accuracyM: number | null;
  updatedAt: string;
  stale: boolean;
}

export interface FlashMatch {
  inviteId: string;
  other: PublicProfile;
  expiresAt: string;
  /** Quando o convite foi aceito: sugestões e aceites de antes na conversa são de encontros anteriores. */
  startedAt?: string;
  /** Relógio do servidor no momento da resposta. */
  now: string;
  me: FlashPosition | null;
  them: FlashPosition | null;
  /** Conversa 1:1 dos dois, criada ao aceitar. */
  conversationId: string;
  /** Lugar que um dos dois escolheu no mapa; nulo enquanto ninguém escolheu. */
  destination: { name: string; lat: number; lng: number; chosenByMe: boolean; chosenAt: string } | null;
  /** Você escolheu mostrar só a sua posição aproximada (~1 km). */
  meApprox?: boolean;
  /** A outra pessoa só mostra a posição aproximada (~1 km). */
  themApprox?: boolean;
  /** Você liberou a outra pessoa a acompanhar a sua chegada nas notificações do celular. */
  meArrival?: boolean;
  /** A outra pessoa liberou você a acompanhar a chegada dela. */
  themArrival?: boolean;
  /** Hora do encontro ("consigo chegar às…"). `confirmed`: o outro topou; sem resposta, a hora vale do mesmo jeito. */
  meetAt?: { at: string; byMe: boolean; confirmed: boolean } | null;
  /** Todos os outros do encontro, na ordem em que entraram (no encontro de dois, só `other`). Ausente em servidores antigos. */
  members?: FlashMeetMember[];
  /** Quem foi chamado para o encontro e ainda não respondeu (ou espera aprovação). */
  pending?: FlashMeetPending[];
  /** Você começou o encontro: decide se pede aprovação para entrar. */
  startedByMe?: boolean;
  /** Quem começou pediu que todos aprovem antes de alguém novo ser chamado. */
  requireApproval?: boolean;
  /** Ainda cabe mais gente (até 8, contando quem foi chamado). */
  canInvite?: boolean;
}

export interface FlashMeetMember {
  profile: PublicProfile;
  position: FlashPosition | null;
  approx: boolean;
  arrival: boolean;
}

export interface FlashMeetPending {
  inviteId: string;
  profile: PublicProfile;
  invitedByMe: boolean;
  invitedByName: string;
  expiresAt: string;
  awaitingApproval: boolean;
  needsMyApproval: boolean;
}

/** Rota de cada um até o lugar escolhido. `line` nulo: sem trajeto, o mapa desenha uma linha reta. */
export interface FlashLeg {
  distanceM: number;
  durationS: number;
  /** Pontos do trajeto como [lng, lat]. */
  line: [number, number][] | null;
}

export interface FlashRoutes {
  mode: 'foot' | 'driving';
  me: FlashLeg | null;
  them: FlashLeg | null;
}

// ---------- Conversas e sugestões ----------

/** Cartão de sugestão de lugar ou evento, enviado numa conversa. Nunca traz a posição de ninguém. */
export interface SuggestionCard {
  source: 'EVENT' | 'OSM' | 'GOOGLE' | 'PLACE';
  title: string;
  venueName: string;
  lat: number;
  lng: number;
  startsAt: string | null;
  endsAt: string | null;
  /** Dado de exemplo para teste, nunca um evento real. */
  sample: boolean;
  externalId: string;
}

export interface MeetupView {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  organizer: PublicProfile;
  /** ID oculto do evento de origem: o mesmo evento tem sempre o mesmo ID, mesmo com o nome mudado. */
  eventRef: string | null;
  event: {
    id: string;
    venueId: string;
    venueName: string;
    address: string | null;
    kind: EventKind;
    imageUrl: string | null;
    isFree: boolean;
    sample: boolean;
    lat: number;
    lng: number;
  } | null;
  conversationId: string;
  isGroup: boolean;
  groupName: string | null;
  confirmedCount: number;
  invitedCount: number;
  declinedCount: number;
  myStatus: 'ORGANIZER' | 'INVITED' | 'CONFIRMED' | 'DECLINED' | null;
  status: 'ACTIVE' | 'CANCELLED';
  /** Quem organiza pode editar o nome, convidar e cancelar enquanto o encontro não acabou. */
  canManage: boolean;
}

export type NotificationType = 'MESSAGE' | 'MEETUP_INVITE' | 'MEETUP_ACCEPTED' | 'MEETUP_CANCELLED' | 'GROUP_REMOVED' | 'FOLLOW_REQUEST' | 'FOLLOW_ACCEPTED' | 'FOLLOW_NEW' | 'FLASH_INVITE' | 'POST_TAG' | 'POST_LIKE' | 'POST_COMMENT' | 'VENUE_CLAIM' | 'EVENT_REMINDER' | 'VENUE_CALENDAR' | 'VENUE_EVENT' | 'FEED_PENDING' | 'FEED_APPROVED' | 'FEED_REJECTED' | 'FEED_COMMENT' | 'FEED_MENTION' | 'FEED_REACTION' | 'FEED_NOTICE' | 'FEED_NEW_POST' | 'VENUE_TEAM' | 'ALBUM_SUMMARY' | 'GUEST_LIST' | 'EVENT_ADMIN' | 'EVENT_UPDATE' | 'REPORT_REPLY' | 'WISH_MATCH' | 'WHO_WAS_THERE';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Caminho dentro do app. */
  url: string;
  read: boolean;
  createdAt: string;
  /** Quem causou o aviso (seguiu, curtiu, convidou...). Nulo em avisos do sistema e nos antigos. */
  actor?: { userId: string; username: string; avatarUrl: string | null } | null;
  /** Post ou evento da marcação (só em POST_TAG): a tela mostra Aceitar/Recusar no próprio aviso. */
  postId?: string | null;
  /** Só em "fulano ligou o NOW": de quando a quando o NOW da pessoa ficou ligado (ISO). Nulo nos antigos. */
  nowPeriod?: { from: string; until: string } | null;
}

export interface NotificationList {
  items: NotificationItem[];
  unread: number;
}

/** Resultado do aviso de teste: quantos aparelhos a pessoa tem e quantos o serviço (Apple, Google, navegador) aceitou. */
export interface PushTestResult {
  devices: number;
  sent: number;
  failed: number;
  removed: number;
  byKind: Record<'ios' | 'android' | 'web', { sent: number; failed: number }>;
}

/** Chips da tela de notificações. O servidor filtra (`GET /notifications?category=`); `all` não filtra. */
export type NotificationCategory = 'all' | 'mentions' | 'comments' | 'likes' | 'follows' | 'invites' | 'events' | 'messages';

/** Resumo de um evento (cartão na conversa, grade do perfil). */
export interface EventCard {
  id: string;
  title: string;
  kind: EventKind;
  isFree: boolean;
  imageUrl: string | null;
  venueId: string;
  venueName: string;
  /** Nulo em evento de pessoa cuja data ainda vai ser decidida numa votação. */
  startsAt: string | null;
  endsAt: string | null;
  sample: boolean;
  /** Cancelado por quem organiza (só vem quando está). */
  cancelled?: boolean;
  /** Nos cartões da conversa: você já confirmou presença neste evento. */
  going?: boolean;
}

/** De onde o evento veio para a dona do perfil: criou, foi convidada ou é público (entrou por conta própria). */
export type EventOrigin = 'CREATED' | 'ADMIN' | 'INVITED' | 'PUBLIC';

export interface PostedEvent extends EventCard {
  postedAt: string;
  origin?: EventOrigin;
}

/** Evento em que a pessoa confirmou presença (abas Eventos e Participa do perfil). */
export interface AttendedEvent extends EventCard {
  attendedAt: string;
  /** Evento privado criado por uma pessoa (só aparece para quem tem acesso a ele). */
  private?: boolean;  origin?: EventOrigin;
}

export interface AttendedEventsPage {
  items: AttendedEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface PostedEventsPage {
  items: PostedEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface SharedLink {
  messageId: string;
  url: string;
  senderName: string;
  mine: boolean;
  createdAt: string;
}

export interface SharedMedia {
  messageId: string;
  kind: 'IMAGE' | 'VIDEO';
  senderName: string;
  mine: boolean;
  createdAt: string;
}

export interface SharedVoice {
  messageId: string;
  durationMs: number;
  senderName: string;
  mine: boolean;
  createdAt: string;
}

/** Informações da conversa: quem é, encontros, links e mensagens de voz. */
export interface SharedView {
  type: 'DIRECT' | 'GROUP';
  other: PublicProfile | null;
  name: string | null;
  imageUrl: string | null;
  meetups: MeetupView[];
  links: SharedLink[];
  voice: SharedVoice[];
  media: SharedMedia[];
}

export interface GroupEventInfo {
  id: string;
  title: string;
  coverUrl: string | null;
  /** Foto do post que é a capa: só para quem criou o evento (para trocar junto com a foto do grupo). */
  coverImageId: string | null;
  canEditCover: boolean;
}

export interface GroupDetails {
  id: string;
  name: string;
  ownerId: string;
  /** Foto do grupo ou, sem foto própria, a capa do evento do grupo. */
  imageUrl: string | null;
  /** O grupo tem foto própria (não é a capa do evento). Ausente em servidores antigos. */
  ownImage?: boolean;
  /** Evento do grupo (o da votação de data ou o do encontro). */
  event?: GroupEventInfo | null;
  members: { profile: PublicProfile; role: 'OWNER' | 'ADMIN' | 'MEMBER'; follow: 'NONE' | 'PENDING' | 'FOLLOWING' }[];
  /** Você é dono ou administrador: pode editar nome e foto e remover pessoas. */
  canManage: boolean;
  meetups: MeetupView[];
  mediaAvailable: true;
  /** Grupo de amigos: pessoas entram por convite aceito e há eventos do grupo. */
  community?: boolean;
}

export interface ChatReply {
  id: string;
  senderName: string;
  mine: boolean;
  kind: ChatMessage['kind'];
  preview: string;
  deleted: boolean;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  mine: boolean;
  /** Quem reagiu com este emoji (você primeiro, se reagiu). */
  people: { userId: string; name: string }[];
}

/** Outra pessoa da conversa e até quando ela leu. */
export interface ChatMemberRead {
  profile: PublicProfile;
  readAt: string | null;
}

/** Cartão de perfil compartilhado numa conversa. */
export interface SharedProfileCard {
  profile: PublicProfile | null;
  /** Você pode ver o conteúdo: perfil público, é você, ou você segue com pedido aceito. */
  canView: boolean;
  following: 'NONE' | 'PENDING' | 'ACCEPTED' | 'SELF';
}

/** Cartão de um local compartilhado na conversa. */
export interface ChatVenueCard {
  id: string;
  name: string;
  category: string | null;
  address: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  mine: boolean;
  /** Nome de quem enviou; só em grupo. */
  senderName: string | null;
  /** FILE: documento (PDF, Word...); o nome do arquivo vem em `body`. */
  kind: 'TEXT' | 'SUGGESTION' | 'MEETUP' | 'SYSTEM' | 'EVENT' | 'AUDIO' | 'IMAGE' | 'VIDEO' | 'FILE';
  body: string;
  suggestion: SuggestionCard | null;
  /** Mensagem de voz (kind AUDIO): só a duração; o áudio é baixado ao tocar. */
  /** `played`: na sua mensagem, alguém já ouviu; na dos outros, você já ouviu. */
  /** `waveform`: onda sonora (48 números de 0 a 100); áudios antigos não têm. */
  audio: { durationMs: number; played?: boolean; waveform?: number[] } | null;
  /** GIF (Giphy): mensagem de texto com este anexo. */
  gif?: CommentGif | null;
  /** Story respondido ou reagido (anexado à mensagem). */
  storyId?: string | null;
  /** O story respondido, enquanto ainda está no ar (null quando acabou: aí não aparece). */
  story?: MessageStory | null;
  /** Perfil compartilhado: o cartão já vem com as regras de quem vê. `profile` nulo = indisponível (bloqueio ou conta suspensa). */
  sharedProfile?: SharedProfileCard | null;
  /** Apagada por quem enviou: no lugar do conteúdo aparece "Mensagem apagada". */
  deleted: boolean;
  /** Mensagem a que esta responde. */
  replyTo: ChatReply | null;
  reactions: ChatReaction[];
  /** Evento compartilhado (kind EVENT). */
  event: EventCard | null;
  /** Local compartilhado: texto com o link da página do local; aparece o cartão que abre a página no app. */
  venue?: ChatVenueCard | null;
  /** Cartão do encontro (kind MEETUP). */
  meetup: MeetupView | null;
  /** Resposta de quem recebeu o cartão. */
  response: 'ACCEPTED' | 'DECLINED' | 'CANCELED' | null;
  respondedAt: string | null;
  /** Distância em linha reta do lugar até cada um, só durante o encontro Flash. */
  distances: { meM: number; themM: number } | null;
  createdAt: string;
}

export interface ConversationItem {
  id: string;
  type: 'DIRECT' | 'GROUP';
  /** Na conversa 1 a 1, a outra pessoa; no grupo, nulo. */
  other: PublicProfile | null;
  name: string | null;
  imageUrl: string | null;
  memberCount: number;
  lastMessage: ChatMessage | null;
  unread: number;
  canSend: boolean;
  /** Servidor antigo não manda. */
  request?: MessageRequestRole;
  /** Conversa pela página de um local (nula nas outras; servidor antigo não manda). */
  venue?: VenueChat | null;
  pinned: boolean;
  muted: boolean;
  /** Arquivada (só para você): fica em "Arquivadas", fora da lista principal. Servidor antigo não manda. */
  archived?: boolean;
  /** Você saiu do grupo (ou ele foi excluído): só leitura, até excluir a conversa. Servidor antigo não manda. */
  left?: boolean;
  /** Grupo de amigos (entra por convite aceito e tem eventos do grupo). */
  community?: boolean;
}

export interface ChatView {
  id: string;
  type: 'DIRECT' | 'GROUP';
  other: PublicProfile | null;
  name: string | null;
  imageUrl: string | null;
  isOwner: boolean;
  memberCount: number;
  canSend: boolean;
  /** Servidor antigo não manda. */
  request?: MessageRequestRole;
  /** Conversa pela página de um local (nula nas outras; servidor antigo não manda). */
  venue?: VenueChat | null;
  pinned: boolean;
  muted: boolean;
  /** Cor escolhida para a conversa (só para você); nula = cor padrão do app. Servidor antigo não manda. */
  color?: string | null;
  /** Nomes de quem está digitando agora. */
  typing: string[];
  /** As outras pessoas da conversa, com até quando leram (para o "Visto" e as fotos ao lado dos balões). */
  members: ChatMemberRead[];
  /** Até quando você tinha lido antes de abrir (só na primeira página): a divisória "Mensagens novas" vem depois. */
  myReadAt?: string | null;
  /** Relógio do servidor. */
  now: string;
  messages: ChatMessage[];
  hasMore: boolean;
  /** Você saiu do grupo (ou ele foi excluído): só leitura, até excluir a conversa. */
  left?: boolean;
  /** Grupo de amigos (entra por convite aceito e tem eventos do grupo). */
  community?: boolean;
}

/** Convite que você recebeu para um grupo de amigos. */
export interface CommunityInvite {
  conversationId: string;
  name: string;
  imageUrl: string | null;
  memberCount: number;
  invitedBy: PublicProfile | null;
  createdAt: string;
}

/** Grupo de amigos de que você faz parte. */
export interface CommunitySummary {
  conversationId: string;
  name: string;
  imageUrl: string | null;
  memberCount: number;
  canManage: boolean;
  nextEvent: EventCard | null;
  streak: GroupStreak;
}

/** Semanas seguidas em que o grupo de amigos saiu junto (segunda a domingo). */
export interface GroupStreak {
  /** Semanas seguidas com rolê, contando a atual se já teve. */
  weeks: number;
  /** Já teve rolê nesta semana. */
  thisWeek: boolean;
  /** Tem sequência, mas ainda não saíram nesta semana e não tem rolê marcado até domingo. */
  atRisk: boolean;
}

/** Página do grupo de amigos: eventos e, para quem administra, os convites pendentes. */
export interface CommunityDetails {
  conversationId: string;
  name: string;
  imageUrl: string | null;
  memberCount: number;
  canManage: boolean;
  pending: { user: PublicProfile; invitedBy: PublicProfile | null; shareHistory: boolean; createdAt: string }[];
  events: EventCard[];
  pastEvents: EventCard[];
  streak: GroupStreak;
}

export interface SuggestionItem {
  key: string;
  /** PLACE: local do AskouT, só nos lugares já sugeridos no chat. */
  source: 'EVENT' | 'OSM' | 'GOOGLE' | 'PLACE';
  title: string;
  /** Só em evento do AskouT. */
  venueId?: string;
  venueName: string;
  category: string | null;
  startsAt: string | null;
  endsAt: string | null;
  sample: boolean;
  lat: number;
  lng: number;
  /** Nota e avaliações do Google (só quando a fonte é o Google). */
  rating: number | null;
  ratingCount: number | null;
  /** Caminho assinado da foto, relativo à API. */
  photoPath: string | null;
  photoAuthor: string | null;
  mapsUri: string | null;
  distanceFromMeM: number;
  distanceFromThemM: number;
  distanceFromMidM: number;
}

export interface Suggestions {
  reason: 'TOO_FAR' | null;
  radiusM: number;
  placesAvailable: boolean;
  items: SuggestionItem[];
}

// ---------- Explorar ----------

/** Id do tipo de evento no catálogo da gestão (SHOW, NIGHT, PARTY... ou o id de um tipo cadastrado). Ver lib/event-types.ts. */
export type EventKind = string;

/** Evento em que você confirmou presença ("Eu vou"), no formato curto da agenda. */
export interface GoingEvent {
  id: string;
  source: 'PLACE' | 'USER';
  title: string;
  startsAt: string;
  endsAt: string;
  venueName: string | null;
}

/** Outra data do mesmo evento no mesmo lugar. */
export interface EventDateRef {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

export interface ExploreEvent {
  id: string;
  /** Cancelado por quem organiza (só vem quando está). */
  cancelled?: boolean;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  kind: EventKind;
  isFree: boolean;
  imageUrl: string | null;
  tags: string[];
  /** Dado de exemplo para teste, nunca um evento real. */
  sample: boolean;
  venue: { id: string; name: string; address: string | null; category: string | null; lat: number; lng: number; logoUrl: string | null };
  distanceM: number | null;
  /** Você já postou este evento no seu perfil. */
  postedByMe?: boolean;
  /** Pessoas com presença confirmada (só no filtro "Bombando"). */
  goingCount?: number;
  /** Anúncio pago pelo responsável do local. Sempre mostrar “Patrocinado”. */
  sponsored?: boolean;
  /** Evento público criado por uma pessoa: quem criou. Sem isto, o evento é de um local. */
  author?: { userId: string; username: string; displayName: string; avatarUrl: string | null };
  /** Acontece todo dia no mesmo horário entre `from` e `until`: `startsAt`/`endsAt` já são a sessão do dia (ou a próxima). */
  daily?: { from: string; until: string };
  /** Quando foi publicado no AskouT (só no "Veja mais"): a Home o encaixa entre os posts por esta data. */
  publishedAt?: string;
  /** Evento que se repete: as próximas datas, que não vêm como outros itens da lista. */
  otherDates?: EventDateRef[];
  /** Só para maiores de 18. */
  adultOnly?: boolean;
}

/** Quem publica no feed: todos que veem a página, todos com aprovação do dono, ou só o dono. */
export type FeedPolicy = 'OPEN' | 'MODERATED' | 'OWNER_ONLY';

export interface FeedReactions {
  counts: { emoji: string; count: number }[];
  mine: string | null;
}

/** Publicação no feed de um evento ou de um rolê. */
export interface FeedPost {
  id: string;
  /** NOTICE: aviso, aparece destacado. */
  kind: 'POST' | 'NOTICE';
  body: string | null;
  status: 'PUBLISHED' | 'PENDING';
  createdAt: string;
  author: PublicProfile;
  /** Publicado pelo dono do rolê: mostra o rolê no lugar da pessoa. */
  venue: { id: string; name: string; logoUrl: string | null } | null;
  images: { id: string; path: string }[];
  /** Fotos que aparecem também nas fotos do local. Privada (padrão) fica só no evento. Servidor antigo: sem o campo. */
  isPublic?: boolean;
  mine: boolean;
  canDelete: boolean;
  canModerate: boolean;
  /** Publicação de outra pessoa: dá para denunciar. */
  canReport: boolean;
  reactions: FeedReactions;
  commentCount: number;
  mentions: string[];
}

/** GIF (Giphy) anexado a um comentário. */
export interface CommentGif {
  id: string;
  url: string;
}

export interface GifItem extends CommentGif {
  title: string;
  width: number;
  height: number;
}

export interface GifResults {
  enabled: boolean;
  items: GifItem[];
  nextOffset: number | null;
}

/** Uma foto da busca na web (Pexels) para a capa: `thumb` para a grade; a foto grande o app baixa pelo servidor. */
export interface WebImageItem {
  id: string;
  thumb: string;
  width: number;
  height: number;
  alt: string;
  author: string;
  pageUrl: string;
}

export interface WebImageResults {
  enabled: boolean;
  items: WebImageItem[];
  nextPage: number | null;
}

export interface FeedComment {
  id: string;
  postId: string;
  author: PublicProfile;
  body: string;
  gif?: CommentGif | null;
  createdAt: string;
  mine: boolean;
  canDelete: boolean;
  canReport: boolean;
  reactions: FeedReactions;
  mentions: string[];
  /** Resposta: o comentário de cima da conversa. */
  parentId?: string | null;
}

export interface FeedSettings {
  policy: FeedPolicy;
  /** A página tem dono. Sem dono o feed fica fechado. */
  hasModerator: boolean;
  isModerator: boolean;
  canPost: boolean;
  needsApproval: boolean;
  pendingCount: number;
  /** Sininho do evento ligado: aviso a cada publicação nova de outra pessoa. Nulo no feed de rolê. */
  bell: boolean | null;
  /** Feed de evento de local: as fotos podem ir também para as fotos do local. */
  photosCanBePublic?: boolean;
}

export interface FeedPage extends FeedSettings {
  items: FeedPost[];
  myPending: FeedPost[];
  nextCursor: string | null;
}

/** Página do evento: do local (PLACE) ou criado por uma pessoa (USER). */
/** O que a pessoa silenciou: tudo, só conversas ou só eventos. */
export interface NotificationMute {
  all: boolean;
  chats: boolean;
  events: boolean;
  /** Sem o "Quem topa hoje?" (convite para ligar o NOW nos dias de mais movimento). */
  nudges: boolean;
}

/** Som do push: o do aparelho, nenhum, ou um som do AskouT (arquivos em public/sons e dentro do app). */
export type NotificationSound = 'padrao' | 'askout' | 'pop' | 'sino' | 'brilho' | 'silencioso';
/** Som de cada grupo de aviso: conversas, convites (encontros e NOW), chegada do amigo e o resto. */
export interface NotificationSounds {
  chats: NotificationSound;
  invites: NotificationSound;
  arrival: NotificationSound;
  other: NotificationSound;
}

/** Lembrete de evento: 1 dia antes, de manhã no dia ("É hoje!"), 2 h, 1 h, 30 min ou 15 min antes. */
export type EventReminderOption = '1d' | 'manha' | '2h' | '1h' | '30m' | '15m';

/** Escolha de lembretes: a que vale e se é personalizada (false = o padrão, ou num evento a escolha geral). */
export interface EventReminderChoice {
  reminders: EventReminderOption[];
  custom: boolean;
}

export interface EventReminderEventChoice extends EventReminderChoice {
  /** A escolha geral da pessoa (o padrão enquanto ela não mexer). */
  general: EventReminderOption[];
}

export interface EventStoryItem {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  /** Texto por cima da mídia (null/ausente se não tem) e a altura dele na tela, de 0 (topo) a 1 (pé). */
  caption?: string | null;
  captionY?: number | null;
  createdAt: string;
  expiresAt: string;
  canDelete: boolean;
  /** Só nos stories da página inicial: de qual evento veio (null se você não tem acesso a ele). */
  event?: StoryEvent | null;
  /** Textos e figurinhas por cima da mídia (ver `lib/story-overlays.ts`). */
  overlays?: StoryOverlay[];
  /** Você curtiu (coração). Só vem nos stories de outras pessoas. */
  liked?: boolean;
  /** Quantas pessoas viram. Só vem nos seus próprios (só quem publicou vê a contagem). */
  views?: number;
}

export type StoryOverlayStyle = 'CLASSIC' | 'BOX' | 'NEON' | 'SERIF';

/** Texto ou figurinha por cima do story: centro em `x`/`y` (0 a 1 na área da mídia), escala e giro em graus. */
export interface StoryOverlay {
  kind: 'TEXT' | 'STICKER';
  text: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** `#rrggbb`: cor da letra (ou do fundo, no estilo BOX; do brilho, no NEON). */
  color: string;
  style: StoryOverlayStyle;
}

/** Onde a pessoa do story está: o evento e o local, para mostrar num relance. */
export interface StoryEvent {
  id: string;
  title: string;
  kind: EventKind;
  startsAt: string;
  endsAt: string;
  place: string | null;
  address: string | null;
  coverPath: string | null;
  confirmedCount: number;
  going: boolean;
  isFree: boolean;
  sample: boolean;
}

export interface EventStoryGroup {
  author: PublicProfile;
  mine: boolean;
  items: EventStoryItem[];
}

/** Story público de um local verificado (foto ou vídeo, 24 h). */
export interface VenueStoryItem {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  createdAt: string;
  expiresAt: string;
}

export interface VenueStoryVenue {
  id: string;
  name: string;
  category: string | null;
  logoUrl: string | null;
}

/** Os stories de um local que a pessoa segue (faixa da Home). */
export interface VenueStoryGroup {
  venue: VenueStoryVenue;
  items: VenueStoryItem[];
}

/** Um item da faixa "Rolando agora" do Explorar: local com story no ar e/ou evento em andamento. */
export interface RollingNowItem {
  venue: VenueStoryVenue;
  stories: VenueStoryItem[];
  event: { id: string; title: string; kind: EventKind; startsAt: string; endsAt: string; isFree: boolean; goingCount: number } | null;
  /** Em metros, em passos de 100 m; null sem posição. */
  distanceM: number | null;
  interest: boolean;
  friendsGoingCount: number;
  friendsGoing: PublicProfile[];
}

export interface VenueStorySettings {
  hideVenueStories: boolean;
  mutedVenues: { id: string; name: string }[];
}

export interface VenueStoryOwnerView {
  suspended: boolean;
  items: VenueStoryItem[];
}

/** Pessoa convidada para um evento criado por uma pessoa. */
export interface EventInvite {
  user: PublicProfile;
  /** Quem convidou (nulo se apagou a conta). */
  invitedBy: PublicProfile | null;
  invitedAt: string;
  /** Também está marcada no evento. */
  tagged: boolean;
  /** PENDING: ainda não respondeu (dá para cancelar); ACCEPTED: aceitou; DECLINED: recusou (dá para convidar de novo). */
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
}

export interface EventPage {
  id: string;
  /** Depois do evento, você disse que não foi (dá para voltar para "Eu fui"). */
  missed?: boolean;
  source: 'PLACE' | 'USER';
  title: string;
  description: string | null;
  kind: EventKind;
  /** Nulo em evento de pessoa cuja data ainda vai ser decidida numa votação. */
  startsAt: string | null;
  endsAt: string | null;
  /** Adiado. Sem `postponedFrom`, a nova data ainda vai ser definida: a data guardada é a antiga (não mostrar como certa). */
  postponed?: boolean;
  /** Adiado com nova data: o início de antes. */
  postponedFrom?: string | null;
  /** Cancelado por quem organiza: a página continua no ar e não dá mais para confirmar presença. */
  cancelled?: boolean;
  /** Hora máxima para entrar (evento de pessoa). */
  entryUntil?: string | null;
  /** Depois que acaba ainda dá para entrar: quem organiza convida e quem foi marca Eu fui sem ter marcado Eu vou. */
  lateJoin?: boolean;
  isFree: boolean;
  /** Dado de exemplo para teste, nunca um evento real. */
  sample: boolean;
  /** Capa: a primeira foto do evento (enviada, do Google ou a imagem do evento do local). */
  coverPath: string | null;
  /** A capa é um vídeo: segurar a capa toca o vídeo. */
  coverVideoPath?: string | null;
  coverAuthor: string | null;
  venue: { id?: string; name: string; address: string | null; lat: number | null; lng: number | null };
  tags: string[];
  /** Só em evento do local: link https para comprar ingresso. */
  ticketUrl?: string | null;
  distanceM: number | null;
  postedByMe: boolean;
  /** Evento privado: só abre por cartão numa conversa e não pode ser repostado. */
  isPrivate?: boolean;
  /** Configurações de evento respondidas por quem criou (ícone, nome e resposta). */
  extras?: EventExtraView[];
  /** Playlist colada por quem criou (Spotify, YouTube Music, Deezer...): link e player do serviço. */
  playlist?: EventPlaylistView | null;
  confirmedCount: number;
  going: boolean;
  attendees: PublicProfile[];
  /** Quem tem story no ar neste evento (círculo no avatar). */
  storyUserIds: string[];
  /** Pode publicar story: confirmou presença (ou é dono) e o evento não acabou. */
  canStory: boolean;
  /** Só quando confirmou: escolheu mostrar o evento na aba Eventos do perfil (senão fica na aba Participa, só sua). */
  goingOnProfile?: boolean;
  /** Sua marcação no evento (nulo: não foi marcada). Recusada: você tirou a marcação e pode aceitar de novo. */
  myTag?: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null;
  /** Evento sem data com votação aberta (para quem criou ou participa). Nulo: sem votação. */
  datePollId?: string | null;
  /** Grupo (conversa) do evento em que você está. Nulo: não está em nenhum. */
  group?: { conversationId: string; name: string } | null;
  /** Quem criou o evento e ainda não está num grupo dele: pode criar. */
  canCreateGroup?: boolean;
  /** Encontro que você criou a partir deste evento e ainda está de pé: dá para cancelar pelo menu ⋯. */
  myMeetup?: { id: string; conversationId: string } | null;
  /** Encontro deste evento de que a pessoa faz parte (criou ou aceitou): mostra "Ver encontro" no lugar de "Criar encontro". */
  meetup?: { id: string; conversationId: string } | null;
  /** Grupo de amigos onde o evento foi criado (só para quem está nele). */
  originGroup?: { conversationId: string; name: string } | null;
  owner: PublicProfile | null;
  isOwner: boolean;
  /** Admins do evento de pessoa (sem o dono): convidam, cancelam os convites que mandaram e editam o evento. */
  admins?: PublicProfile[];
  /** Você é admin do evento (não o dono). */
  isAdmin?: boolean;
}

/** Busca de lugar pelo nome: AskouT e OpenStreetMap (grátis); Google só quando a pessoa pede. */
export interface PlaceSearchResult {
  places: ExplorePlace[];
  placesAvailable: boolean;
  /** Dá para buscar mais no Google (pago): o app mostra o botão. */
  canSearchGoogle?: boolean;
  /** O Google está sem cota hoje: o botão some e o app avisa. */
  googlePaused?: boolean;
}

export interface ExplorePlace {
  key: string;
  source: 'ASKOUT' | 'GOOGLE' | 'OSM';
  name: string;
  category: string | null;
  address: string | null;
  lat: number;
  lng: number;
  sample: boolean;
  distanceM: number | null;
  rating: number | null;
  ratingCount: number | null;
  photoPath: string | null;
  photoAuthor: string | null;
  mapsUri: string | null;
  /** Só em local do AskouT: dados do perfil para a lista. */
  venue: { id: string; logoUrl: string | null; hours: VenueHours | null; followerCount: number; following: boolean; claimed: boolean; coverUrl?: string | null } | null;
  /** Anúncio pago pelo responsável do local. Sempre mostrar “Patrocinado”. */
  sponsored?: boolean;
  /** Só uma rua, sem número (busca por endereço): ao vincular, o app pede o número. */
  street?: boolean;
}

export interface ExploreResult {
  mode: 'NEARBY' | 'TAG' | 'SEARCH';
  q: string;
  located: boolean;
  radiusKm: number;
  from: string;
  to: string;
  events: ExploreEvent[];
  /** Há mais eventos depois destes: pedir de novo com `offset` (a busca por nome ou # procura em qualquer distância). */
  hasMore?: boolean;
  offset?: number;
  places: ExplorePlace[];
  people: PublicProfile[];
  tags: { tag: string; count: number }[];
  placesAvailable: boolean;
  /** Busca por nome: dá para pedir "Procurar no Google" (`google: true`), que ainda não foi feito. */
  canSearchGoogle?: boolean;
  /** O Google está sem cota hoje. */
  googlePaused?: boolean;
}

/** Local para seguir ("Para você" da Home). */
export interface SuggestedVenue {
  id: string;
  name: string;
  category: string | null;
  address: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  distanceM: number | null;
  followerCount: number;
  next: { title: string; startsAt: string } | null;
}

export interface ExploreParams {
  q?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  from?: string;
  to?: string;
  kind?: EventKind;
  free?: boolean;
  hot?: boolean;
  /** Quantos eventos pular (carregar mais ao rolar). */
  offset?: number;
  /** A pessoa pediu para procurar o nome também no Google. */
  google?: boolean;
  /** Texto só dentro do raio (busca no mapa, "Buscar nesta área"). */
  area?: boolean;
  /** Período padrão (a pessoa não escolheu data): na busca pelo nome, o título que combina vale até um ano à frente. */
  anyDate?: boolean;
}

/** Sugestões enquanto digita na busca do Explorar. */
export interface ExploreSuggest {
  q: string;
  venues: { id: string; name: string; category: string | null; distanceM: number | null }[];
  events: { id: string; title: string; startsAt: string; endsAt: string; venueName: string }[];
  tags: { tag: string; count: number }[];
  people: { userId: string; username: string; displayName: string; avatarUrl: string | null }[];
}

export interface PostImage {
  id: string;
  kind: 'UPLOAD' | 'PLACE';
  /** Caminho na API (foto enviada ou foto do lugar assinada); nulo se a foto do lugar não está disponível. */
  path: string | null;
  photoAuthor: string | null;
  /** Item de vídeo: `path` é a capa e `videoPath` o vídeo. */
  video?: boolean;
  videoPath?: string | null;
  /** Quem enviou a foto, quando não foi o autor (ex.: outro organizador trocou a capa do evento). */
  uploadedBy?: PublicProfile | null;
}

export interface PostView {
  id: string;
  /** Só no Início: as próximas datas do mesmo evento, que não vêm como outros itens. */
  otherDates?: EventDateRef[];
  /** Só com datas juntadas: a data que vale para a posição no feed. */
  feedAt?: string;
  author: PublicProfile;
  /** Post de um estabelecimento: mostra o local no lugar do autor. following: quem vê já segue o local (servidor antigo: sem o campo). */
  venue?: { id: string; name: string; logoUrl: string | null; following?: boolean } | null;
  caption: string | null;
  placeName: string | null;
  /** Página do local, quando o nome do rolê é de um local do AskouT. */
  placeVenueId?: string | null;
  placeAddress: string | null;
  /** Preenchido quando o post é um evento criado pela pessoa. */
  /** `startsAt`/`endsAt` nulos: a data ainda vai ser decidida numa votação. */
  event: { title: string; kind: EventKind; startsAt: string | null; endsAt: string | null; private?: boolean; extras?: EventExtraAnswer[]; playlistUrl?: string | null; ticketUrl?: string | null; postponed?: boolean; postponedFrom?: string | null; cancelled?: boolean; entryUntil?: string | null; lateJoin?: boolean; /** Usernames dos admins do evento (sem o dono). */ admins?: string[] } | null;
  /** Evento ao qual o post (foto, vídeo ou só texto) está vinculado; o nome leva à página do evento. */
  linkedEvent?: { id: string; source: 'PLACE' | 'USER'; title: string; startsAt: string | null } | null;
  createdAt: string;
  /** Pode vir vazio: post só de texto. */
  images: PostImage[];
  mine: boolean;
  /** `spot`: onde a pessoa está numa das fotos (0 a 1), como no álbum. Servidor antigo: sem o campo. */
  tags: { user: PublicProfile; status: 'PENDING' | 'ACCEPTED'; spot?: { imageId: string; x: number; y: number } | null }[];
  /** Sua marcação neste post, se houver. */
  myTag: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  archived: boolean;
  edited: boolean;
  /** Só no Início: alguém que você segue (ou você) repostou este evento. */
  repostedBy?: PublicProfile;
  repostedAt?: string;
}

export interface PostComment {
  id: string;
  author: PublicProfile;
  /** Comentário do estabelecimento: mostra o local no lugar do autor. */
  venue?: { id: string; name: string; logoUrl: string | null } | null;
  body: string;
  gif?: CommentGif | null;
  createdAt: string;
  mine: boolean;
  canDelete: boolean;
  likeCount: number;
  likedByMe: boolean;
  /** Nomes marcados com @ que existem de verdade. */
  mentions: string[];
  /** Resposta: o comentário de cima da conversa. */
  parentId?: string | null;
}

/** Quem curtiu um post, com o estado de seguir (lista no formato do Instagram). */
export interface PostLiker extends PublicProfile {
  following: RelationState;
  isSelf: boolean;
}

export interface PostLikersPage {
  items: PostLiker[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface PostCommentsPage {
  items: PostComment[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export type ReportReason = 'SPAM' | 'OFFENSIVE' | 'NUDITY' | 'VIOLENCE' | 'FALSE_INFO' | 'OTHER';

export interface PostEdit {
  caption?: string | null;
  placeName?: string | null;
  placeAddress?: string | null;
  placeVenueId?: string | null;
  event?: { title: string; kind?: EventKind; startsAt: string | null; /** Tira a data e deixa a votação decidir (como na criação). */ dateByPoll?: boolean; endsAt?: string | null; private?: boolean; extras?: EventExtraAnswer[]; playlistUrl?: string | null; ticketUrl?: string | null; postponed?: boolean; entryUntil?: string | null; lateJoin?: boolean } | null;
  /** Amigos para convidar ao salvar (só evento); quem já foi convidado não recebe de novo. */
  inviteUserIds?: string[];
}

/** Evento de bar repostado por alguém que você segue, como item do Início (só com `mixed=1`). */
export interface PlaceEventFeedItem {
  type: 'PLACE_EVENT';
  id: string;
  event: EventCard;
  repostedBy: PublicProfile;
  repostedAt: string;
  otherDates?: EventDateRef[];
  feedAt?: string;
}

export type HomeFeedItem = PostView | PlaceEventFeedItem;

export interface HomeFeedPage extends Omit<PostsPage, 'items'> {
  items: HomeFeedItem[];
  /** Data do post mais antigo (só na primeira página), para a régua de datas. */
  oldestAt?: string | null;
}

export interface PostsPage {
  items: PostView[];
  total: number | null;
  limit: number;
  offset: number;
  hasMore: boolean;
}

/** Foto de um post a criar: enviada (data URL já reduzida) ou a foto de um lugar. */
export type PostImageInput = string | { photoPath: string; photoAuthor: string | null };

// ---------- Locais (painel do local) ----------

export type ClaimState = 'FREE' | 'MINE' | 'TAKEN' | 'PENDING';
export type ClaimStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface VenueSummary {
  id: string;
  name: string;
  address: string | null;
  category: string | null;
  sample: boolean;
  /** Organização (atlética, coletivo, produtora, empresa...) em vez de estabelecimento. */
  organization?: boolean;
}

/** Local criado do zero em "Meus locais" (vira pedido para administrar). */
export interface VenueRequestBody {
  name: string;
  category?: string;
  address: string;
  lat: number;
  lng: number;
  document: string;
  note?: string;
  /** Ficha do local (opcional). */
  details?: VenueDetails | null;
}

/** Pedido para criar a página de uma organização (da facul ou não). */
export interface OrganizationRequestBody {
  name: string;
  type?: string;
  campus: string;
  description?: string;
  lat: number;
  lng: number;
  document: string;
  note?: string;
}

/** Seguir + sininho (aviso de cada evento novo). */
export interface VenueBell {
  following: boolean;
  notify: boolean;
  followerCount: number;
}

export interface ClaimableVenue extends VenueSummary {
  state: ClaimState;
}

export interface VenueClaim {
  id: string;
  venue: VenueSummary;
  status: ClaimStatus;
  reviewNote: string | null;
  createdAt: string;
}

export interface MyVenues {
  /** Locais em que a pessoa é a responsável (dona). */
  venues: VenueSummary[];
  /** Locais em que a pessoa é administradora adicional. */
  managed: VenueSummary[];
  /** Convites para administrar um local, ainda sem resposta. */
  invites: TeamInvite[];
  claims: VenueClaim[];
}

export type VenueRole = 'OWNER' | 'MANAGER';

export interface TeamInvite {
  venue: VenueSummary;
  invitedBy: PublicProfile | null;
  createdAt: string;
}

export interface TeamMember {
  user: PublicProfile;
  role: VenueRole;
  status: 'ACCEPTED' | 'PENDING';
  since: string | null;
}

export interface VenueTeam {
  /** O que quem pergunta é no local: só o dono convida e remove. */
  role: VenueRole;
  members: TeamMember[];
}

export interface VenueEvent {
  id: string;
  title: string;
  description: string | null;
  kind: EventKind;
  startsAt: string;
  endsAt: string;
  isFree: boolean;
  imageUrl: string | null;
  tags: string[];
  /** Link https para comprar ingresso, se foi informado. */
  ticketUrl?: string | null;
  phase: 'UPCOMING' | 'LIVE' | 'PAST';
  /** Evento diário (exposição, mostra): a sessão de hoje ou a próxima. */
  session?: { startsAt: string; endsAt: string };
  /** Adiado. Sem `postponedFrom`, a nova data ainda vai ser definida (a data guardada é a antiga). */
  postponed?: boolean;
  /** Adiado com nova data: o início de antes. */
  postponedFrom?: string | null;
  /** Cancelado por quem administra o local. */
  cancelled?: boolean;
  sample: boolean;
  /** Quem organiza marcou "Só para maiores de 18". */
  adultMarked?: boolean;
  /** Evento +18 (marcado ou local com idade mínima 18+). */
  adultOnly?: boolean;
}

/** Agenda (iCal / Google Agenda) ligada ao local. O endereço nunca volta inteiro: só o site. */
export interface CalendarInfo {
  host: string;
  leadDays: number;
  enabled: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  lastFound: number;
}

/** Evento lido da agenda que espera a aprovação do dono. */
export interface CalendarDraft {
  id: string;
  title: string;
  description: string;
  kind: EventKind;
  startsAt: string;
  endsAt: string;
  isFree: boolean;
  imageUrl: string | null;
  tags: string[];
  ticketUrl: string | null;
  /** Quando o evento sobe no AskouT, depois de aprovado. */
  publishAt: string;
  status: 'WAITING' | 'AWAITING' | 'APPROVED';
  edited: boolean;
}

export interface CalendarPanel {
  calendar: CalendarInfo | null;
  drafts: CalendarDraft[];
}

export interface VenuePanel {
  venue: VenueSummary;
  events: VenueEvent[];
}

export interface VenueDayHours {
  open: string;
  close: string;
}
/** Domingo (0) a sábado (6); `null` = fechado. */
export type VenueHours = (VenueDayHours | null)[];

/** Média de 1 a 5, quantas pessoas avaliaram e a nota de quem consulta. */
export interface VenueRating {
  average: number | null;
  count: number;
  mine: number | null;
}

export interface VenueProfile {
  id: string;
  name: string;
  address: string | null;
  category: string | null;
  description: string | null;
  hours: VenueHours | null;
  /** https ou caminho da capa enviada. */
  coverUrl: string | null;
  logoUrl: string | null;
  /** Foto do Google quando o local não tem capa própria. */
  photoPath: string | null;
  photoAuthor: string | null;
  lat: number;
  lng: number;
  sample: boolean;
  claimed: boolean;
  isOwner: boolean;
  /** Dono ou administrador adicional. */
  canManage: boolean;
  role: VenueRole | null;
  following: boolean;
  /** Sininho ligado: recebe aviso de cada evento novo. */
  notify?: boolean;
  /** Organização (atlética, coletivo, produtora, empresa...). */
  organization?: boolean;
  followerCount: number;
  rating: VenueRating;
  upcomingEvents: VenueEvent[];
  /** Eventos que já terminaram, do mais recente ao mais antigo, com quantas pessoas confirmaram presença. */
  pastEvents?: (VenueEvent & { goingCount: number })[];
  /** Quem mais frequenta, por check-ins e presenças confirmadas em eventos do local. */
  regulars: VenueRegular[];
  /** Amigos que já confirmaram presença aqui. */
  friendsWent: { count: number; sample: PublicProfile[] };
  /** Ficha: acessibilidade, público, lotação e estrutura. Nulo quando o local não preencheu. */
  details?: VenueDetails | null;
}

export interface VenueRegular {
  rank: number;
  user: PublicProfile;
  /** Idas ao local: check-ins por QR mais presenças confirmadas. */
  visits: number;
  /** Quantas foram check-ins por QR (valem mais no ranking). */
  checkins: number;
}

/** Código secreto do QR do local (só quem administra vê). */
export interface VenueCheckinCode {
  code: string;
}

export interface VenueCheckinResult {
  venueId: string;
  venueName: string;
  at: string;
  /** Locais diferentes que já contam para o selo Explorador, e a meta. */
  explorer?: { venues: number; goal: number };
}

export interface VenueProfileBody {
  name: string;
  address: string | null;
  category: string | null;
  description: string | null;
  hours: VenueHours | null;
  imageUrl?: string | null;
  imageData?: string;
  logoUrl?: string | null;
  logoData?: string;
  /** Ficha do local; ausente mantém a gravada. */
  details?: VenueDetails | null;
}

export interface VenueEventBody {
  title: string;
  description: string | null;
  kind: EventKind;
  startsAt: string;
  endsAt: string | null;
  isFree: boolean;
  imageUrl?: string | null;
  imageData?: string;
  tags: string[];
  /** Vazio/nulo remove o link; ausente mantém. */
  ticketUrl?: string | null;
  /** Só na edição: a mudança de data é um adiamento. */
  postponed?: boolean;
  /** Só para maiores de 18; ausente mantém. */
  adultOnly?: boolean;
}

// ---------- Impulsionamento ----------

export type BoostChannel = 'WEB' | 'APPLE' | 'GOOGLE';

export interface BoostPricing {
  currency: 'BRL';
  /** Chave geral: com false não se cria pedido novo (a tela mostra “em breve”). */
  enabled: boolean;
  pricePerDayCents: number;
  /** Total de cada pacote, por dias (chave = dias), em centavos. */
  packagePricesCents: Record<string, number>;
  dayOptions: number[];
  /** Compra dentro do app (iOS/Android). `products` mapeia dias → produto da loja. */
  store: { available: boolean; apple?: boolean; google?: boolean; pricePerDayCents: number; packagePricesCents: Record<string, number>; products: Record<string, string> };
  /** Compra pelo site (Pix/cartão). Sem provedor na web, a venda é só pelo app. Ausente em servidores antigos (vale como disponível). */
  web?: { available: boolean };
  /** Raios (km) e número máximo de hashtags do Match. */
  match: { radiusKmOptions: number[]; maxTags: number };
  /** Pagamento de teste: não cobra de verdade. */
  sandbox: boolean;
}

export type BoostPhase = 'PENDING_PAYMENT' | 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED' | 'PAUSED';

export interface BoostView {
  id: string;
  venueId: string;
  channel: BoostChannel;
  /** Pedido da loja aguardando a compra: o produto que o app precisa comprar. */
  storeProductId: string | null;
  target: 'VENUE' | 'EVENT';
  eventId: string | null;
  eventTitle: string | null;
  days: number;
  amountCents: number;
  /** ALL: destaque para todos. MATCH: só para quem mora no raio e tem o gosto validado. */
  audience: 'ALL' | 'MATCH';
  radiusKm: number | null;
  matchTags: string[];
  phase: BoostPhase;
  createdAt: string;
  startsAt: string | null;
  endsAt: string | null;
  payment: { pixCode: string | null; checkoutUrl: string | null } | null;
}

/** Número do relatório do anúncio. `null` = "menos de 10" (só no Match). */
export type BoostStatValue = number | null;

/** Relatório do anúncio para quem pagou: só números, nunca quem. */
export interface BoostReport {
  boostId: string;
  phase: BoostPhase;
  audience: 'ALL' | 'MATCH';
  startsAt: string | null;
  endsAt: string | null;
  /** No Match os números vêm arredondados de 10 em 10. */
  rounded: boolean;
  totals: { impressions: BoostStatValue; opens: BoostStatValue; ticketClicks: BoostStatValue };
  openRatePct: number | null;
  /** Data AAAA-MM-DD (fuso de Brasília). */
  days: { day: string; impressions: BoostStatValue; opens: BoostStatValue; ticketClicks: BoostStatValue }[];
  placements: { placement: 'EXPLORE' | 'HOME' | 'MATCH' | 'EVENT_PAGE'; impressions: BoostStatValue }[];
}

/** Quantas pessoas combinam hoje com um Match. Só o número, arredondado; nunca quem. */
export interface MatchReach {
  low: boolean;
  people: number | null;
  label: string;
  /** Só parte da região foi examinada. */
  partial: boolean;
}

/** Região aproximada (~1 km) que a pessoa informou para receber o Match. */
export interface RegionView {
  lat: number;
  lng: number;
  updatedAt: string;
}

// ---------- Recomendações ----------

export interface RecommendationItem {
  type: 'EVENT' | 'POST';
  score: number;
  reasons: string[];
  friendsGoing: PublicProfile[];
  friendsEngaged: number;
  event: {
    id: string;
    title: string;
    kind: EventKind;
    isFree: boolean;
    imageUrl: string | null;
    venueId: string;
    venueName: string;
    startsAt: string;
    endsAt: string;
    sample: boolean;
  } | null;
  post: PostView | null;
  /** Anúncio pago (Match): mostrar “Patrocinado”. */
  sponsored: boolean;
  match: { tag: string; distanceKm: number } | null;
  /** Quem fez o post ou o evento (pessoa ou estabelecimento) e se você já segue. */
  source: RecommendationSource | null;
}

export interface RecommendationSource {
  kind: 'PERSON' | 'VENUE';
  id: string;
  name: string;
  username: string | null;
  follow: 'NONE' | 'PENDING' | 'FOLLOWING';
}

export interface Recommendations {
  personalized: boolean;
  /** Teste A/B do bloco: no controle só vêm os anúncios Match e o título "Para você" não aparece. null = teste desligado. */
  group?: 'control' | 'treatment' | null;
  items: RecommendationItem[];
}

/** Configuração de evento cadastrada pela gestão ("Pode fumar?" sim/não, "Estacionamento" texto). */
export interface EventExtraOption {
  id: string;
  icon: string;
  label: string;
  type: 'YES_NO' | 'TEXT';
}

/** Resposta de quem criou o evento a uma configuração. */
export interface EventExtraAnswer {
  optionId: string;
  value: boolean | string;
}

/** O que a página do evento mostra. */
/** Playlist do evento: `embedUrl` nulo (link curto, serviço sem player) mostra só o botão de abrir. */
export interface EventPlaylistView {
  url: string;
  provider: string;
  label: string;
  embedUrl: string | null;
  embedHeight: number;
}

export interface EventExtraView extends EventExtraOption {
  optionId: string;
  value: boolean | string;
}

// ---------- Oferta relâmpago do bar ----------

/** Oferta que vale para a pessoa agora (Home e NOW). Sempre com a etiqueta “Patrocinado”; nada sobre quem mais recebeu. */
export interface NearbyOffer {
  id: string;
  venueId: string;
  venueName: string;
  text: string;
  endsAt: string;
  label: 'Patrocinado';
}

/** Como o responsável enxerga a oferta. `reach` é só uma faixa de alcance, nunca quem. */
export interface OfferView {
  id: string;
  venueId: string;
  venueName: string;
  text: string;
  startsAt: string;
  endsAt: string;
  phase: 'ACTIVE' | 'ENDED';
  reach: MatchReach | null;
}

export interface OfferLimits {
  textMax: number;
  textMin: number;
  minMinutes: number;
  maxMinutes: number;
  maxPerDay: number;
  radiusKm: number;
  free: boolean;
}

export interface VenueOffers {
  items: OfferView[];
  limits: OfferLimits;
  remainingToday: number;
}

/** Álbum do encontro (NOW ou evento): fotos só de quem foi. */
export interface AlbumSummary {
  id: string;
  kind: 'FLASH' | 'EVENT';
  title: string | null;
  /** Encontro do NOW: o nome da outra pessoa ("Encontro com Fulana"). Versões antigas da API não mandam. */
  otherName?: string | null;
  placeName: string | null;
  startedAt: string;
  /** Quem foi, sem contar você nem quem tem bloqueio com você. */
  friendCount: number;
  photoCount: number;
  coverPhotoId: string | null;
  /** A capa foi escolhida por quem organiza (não é só a primeira foto). Servidor antigo: sem o campo. */
  coverChosen?: boolean;
  /** Álbum de evento: o id da página do evento. Encontro do NOW: null. */
  eventId: string | null;
  /** Na lista: você apaga para todos (NOW: os dois; evento: quem organiza). Sem isso, excluir só tira da sua lista. */
  canDelete?: boolean;
}

/** Rolê recente na Home (foi há poucos dias e ainda tem fotos para pôr ou curtir). Contagens só das fotos que você vê. */
export interface AlbumRecap extends AlbumSummary {
  myPhotoCount: number;
  othersPhotoCount: number;
  toLikeCount: number;
  toLikePhotoId: string | null;
  previewPhotoIds: string[];
  canAdd: boolean;
  /** Você já abriu este rolê pelo cartão da Home. Com todos abertos, a seção aparece recolhida. Servidor antigo: sem o campo. */
  opened?: boolean;
}

/** Quem vê a foto do álbum: público, só marcados, só amigos que foram ou só um grupo do evento. */
export type AlbumPhotoVisibility = 'PUBLIC' | 'TAGGED' | 'FRIENDS' | 'GROUP';
/** Limite do álbum do evento (quem organiza escolhe): sem limite, nada público ou só marcados. */
export type AlbumLimit = 'ANY' | 'NO_PUBLIC' | 'TAGGED_ONLY';

export interface AlbumPhoto {
  id: string;
  /** Tem versão em HD (baixada só em tela cheia). Servidor antigo: sem o campo. */
  hd?: boolean;
  author: PublicProfile;
  createdAt: string;
  mine: boolean;
  /** Aparece também nas fotos do local. Privada (padrão) fica só para quem foi. */
  isPublic?: boolean;
  /** Quem vê (quem postou escolheu). Quem postou e os marcados sempre veem. */
  visibility?: AlbumPhotoVisibility;
  /** Nas suas fotos: o limite do evento está apertando a sua escolha. */
  limitedByEvent?: boolean;
  /** Nas suas fotos: o que você escolheu (volta a valer se o limite afrouxar). */
  chosenVisibility?: AlbumPhotoVisibility | null;
  /** Nas suas fotos com GROUP: o grupo que vê. */
  group?: { id: string; name: string } | null;
  /** Marcados (só dentro do álbum, nunca no perfil). */
  tags?: PublicProfile[];
  /** Pedidos de marcação esperando você aprovar (só nas suas fotos). */
  tagRequests?: PublicProfile[];
  myTag?: 'TAGGED' | 'REQUESTED' | null;
  /** Onde cada marcado está na foto (0 a 1). */
  tagSpots?: { userId: string; x: number; y: number }[];
  likeCount?: number;
  liked?: boolean;
  /** Legenda de quem postou. */
  caption?: string | null;
  /** Veio de uma publicação no feed do evento. */
  fromFeed?: boolean;
}

/** Foto pública de um evento do local (aba "Dos eventos"). */
export interface VenueEventPhoto {
  id: string;
  source: 'FEED' | 'ALBUM';
  path: string;
  author: PublicProfile;
  event: { id: string; title: string; startsAt: string };
  createdAt: string;
}

export interface AlbumDetail extends AlbumSummary {
  /** Álbum de evento de local: as fotos podem ir também para as fotos do local. */
  photosCanBePublic?: boolean;
  /** Você foi (está no álbum) e pode pôr fotos. Quem não foi só vê as fotos que deixam. */
  canAdd?: boolean;
  /** Limite de quem vê, escolhido por quem organiza. */
  limit?: AlbumLimit;
  /** Você organiza o evento e muda o limite. */
  canSetLimit?: boolean;
  /** Você escolhe a capa do álbum (quem organiza o evento; no NOW, os dois). */
  canSetCover?: boolean;
  /** Grupos do evento em que você está (dá para pôr foto só para um deles). */
  groups?: { id: string; name: string }[];
  members: PublicProfile[];
  photos: AlbumPhoto[];
}

// ---------- Lista VIP (nome na lista) ----------

export interface GuestListConfig {
  limit: number | null;
  closesAt: string | null;
  maxCompanions: number;
}

export interface GuestListView {
  enabled: boolean;
  isOwner: boolean;
  config: GuestListConfig | null;
  count: number;
  spotsLeft: number | null;
  open: boolean;
  mine: { companions: number; checkedIn: boolean } | null;
}

export interface GuestListEntry {
  user: PublicProfile;
  companions: number;
  checkedIn: boolean;
  createdAt: string;
}

export interface GuestListOwnerView {
  config: GuestListConfig;
  count: number;
  people: number;
  checkedInPeople: number;
  entries: GuestListEntry[];
}

/** Story anexado a uma resposta na conversa: miniatura e o que o visualizador precisa para abrir. */
export interface MessageStory {
  id: string;
  kind: 'IMAGE' | 'VIDEO';
  caption: string | null;
  captionY: number | null;
  overlays?: StoryOverlay[];
  createdAt: string;
  expiresAt: string;
  eventId: string;
  author: PublicProfile;
}

/** Lista de compras e divisão de gastos de um evento criado por uma pessoa (ver EventShoppingService na API). */
export interface ShoppingItem {
  id: string;
  title: string;
  quantity: string | null;
  createdBy: PublicProfile | null;
  boughtBy: PublicProfile | null;
  boughtAt: string | null;
  canEdit: boolean;
}

export interface EventExpense {
  id: string;
  uploader: PublicProfile | null;
  fileName: string | null;
  mime: string | null;
  size: number;
  amountCents: number | null;
  payer: PublicProfile | null;
  note: string | null;
  createdAt: string;
  canDelete: boolean;
}

export interface SplitPerson {
  user: PublicProfile;
  included: boolean;
  paidCents: number;
  shareCents: number;
  balanceCents: number;
}

export interface SplitView {
  totalCents: number;
  pendingCount: number;
  people: SplitPerson[];
  transfers: { from: PublicProfile; to: PublicProfile; amountCents: number }[];
}

export interface EventShoppingView {
  supported: boolean;
  enabled: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  isMember: boolean;
  hasGroup: boolean;
  settings: { membersCanAdd: boolean; membersCanCheck: boolean } | null;
  canAdd: boolean;
  canCheck: boolean;
  items: ShoppingItem[];
  expenses: EventExpense[];
  split: SplitView | null;
}

/** Um lugar sugerido para o grupo do evento ("Lugares bons para todos"). */
export interface EventPlaceItem {
  key: string;
  source: 'EVENT' | 'VENUE' | 'OSM' | 'GOOGLE';
  title: string;
  venueId?: string;
  eventId?: string;
  venueName: string;
  category: string | null;
  startsAt: string | null;
  endsAt: string | null;
  sample: boolean;
  lat: number;
  lng: number;
  /** Nota do AskouT. */
  rating: number | null;
  ratingCount: number | null;
  photoPath: string | null;
  photoAuthor: string | null;
  mapsUri: string | null;
  tasteIds: string[];
  /** Em metros, arredondadas a 100 m. `myDistanceM` nulo: você não compartilhou. */
  myDistanceM: number | null;
  avgDistanceM: number;
  maxDistanceM: number;
  reasons: string[];
}

export interface EventPlacesView {
  shared: boolean;
  participantCount: number;
  sharedCount: number;
  sharers: PublicProfile[];
  reason: 'NEED_MORE' | null;
  center: { lat: number; lng: number } | null;
  radiusM: number;
  placesAvailable: boolean;
  items: EventPlaceItem[];
}

/** Enquete do dia no feed. */
export interface FeedPollView {
  id: string;
  question: string;
  /** `percent` só depois de votar, e com votos suficientes. */
  options: { id: string; label: string; percent: number | null }[];
  mine: string | null;
  located: boolean;
  people: PublicProfile[];
}

/** Post automático do AskouT, para onde faltam eventos. */
export type FeedFillItem =
  | { type: 'INVITE'; area: { name: string; address: string | null } | null }
  | { type: 'POLL'; poll: FeedPollView }
  | { type: 'VENUE'; venue: { id: string; name: string; category: string | null; address: string | null; imageUrl: string; distanceM: number | null } }
  | { type: 'NEWS'; news: { title: string; summary: string; url: string; publishedAt: string } };
