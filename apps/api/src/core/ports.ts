import type { PostponedState } from './event-changes.ts';
import type { StoreAnalyticsSource } from './store-analytics.ts';
import type { LoginEventRepository } from './login-log.ts';
import type { ReportInboxRepository } from './report-inbox.ts';
import type { ContentAlertNotifier, ContentAlertRepository } from './content-watch.ts';
import type { JudicialRepository } from './judicial.ts';
import type { WeatherSource } from './weather.ts';
import type { AlbumLimit, AlbumPhotoImage, AlbumPhotoMeta, AlbumPhotoRecord, AlbumPhotoVisibility, AlbumRecord, PublicAlbumPhoto, VenueReelRecord, AlbumPhotoTag, AlbumPhotoLike, AlbumTagStatus, TagSpot } from './album.ts';
import type { VenueStoryMeta, VenueStoryPrefs, VenueStoryRecord, VenueStoryReportRecord } from './venue-story.ts';
import type { RaceRecord, RaceRunnerRecord, RaceStatus, VenueMenuFileRecord, VenueMenuRecord, VenueTipRecord, VenueTopCandidate, VenueWishRecord, EventShoppingRecord, ShoppingItemRecord, EventExpenseRecord, GuestListRecord, GuestListEntryRecord, ActivityAction, CloakroomSettingRecord, CloakroomTicketRecord, ConsentEventRecord, ActivityRecord, PasswordReset, PhoneCode, PollConfirmationRecord, PollParticipantRecord, PollProposalRecord, PollProposalStatus, PollRecord, PollStatus, PollVoteRecord, AvailabilitySlotRecord, ConversationRecord, ConversationPrefsRecord, BoostPlacement, BoostRecord, VenueOfferRecord, BoostStatKind, BoostStatRow, BoostStatus, DirectActivityRow, DwellRecord, SearchSignalRecord, EngagementRow, ConversationReportRecord, ConversationSummaryRecord, RegionRecord, Direction, EventAttendanceRecord, EventKind, EventStoryMeta, EventStoryRecord, EventStoryReportRecord, EventRef, FeedCommentRecord, FeedCursor, FeedImageInput, FeedPolicy, FeedPostRecord, FeedPostStatus, FeedPostWithImages, FeedReactionStats, FeedReportRecord, FeedTarget, PublicFeedPhoto, ExternalPlace, ExternalProvider, IdentityClaims, MeetupRecord, MessageReactionRecord, MessageRecord, NotificationMuteSettings, NotificationRecord, NotificationType, PostCommentRecord, PostKindFilter, PostPatch, PostReportRecord, PostScope, PushSubscriptionRecord, PlaceEventRecord, VenueRecord, VenueManagerRecord, VenueProfilePatch, VenueClaimRecord, VenueCalendarRecord, CalendarDraftRecord, CalendarDraftStatus, ClaimStatus, AdminStats, AdminUserRow, AdminVenueRow, AdminVenueFilter, AdminPlaceEventRow, AdminPostRow, AdminPostReportRow, AdminStoryReportRow, AdminConversationReportRow, AdminUserReportRow, AdminUserExtras, AdminUserStats, AdminVenueExtras, AdminPlaceEventExtras, AdminPostDetail, UserReportRecord, ReportMediaRecord, AuditAction, AuditFilter, AuditRecord, AuditRow, ReportResolution, UserStatus, FlashHiddenRecord, FlashListRecord, StoryHiddenRecord, FlashInviteRecord, FlashPositionRecord, FlashSessionRecord, Follow, FollowStatus, Page, PendingSignup, PostImageRecord, PostRecord, PostTagRecord, PostTagSpot, EventInviteRecord, GroupInviteRecord, EventAdminRecord, PostTagStatus, PostWithImages, Profile, ProfilePhotoRecord, SuggestionResponse, User, UserMfa, UserRole } from './types.ts';

/**
 * Portas (interfaces) que a lógica de negócio precisa. As implementações reais
 * (Prisma/Postgres, JWT de biblioteca etc.) entram depois, sem mudar as regras.
 */

export interface UserRepository {
  /** Cria usuário e perfil juntos. Lança DomainError CONFLICT se e-mail ou username já existirem. */
  create(user: User, profile: Profile): Promise<void>;
  findById(id: string): Promise<User | undefined>;
  findByEmail(email: string): Promise<User | undefined>;
  /** Contas ativas cujo e-mail (minúsculo, UTF-8) tem esse SHA-256 em hexadecimal. Para achar amigos nos contatos sem receber e-mails em claro. */
  findIdsByEmailHashes(hashes: string[]): Promise<string[]>;
  /** Contas ativas cujo celular (E.164) tem esse SHA-256 em hexadecimal. */
  findIdsByPhoneHashes(hashes: string[]): Promise<string[]>;
  /** Guarda (ou, com `null`, apaga) o celular. Lança DomainError CONFLICT se outra conta já usa o número. */
  setPhone(userId: string, phone: string | null): Promise<void>;
  /** Conta com esse celular (E.164), confirmado ou não. */
  findByPhone(phone: string): Promise<User | undefined>;
  /** Marca o celular como confirmado, só se a conta ainda usa esse mesmo número. Devolve false se o número mudou. */
  markPhoneVerified(userId: string, phone: string, at: Date): Promise<boolean>;
  /** Registra a denúncia de um perfil ou comentário. Denunciar a mesma coisa de novo atualiza a denúncia anterior. */
  addReport(report: UserReportRecord): Promise<void>;
  /** Guarda a data de nascimento (AAAA-MM-DD) só se ainda não houver uma. Devolve false se já existia. */
  setBirthDate(userId: string, birthDate: string): Promise<boolean>;
  /** Troca a data de nascimento (AAAA-MM-DD). */
  updateBirthDate(userId: string, birthDate: string): Promise<void>;
  /** Registra que a pessoa aceitou os Termos nesta versão. */
  acceptTerms(userId: string, version: string, at: Date): Promise<void>;
  /** Registra que a pessoa já passou pelo tutorial inicial. Não sobrescreve a data se já houver uma. */
  markOnboarded(userId: string, at: Date): Promise<void>;
  /** Registra que a pessoa abriu o app agora (começo de uma nova abertura). */
  markAppOpened(userId: string, at: Date): Promise<void>;
  /** Quantas vezes o app já pediu para cadastrar o celular e quando foi a última (vale para todos os aparelhos). */
  getPhonePrompt(userId: string): Promise<{ count: number; lastAt: Date | null }>;
  /** Registra mais um pedido de cadastro do celular. */
  markPhonePrompted(userId: string, at: Date): Promise<void>;
  /** Troca os gostos de rolê da pessoa (já validados) e, se vierem, os gêneros musicais. */
  setTastes(userId: string, tastes: string[], musicGenres?: string[]): Promise<void>;
  /**
   * Conclui o cadastro de uma conta criada pelo Google/Apple: troca o nome de usuário, guarda a data de nascimento e o aceite
   * dos Termos e tira a marca de pendente, tudo junto. Lança DomainError CONFLICT se o nome de usuário já for de outra pessoa.
   */
  completePendingProfile(userId: string, data: { username: string; displayName: string; birthDate: string; termsVersion: string; termsAcceptedAt: Date }): Promise<void>;
  /** Troca o hash da senha. */
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  findProfileById(userId: string): Promise<Profile | undefined>;
  findProfileByUsername(username: string): Promise<Profile | undefined>;
  /** Troca o @usuário (já normalizado e conferido como livre). */
  updateUsername(userId: string, username: string): Promise<void>;
  /** Mantém a ordem de `ids`; ignora ausentes e usuários suspensos. */
  findProfilesByIds(ids: string[]): Promise<Profile[]>;
  updateProfile(profile: Profile): Promise<void>;
  /** Guarda (ou, com `null`, remove) a foto de perfil. */
  setPhoto(userId: string, photo: ProfilePhotoRecord | null): Promise<void>;
  findPhoto(userId: string): Promise<ProfilePhotoRecord | undefined>;
  /** Busca por prefixo de username ou trecho do nome. Ignora suspensos e `excludeIds`. */
  searchProfiles(query: string, limit: number, excludeIds: string[]): Promise<Profile[]>;
}

export interface FollowRepository {
  get(followerId: string, followeeId: string): Promise<Follow | undefined>;
  /** Insere ou atualiza o status, preservando `createdAt` de uma linha existente. */
  save(follow: Follow): Promise<void>;
  delete(followerId: string, followeeId: string): Promise<boolean>;
  /** Remove o seguimento nos dois sentidos entre a e b. */
  deleteBetween(a: string, b: string): Promise<void>;
  /**
   * Mais recentes primeiro. `followers`: quem segue userId; `following`: quem userId segue.
   * `query` (já em minúsculas) filtra a outra ponta: @ começando com o termo ou nome contendo o termo.
   */
  list(userId: string, direction: Direction, status: FollowStatus, page: Page, query?: string): Promise<Follow[]>;
  count(userId: string, direction: Direction, status: FollowStatus, query?: string): Promise<number>;
  /** Aceita todas as solicitações pendentes recebidas por followeeId. Retorna quantas. */
  acceptAllPending(followeeId: string): Promise<number>;
  /** Seguimento mútuo aceito, sem bloqueio em nenhum sentido (mesma regra da view `friendships`). */
  listFriendIds(userId: string): Promise<string[]>;
  /** Quem `userId` segue (seguimento aceito), sem bloqueio em nenhum sentido. Inclui os amigos. */
  listFollowingIds(userId: string): Promise<string[]>;
}

export interface BlockRepository {
  /** Idempotente. */
  add(blockerId: string, blockedId: string, createdAt: Date): Promise<void>;
  remove(blockerId: string, blockedId: string): Promise<boolean>;
  exists(blockerId: string, blockedId: string): Promise<boolean>;
  existsEitherWay(a: string, b: string): Promise<boolean>;
  listBlockedBy(blockerId: string): Promise<string[]>;
  /** Todos os usuários com bloqueio em qualquer sentido com `userId`. */
  listRelatedIds(userId: string): Promise<string[]>;
}

export interface IdentityRepository {
  /** Conta do AskouT ligada a essa conta externa. */
  find(provider: ExternalProvider, subject: string): Promise<string | undefined>;
  link(provider: ExternalProvider, subject: string, userId: string, at: Date): Promise<void>;
  /** Contas externas ligadas a esta pessoa, mais antigas primeiro. */
  listForUser(userId: string): Promise<{ provider: ExternalProvider; subject: string; createdAt: Date }[]>;
  /** Desliga todas as contas dessa plataforma da pessoa. */
  unlink(provider: ExternalProvider, userId: string): Promise<void>;
}

/** Confere o token que a plataforma entrega ao navegador (assinatura, emissor, público e validade). */
/** O que o app precisa para abrir o login da plataforma. `iosClientId`: cliente nativo do iPhone (só Google). */
export interface SocialProviderInfo {
  provider: ExternalProvider;
  clientId: string;
  iosClientId?: string;
}

export interface IdentityVerifier {
  /** Plataformas configuradas, com o ID público do aplicativo (o navegador precisa dele para abrir o login). */
  providers(): SocialProviderInfo[];
  /** undefined se o token for inválido, adulterado, expirado ou de outro aplicativo. */
  verify(provider: ExternalProvider, idToken: string): Promise<IdentityClaims | undefined>;
}

export interface PendingSignupRepository {
  find(email: string): Promise<PendingSignup | undefined>;
  /** Insere ou substitui o cadastro pendente daquele e-mail. */
  save(pending: PendingSignup): Promise<void>;
  delete(email: string): Promise<void>;
  /**
   * Soma 1 às tentativas erradas de forma ATÔMICA e devolve o novo total
   * (undefined se o cadastro não existir mais). Atômico para que tentativas
   * simultâneas não furem o limite.
   */
  incrementAttempts(email: string): Promise<number | undefined>;
}

export interface PasswordResetRepository {
  find(userId: string): Promise<PasswordReset | undefined>;
  /** Insere ou substitui o pedido da pessoa. */
  save(reset: PasswordReset): Promise<void>;
  delete(userId: string): Promise<void>;
  /** Soma 1 às tentativas erradas de forma ATÔMICA e devolve o total (undefined se não existe mais). */
  incrementAttempts(userId: string): Promise<number | undefined>;
}

export interface PhoneCodeRepository {
  find(userId: string): Promise<PhoneCode | undefined>;
  /** Insere ou substitui o código da pessoa (um por vez, de qualquer finalidade). */
  save(code: PhoneCode): Promise<void>;
  delete(userId: string): Promise<void>;
  /** Soma 1 às tentativas erradas de forma ATÔMICA e devolve o total (undefined se não existe mais). */
  incrementAttempts(userId: string): Promise<number | undefined>;
}

/** Envio de SMS. Falha com erro comum se a mensagem não puder ser enviada. */
export interface SmsSender {
  sendCode(input: { to: string; code: string; purpose: 'LOGIN' | 'VERIFY'; expiresInMinutes: number }): Promise<void>;
}

export interface MfaRepository {
  find(userId: string): Promise<UserMfa | undefined>;
  /** Insere ou substitui. */
  save(record: UserMfa): Promise<void>;
  delete(userId: string): Promise<void>;
  /** Grava `step` como último usado só se for maior que o atual, de forma ATÔMICA, e zera as falhas. Devolve false se o código já foi usado. */
  useStep(userId: string, step: number): Promise<boolean>;
  /** Remove esse código de recuperação de forma ATÔMICA e zera as falhas. Devolve false se não existia (ou já foi usado). */
  useRecoveryCode(userId: string, codeHash: string): Promise<boolean>;
  /** Soma 1 às falhas de forma ATÔMICA e devolve o total (undefined se não existe). */
  incrementFailures(userId: string): Promise<number | undefined>;
  /** Bloqueia até `until` e zera as falhas. */
  lock(userId: string, until: Date): Promise<void>;
}

/** Cifra com chave do servidor (para segredos que precisam ser lidos de volta, como o do TOTP). */
export interface SecretBox {
  seal(plain: string): string;
  /** undefined se adulterado ou cifrado com outra chave. */
  open(sealed: string): string | undefined;
}

/** Comprovante curto de que a senha (ou a plataforma) já foi conferida e falta o código do autenticador. Não serve como sessão. */
export interface MfaChallengeTokens {
  readonly ttlSeconds: number;
  issue(userId: string): string;
  /** userId, ou undefined se inválido ou expirado. */
  verify(token: string): string | undefined;
}

/** Buscas do Explorar traduzidas em gostos. Dado de comportamento: tem prazo e a pessoa pode apagar. */
export interface SearchSignalRepository {
  add(record: SearchSignalRecord): Promise<void>;
  /** Mais recentes primeiro. */
  listByUser(userId: string, since: Date, limit: number): Promise<SearchSignalRecord[]>;
  deleteByUser(userId: string): Promise<number>;
  deleteOlderThan(userId: string, before: Date): Promise<number>;
}

/** Tempo que cada conteúdo ficou na tela de cada pessoa. Dado de comportamento: tem prazo e a pessoa pode apagar. */
export interface DwellRepository {
  addMany(records: DwellRecord[]): Promise<void>;
  /** Medições desde `since`, mais recentes primeiro. */
  listByUser(userId: string, since: Date, limit: number): Promise<DwellRecord[]>;
  /** Medições de todas as pessoas desde `since` (para o painel de retenção), mais recentes primeiro, até `limit`. */
  listAllSince(since: Date, limit: number): Promise<DwellRecord[]>;
  /** Apaga tudo da pessoa. Devolve quantas. */
  deleteByUser(userId: string): Promise<number>;
  /** Apaga as da pessoa anteriores a `before`. Devolve quantas. */
  deleteOlderThan(userId: string, before: Date): Promise<number>;
}

export interface CloakroomRepository {
  findSetting(placeEventId: string): Promise<CloakroomSettingRecord | undefined>;
  saveSetting(setting: CloakroomSettingRecord): Promise<void>;
  /** Cria o ticket com o próximo número do evento (sequencial, sem repetir). Devolve o ticket gravado. */
  createTicket(ticket: Omit<CloakroomTicketRecord, 'number'>): Promise<CloakroomTicketRecord>;
  findTicket(id: string): Promise<CloakroomTicketRecord | undefined>;
  findTicketByCode(placeEventId: string, code: string): Promise<CloakroomTicketRecord | undefined>;
  updateTicket(ticket: CloakroomTicketRecord): Promise<void>;
  findTicketByChargeId(chargeId: string): Promise<CloakroomTicketRecord | undefined>;
  /** Marca como pago só se ainda não estava (repetir o aviso não paga duas vezes). Devolve se mudou. */
  markPaid(id: string, paidAt: Date): Promise<boolean>;
  /** Tickets do evento, do mais novo para o mais antigo. */
  listByEvent(placeEventId: string): Promise<CloakroomTicketRecord[]>;
  /** Tickets da pessoa no evento (ou em todos, sem `placeEventId`), do mais novo para o mais antigo. */
  listByUser(userId: string, placeEventId?: string): Promise<CloakroomTicketRecord[]>;
}

export interface ConsentRepository {
  add(event: ConsentEventRecord): Promise<void>;
  /** Histórico da pessoa, mais recente primeiro, até `limit`. */
  listByUser(userId: string, limit: number): Promise<ConsentEventRecord[]>;
}

export interface RegionRepository {
  find(userId: string): Promise<RegionRecord | undefined>;
  /** Cria ou troca a região da pessoa. */
  upsert(region: RegionRecord): Promise<void>;
  delete(userId: string): Promise<boolean>;
  /** Regiões dentro da caixa (pré-filtro; o círculo exato é conferido por quem chama). */
  listInBox(box: { minLat: number; maxLat: number; minLng: number; maxLng: number }, limit: number): Promise<RegionRecord[]>;
}

/** Exportação e exclusão da conta (LGPD). */
export interface AccountRepository {
  /** Tudo o que a pessoa forneceu ou gerou, em dados simples (datas em texto ISO), sem arquivos de imagem ou vídeo. */
  exportData(userId: string): Promise<Record<string, unknown>>;
  /** A conta entra com Google ou Apple (nesse caso não tem senha própria para confirmar a exclusão). */
  hasExternalIdentity(userId: string): Promise<boolean>;
  /** Impulsionamentos pagos ainda em andamento. */
  activeBoostCount(userId: string, now: Date): Promise<number>;
  /** Apaga a conta e tudo o que depende dela, de uma vez. */
  deleteAccount(userId: string): Promise<void>;
}

export interface BoostRepository {
  create(boost: BoostRecord): Promise<void>;
  find(id: string): Promise<BoostRecord | undefined>;
  findByChargeId(chargeId: string): Promise<BoostRecord | undefined>;
  /** Do mais novo para o mais antigo. */
  listByVenue(venueId: string): Promise<BoostRecord[]>;
  /**
   * Confirma o pagamento SÓ se ainda estiver aguardando (idempotente: um aviso repetido do provedor devolve false).
   * Define a janela em que o anúncio aparece.
   */
  markPaid(id: string, paid: { paidAt: Date; startsAt: Date; endsAt: Date; chargeId?: string }): Promise<boolean>;
  /** Muda o estado só se o atual estiver em `from`. Devolve se mudou. */
  transition(id: string, from: BoostStatus[], to: BoostStatus): Promise<boolean>;
  /** Pagos cuja janela inclui `now`. */
  listActive(now: Date): Promise<BoostRecord[]>;
}

/**
 * Contadores do relatório do anúncio. Cada pessoa conta no máximo uma vez por anúncio, dia e tipo.
 * A marcação de "já contei" guarda só uma chave embaralhada (nunca o id da pessoa) e é apagada em 2 dias.
 */
export interface BoostStatsRepository {
  /** Se a chave ainda não foi contada nesse anúncio, dia e tipo, marca e soma 1 no contador do local de exibição. Devolve se contou. */
  countOnce(entry: { boostId: string; day: string; kind: BoostStatKind; placement: BoostPlacement; viewerKey: string }): Promise<boolean>;
  /** Se a chave já foi contada (serve para só contar o clique no ingresso de quem viu o anúncio). */
  wasCounted(entry: { boostId: string; day: string; kind: BoostStatKind; viewerKey: string }): Promise<boolean>;
  /** Contadores do anúncio, do dia mais antigo para o mais novo. */
  listByBoost(boostId: string): Promise<BoostStatRow[]>;
  /** Apaga as marcações de dias anteriores a `day` (os contadores ficam). Devolve quantas apagou. */
  purgeSeenBefore(day: string): Promise<number>;
}

/** Ofertas relâmpago dos locais. */
export interface OfferRepository {
  /** Insere a oferta. CONFLICT se o local já tem uma ativa (uma por vez, mesmo com publicações ao mesmo tempo). */
  create(offer: VenueOfferRecord, now: Date): Promise<void>;
  find(id: string): Promise<VenueOfferRecord | undefined>;
  /** Do mais novo para o mais antigo. */
  listByVenue(venueId: string, limit: number): Promise<VenueOfferRecord[]>;
  /** Oferta do local no ar em `now` (não encerrada e dentro da janela). */
  findActiveByVenue(venueId: string, now: Date): Promise<VenueOfferRecord | undefined>;
  /** Quantas ofertas o local publicou desde `since` (inclui as encerradas). */
  countSince(venueId: string, since: Date): Promise<number>;
  /** Encerra antes do fim. Devolve se havia uma no ar. */
  end(id: string, now: Date): Promise<boolean>;
  /** Todas as ofertas no ar em `now`. */
  listActive(now: Date): Promise<VenueOfferRecord[]>;
}

/** Cobrança criada no provedor de pagamento. */
export interface PaymentCharge {
  chargeId: string;
  /** Pix copia e cola. */
  pixCode: string | null;
  /** Página de pagamento do provedor (cartão, boleto etc.). */
  checkoutUrl: string | null;
}

/** Porta do provedor de pagamento (Pix, cartão…). O núcleo não conhece nenhum provedor em particular. */
export interface PaymentGateway {
  /** Qual provedor está de fato configurado neste servidor (“none”: nenhum, então não dá para ligar o pagamento). */
  readonly provider: 'sandbox' | 'stripe' | 'none';
  /** Só o ambiente de teste permite “simular pagamento”. */
  readonly sandbox: boolean;
  /** `returnPath`: página do app para onde o provedor devolve a pessoa depois do pagamento (ex.: /bares/ID/impulsionar). */
  createCharge(input: { reference: string; amountCents: number; description: string; returnPath?: string }): Promise<PaymentCharge>;
  /**
   * Confere a autenticidade do aviso do provedor (assinatura) e devolve a cobrança e se foi paga; `undefined` se não for válido.
   * `amountCents`, quando o provedor informa, é o valor que ele recebeu: o núcleo recusa liberar se não bater com o pedido.
   */
  parseWebhook(headers: Record<string, string | undefined>, rawBody: string): Promise<{ chargeId: string; paid: boolean; amountCents?: number } | undefined>;
}

/** Configurações do aplicativo que a gestão liga e desliga pelo painel, sem reiniciar nada. */
/** Quem pode receber o "Quem topa hoje?" agora. Tudo é conferido no banco, numa consulta por página. */
export interface NowNudgeCandidateQuery {
  /** Abriu o app desde então. */
  activeSince: Date;
  /** Nascida antes disso (ou sem data informada): o NOW é para maiores de 18. */
  bornBefore: Date;
  /** Não recebeu o convite desde então (intervalo mínimo entre dois). */
  nudgedSince: Date;
  /** Começo da janela do limite por semana e quantos cabem nela. */
  weekSince: Date;
  maxPerWeek: number;
  /** Não ligou o NOW desde então (hoje ela já ligou: não precisa do convite). */
  onSince: Date;
}

/** Limites por pessoa do "Quem topa hoje?" (o registro de quem recebeu fica em FlashUsage, kind NUDGE). */
export interface NowNudgeAudienceRepository {
  /**
   * Ids de quem pode receber, em ordem, depois de `after`: conta ativa, com pelo menos um amigo, com aparelho para push,
   * sem "silenciar todas" nem o próprio convite silenciado, e dentro dos limites da consulta.
   */
  listCandidates(query: NowNudgeCandidateQuery, after: string | null, limit: number): Promise<string[]>;
  /** Grava que essas pessoas receberam o convite. */
  record(userIds: string[], at: Date): Promise<void>;
}

export interface AppSettingRecord {
  key: string;
  value: string;
  updatedAt: Date;
  /** Quem mudou por último (sem chave estrangeira: sobrevive à remoção da conta). */
  updatedBy: string | null;
}

export interface AppSettingsRepository {
  get(key: string): Promise<AppSettingRecord | undefined>;
  /** Grava ou troca o valor. */
  set(setting: AppSettingRecord): Promise<void>;
}

/** Loja onde a compra dentro do app foi feita. */
export type StoreName = 'APPLE' | 'GOOGLE';

/** Compra dentro do app já conferida na loja. */
export interface VerifiedStorePurchase {
  /** Identificador único da compra na loja (impede usar o mesmo recibo duas vezes). */
  transactionId: string;
  /** Produto comprado, por exemplo `askout.boost.3d`. */
  productId: string;
  /** false se a loja já devolveu o dinheiro ou cancelou a compra. */
  active: boolean;
}

/**
 * Porta que confere, no servidor, o recibo de uma compra dentro do app (App Store ou Google Play).
 * O aplicativo nunca decide sozinho que pagou: só a resposta desta porta libera o anúncio.
 */
export interface StorePurchaseVerifier {
  /** `undefined` se o recibo for falso, de outro app ou ilegível. */
  verify(input: { store: StoreName; receipt: string }): Promise<VerifiedStorePurchase | undefined>;
  /** Se existir e devolver false, a loja não tem conferente configurado e o pedido nem é criado. */
  supports?(store: StoreName): boolean;
}

export interface AvailabilityRepository {
  /** Insere o horário. Lança DomainError CONFLICT se já houver horário do mesmo usuário que se sobreponha. */
  add(slot: AvailabilitySlotRecord): Promise<void>;
  /** Remove só se o horário for do usuário. Retorna se removeu. */
  delete(userId: string, slotId: string): Promise<boolean>;
  /** Horários dos usuários que se sobrepõem a [from, to), ordenados por início. */
  listForUsers(userIds: string[], from: Date, to: Date): Promise<AvailabilitySlotRecord[]>;
  /** Quantidade de horários do usuário que ainda não terminaram em `since`. */
  countActive(userId: string, since: Date): Promise<number>;
  /** A pessoa mostra os horários para os amigos? (começa desligado) */
  isSharing(userId: string): Promise<boolean>;
  setSharing(userId: string, on: boolean): Promise<void>;
  /** Destas pessoas, as que mostram os horários para os amigos. */
  sharingAmong(userIds: string[]): Promise<string[]>;
}

export interface FlashRepository {
  /**
   * Cada vez que alguém ligou o NOW entre `since` (inclusive) e `until` (exclusive), das mais novas para as mais antigas,
   * até `limit`. Vem do registro de uso, que dura mais que as sessões. Opcional: sem ele a gestão só não vê esses números.
   */
  listTurnedOn?(since: Date, until: Date, limit: number): Promise<{ userId: string; at: Date }[]>;
  /** Sessão ligada e ainda não expirada em `now`. */
  findActiveSession(userId: string, now: Date): Promise<FlashSessionRecord | undefined>;
  listActiveSessions(userIds: string[], now: Date): Promise<FlashSessionRecord[]>;
  /** Quando a pessoa ligou o NOW pela última vez (qualquer sessão ainda guardada, ligada ou não). */
  lastSessionStart(userId: string): Promise<Date | undefined>;
  /** Insere a sessão. CONFLICT se a pessoa já tem uma ligada e não expirada (uma por vez). */
  createSession(session: FlashSessionRecord, now: Date): Promise<void>;
  /** Encerra a sessão ativa da pessoa. Retorna se havia uma. */
  endSession(userId: string, now: Date): Promise<boolean>;
  /** Troca o fim da sessão ativa da pessoa. Retorna se havia uma. */
  extendSession(userId: string, now: Date, expiresAt: Date): Promise<boolean>;
  /** Troca o recado (etiqueta) da sessão aberta. `false` se não há sessão ligada. */
  setSessionNote(userId: string, now: Date, note: string | null): Promise<boolean>;

  /** Insere o convite. CONFLICT se já há um aberto (pendente ou aceito, não expirado) entre os dois, em qualquer sentido. */
  createInvite(invite: FlashInviteRecord, now: Date): Promise<void>;
  getInvite(id: string): Promise<FlashInviteRecord | undefined>;
  /** Atualiza status e datas de um convite existente. Ao sair de ACCEPTED, apaga as posições. */
  saveInvite(invite: FlashInviteRecord): Promise<void>;
  /** Convites em que a pessoa participa, pendentes ou aceitos, ainda não expirados em `now`. */
  listOpenInvitesFor(userId: string, now: Date): Promise<FlashInviteRecord[]>;
  /** Pendentes viram CANCELED e aceitos viram ENDED, e as posições somem. Retorna quantos. */
  closeOpenInvitesOf(userId: string, now: Date): Promise<number>;
  closeOpenInvitesBetween(a: string, b: string, now: Date): Promise<number>;

  /** Grava a ocultação de `ownerId` para `otherId`. Sem nenhum dos dois ligados, a linha some. Idempotente. */
  setHidden(record: FlashHiddenRecord): Promise<void>;
  /** Linhas em que a pessoa é `ownerId` ou `otherId`. */
  listHidden(userId: string): Promise<FlashHiddenRecord[]>;

  upsertPosition(position: FlashPositionRecord): Promise<void>;
  listPositions(inviteId: string): Promise<FlashPositionRecord[]>;
  /** Apaga a posição de uma pessoa num encontro (ela saiu e o encontro seguiu com os outros). */
  deletePosition(inviteId: string, userId: string): Promise<void>;
  /** Convites para entrar no encontro `meetId` (encontro em grupo), pendentes ou aceitos, do mais antigo ao mais novo. */
  listMeetInvites(meetId: string): Promise<FlashInviteRecord[]>;

  /** "Perguntar se está livre": grava (ou renova) o pedido de `askerId` para `targetId`. */
  recordAsk(askerId: string, targetId: string, at: Date): Promise<void>;
  /** Quando `askerId` perguntou a `targetId` pela última vez, se perguntou. */
  lastAsk(askerId: string, targetId: string): Promise<Date | undefined>;
  /** Quem perguntou a `targetId` desde `since`. */
  listAskersOf(targetId: string, since: Date): Promise<string[]>;
  /** Apaga os pedidos recebidos por `targetId` (ele ligou o NOW). */
  clearAsksFor(targetId: string): Promise<void>;

  /** Listas de transmissão da pessoa, das mais antigas para as mais novas. */
  listLists(ownerId: string): Promise<FlashListRecord[]>;
  getList(id: string): Promise<FlashListRecord | undefined>;
  /** Cria ou substitui a lista (pelo id). */
  saveList(list: FlashListRecord): Promise<void>;
  /** Apaga a lista. Retorna se existia. */
  deleteList(id: string): Promise<boolean>;

  /**
   * Faxina: convites vencidos viram EXPIRED/ENDED, posições de encontros que não estão mais abertos
   * são apagadas e registros fechados (e pedidos "está livre?") há mais de 24 h saem do banco.
   */
  purgeExpired(now: Date): Promise<{ invites: number; positions: number; removed: number }>;
}

export interface ConversationRepository {
  /** Idempotente: devolve a conversa da dupla, criando (com os dois participantes) se não existir. */
  getOrCreateDirect(a: string, b: string, id: string, now: Date): Promise<ConversationRecord>;
  findById(id: string): Promise<ConversationRecord | undefined>;
  /**
   * Idempotente: a conversa de `customerId` com a página do local (com o dono `ownerId` como a outra ponta), separada
   * da conversa pessoal entre os dois. Se o local trocou de dono, a outra ponta passa a ser o dono novo.
   */
  getOrCreateVenueDirect(venueId: string, customerId: string, ownerId: string, id: string, now: Date): Promise<ConversationRecord>;
  /** Conversa 1 a 1 da dupla, se existir (não cria). */
  findDirect(a: string, b: string): Promise<ConversationRecord | undefined>;
  /** Estado da solicitação de mensagem de uma conversa 1 a 1 (só os campos informados mudam). */
  setRequest(conversationId: string, patch: { requestToId?: string | null; requestDeclinedAt?: Date | null; acceptedAt?: Date | null }): Promise<void>;
  /** A pessoa (perfil público) escolheu receber mensagens de quem ela não segue direto na caixa de conversas. */
  getOpenDms(userId: string): Promise<boolean>;
  setOpenDms(userId: string, on: boolean): Promise<void>;
  /** A pessoa mostra a bolinha verde de online (padrão: sim). */
  getShowOnline(userId: string): Promise<boolean>;
  setShowOnline(userId: string, on: boolean): Promise<void>;
  /** Dentre `userIds`, quem escondeu a bolinha de online. */
  listHiddenOnline(userIds: readonly string[]): Promise<string[]>;
  /** Quem participa da conversa (dois na 1 a 1; os que entraram no grupo). */
  participantIds(conversationId: string): Promise<string[] | undefined>;
  /** Cria a conversa de grupo só com quem organiza. */
  createGroup(input: { id: string; name: string; ownerId: string; now: Date; eventPostId?: string; community?: boolean }): Promise<ConversationRecord>;
  /** Convite para o grupo de amigos. Devolve false se a pessoa já tinha convite pendente (o primeiro vale). */
  addGroupInvite(conversationId: string, userId: string, invitedById: string, now: Date, shareHistory: boolean): Promise<boolean>;
  /** Apaga o convite pendente. Devolve false se não havia. */
  removeGroupInvite(conversationId: string, userId: string): Promise<boolean>;
  /** Convites pendentes do grupo, mais antigos primeiro. */
  listGroupInvites(conversationId: string): Promise<GroupInviteRecord[]>;
  /** Convites pendentes que a pessoa recebeu, mais recentes primeiro. */
  listGroupInvitesForUser(userId: string): Promise<GroupInviteRecord[]>;
  /** Grupos criados para este evento (post), o mais antigo primeiro. */
  groupIdsForEventPost(postId: string): Promise<string[]>;
  /** Idempotente: coloca a pessoa no grupo. */
  addParticipant(conversationId: string, userId: string, now: Date): Promise<void>;
  /**
   * Saiu do grupo (de amigos) mas guarda o histórico: deixa de ser membro (some de `participantIds`, dos administradores
   * e do acesso a eventos pelo cartão) e a conversa segue na lista dela, só para ler até `at`, até ela excluir.
   */
  markLeft(conversationId: string, userId: string, at: Date): Promise<void>;
  /** Quando a pessoa saiu do grupo guardando o histórico (nulo se é membro ou nunca esteve). */
  leftAt(conversationId: string, userId: string): Promise<Date | null>;
  /** Exclui a conversa para quem já saiu. Sem ninguém mais (nem membros nem quem guardou o histórico), o grupo é apagado. */
  forget(conversationId: string, userId: string): Promise<void>;
  /** Tira a pessoa do grupo (idempotente). Quem entrou primeiro vem primeiro em `participantIds`. */
  removeParticipant(conversationId: string, userId: string): Promise<void>;
  /** Apaga o grupo para todos: conversa, mensagens, membros e preferências. Só vale para conversas GROUP. */
  deleteGroup(conversationId: string): Promise<void>;
  /** Quem é administrador (não inclui o dono) no grupo da conversa. */
  adminIds(conversationId: string): Promise<string[]>;
  /** Faz ou desfaz um administrador. Só vale para quem é membro e não é o dono. */
  setAdmin(conversationId: string, userId: string, admin: boolean): Promise<void>;
  /** Muda nome, foto (nula apaga) e/ou dono do grupo. */
  updateGroup(conversationId: string, patch: { name?: string; imageUrl?: string | null; ownerId?: string }): Promise<void>;
  /** Conversas do usuário, da mais recente para a mais antiga (por última mensagem, depois criação). */
  listForUser(userId: string, hiddenSenderIds?: readonly string[]): Promise<ConversationSummaryRecord[]>;
  /** Com `attachment`, grava junto os bytes (áudio, foto ou vídeo) na mesma operação. */
  addMessage(message: MessageRecord, attachment?: { mime: string; data: Uint8Array }): Promise<void>;
  /** Bytes de uma foto ou vídeo (kind IMAGE ou VIDEO). */
  findMedia(messageId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Apaga para todos: marca `deletedAt`, limpa o texto, os bytes e as reações. Devolve false se já estava apagada. */
  softDeleteMessage(messageId: string, at: Date): Promise<boolean>;
  /** Define a reação da pessoa à mensagem; `emoji` nulo remove. Uma por pessoa. */
  setReaction(messageId: string, userId: string, emoji: string | null, at: Date): Promise<void>;
  listReactions(messageIds: readonly string[]): Promise<MessageReactionRecord[]>;
  /** Fixar, silenciar, arquivar e a cor da conversa são só de quem pediu. */
  setPrefs(conversationId: string, userId: string, patch: { pinnedAt?: Date | null; muted?: boolean; color?: string | null; archivedAt?: Date | null }): Promise<void>;
  getPrefs(conversationId: string, userId: string): Promise<ConversationPrefsRecord>;
  countPinned(userId: string): Promise<number>;
  /** Quem silenciou a conversa (não recebe aviso das mensagens dela). */
  mutedUserIds(conversationId: string): Promise<string[]>;
  /** Ids das conversas de todos os grupos de amigos (para o aviso semanal da sequência). */
  listCommunityIds(): Promise<string[]>;
  /** Bytes da mensagem de voz (só de mensagens kind AUDIO). */
  findAudio(messageId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Marca que `userId` ouviu a mensagem de voz (só a primeira vez conta). */
  markAudioPlayed(messageId: string, userId: string, at: Date): Promise<void>;
  /** Quem já ouviu cada uma destas mensagens de voz. */
  listAudioPlays(messageIds: readonly string[]): Promise<{ messageId: string; userId: string }[]>;
  findMessage(id: string): Promise<MessageRecord | undefined>;
  /** Grava a resposta ao cartão só se ainda não houver uma. Devolve false se já tinha. */
  setSuggestionResponse(messageId: string, response: SuggestionResponse, at: Date): Promise<boolean>;
  /** Volta o cartão para "sem resposta", só se a resposta atual for `expected`. Devolve false se não era. */
  clearSuggestionResponse(messageId: string, expected: SuggestionResponse): Promise<boolean>;
  /** Quem sugeriu cancela: só cartão sem resposta ou aceito vira CANCELED. Devolve false se não deu. */
  withdrawSuggestion(messageId: string, at: Date): Promise<boolean>;
  /** Mensagens em ordem cronológica. `before` pagina para trás (só as anteriores a esse instante). */
  listMessages(conversationId: string, limit: number, before?: Date, excludeSenderIds?: readonly string[], after?: Date): Promise<MessageRecord[]>;
  /** As primeiras mensagens depois de `after`, em ordem cronológica. */
  listMessagesAfter(conversationId: string, limit: number, after: Date): Promise<MessageRecord[]>;
  /** Mensagens de voz, fotos, vídeos e textos com link (http/https), da mais recente para a mais antiga. Sem as apagadas. */
  listShared(conversationId: string, limit: number, excludeSenderIds?: readonly string[], after?: Date): Promise<MessageRecord[]>;
  /** "Limpar conversa": só para `userId`. Mensagens até `at` deixam de aparecer para ele (listas, não lidas e prévia). */
  setCleared(conversationId: string, userId: string, at: Date): Promise<void>;
  /** Quando a pessoa limpou a conversa pela última vez, ou null. */
  getCleared(conversationId: string, userId: string): Promise<Date | null>;
  /** Uma denúncia por pessoa e conversa (ou por mensagem): denunciar de novo atualiza motivo e detalhes. */
  addReport(report: ConversationReportRecord): Promise<void>;
  /** Até quando cada participante leu a conversa (null = nunca abriu). */
  listReads(conversationId: string): Promise<{ userId: string; lastReadAt: Date | null }[]>;
  /** Marca como lida até `now` para `userId`. */
  markRead(conversationId: string, userId: string, now: Date): Promise<void>;
  /**
   * Mensagens das conversas 1 a 1 de `userId` desde `since` (sem as apagadas e sem as do sistema), mais recentes primeiro.
   * Só quem e quando: serve para medir a proximidade entre amigos, nunca lê o texto.
   */
  directActivity(userId: string, since: Date, limit: number): Promise<DirectActivityRow[]>;
  /** Quantas mensagens `userId` enviou desde `since` (limite de envio). */
  countSentSince(userId: string, since: Date): Promise<number>;
  /** A pessoa está numa conversa em que o evento (post) foi compartilhado: pode abri-lo mesmo sem seguir o dono. */
  hasPostEventAccess(userId: string, postId: string): Promise<boolean>;
  /** Conversas em que `senderId` mandou o evento (post): quem está nelas foi convidado por ele. */
  postEventConversationIds(postId: string, senderId: string): Promise<string[]>;
}

export interface MeetupRepository {
  /** Grava o encontro com os participantes (quem organiza já confirmado). */
  create(meetup: MeetupRecord): Promise<void>;
  find(id: string): Promise<MeetupRecord | undefined>;
  /** Encontros de uma conversa, o mais próximo no tempo primeiro. */
  listForConversation(conversationId: string): Promise<MeetupRecord[]>;
  /** Responde ao convite só se ainda estiver INVITED. Devolve false se já respondeu (ou não foi convidado). */
  respond(meetupId: string, userId: string, status: 'CONFIRMED' | 'DECLINED', at: Date): Promise<boolean>;
  /** Muda o título e/ou o estado (cancelar). */
  update(meetupId: string, patch: { title?: string; status?: 'ACTIVE' | 'CANCELLED'; eventPostId?: string }): Promise<void>;
  /** O evento criado por uma pessoa mudou de nome: os encontros ligados a ele (pelo ID) passam a usar o nome novo. */
  renameForEventPost(postId: string, title: string): Promise<void>;
  /** Convida (ou convida de novo quem recusou). Quem já confirmou ou está convidado fica como está. Devolve os que ficaram INVITED agora. */
  invite(meetupId: string, userIds: string[]): Promise<string[]>;
  /** Quem sai ou é removido do grupo deixa de constar nos encontros dele: CONFIRMED e INVITED viram DECLINED (menos quem organiza). */
  declineAllFor(conversationId: string, userId: string, at: Date): Promise<void>;
  /** Encontros em que a pessoa organiza ou foi convidada, o mais recente primeiro. */
  listForUser(userId: string, limit: number): Promise<MeetupRecord[]>;
  /** Quantos encontros a pessoa criou desde `since` (limite de criação). */
  countCreatedSince(userId: string, since: Date): Promise<number>;
  /** Apaga o encontro de vez (participantes, datas e o cartão dele na conversa vão junto). */
  remove(meetupId: string): Promise<void>;
}

/** Votação de datas: votação, participantes, votos, propostas e confirmações. */
export interface SchedulingRepository {
  /** Grava a votação com os participantes (quem organiza inclusive). */
  create(poll: PollRecord, participantIds: string[], at: Date): Promise<void>;
  find(id: string): Promise<PollRecord | undefined>;
  /** A votação deste evento (post), se houver: a mais recente que não foi cancelada (senão, a mais recente). */
  findByEventPost(postId: string): Promise<PollRecord | undefined>;
  /** Votações de uma conversa, a mais recente primeiro. */
  listForConversation(conversationId: string): Promise<PollRecord[]>;
  /** Votações ainda em votação cujo prazo já passou e que ainda não avisaram ninguém. */
  listDeadlinePassed(now: Date, limit: number): Promise<PollRecord[]>;
  /** Votações abertas (votando ou confirmando) em que a pessoa participa, a mais recente primeiro. */
  listOpenForUser(userId: string, limit: number): Promise<PollRecord[]>;
  listParticipants(pollId: string): Promise<PollParticipantRecord[]>;
  /** Põe mais alguém na votação (idempotente). */
  addParticipant(pollId: string, userId: string, at: Date): Promise<void>;
  /** Tira alguém da votação, com os votos dele (idempotente). */
  removeParticipant(pollId: string, userId: string): Promise<void>;
  listVotes(pollId: string): Promise<PollVoteRecord[]>;
  /** Define (ou, com `null`, apaga) o voto da pessoa nos dias. Um voto por pessoa, votação e dia. */
  setVotes(pollId: string, userId: string, dates: string[], status: 'YES' | 'MAYBE' | 'NO' | null, at: Date): Promise<void>;
  /** "Concluí minha votação" (ou `null` para reabrir). */
  setFinished(pollId: string, userId: string, at: Date | null): Promise<void>;
  updatePoll(pollId: string, patch: { status?: PollStatus; title?: string; rangeStart?: string; rangeEnd?: string; confirmationPolicy?: 'UNANIMITY' | 'MAJORITY' | 'MANUAL'; finalProposalId?: string | null; meetupId?: string | null; votingClosedAt?: Date | null; eventPostId?: string | null; deadlineNotifiedAt?: Date | null }): Promise<void>;
  createProposal(proposal: PollProposalRecord): Promise<void>;
  findProposal(id: string): Promise<PollProposalRecord | undefined>;
  /** Propostas da votação, a mais recente primeiro. */
  listProposals(pollId: string): Promise<PollProposalRecord[]>;
  updateProposal(id: string, patch: { status: PollProposalStatus }): Promise<void>;
  /** Uma resposta por pessoa e proposta (a nova substitui a anterior). */
  setConfirmation(proposalId: string, pollId: string, userId: string, status: 'CONFIRMED' | 'ADJUST' | 'DECLINED', at: Date): Promise<void>;
  listConfirmations(proposalId: string): Promise<PollConfirmationRecord[]>;
}

/** Eventos que a pessoa decidiu postar no próprio perfil. */
export interface ProfileEventRepository {
  /** Devolve false se já estava postado. */
  add(userId: string, eventId: string, at: Date): Promise<boolean>;
  remove(userId: string, eventId: string): Promise<boolean>;
  has(userId: string, eventId: string): Promise<boolean>;
  /** Mais recentes primeiro. `postId` vem quando o item é um evento criado por outra pessoa e repostado. */
  list(userId: string, page: Page): Promise<{ eventId: string; postId?: string; createdAt: Date }[]>;
  /** Conta eventos de local e de pessoas repostados. */
  count(userId: string): Promise<number>;
  /** Repostar um evento criado por outra pessoa (um post). Devolve false se já estava. */
  addPost(userId: string, postId: string, at: Date): Promise<boolean>;
  removePost(userId: string, postId: string): Promise<boolean>;
  hasPost(userId: string, postId: string): Promise<boolean>;
  /** Reposts de eventos de pessoas feitos por qualquer um de `userIds`, mais recentes primeiro (alimenta o Início). */
  listPostReposts(userIds: string[], limit: number, before?: Date): Promise<{ userId: string; postId: string; createdAt: Date }[]>;
  /** Eventos de local postados no perfil por qualquer um de `userIds`, mais recentes primeiro (alimenta o Início). */
  listPlaceReposts(userIds: string[], limit: number, before?: Date): Promise<{ userId: string; eventId: string; createdAt: Date }[]>;
}

export interface PostRepository {
  create(post: PostRecord, images: PostImageRecord[]): Promise<void>;
  findById(id: string): Promise<PostWithImages | undefined>;
  /** Posts escritos por qualquer um de `authorIds` OU em que alguém de `taggedIds` aceitou a marcação. Mais recentes primeiro. */
  listFor(authorIds: string[], taggedIds: string[], page: Page, only?: PostKindFilter, scope?: PostScope): Promise<PostWithImages[]>;
  /** Data do post mais antigo que `listFor` traria com os mesmos filtros (sem página). */
  oldestFor(authorIds: string[], taggedIds: string[], scope?: PostScope): Promise<Date | undefined>;
  /** Eventos de pessoa (não arquivados) que começam depois de `from` e até `to`. Mais cedo primeiro. */
  listEventsStartingBetween(from: Date, to: Date, limit: number): Promise<PostWithImages[]>;
  /**
   * Eventos públicos (não privados, não arquivados) criados por algum de `authorIds` que ainda não acabaram em `from`
   * e começam até `to`. Mais cedo primeiro. Alimenta "Eventos dos seus amigos" no Início.
   */
  listUpcomingEventsByAuthors(authorIds: string[], from: Date, to: Date, limit: number): Promise<PostWithImages[]>;
  /** Mesma regra de `listFor`, para uma pessoa só (escritos por ela ou em que ela aceitou a marcação). */
  countFor(userId: string, only?: PostKindFilter): Promise<number>;
  createTags(postId: string, userIds: string[], at: Date): Promise<void>;
  tagsFor(postIds: string[]): Promise<PostTagRecord[]>;
  /** Muda o status de uma marcação existente. Devolve false se a pessoa não foi marcada nesse post. */
  respondTag(postId: string, userId: string, status: PostTagStatus): Promise<boolean>;
  /** Põe (ou tira, com null) o ponto da marcação numa foto do post. False se a marcação não existe. */
  setTagSpot(postId: string, userId: string, spot: PostTagSpot | null): Promise<boolean>;
  /** Apaga a marcação (quem postou desfez). False se não havia. */
  removeTag(postId: string, userId: string): Promise<boolean>;
  /** Dos `userIds`, quem ligou as marcações automáticas (entram aceitas, sem pedir aprovação). */
  autoTagUsers(userIds: string[]): Promise<Set<string>>;
  setAutoTags(userId: string, on: boolean): Promise<void>;
  /** Registra convites para o evento; quem já foi convidado mantém o primeiro convite. Devolve só os novos. */
  addInvites(postId: string, userIds: string[], invitedById: string, at: Date): Promise<string[]>;
  /** Convites do evento, mais antigos primeiro. */
  listInvites(postId: string): Promise<EventInviteRecord[]>;
  /** Eventos criados dentro do grupo de amigos (id da conversa do grupo), mais recentes primeiro. Inclui arquivados. */
  listByOriginGroup(conversationId: string): Promise<PostWithImages[]>;
  isInvited(postId: string, userId: string): Promise<boolean>;
  /** Desfaz o convite (e a marcação) de `userId` no evento. Devolve false se não havia convite. */
  removeInvite(postId: string, userId: string): Promise<boolean>;
  /** Admins do evento (sem o dono), mais antigos primeiro. */
  listEventAdmins(postId: string): Promise<EventAdminRecord[]>;
  isEventAdmin(postId: string, userId: string): Promise<boolean>;
  /** Grava o adiado do evento (`at` nulo tira), sem contar como edição. Devolve false se o post não existe. */
  setEventPostponed(postId: string, state: PostponedState): Promise<boolean>;
  /** Marca (`at`) ou tira (nulo) o cancelado do evento, sem contar como edição. Devolve false se o post não é evento. */
  setEventCancelled(postId: string, at: Date | null): Promise<boolean>;
  /** Torna `userId` admin do evento. Devolve false se já era. */
  addEventAdmin(postId: string, userId: string, addedById: string, at: Date): Promise<boolean>;
  /** Tira `userId` dos admins do evento. Devolve false se não era. */
  removeEventAdmin(postId: string, userId: string): Promise<boolean>;
  /** Posts em que `userId` foi marcado e ainda não respondeu, mais recentes primeiro. */
  listPendingTags(userId: string, page: Page): Promise<PostWithImages[]>;
  /** Posts em que `userId` foi marcado e já respondeu (aceitou: aparece no perfil; recusou: oculto), mais recentes primeiro. */
  listAnsweredTags(userId: string, page: Page): Promise<PostWithImages[]>;
  /** Só apaga se `authorId` é o autor. Devolve false se não existia ou era de outra pessoa. */
  delete(postId: string, authorId: string): Promise<boolean>;
  /** Troca legenda, lugar e dados do evento. Só o autor. Devolve false se não existe ou é de outra pessoa. */
  update(postId: string, authorId: string, patch: PostPatch): Promise<boolean>;
  /** Arquiva (`at`) ou desarquiva (`null`). Só o autor. */
  setArchived(postId: string, authorId: string, at: Date | null): Promise<boolean>;
  /** Arquivados do autor, mais recentes primeiro. */
  listArchived(authorId: string, page: Page): Promise<PostWithImages[]>;
  /**
   * Troca os bytes de uma foto enviada do post (ajuste/recorte). A foto ganha um id novo (`newId`) para o endereço dela mudar
   * e nenhum cache mostrar a versão antiga. Devolve false se a foto não é desse post ou é de lugar.
   */
  replaceImage(postId: string, imageId: string, newId: string, mime: string, data: Uint8Array): Promise<boolean>;
  /** Troca a capa (a primeira foto) por uma foto enviada; sem fotos, a foto enviada vira a capa. */
  /** `uploadedById`: quem enviou a capa (nulo quando é o próprio autor do post). */
  setCover(postId: string, newId: string, mime: string, data: Uint8Array, uploadedById?: string | null): Promise<void>;
  /** Capa do evento vira a foto de um local do Google (referência e crédito), no lugar da primeira foto. */
  setPlaceCover(postId: string, newId: string, placePhotoRef: string, placePhotoAuthor: string | null): Promise<void>;
  /** "Não tenho interesse": o post some das listas de `userId` (`listFor` com `scope.hideFor`). */
  hide(postId: string, userId: string): Promise<void>;
  /** Dos `postIds`, os que `userId` escondeu com "Não tenho interesse". */
  hiddenAmong(userId: string, postIds: string[]): Promise<string[]>;
  like(postId: string, userId: string, at: Date): Promise<void>;
  unlike(postId: string, userId: string): Promise<void>;
  /** Curtidas de cada post e se `viewerId` curtiu. */
  likeStats(postIds: string[], viewerId: string): Promise<{ postId: string; count: number; liked: boolean }[]>;
  /** Quem curtiu o post, mais recente primeiro. */
  listLikers(postId: string, page: Page): Promise<string[]>;
  /** Curtidas e comentários da pessoa desde `since`, mais recentes primeiro. Alimenta as recomendações. */
  listEngagement(userId: string, since: Date, limit: number): Promise<EngagementRow[]>;
  addComment(comment: PostCommentRecord): Promise<void>;
  findComment(id: string): Promise<PostCommentRecord | undefined>;
  /** Mais antigos primeiro. */
  listComments(postId: string, page: Page): Promise<PostCommentRecord[]>;
  deleteComment(id: string): Promise<void>;
  /** Curtir comentário (de novo não duplica) e tirar a curtida. */
  likeComment(commentId: string, userId: string, at: Date): Promise<void>;
  unlikeComment(commentId: string, userId: string): Promise<void>;
  /** Curtidas de cada comentário e se `viewerId` curtiu. */
  commentLikeStats(commentIds: string[], viewerId: string): Promise<{ commentId: string; count: number; liked: boolean }[]>;
  commentCounts(postIds: string[]): Promise<{ postId: string; count: number }[]>;
  /** Uma denúncia por pessoa e post (denunciar de novo troca o motivo). */
  report(report: PostReportRecord): Promise<void>;
  /** Bytes de uma foto enviada (fotos de lugar não têm bytes). */
  findImage(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Anexa um vídeo a um item de foto enviada do post. Falso se o item não existe, não é do post ou não é foto enviada. */
  attachVideo(postId: string, imageId: string, mime: string, data: Uint8Array): Promise<boolean>;
  findVideo(imageId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
}

export interface PlaceRepository {
  createVenue(venue: VenueRecord): Promise<void>;
  createEvent(event: PlaceEventRecord): Promise<void>;
  /**
   * Eventos que acontecem entre `from` e `to` (em andamento ou que começam nesse intervalo) em locais a até
   * `radiusM` metros de `center`. Mais perto primeiro. O filtro por distância é exato, não só por caixa.
   */
  findEventsNear(
    center: { lat: number; lng: number },
    radiusM: number,
    from: Date,
    to: Date,
    limit: number,
  ): Promise<{ event: PlaceEventRecord; venue: VenueRecord }[]>;
  /** Busca de eventos para o Explorar. Sem `center`, não filtra por distância. Mais cedo primeiro, depois mais perto. */
  searchEvents(query: EventSearchQuery): Promise<{ event: PlaceEventRecord; venue: VenueRecord; distanceM: number | null }[]>;
  findEvent(id: string): Promise<{ event: PlaceEventRecord; venue: VenueRecord } | undefined>;
  /** Hashtags de eventos que ainda não acabaram, com a contagem, filtradas pelo começo do texto. */
  listTags(prefix: string, from: Date, to: Date, limit: number): Promise<{ tag: string; count: number }[]>;
  /** Locais do AskouT pelo nome (qualquer parte), os mais perto primeiro. Sem `center` ou com `radiusM` 0, não filtra por distância. */
  searchVenues(text: string, center: { lat: number; lng: number } | undefined, radiusM: number, limit: number): Promise<{ venue: VenueRecord; distanceM: number | null }[]>;
  /** Locais do AskouT de qualquer um destes tipos (texto como cadastrado), os mais perto primeiro. Raio 0 = sem limite de distância. */
  listVenuesByCategories(categories: readonly string[], center: { lat: number; lng: number } | undefined, radiusM: number, limit: number): Promise<{ venue: VenueRecord; distanceM: number | null }[]>;
  /** Quantos locais públicos há em cada tipo (texto livre do local), para o cadastro esconder tipos quase vazios. */
  countVenuesByCategory(): Promise<{ category: string | null; count: number }[]>;
  findVenue(id: string): Promise<VenueRecord | undefined>;
  listVenuesByOwner(ownerId: string): Promise<VenueRecord[]>;
  /** Equipe do local: convites pendentes e administradores que aceitaram, do mais antigo para o mais novo. */
  listVenueManagers(venueId: string): Promise<VenueManagerRecord[]>;
  findVenueManager(venueId: string, userId: string): Promise<VenueManagerRecord | undefined>;
  /** Cria ou troca o vínculo (chave: local + pessoa). */
  saveVenueManager(record: VenueManagerRecord): Promise<void>;
  deleteVenueManager(venueId: string, userId: string): Promise<boolean>;
  /** Locais em que a pessoa é administradora adicional (convite aceito). */
  listVenuesManagedBy(userId: string): Promise<VenueRecord[]>;
  /** Convites ainda sem resposta feitos à pessoa. */
  listVenueManagerInvites(userId: string): Promise<{ venue: VenueRecord; record: VenueManagerRecord }[]>;
  /** Passa eventos de um local para outro (o vínculo com o Hunter vai junto). Devolve quantos moveu. */
  moveVenueEvents(fromVenueId: string, toVenueId: string, eventIds: string[]): Promise<number>;
  /** Apaga o local e o que depende dele (eventos, capa, logo, vínculos). false se não existia. */
  deleteVenue(venueId: string): Promise<boolean>;
  /** Todos os eventos do local (passados também), do mais novo para o mais antigo. */
  listVenueEvents(venueId: string): Promise<PlaceEventRecord[]>;
  /** Troca os campos editáveis; false se o evento não é do local. */
  updateEvent(venueId: string, event: PlaceEventRecord): Promise<boolean>;
  /** Grava o adiado do evento do local (`at` nulo tira). Devolve false se o evento não é do local. */
  setEventPostponed(venueId: string, eventId: string, state: PostponedState): Promise<boolean>;
  /** Marca (`at`) ou tira (nulo) o cancelado do evento do local. Devolve false se o evento não é do local. */
  setEventCancelled(venueId: string, eventId: string, at: Date | null): Promise<boolean>;
  deleteEvent(venueId: string, eventId: string): Promise<boolean>;
  /** Capa enviada pelo dono do local (bytes no banco). */
  setEventCover(eventId: string, mime: string, data: Uint8Array): Promise<void>;
  clearEventCover(eventId: string): Promise<void>;
  findEventCover(eventId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Define o dono (null tira). Só no aceite de uma reivindicação. */
  setVenueOwner(venueId: string, ownerId: string | null): Promise<void>;
  /** Troca o que o dono edita no perfil (nome, endereço, categoria, descrição, horários e endereço da capa). */
  updateVenueProfile(venueId: string, patch: VenueProfilePatch): Promise<void>;
  /** Capa enviada do aparelho (bytes no banco). */
  setVenueCover(venueId: string, mime: string, data: Uint8Array): Promise<void>;
  clearVenueCover(venueId: string): Promise<void>;
  findVenueCover(venueId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Logo enviada do aparelho (bytes no banco). */
  setVenueLogo(venueId: string, mime: string, data: Uint8Array): Promise<void>;
  clearVenueLogo(venueId: string): Promise<void>;
  findVenueLogo(venueId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Local que entrou de uma fonte externa ("google:ID"). */
  findVenueByExternalKey(key: string): Promise<VenueRecord | undefined>;
  /** Vincula o local a uma fonte externa ("google:ID"). false se o local não existe. */
  setVenueExternalKey?(venueId: string, key: string): Promise<boolean>;
  followVenue(userId: string, venueId: string, at: Date): Promise<void>;
  unfollowVenue(userId: string, venueId: string): Promise<void>;
  isFollowingVenue(userId: string, venueId: string): Promise<boolean>;
  countVenueFollowers(venueId: string): Promise<number>;
  listFollowedVenueIds(userId: string): Promise<string[]>;
  /** Liga ou desliga o sininho de quem já segue. false se a pessoa não segue o local. */
  setVenueNotify(userId: string, venueId: string, notify: boolean): Promise<boolean>;
  isVenueNotifyOn(userId: string, venueId: string): Promise<boolean>;
  /** Quem segue com o sininho ligado (recebe aviso de cada evento novo). */
  listVenueNotifyFollowers(venueId: string): Promise<string[]>;
  /** Nota de 1 a 5 do local: uma por pessoa; avaliar de novo troca a nota. */
  rateVenue(userId: string, venueId: string, stars: number, at: Date): Promise<void>;
  clearVenueRating(userId: string, venueId: string): Promise<void>;
  venueRating(venueId: string, userId: string): Promise<{ count: number; sum: number; mine: number | null }>;
  /** Código secreto do QR do local (some quando o dono troca). Undefined enquanto nunca foi gerado. */
  venueCheckinCode(venueId: string): Promise<string | undefined>;
  /** Grava o código do QR; o anterior deixa de valer. */
  setVenueCheckinCode(venueId: string, code: string, at: Date): Promise<void>;
  /** Registra um check-in ("estive aqui"). */
  addVenueCheckin(checkin: { id: string; venueId: string; userId: string; createdAt: Date }): Promise<void>;
  /** Quando foi o último check-in da pessoa no local. */
  lastVenueCheckin(venueId: string, userId: string): Promise<Date | undefined>;
  /** Quantos check-ins cada pessoa tem no local (só quem tem ao menos 1). */
  countVenueCheckinsByUser(venueId: string): Promise<{ userId: string; count: number }[]>;
  /** Locais diferentes em que a pessoa já fez check-in, do check-in mais recente para o mais antigo (até `limit`). */
  listCheckinVenueIds(userId: string, limit: number): Promise<string[]>;
}

export interface CalendarRepository {
  getConfig(venueId: string): Promise<VenueCalendarRecord | undefined>;
  /** Cria ou troca a configuração do local. */
  saveConfig(config: VenueCalendarRecord): Promise<void>;
  /** Apaga a configuração e os rascunhos que ainda não subiram. */
  deleteConfig(venueId: string): Promise<void>;
  /** Agendas ligadas que não são lidas desde `before` (ou nunca foram), as mais atrasadas primeiro. */
  listToSync(before: Date, limit: number): Promise<VenueCalendarRecord[]>;
  findDraft(id: string): Promise<CalendarDraftRecord | undefined>;
  findDraftByKey(venueId: string, occKey: string): Promise<CalendarDraftRecord | undefined>;
  /** Do local, por data do evento. */
  listDrafts(venueId: string, statuses?: CalendarDraftStatus[]): Promise<CalendarDraftRecord[]>;
  createDraft(draft: CalendarDraftRecord): Promise<void>;
  /** Troca os campos de um rascunho que não esteja PUBLISHED. */
  updateDraft(draft: CalendarDraftRecord): Promise<void>;
  /** Muda o status só se ainda estiver em um dos `from` (evita decidir duas vezes). */
  moveDraft(id: string, from: CalendarDraftStatus[], to: CalendarDraftStatus, patch?: { notifiedAt?: Date; publishedEventId?: string; at: Date }): Promise<boolean>;
  /** WAITING cujo `publishAt` é até `before` (hora de pedir aprovação). */
  listToNotify(before: Date, limit: number): Promise<CalendarDraftRecord[]>;
  /** APPROVED cujo `publishAt` já chegou. */
  listToPublish(now: Date, limit: number): Promise<CalendarDraftRecord[]>;
  /** Dispensa o que ainda não subiu e já começou. Devolve quantos. */
  expire(now: Date): Promise<number>;
}

/** Baixa o texto de uma agenda iCal. Quem implementa recusa endereços internos e respostas grandes. */
export interface CalendarFetcher {
  /** Lança `CalendarFetchError` com mensagem pronta para a pessoa. */
  fetch(url: string): Promise<string>;
}

export class CalendarFetchError extends Error {}

// ---------- Sincronizar agendas da pessoa (só horários ocupados) ----------

export type PersonalCalendarSource = 'GOOGLE' | 'MICROSOFT' | 'DEVICE' | 'ICS';
/** Agendas ligadas por login na conta (OAuth). */
export type OAuthCalendarSource = 'GOOGLE' | 'MICROSOFT';
export type PersonalCalendarStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';

/** Uma agenda dentro da conexão (ex.: "Trabalho" na conta Google). A pessoa escolhe quais entram. */
export interface PersonalCalendarChoice {
  id: string;
  name: string;
  selected: boolean;
  color: string | null;
  /** Conta de onde vem (ex.: "ana@gmail.com", "Outlook", "iCloud"), quando se sabe. */
  account: string | null;
}

export interface PersonalCalendarConnection {
  id: string;
  userId: string;
  provider: PersonalCalendarSource;
  status: PersonalCalendarStatus;
  label: string | null;
  accountEmail: string | null;
  /** Google/Microsoft: refresh token cifrado (SecretBox). */
  refreshTokenSealed: string | null;
  /** ICS: link cifrado (SecretBox). */
  sourceSealed: string | null;
  calendars: PersonalCalendarChoice[];
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
}

export interface BusyIntervalRecord {
  start: Date;
  end: Date;
}

export interface UserBusyRecord extends BusyIntervalRecord {
  userId: string;
  connectionId: string;
  provider: PersonalCalendarSource;
  label: string | null;
}

export interface PersonalCalendarRepository {
  list(userId: string): Promise<PersonalCalendarConnection[]>;
  find(id: string): Promise<PersonalCalendarConnection | undefined>;
  /** Insere ou atualiza (pelo id). */
  save(connection: PersonalCalendarConnection): Promise<void>;
  /** Remove só se for da pessoa. */
  delete(userId: string, id: string): Promise<boolean>;
  /** Troca todos os horários ocupados da conexão. */
  replaceBusy(connectionId: string, intervals: BusyIntervalRecord[]): Promise<void>;
  /** Horários ocupados (de conexões ativas) que se sobrepõem a [from, to), ordenados por início. */
  listBusy(userIds: string[], from: Date, to: Date): Promise<UserBusyRecord[]>;
  /** Google, Microsoft e ICS ativos que não são lidos desde `before` (ou nunca), mais atrasados primeiro. */
  listDue(before: Date, limit: number): Promise<PersonalCalendarConnection[]>;
  /** Plataformas de login ligadas à conta (ex.: GOOGLE), para sugerir a agenda certa. */
  loginProvidersOf(userId: string): Promise<ExternalProvider[]>;
}

/** O Google/Microsoft recusou o acesso (a pessoa tirou a permissão ou o token venceu). */
export class CalendarAccessRevoked extends Error {}

export interface GoogleCalendarAgenda {
  id: string;
  name: string;
  primary: boolean;
  /** Entra por padrão na primeira sincronização (a principal e as agendas próprias que a pessoa deixa visíveis). */
  visible: boolean;
  color: string | null;
  /** Fuso da agenda (IANA), para reconhecer os compromissos de dia inteiro nos horários ocupados. */
  timeZone?: string;
}

/** Novo acesso a partir do refresh token. A Microsoft troca o refresh token a cada uso: guarde o novo quando vier. */
export interface OAuthAccess {
  accessToken: string;
  refreshToken: string | null;
}

/** Agenda de uma conta com login (Google Agenda, Outlook): OAuth com acesso só de leitura a agendas e horários ocupados. */
export interface OAuthCalendarClient {
  authUrl(state: string): string;
  /** Troca o código do retorno do Google. Lança `CalendarAccessRevoked` se o código não vale. */
  exchange(code: string): Promise<{ refreshToken: string | null; accessToken: string; email: string | null }>;
  /**
   * Lança `CalendarAccessRevoked` só quando a conta não aceita mais o refresh token (a pessoa tirou o acesso, ele venceu).
   * Falha do nosso lado (segredo do app vencido, escopo, rede) é um `Error` comum: não desliga a agenda da pessoa.
   */
  accessToken(refreshToken: string): Promise<OAuthAccess>;
  listCalendars(accessToken: string): Promise<GoogleCalendarAgenda[]>;
  /** `timeZones`: fuso de cada agenda (de `listCalendars`), para tirar os compromissos de dia inteiro. */
  freeBusy(accessToken: string, calendarIds: string[], from: Date, to: Date, timeZones?: Readonly<Record<string, string>>): Promise<BusyIntervalRecord[]>;
  revoke(token: string): Promise<void>;
}

/** Assina o "state" do OAuth (quem pediu, de onde, validade), para o retorno do Google não ser forjado. */
export interface OAuthStateTokens {
  sign(payload: { userId: string; from: 'web' | 'app'; provider?: OAuthCalendarSource }): string;
  verify(token: string): { userId: string; from: 'web' | 'app'; provider?: OAuthCalendarSource } | undefined;
}

export type GoogleCalendarClient = OAuthCalendarClient;

export interface VenueClaimRepository {
  create(claim: VenueClaimRecord, document: Uint8Array): Promise<void>;
  findById(id: string): Promise<VenueClaimRecord | undefined>;
  listByUser(userId: string): Promise<VenueClaimRecord[]>;
  /** Mais antigos primeiro. */
  listByStatus(status: ClaimStatus, limit: number): Promise<VenueClaimRecord[]>;
  hasPending(venueId: string, userId: string): Promise<boolean>;
  /** Só muda um pedido pendente; false se já foi decidido. */
  review(id: string, status: 'APPROVED' | 'REJECTED', reviewerId: string, reviewNote: string | null, at: Date): Promise<boolean>;
  findDocument(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
}

/** Inscrição de um bar ou casa pelo formulário do site (sem conta no app). A gestão aprova ou recusa. */
export interface VenueSignupRecord {
  id: string;
  venueName: string;
  city: string;
  address: string | null;
  instagram: string | null;
  contactName: string;
  email: string;
  phone: string;
  message: string | null;
  /** Hash da rede de quem enviou (nunca o IP), só para segurar envios repetidos. */
  networkKey: string;
  status: ClaimStatus;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface VenueSignupRepository {
  create(signup: VenueSignupRecord): Promise<void>;
  findById(id: string): Promise<VenueSignupRecord | undefined>;
  /** Mais novos primeiro. */
  listByStatus(status: ClaimStatus, limit: number): Promise<VenueSignupRecord[]>;
  countByStatus(status: ClaimStatus): Promise<number>;
  /** Envios da mesma rede desde `since` (contra robô e clique repetido). */
  countByNetworkSince(networkKey: string, since: Date): Promise<number>;
  /** Pedido pendente com o mesmo e-mail e o mesmo nome de local (não duplica a fila). */
  findPendingDuplicate(email: string, venueName: string): Promise<VenueSignupRecord | undefined>;
  /** Só muda uma inscrição pendente; false se já foi decidida. */
  review(id: string, status: 'APPROVED' | 'REJECTED', reviewerId: string, reviewNote: string | null, at: Date): Promise<boolean>;
}

/** Uma linha da contagem de acessos de um site num dia: o total (dim "total"), uma página ("path") ou uma origem ("ref"). */
export interface SiteVisitCount {
  site: string;
  /** AAAA-MM-DD no fuso do Brasil. */
  day: string;
  dim: 'total' | 'path' | 'ref';
  key: string;
  /** Páginas abertas. */
  views: number;
  /** Visitas: a primeira página de cada aba aberta no site. */
  sessions: number;
}

/**
 * Acessos dos sites (contagem por dia, sem guardar quem visitou: nem IP, nem cookie, nem aparelho) e os cadastros
 * no app por dia, para a gestão comparar períodos.
 */
export interface SiteStatsRepository {
  /** Soma um acesso em cada linha (`total` sempre vem junto). `session` também soma uma visita. */
  addHit(site: string, day: string, keys: readonly { dim: SiteVisitCount['dim']; key: string }[], session: boolean): Promise<void>;
  /** Linhas do site a partir desse dia (inclusive). */
  listSince(site: string, fromDay: string): Promise<SiteVisitCount[]>;
  /** Primeiro dia com alguma contagem do site (quando a medição começou), ou undefined. */
  firstDay(site: string): Promise<string | undefined>;
  /** Contas criadas por dia (AAAA-MM-DD no fuso dado) a partir de `since`. */
  signupsByDay(since: Date, timeZone: string): Promise<{ day: string; count: number }[]>;
}

/** Consultas e ações de gestão que cruzam várias tabelas. Só o painel admin usa. */
export interface AdminRepository {
  /** Os números do feed vêm do repositório do feed (o serviço junta). */
  stats(): Promise<Omit<AdminStats, 'openFeedReports' | 'pendingFeedPosts' | 'pendingVenueSignups'>>;
  /** Busca em e-mail, @usuário e nome. Mais novos primeiro. */
  searchUsers(text: string, status: UserStatus | undefined, page: Page): Promise<AdminUserRow[]>;
  setUserStatus(userId: string, status: UserStatus): Promise<boolean>;
  searchVenues(text: string, page: Page, filter?: AdminVenueFilter): Promise<AdminVenueRow[]>;
  countVenues(text: string, filter?: AdminVenueFilter): Promise<number>;
  /** Tipos usados nos locais, com quantos locais cada um tem (o filtro da gestão). */
  venueCategories(): Promise<{ category: string; count: number }[]>;
  searchPlaceEvents(text: string, page: Page): Promise<AdminPlaceEventRow[]>;
  /** Eventos criados por pessoas (posts com dados de evento), no mesmo formato e com as mesmas ordens dos eventos de local. Busca no nome, no lugar e no @ de quem criou. */
  searchUserEvents(text: string, page: Page): Promise<AdminPlaceEventRow[]>;
  deletePlaceEvent(id: string): Promise<boolean>;
  /** Posts (inclusive os que são eventos de pessoas). `onlyEvents`: só os com dados de evento. */
  searchPosts(text: string, onlyEvents: boolean, page: Page): Promise<AdminPostRow[]>;
  findPostRow(id: string): Promise<AdminPostRow | undefined>;
  deletePost(id: string): Promise<boolean>;
  listPostReports(open: boolean, page: Page): Promise<AdminPostReportRow[]>;
  listConversationReports(open: boolean, page: Page): Promise<AdminConversationReportRow[]>;
  /** Denúncias de story (as mais antigas primeiro nas abertas). Traz só dados, nunca os bytes. */
  listStoryReports(open: boolean, page: Page): Promise<AdminStoryReportRow[]>;
  findStoryReport(id: string): Promise<{ id: string; storyId: string; resolvedAt: Date | null } | undefined>;
  resolveStoryReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  /** A mídia do story para a gestão ver, mesmo depois de vencido (enquanto a linha existir). */
  findStoryMedia(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  deleteStory(id: string): Promise<boolean>;
  findPostReport(id: string): Promise<{ id: string; postId: string; resolvedAt: Date | null } | undefined>;
  findConversationReport(id: string): Promise<{ id: string; conversationId: string; reporterId: string; messageId: string | null; reportedUserId: string | null; evidence: string; createdAt: Date; resolvedAt: Date | null; mediaIds: string[] } | undefined>;
  /** Troca o trecho de uma denúncia de conversa e acrescenta mídia, sem tirar a que já tinha. Falso se o trecho não é mais `previous`. */
  fillConversationReportEvidence(id: string, previous: string, evidence: string, media: ReportMediaRecord[]): Promise<boolean>;
  findConversationReportMedia(id: string, messageId: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Só encerra denúncia em aberto; false se já foi decidida. */
  resolvePostReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  resolveConversationReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  listUserReports(open: boolean, page: Page): Promise<AdminUserReportRow[]>;
  findUserReport(id: string): Promise<{ id: string; reportedUserId: string; resolvedAt: Date | null } | undefined>;
  resolveUserReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  addAudit(record: AuditRecord): Promise<void>;
  /** Registros da auditoria com essas ações sobre esses alvos, do mais antigo ao mais novo (ex.: quem decidiu cada denúncia). */
  auditByTargets(targetIds: string[], actions: AuditAction[]): Promise<AuditRecord[]>;
  /** Mais novo primeiro (ou na ordem pedida), só o que passa no filtro. */
  listAudit(page: Page, filter?: AuditFilter): Promise<AuditRow[]>;
  countAudit(filter?: AuditFilter): Promise<number>;
  /** Quantos registros cada lista da gestão tem com o mesmo filtro (para o total embaixo das tabelas). */
  countList(kind: AdminCountKind, filter?: { text?: string; status?: UserStatus; onlyEvents?: boolean; open?: boolean }): Promise<number>;
  /** O cadastro inteiro da pessoa e os vínculos (contagens e listas curtas) para o detalhe da gestão. */
  userExtras(userId: string): Promise<AdminUserExtras | undefined>;
  /** Números da pessoa para a gestão (contagens e datas, sem conteúdo de mensagens). `now` marca as janelas de 7 e 30 dias. */
  userStats(userId: string, createdAt: Date, now: Date): Promise<AdminUserStats | undefined>;
  venueExtras(venueId: string): Promise<AdminVenueExtras | undefined>;
  placeEventExtras(eventId: string): Promise<AdminPlaceEventExtras | undefined>;
  postDetail(postId: string): Promise<AdminPostDetail | undefined>;
  /** Campos do local que só a gestão troca (posição, dado de teste, quem publica no feed). */
  updateVenueAdminFields(venueId: string, fields: { lat: number; lng: number; isSample: boolean; feedPolicy: FeedPolicy }): Promise<boolean>;
  /** Campos do evento de local que só a gestão troca. */
  updatePlaceEventAdminFields(eventId: string, fields: { isSample: boolean; feedPolicy: FeedPolicy }): Promise<boolean>;
}

export type AdminCountKind = 'USERS' | 'VENUES' | 'PLACE_EVENTS' | 'USER_EVENTS' | 'POSTS' | 'POST_REPORTS' | 'CONVERSATION_REPORTS' | 'STORY_REPORTS' | 'USER_REPORTS' | 'AUDIT';

export interface EventSearchQuery {
  center?: { lat: number; lng: number };
  radiusM?: number;
  /** Em andamento ou que começam entre `from` e `to`. */
  from: Date;
  to: Date;
  kind?: EventKind;
  freeOnly?: boolean;
  /** Hashtag (sem #): o evento tem alguma hashtag que começa com isto. */
  tagPrefix?: string;
  /** Texto: qualquer parte do título, do nome do local ou de uma hashtag. */
  text?: string;
  /** Com `text`: o evento também vale se o local tiver um destes tipos cadastrados ("balada" traz os eventos das baladas). */
  venueCategories?: readonly string[];
  /**
   * Com `text`, palavra a palavra: cada palavra digitada vale se aparece no título, no local, no endereço, numa # ou no tipo,
   * ou se o local tem um dos tipos dela ("balada pinheiros": as baladas com Pinheiros no endereço). Chave: a palavra sem acento.
   */
  categoriesByWord?: Readonly<Record<string, readonly string[]>>;
  /** Com `text`: ordena pelo que mais combina (nome, depois hoje, depois perto) em vez de só pelo horário. */
  relevance?: boolean;
  /** Com `text` e raio: evento com o texto no título entra mesmo fora do raio (quem busca pelo nome quer achar o evento). */
  nameAnywhere?: boolean;
  /** Com `text`: evento com o texto no título vale até esta data, mesmo depois de `to` (busca pelo nome sem período escolhido). */
  nameTo?: Date;
  /** Só eventos destes locais. */
  venueIds?: string[];
  /** Quantos pular (paginação: "carregar mais"). */
  offset?: number;
  limit: number;
  /** Quantos eventos (os que começam primeiro) o banco separa antes de filtrar e ordenar; o padrão é 500. Quem precisa ver tudo (Veja mais da Home) sobe isto. */
  prefilterCap?: number;
}

/** Tipos de lugar que a fonte externa sabe buscar (os mesmos ids dos gostos de origem). */
export type PlaceKind = 'BAR' | 'NIGHT' | 'FOOD' | 'CAFE' | 'CULTURE' | 'GAMES' | 'OUTDOOR' | 'SPORT';
export const PLACE_KINDS: readonly PlaceKind[] = ['BAR', 'NIGHT', 'FOOD', 'CAFE', 'CULTURE', 'GAMES', 'OUTDOOR', 'SPORT'];

/** Fonte externa de lugares (OpenStreetMap). Nunca lança: se não conseguir, devolve `available: false`. */
export interface PlaceSource {
  /** `kinds`: só estes tipos de lugar (ver `PlaceKind`); sem isso, bares, baladas, restaurantes e cafés. */
  nearby(center: { lat: number; lng: number }, radiusM: number, limit: number, opts?: { kinds?: readonly PlaceKind[] }): Promise<{ available: boolean; places: ExternalPlace[] }>;
  /**
   * Qualquer lugar pelo nome ou endereço. `premium: true` pede a fonte paga (Google), que só é usada quando a pessoa
   * pede "buscar mais no Google"; sem isso, a busca usa só fontes gratuitas (OpenStreetMap).
   */
  search?(text: string, center: { lat: number; lng: number } | undefined, limit: number, opts?: { premium?: boolean; radiusM?: number }): Promise<{ available: boolean; places: ExternalPlace[] }>;
  /** Há uma fonte paga (Google) para a busca por texto, que o app oferece num botão à parte. */
  readonly premiumSearch?: boolean;
  /**
   * A fonte paga existe mas está sem cota agora (o Google respondeu 429 ou o teto do dia acabou). Enquanto isso
   * `premiumSearch` fica `false`; este campo só serve para avisar a pessoa por que o Google não entra.
   */
  readonly premiumPaused?: boolean;
  /** Um lugar pelo id na fonte, para confirmar que existe. */
  lookup?(externalId: string): Promise<ExternalPlace | undefined>;
}

/**
 * Cadastro de local pela gestão a partir do Google, só com o que é grátis: sugestões do Autocomplete (nome e endereço)
 * e o detalhe "Essentials" (endereço, posição e tipos). Nunca lança.
 */
export interface GooglePlacePicker {
  suggest(text: string, sessionToken: string): Promise<{ available: boolean; items: { placeId: string; name: string; address: string | null }[] }>;
  essentials(placeId: string, sessionToken?: string): Promise<{ placeId: string; address: string | null; lat: number; lng: number; types: string[] } | undefined>;
}

/** Rota entre dois pontos. Nunca lança: sem resposta, devolve `undefined` e o app desenha só uma linha reta. */
export interface RouteSource {
  route(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: 'foot' | 'driving'): Promise<RouteResult | undefined>;
}

export interface RouteResult {
  distanceM: number;
  durationS: number;
  /** Pontos do trajeto como [lng, lat], já simplificados. */
  line: [number, number][];
}

/** Um GIF da busca: `url` é o que o comentário guarda; `width`/`height` reservam o espaço na tela. */
export interface GifItem {
  id: string;
  title: string;
  url: string;
  width: number;
  height: number;
}

export interface GifPage {
  items: GifItem[];
  /** Posição da próxima página; `null` quando acabou. */
  nextOffset: number | null;
}

/** Fonte de GIFs (Giphy). A chave fica só no servidor. Nunca lança: se falhar, devolve página vazia. */
export interface GifSource {
  trending(query: { limit: number; offset: number; lang: string }): Promise<GifPage>;
  search(q: string, query: { limit: number; offset: number; lang: string }): Promise<GifPage>;
}

/** Uma foto da busca de imagens na web (Pexels): `thumb` é a miniatura da grade; a foto em si só é baixada pelo servidor. */
export interface WebImageItem {
  /** Id da foto no banco de imagens (só dígitos). */
  id: string;
  thumb: string;
  width: number;
  height: number;
  /** Descrição da foto, quando o banco informa. */
  alt: string;
  /** Crédito: nome de quem fotografou e a página da foto. */
  author: string;
  pageUrl: string;
}

export interface WebImagePage {
  items: WebImageItem[];
  /** Próxima página; `null` quando acabou. */
  nextPage: number | null;
}

/** Fonte de fotos livres para usar de capa (Pexels). A chave fica só no servidor. */
export interface WebImageSource {
  /** Nunca lança: se falhar, devolve página vazia. */
  search(q: string, query: { page: number; perPage: number; locale: string }): Promise<WebImagePage>;
  /** Baixa a foto (tamanho grande) pelo id. `undefined` se não existe, é grande demais ou não é imagem. */
  download(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
}

export interface EmailSender {
  /** Falha com erro comum se o e-mail não puder ser enviado. */
  sendSignupCode(input: { to: string; code: string; expiresInMinutes: number }): Promise<void>;
  /** Código para criar uma nova senha. */
  sendPasswordResetCode(input: { to: string; code: string; expiresInMinutes: number }): Promise<void>;
  /** Boas-vindas depois que a conta é criada. Quem chama não deixa uma falha aqui derrubar o cadastro. */
  sendWelcome(input: { to: string; username: string }): Promise<void>;
  /** Aviso de que a conta foi apagada (confirmação para a própria pessoa; o endereço não é guardado). */
  sendAccountDeleted(input: { to: string; username: string }): Promise<void>;
}

export interface OneTimeCodes {
  /** Código numérico de 6 dígitos, com zeros à esquerda. */
  generate(): string;
  /** Hash do código amarrado ao e-mail, para guardar no banco. */
  hash(email: string, code: string): string;
  /** Comparação em tempo constante. */
  matches(email: string, code: string, expectedHash: string): boolean;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
}

export interface TokenClaims {
  userId: string;
  role: UserRole;
  /** Carimbo da senha no momento do login: trocar a senha invalida as sessões abertas em outros aparelhos. */
  pwd?: string;
}

export interface TokenService {
  issue(claims: TokenClaims): string;
  /** Retorna undefined para token inválido, adulterado ou expirado. */
  verify(token: string): TokenClaims | undefined;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface NotificationRepository {
  create(record: NotificationRecord): Promise<void>;
  /** Mais recentes primeiro. Com `filter`, só os avisos que casam com alguma cláusula (chips da tela de notificações). */
  listForUser(userId: string, limit: number, filter?: import('./notification-categories.ts').NotificationFilter): Promise<NotificationRecord[]>;
  /** Não lidos; com `filter`, só os que casam com ele. */
  unreadCount(userId: string, filter?: import('./notification-categories.ts').NotificationFilter): Promise<number>;
  /** Já existe aviso não lido com essa chave? */
  hasUnread(userId: string, dedupeKey: string): Promise<boolean>;
  /** Apaga os avisos da pessoa com essa chave (o motivo deixou de existir, como um convite cancelado). Devolve quantos saíram. */
  deleteByKey(userId: string, dedupeKey: string): Promise<number>;
  /** Muda o fim do NOW (`nowUntil`) nos avisos com uma dessas chaves criados a partir de `since`, de qualquer pessoa. Devolve quantos mudaram. */
  setNowUntil(dedupeKeys: string[], since: Date, until: Date): Promise<number>;
  /**
   * Apaga, de todo mundo, os avisos que levam a uma dessas páginas (`/eventos/<id>`, também com `?aba=...` ou `/...`),
   * porque ela deixou de existir (evento excluído). Devolve quantos saíram.
   */
  deleteByPaths(paths: string[]): Promise<number>;
  /** Marca como lidos (todos se `ids` for omitido). Devolve quantos mudaram. */
  markRead(userId: string, now: Date, ids?: string[]): Promise<number>;
  /** Apaga avisos da própria pessoa (deslizar na lista). Ids de outra pessoa são ignorados. Devolve quantos saíram. */
  deleteForUser(userId: string, ids: string[]): Promise<number>;
  /** O que a pessoa silenciou (tudo falso se nunca mexeu). */
  getMuteSettings(userId: string): Promise<NotificationMuteSettings>;
  setMuteSettings(userId: string, settings: NotificationMuteSettings, at: Date): Promise<void>;
  /** Som de cada grupo de aviso (tudo `padrao` se nunca mexeu). */
  getSoundSettings(userId: string): Promise<import('./notification-sounds.ts').NotificationSoundSettings>;
  setSoundSettings(userId: string, settings: import('./notification-sounds.ts').NotificationSoundSettings, at: Date): Promise<void>;
  /** Lembretes de evento escolhidos e o fuso de cada pessoa. Quem nunca mexeu não vem no mapa (segue o padrão). */
  getEventReminderSettings(userIds: string[]): Promise<Map<string, EventReminderSettings>>;
  setEventReminderSettings(userId: string, settings: EventReminderSettings, at: Date): Promise<void>;
}

/** Escolha geral de lembretes de evento: `reminders` nulo segue o padrão; `timeZone` é o do aparelho (nulo: o padrão). */
export interface EventReminderSettings {
  reminders: import('./event-reminders.ts').EventReminderOption[] | null;
  timeZone: string | null;
}

export interface PushSubscriptionRepository {
  /** Um endpoint pertence a uma pessoa só: se já existia, passa para quem inscreveu agora. */
  upsert(record: PushSubscriptionRecord): Promise<void>;
  remove(endpoint: string, userId?: string): Promise<void>;
  listForUser(userId: string): Promise<PushSubscriptionRecord[]>;
  /** Aparelhos cujo endereço começa com um dos `prefixes` (`apns:`, `fcm:`), em ordem de endereço, depois de `after`. */
  listByPrefixes?(prefixes: string[], after: string | null, limit: number): Promise<PushSubscriptionRecord[]>;
  /** Aparelhos de várias pessoas de uma vez (prévia e envio da gestão). */
  listForUsers?(userIds: string[]): Promise<PushSubscriptionRecord[]>;
}

export type AdminPushPlatform = 'IOS' | 'ANDROID';
export type AdminPushStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELED';

export interface AdminPushRecord {
  id: string;
  title: string;
  body: string;
  url: string;
  /**
   * ALL: todo mundo com o app; USERS: pessoas escolhidas; AREA: quem salvou a região dentro das áreas; INACTIVE: quem sumiu
   * (sem abrir o app há um tempo). Em AREA e INACTIVE a lista é congelada ao agendar.
   */
  audience: 'ALL' | 'USERS' | 'AREA' | 'INACTIVE';
  /** Quem recebe. Em INACTIVE, sem o grupo de comparação (`controlIds`). */
  userIds: string[];
  /** Só em INACTIVE: há quantos dias (no mínimo e, se houver, no máximo) a pessoa estava sem abrir o app. */
  inactiveMinDays?: number | null;
  inactiveMaxDays?: number | null;
  /** Só em INACTIVE: quem sumiu e ficou de fora de propósito, para comparar quem volta sem a notificação. */
  controlIds?: string[];
  /** Só em AREA: as áreas escolhidas, em texto ("Campinas, SP · 10 km de Av. Paulista"). */
  areaLabel: string | null;
  platforms: AdminPushPlatform[];
  sendAt: Date;
  status: AdminPushStatus;
  createdById: string | null;
  createdAt: Date;
  sentAt: Date | null;
  total: number;
  delivered: number;
  failed: number;
  /** Pessoas que tocaram na notificação (cada pessoa conta uma vez, mesmo com dois aparelhos). */
  opened: number;
}

export interface AdminPushDeliveryRecord {
  id: string;
  pushId: string;
  userId: string;
  platform: AdminPushPlatform;
  device: string | null;
  tokenTail: string;
  result: 'SENT' | 'GONE' | 'FAILED';
  at: Date;
  /** Quando a pessoa tocou na notificação (marcado em todas as entregas dela desta notificação). */
  openedAt?: Date | null;
}

export interface AdminPushRepository {
  create(record: AdminPushRecord): Promise<void>;
  /** Mais recentes (pela hora de envio) primeiro. */
  list(limit: number): Promise<AdminPushRecord[]>;
  find(id: string): Promise<AdminPushRecord | undefined>;
  /** Passa para SENDING as agendadas com hora vencida e devolve só as que esta chamada pegou (duas instâncias não mandam em dobro). */
  claimDue(now: Date, limit: number): Promise<AdminPushRecord[]>;
  finish(id: string, sentAt: Date, counts: { total: number; delivered: number; failed: number }): Promise<void>;
  /** Cancela se ainda está agendada. */
  cancel(id: string): Promise<boolean>;
  addDeliveries(rows: AdminPushDeliveryRecord[]): Promise<void>;
  listDeliveries(pushId: string): Promise<AdminPushDeliveryRecord[]>;
  /** A pessoa tocou na notificação: marca as entregas dela ainda não abertas e, se marcou alguma, soma 1 em `opened`. Devolve se contou. */
  markOpened(pushId: string, userId: string, at: Date): Promise<boolean>;
  /**
   * Quem sumiu: contas ativas cuja última atividade (abriu o app, fez login ou viu conteúdo; sem nada disso, o cadastro)
   * foi antes de `before` e, se `after` vier, depois dele. Quem sumiu há menos tempo primeiro.
   */
  listInactive(before: Date, after: Date | null, limit: number): Promise<{ userId: string; lastActiveAt: Date }[]>;
  /** Última vez que cada pessoa abriu o app (quem nunca abriu depois que isso passou a ser gravado fica de fora). */
  lastAppOpens(userIds: string[]): Promise<Map<string, Date>>;
}

/** Aparelho que recebeu (ou não) uma notificação automática. */
export type AutoPushPlatform = 'IOS' | 'ANDROID' | 'WEB';
export interface AutoPushDelivery {
  platform: AutoPushPlatform;
  device: string | null;
  /** Final do token do aparelho, para diferenciar dois aparelhos iguais da mesma pessoa. */
  tokenTail: string;
  result: PushResult;
}

/**
 * SENT: chegou a todos os aparelhos; PARTIAL: a parte deles; FAILED: a nenhum; NO_DEVICE: a pessoa não tem aparelho
 * com o aviso ligado (ou o envio não está configurado); MUTED: ela silenciou esse tipo (fica só no sino).
 */
export type AutoPushStatus = 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_DEVICE' | 'MUTED';
/** Prefixo do texto cifrado no registro das notificações automáticas (texto de conversa). */
export const AUTO_PUSH_SEALED_PREFIX = 'enc:';

export const AUTO_PUSH_STATUSES: readonly AutoPushStatus[] = ['SENT', 'PARTIAL', 'FAILED', 'NO_DEVICE', 'MUTED'];

/** Registro de uma notificação que o próprio sistema mandou (não a da gestão): para quem, o quê e em quais aparelhos. */
export interface AutoPushRecord {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  url: string;
  status: AutoPushStatus;
  deliveries: AutoPushDelivery[];
  createdAt: Date;
}

export interface AutoPushFilter {
  userId?: string;
  /** Trecho do título ou do texto (sem diferenciar maiúsculas). Não procura no texto cifrado (prefixo `enc:`). */
  text?: string;
  type?: string;
  status?: AutoPushStatus;
  from?: Date;
  to?: Date;
}

export interface AutoPushRepository {
  add(record: AutoPushRecord): Promise<void>;
  /** Mais recentes primeiro. */
  list(filter: AutoPushFilter, offset: number, limit: number): Promise<AutoPushRecord[]>;
  count(filter: AutoPushFilter): Promise<number>;
  /** Apaga os registros anteriores à data. Devolve quantos saíram. */
  purgeBefore(at: Date): Promise<number>;
  /** Registros dos tipos dados com título ou texto ainda aberto (sem o prefixo de cifrado). Para cifrar os antigos. */
  listUnsealed(types: string[], prefix: string, limit: number): Promise<AutoPushRecord[]>;
  setText(id: string, title: string, body: string): Promise<void>;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Caminho dentro do app que abre ao tocar. */
  url: string;
  /** Avisos com a mesma `tag` se substituem na tela do aparelho. */
  tag: string;
  /**
   * Mensagem de conversa no app (iPhone/Android): token para responder pela própria notificação, sem abrir o app.
   * Vale só para aquela conversa e aquele aparelho (ver PushReplyTokens).
   */
  reply?: string;
  /**
   * Aviso "ao vivo" (chegada do amigo no NOW): substitui o anterior com a mesma `tag` em silêncio, como o carro
   * chegando no Uber. No Android o app monta uma notificação fixa com barra de progresso; no iPhone o aviso é trocado.
   */
  live?: PushLive;
  /** Foto (https) de quem o aviso fala: o Android mostra redonda no aviso da chegada. */
  image?: string;
  /**
   * Som escolhido pela pessoa para esse tipo de aviso (ver notification-sounds.ts). Sem ele, o som padrão do aparelho.
   * Só vem diferente de `padrao` para aparelhos que têm os sons (o app avisou ao se inscrever) e para o navegador.
   */
  sound?: import('./notification-sounds.ts').NotificationSound;
}

/**
 * Live Activity do iPhone (chegada do amigo na tela bloqueada e na Dynamic Island, com a barra). `start` abre pelo
 * token "push-to-start" do aparelho (iOS 17.2+); `update`/`end` vão para o token da atividade aberta.
 */
export interface LiveActivityPush {
  token: string;
  event: 'start' | 'update' | 'end';
  state: { title: string; body: string; progress: number; arrived: boolean };
  /** Só no `start`: o que fica fixo na atividade (nome de quem chega, `tag`, tela do app e o token para registrar a atividade). */
  attributes?: { name: string; tag: string; url: string; registration: string };
  /** Toca/acende a tela (a primeira e a chegada); as outras trocam em silêncio. */
  alert?: { title: string; body: string };
  /** Som do `alert`, escolhido pela pessoa para a chegada. Sem ele, o padrão do iPhone. */
  sound?: import('./notification-sounds.ts').NotificationSound;
  /** Depois disto a atividade aparece como desatualizada (fim do encontro). */
  staleAtMs: number;
  /** Só no `end`: quando some da tela bloqueada. */
  dismissAtMs?: number;
}

/** Token assinado que vai na Live Activity: o app registra o token da atividade sem estar logado (ver NotificationService). */
export interface LiveActivityTokens {
  issue(userId: string, tag: string): string;
  verify(token: unknown): { userId: string; tag: string } | undefined;
}

export interface PushLive {
  state: 'moving' | 'arrived' | 'stopped';
  /** 0 a 1. */
  progress: number;
  /** Só a primeira atualização toca som/vibra; as seguintes trocam o aviso em silêncio. */
  quiet: boolean;
  /** Até quando o aviso vale (fim do encontro), em milissegundos desde 1970. */
  untilMs: number;
  /** A pessoa pediu para ver de novo ("Mostrar a chegada" no NOW): o Android mostra mesmo se ela tinha ocultado. */
  reopen?: boolean;
}

/**
 * Token que vai junto do push de mensagem para a pessoa responder pela notificação. Assinado (HMAC), com validade,
 * preso à conversa e ao aparelho (hash do endereço da inscrição): desligar os avisos ou sair da conta nesse aparelho
 * apaga a inscrição, e o token para de valer.
 */
export interface PushReplyTokens {
  issue(userId: string, conversationId: string, endpoint: string): string;
  /** Quem, qual conversa e o hash do aparelho; undefined se inválido ou vencido. */
  verify(token: unknown): { userId: string; conversationId: string; endpointHash: string } | undefined;
  /** O mesmo hash usado no token, para conferir a inscrição. */
  endpointHash(endpoint: string): string;
}

/** SENT: entregue ao serviço de push; GONE: a inscrição não vale mais (apagar); FAILED: erro passageiro. */
export type PushResult = 'SENT' | 'GONE' | 'FAILED';

export interface PushSender {
  /** Chave pública que o navegador usa para se inscrever; `null` se o envio não está configurado. */
  readonly publicKey: string | null;
  /** Há envio para os aparelhos do app (iPhone), que não usa a chave pública acima. */
  readonly nativeEnabled?: boolean;
  send(subscription: PushSubscriptionRecord, message: PushMessage): Promise<PushResult>;
  /** Live Activity do iPhone (APNs `liveactivity`). Sem isso, a chegada vai como aviso comum. */
  liveActivity?(push: LiveActivityPush): Promise<PushResult>;
}

/** Cria o aviso dentro do app e tenta o push. Nunca lança erro: falha de aviso não derruba a ação principal. */
export interface Notifier {
  notify(input: { userId: string; type: NotificationType; title: string; body: string; url: string; dedupeKey?: string; actorId?: string; nowUntil?: Date }): Promise<void>;
  /**
   * Avisos "fulano ligou o NOW" desde `since`: o NOW dessa pessoa vai até `until` (estendeu ou desligou antes).
   * A tela só junta esses avisos quando os períodos se cruzam. Opcional nos dublês de teste.
   */
  setNowUntil?(actorId: string, since: Date, until: Date): Promise<void>;
  /** Tira do sino os avisos com essa chave (o convite foi cancelado). Opcional nos dublês de teste. */
  withdraw?(userId: string, dedupeKey: string): Promise<void>;
  /** Tira do sino de todo mundo os avisos que levam a essas páginas (o evento foi excluído). Opcional nos dublês de teste. */
  forgetPaths?(paths: string[]): Promise<void>;
  /** Só push, sem guardar no sino: avisos que se atualizam (chegada do amigo). Opcional nos dublês de teste. */
  live?(input: { userId: string; type: NotificationType; title: string; body: string; url: string; tag: string; live: PushLive; who?: { name: string; image?: string }; reopen?: boolean; iphoneOnly?: boolean }): Promise<void>;
}

/** Presença ("Eu vou") e posts dentro de eventos criados por pessoas. */
export interface EventRoomRepository {
  /** Confirma presença. Devolve false se já estava confirmada. */
  addGoing(ref: EventRef, userId: string, at: Date, onProfile?: boolean): Promise<boolean>;
  /** Muda se a presença aparece na aba Eventos do perfil (true) ou só na aba Participa, que só a pessoa vê (false). Devolve false se ela não confirmou. */
  setGoingOnProfile(ref: EventRef, userId: string, onProfile: boolean): Promise<boolean>;
  /** A presença da pessoa aparece na aba Eventos do perfil? `undefined` se ela não confirmou. */
  goingOnProfile(ref: EventRef, userId: string): Promise<boolean | undefined>;
  removeGoing(ref: EventRef, userId: string): Promise<boolean>;
  /** "Não fui" (true) ou desfaz (false). */
  setMissed(ref: EventRef, userId: string, missed: boolean, at: Date): Promise<void>;
  isMissed(ref: EventRef, userId: string): Promise<boolean>;
  /** "Lugares bons para todos": guarda (ou troca) a localização aproximada que a pessoa compartilhou com o evento. */
  savePlacePosition(ref: EventRef, userId: string, position: { lat: number; lng: number }, at: Date): Promise<void>;
  /** Para de compartilhar a localização com o evento. */
  deletePlacePosition(ref: EventRef, userId: string): Promise<void>;
  /** Localizações compartilhadas com o evento, da mais antiga à mais nova. */
  listPlacePositions(ref: EventRef): Promise<{ userId: string; lat: number; lng: number; updatedAt: Date }[]>;
  /** Eventos que a pessoa disse que não foi, mais recentes primeiro. */
  listMissed(userId: string, limit: number): Promise<{ ref: EventRef; createdAt: Date }[]>;
  isGoing(ref: EventRef, userId: string): Promise<boolean>;
  /** Quem confirmou, na ordem da confirmação (mais antigo primeiro). */
  listGoing(ref: EventRef): Promise<EventAttendanceRecord[]>;
  /** Números de confirmados de vários eventos de uma vez. */
  countGoing(refs: EventRef[]): Promise<Map<string, number>>;
  /** Quantos desses eventos cada pessoa confirmou presença (só quem tem ao menos 1). */
  countGoingByUser(refs: EventRef[]): Promise<{ userId: string; count: number }[]>;
  /** Eventos em que a pessoa confirmou presença, do confirmado mais recentemente para o mais antigo. */
  listGoingByUser(userId: string, limit: number): Promise<{ ref: EventRef; createdAt: Date; onProfile: boolean }[]>;
  /** Marca que este lembrete (`kind`, ver event-reminders.ts) do evento já foi mandado a esta pessoa. Devolve false se já tinha sido (nunca avisa duas vezes). */
  markReminded(ref: EventRef, userId: string, kind: import('./event-reminders.ts').EventReminderOption, at: Date): Promise<boolean>;
  /** Presenças em eventos (do local ou de pessoa, sem os apagados) que começam depois de `from` e até `to`, com o começo. */
  listGoingStartingBetween(from: Date, to: Date, limit: number): Promise<{ ref: EventRef; userId: string; createdAt: Date; startsAt: Date }[]>;
  /** Lembretes escolhidos só para estes eventos (no lugar da escolha geral de cada pessoa). */
  listReminderChoices(refs: EventRef[]): Promise<{ ref: EventRef; userId: string; reminders: import('./event-reminders.ts').EventReminderOption[] }[]>;
  /** A escolha da pessoa para este evento; `undefined` se ela segue a geral. */
  getReminderChoice(ref: EventRef, userId: string): Promise<import('./event-reminders.ts').EventReminderOption[] | undefined>;
  /** Guarda a escolha para este evento (lista vazia: nenhum lembrete); `null` volta a seguir a geral. */
  setReminderChoice(ref: EventRef, userId: string, reminders: import('./event-reminders.ts').EventReminderOption[] | null, at: Date): Promise<void>;
  addStory(story: EventStoryRecord): Promise<void>;
  /** Stories ainda no ar (`expiresAt` depois de `now`) do evento, do mais antigo ao mais novo, sem os bytes. */
  listStories(ref: EventRef, now: Date): Promise<EventStoryMeta[]>;
  /** Stories no ar publicados também no perfil por estas pessoas (de qualquer evento), do mais antigo ao mais novo, sem os bytes. */
  listProfileStories(userIds: string[], now: Date): Promise<EventStoryMeta[]>;
  findStory(id: string): Promise<EventStoryMeta | undefined>;
  /**
   * Stories desta pessoa que já saíram do ar (`expiresAt` até `now`), do mais novo ao mais antigo, sem os bytes.
   * `before`: continua depois deste (data e id do último da página anterior).
   */
  listPastStoriesByUser(userId: string, now: Date, limit: number, before?: { createdAt: Date; id: string }): Promise<EventStoryMeta[]>;
  findStoryMedia(id: string): Promise<{ mime: string; data: Uint8Array; expiresAt: Date } | undefined>;
  deleteStory(id: string): Promise<void>;
  /** Guarda a denúncia (uma por pessoa). Devolve false se esta pessoa já tinha denunciado este story. */
  reportStory(report: EventStoryReportRecord): Promise<boolean>;
  /** Destes stories, quais `userId` já denunciou (ele não os vê mais). */
  reportedStoryIds(userId: string, storyIds: string[]): Promise<Set<string>>;
  /** Curte (ou descurte) um story. Devolve true se mudou algo (curtir de novo não conta). */
  setStoryLike(storyId: string, userId: string, liked: boolean, at: Date): Promise<boolean>;
  /** Destes stories, quais `userId` curtiu. */
  likedStoryIds(userId: string, storyIds: string[]): Promise<Set<string>>;
  /** Registra que `userId` viu o story (uma vez por pessoa). Devolve true se foi a primeira vez. */
  recordStoryView(storyId: string, userId: string, at: Date): Promise<boolean>;
  /** Quantas pessoas viram cada story (só os que têm alguma). */
  storyViewCounts(storyIds: string[]): Promise<Map<string, number>>;
  /** Quem viu o story, mais recente primeiro, e se curtiu. */
  listStoryViewers(storyId: string, limit: number): Promise<{ userId: string; at: Date; liked: boolean }[]>;
  /** Grava a ocultação de stories de `ownerId` em relação a `otherId`; tudo desligado apaga a linha. */
  setStoryHidden(record: StoryHiddenRecord): Promise<void>;
  /** As ocultações de stories em que `userId` aparece (as que ele escolheu e as que escolheram sobre ele). */
  listStoryHidden(userId: string): Promise<StoryHiddenRecord[]>;
}

/** Feed dos eventos e dos rolês: publicações, fotos, comentários e reações. */
export interface FeedRepository {
  /** Quem pode publicar no alvo. Sem alvo conhecido: OWNER_ONLY. */
  getPolicy(target: FeedTarget): Promise<FeedPolicy>;
  /** Devolve false se o alvo não existe. */
  setPolicy(target: FeedTarget, policy: FeedPolicy): Promise<boolean>;
  createPost(post: FeedPostRecord, images: FeedImageInput[]): Promise<void>;
  findPost(id: string): Promise<FeedPostWithImages | undefined>;
  /** Do mais recente ao mais antigo; com `before`, só os que vêm depois dele na lista. */
  listPosts(target: FeedTarget, query: { status: FeedPostStatus; before?: FeedCursor; limit: number }): Promise<FeedPostWithImages[]>;
  countPosts(target: FeedTarget, status: FeedPostStatus): Promise<number>;
  /** Publica uma pendente. Devolve false se ela não está mais pendente. */
  approvePost(id: string, at: Date): Promise<boolean>;
  deletePost(id: string): Promise<boolean>;
  findImage(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Liga ou desliga "pública" numa publicação. false se ela não existe. */
  setPostPublic(id: string, isPublic: boolean): Promise<boolean>;
  /** Fotos das publicações públicas e publicadas nesses eventos de local, da mais nova à mais antiga. */
  listPublicEventPhotos(placeEventIds: string[], limit: number): Promise<PublicFeedPhoto[]>;
  /** Uma reação por pessoa: reagir de novo troca o emoji. */
  setReaction(postId: string, userId: string, emoji: string, at: Date): Promise<void>;
  removeReaction(postId: string, userId: string): Promise<void>;
  reactionStats(postIds: string[], viewerId: string): Promise<FeedReactionStats[]>;
  commentCounts(postIds: string[]): Promise<Map<string, number>>;
  addComment(comment: FeedCommentRecord): Promise<void>;
  findComment(id: string): Promise<FeedCommentRecord | undefined>;
  /** Do mais antigo ao mais novo; com `after`, só os que vêm depois dele. */
  listComments(postId: string, query: { after?: FeedCursor; limit: number }): Promise<FeedCommentRecord[]>;
  deleteComment(id: string): Promise<boolean>;
  setCommentReaction(commentId: string, userId: string, emoji: string, at: Date): Promise<void>;
  removeCommentReaction(commentId: string, userId: string): Promise<void>;
  commentReactionStats(commentIds: string[], viewerId: string): Promise<FeedReactionStats[]>;
  /** Guarda uma denúncia. false se a mesma pessoa já denunciou isso ou se o alvo não existe mais. */
  addReport(report: FeedReportRecord): Promise<boolean>;
  /** Dentre os ids, as publicações que a pessoa denunciou (ela deixa de vê-las). */
  reportedPostIds(userId: string, postIds: string[]): Promise<Set<string>>;
  reportedCommentIds(userId: string, commentIds: string[]): Promise<Set<string>>;
  // ---------- Gestão ----------
  /** Abertas: as mais antigas primeiro. Decididas: as decididas por último primeiro. */
  listReports(open: boolean, page: Page): Promise<FeedReportRecord[]>;
  findReport(id: string): Promise<FeedReportRecord | undefined>;
  /** Só encerra denúncia em aberto; false se já foi decidida. */
  resolveReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  countOpenReports(): Promise<number>;
  /** Denúncias abertas por publicação (só as da própria publicação) e por comentário. */
  openReportCounts(postIds: string[], commentIds: string[]): Promise<{ posts: Map<string, number>; comments: Map<string, number> }>;
  /** Publicações de todos os feeds, das mais novas para as mais antigas. `text` busca no texto. */
  adminListPosts(query: { status?: FeedPostStatus; text: string; page: Page }): Promise<FeedPostWithImages[]>;
  /** Quantas publicações a mesma busca de `adminListPosts` encontra. */
  countAdminPosts(query: { status?: FeedPostStatus; text: string }): Promise<number>;
  /** Quantas denúncias (abertas ou decididas) existem. */
  countReports(open: boolean): Promise<number>;
  countAllPosts(status: FeedPostStatus): Promise<number>;
  // ---------- Sininho do evento ----------
  /** Liga ou desliga o sininho do feed de um evento (só PLACE_EVENT e USER_EVENT). false se o evento não existe. */
  setBell(target: FeedTarget, userId: string, on: boolean, at: Date): Promise<boolean>;
  hasBell(target: FeedTarget, userId: string): Promise<boolean>;
  /** Quem ligou o sininho do evento, dos mais antigos para os mais novos, até `limit`. */
  listBellUsers(target: FeedTarget, limit: number): Promise<string[]>;
}

/** Registro de atividades: o que a própria pessoa fez (curtidas, comentários, posts, presença, quem passou a seguir). */
export interface ActivityRepository {
  /**
   * Do mais recente ao mais antigo (por `at`, depois por `id` decrescente), só das `actions` pedidas.
   * Com `before`, só o que vem depois dele na lista. Conteúdo apagado não aparece (sai junto com a origem).
   */
  listByUser(userId: string, query: { actions: readonly ActivityAction[]; before?: { at: Date; id: string }; limit: number }): Promise<ActivityRecord[]>;
}

/** Quem trouxe quem: uma linha por pessoa convidada (a chave é a convidada, então só dá para ter um convite). */
export interface ReferralRecord {
  inviteeId: string;
  inviterId: string;
  createdAt: Date;
  /** Preenchido quando a pessoa voltou ao app em outro dia: só então o convite conta para o selo. */
  qualifiedAt: Date | null;
}

export interface ReferralRepository {
  /** Guarda o convite. Devolve false se a pessoa já tinha um (o primeiro vale; nunca troca). */
  create(record: ReferralRecord): Promise<boolean>;
  /** Marca o convite da pessoa como confirmado, se houver e ainda não estiver. Devolve true se mudou. */
  qualify(inviteeId: string, at: Date): Promise<boolean>;
  /** Convites de quem convidou, do mais novo ao mais antigo (no máximo `limit`). */
  listByInviter(inviterId: string, limit: number): Promise<ReferralRecord[]>;
  /** Maiores convidantes pelo número de convites confirmados (contas ativas), depois pelo total. */
  top(limit: number): Promise<{ inviterId: string; total: number; confirmed: number }[]>;
  /** A pessoa já entrou pelo convite de alguém? */
  hasInvitee(inviteeId: string): Promise<boolean>;
  /**
   * Toque no link de convite antes de ir para a loja, guardado pela rede de quem tocou (hash do IP, nunca o IP).
   * Quem baixa o app e se cadastra na mesma rede logo depois recebe a sugestão "foi @fulano quem te convidou?".
   * Apaga os toques anteriores a `purgeBefore` na mesma chamada.
   */
  recordClick(click: InviteClickRecord, purgeBefore: Date): Promise<void>;
  /** Toque mais recente dessa rede desde `since`, se houver. */
  latestClick(networkKey: string, since: Date): Promise<InviteClickRecord | null>;
}

export interface InviteClickRecord {
  networkKey: string;
  inviterId: string;
  createdAt: Date;
}

/** Álbuns dos encontros: criação a partir do NOW e dos eventos, fotos e aviso do dia seguinte. */
export interface AlbumRepository {
  /** Cria o álbum ou devolve o que já existe para o mesmo `kind` + `refId` (idempotente; o apagado volta com `deletedAt`). */
  ensure(album: AlbumRecord): Promise<AlbumRecord>;
  find(id: string): Promise<AlbumRecord | undefined>;
  findByRef(kind: AlbumRecord['kind'], refId: string): Promise<AlbumRecord | undefined>;
  /** Idempotente: quem já estava continua. */
  addMembers(albumId: string, userIds: string[], at: Date): Promise<void>;
  /** Quem foi, na ordem em que entrou. */
  listMembers(albumId: string): Promise<string[]>;
  isMember(albumId: string, userId: string): Promise<boolean>;
  /** Álbuns de que a pessoa faz parte (sem os apagados e os que ela tirou da lista), começados depois de `since`, o mais recente primeiro. */
  listForUser(userId: string, since: Date, limit: number): Promise<AlbumRecord[]>;
  /** Tira o álbum da lista da pessoa (e da Home); ela continua no álbum. Falso: ela não está no álbum. */
  hideForUser(albumId: string, userId: string, at: Date): Promise<boolean>;
  /** Guarda que a pessoa abriu o rolê pelo cartão "Seus últimos rolês" (a primeira vez fica). Falso: ela não está no álbum. */
  markRecapOpened(albumId: string, userId: string, at: Date): Promise<boolean>;
  /** Desses álbuns, os que a pessoa já abriu pelo cartão "Seus últimos rolês". */
  listRecapOpened(userId: string, albumIds: string[]): Promise<string[]>;
  /** Apaga o álbum para todos: as fotos somem e o álbum não volta (`ensure` devolve com `deletedAt`; `find`, `findByRef` e as listas deixam de achar). */
  deleteAlbum(albumId: string, at: Date): Promise<void>;
  /** Álbuns começados entre `from` (exclusive) e `to` (inclusive), do mais antigo ao mais novo. */
  listStartedBetween(from: Date, to: Date, limit: number): Promise<AlbumRecord[]>;
  addPhoto(photo: AlbumPhotoRecord): Promise<void>;
  /** Sem os bytes, da mais antiga à mais nova. */
  listPhotos(albumId: string): Promise<AlbumPhotoMeta[]>;
  countPhotos(albumId: string, authorId?: string): Promise<number>;
  /** Sem a versão em HD (só a leve). */
  findPhoto(albumId: string, photoId: string): Promise<AlbumPhotoRecord | undefined>;
  /** Troca a imagem da foto por uma versão melhor da mesma foto. */
  replacePhotoImage(albumId: string, photoId: string, image: AlbumPhotoImage): Promise<boolean>;
  /** A versão em HD da foto, se houver. */
  findPhotoHd(albumId: string, photoId: string): Promise<{ authorId: string; mime: string; data: Uint8Array } | undefined>;
  /** Só apaga se `authorId` é o autor. */
  deletePhoto(albumId: string, photoId: string, authorId: string): Promise<boolean>;
  /** Apaga as fotos que vieram dessa publicação do feed do evento. Devolve quantas. */
  deletePhotosFromFeedPost(feedPostId: string): Promise<number>;
  /** Quem postou troca a legenda (null tira). Falso: não achou a foto dessa pessoa. */
  setPhotoCaption(albumId: string, photoId: string, authorId: string, caption: string | null): Promise<boolean>;
  /** Escolhe a capa do álbum (null volta para a primeira foto). */
  setCover(albumId: string, photoId: string | null): Promise<void>;
  /** Quem postou troca quem vê a foto (e se ela aparece nas fotos do local). Falso: não achou a foto dessa pessoa. */
  /** Muda o limite do álbum e liga/desliga as fotos públicas nas fotos do local (`showPublic`). */
  setLimit(albumId: string, limit: AlbumLimit, showPublic: boolean): Promise<void>;
  setPhotoVisibility(albumId: string, photoId: string, authorId: string, visibility: AlbumPhotoVisibility, visibleGroupId: string | null, isPublic: boolean): Promise<boolean>;
  /** Só muda se `authorId` é o autor. */
  setPhotoPublic(albumId: string, photoId: string, authorId: string, isPublic: boolean): Promise<boolean>;
  /** Fotos públicas dos álbuns de evento com esses `refId`, da mais nova à mais antiga. */
  listPublicPhotos(refIds: string[], limit: number): Promise<PublicAlbumPhoto[]>;
  /** Uma foto pública pelo id (com os bytes), para mostrar nas fotos do local. */
  findPublicPhoto(photoId: string): Promise<AlbumPhotoRecord | undefined>;
  /** Marca que o aviso do dia seguinte já foi mandado a esta pessoa. Devolve false se já tinha sido (nunca avisa duas vezes). */
  markSummarized(albumId: string, userId: string, at: Date): Promise<boolean>;
  /** Muda o início do álbum (o evento mudou de data ou foi adiado). */
  setStartedAt(albumId: string, at: Date): Promise<void>;
  /** Põe o vídeo num item do autor que ainda não tem vídeo (vira reel). */
  attachVideo(albumId: string, photoId: string, authorId: string, mime: string, data: Uint8Array): Promise<boolean>;
  /** O vídeo do reel. Com `publicOnly`, só se o reel está público. */
  findVideo(photoId: string, publicOnly: boolean): Promise<{ albumId: string; authorId: string; mime: string; data: Uint8Array } | undefined>;
  /** Marca (ou pede marcação); se já existia, troca o estado. Sem `spot`, fica o ponto que já tinha. */
  setTag(photoId: string, userId: string, status: AlbumTagStatus, at: Date, spot?: TagSpot): Promise<void>;
  /** Tira a marcação ou o pedido. Devolve se havia. */
  removeTag(photoId: string, userId: string): Promise<boolean>;
  /** Marcações e pedidos dessas fotos, na ordem em que foram feitos. */
  listTags(photoIds: string[]): Promise<AlbumPhotoTag[]>;
  /** Curte ou descurte (idempotente). Devolve se mudou. */
  setLike(photoId: string, userId: string, liked: boolean, at: Date): Promise<boolean>;
  /** Curtidas dessas fotos, mais novas primeiro. */
  listLikes(photoIds: string[]): Promise<AlbumPhotoLike[]>;
}

/** Reels do perfil dos locais. */
export interface VenueReelRepository {
  add(reel: VenueReelRecord, cover: { mime: string; data: Uint8Array }): Promise<void>;
  find(id: string): Promise<VenueReelRecord | undefined>;
  /** Só os que já têm vídeo, do mais novo ao mais antigo. */
  listByVenue(venueId: string, limit: number): Promise<VenueReelRecord[]>;
  attachVideo(id: string, mime: string, data: Uint8Array): Promise<boolean>;
  cover(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  video(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  delete(id: string): Promise<boolean>;
}

/** Stories públicos de locais verificados, denúncias, silenciar local e preferência de quem vê. */
export interface VenueStoryRepository {
  add(story: VenueStoryRecord): Promise<void>;
  find(id: string): Promise<VenueStoryMeta | undefined>;
  /** Os bytes, mesmo vencido (a gestão confere denúncias). */
  findMedia(id: string): Promise<{ mime: string; data: Uint8Array; expiresAt: Date } | undefined>;
  /** No ar agora nestes locais, do mais antigo ao mais novo. */
  listLive(venueIds: string[], now: Date): Promise<VenueStoryMeta[]>;
  /** Apaga o story e as denúncias dele. */
  delete(id: string): Promise<boolean>;
  /** Uma denúncia por pessoa e story. Devolve false se já existia. */
  report(report: VenueStoryReportRecord): Promise<boolean>;
  reportedIds(userId: string, storyIds: string[]): Promise<Set<string>>;
  /** Denúncias abertas (ou já decididas), as mais antigas primeiro nas abertas. */
  listReports(open: boolean, page: Page): Promise<VenueStoryReportRecord[]>;
  countReports(open: boolean): Promise<number>;
  findReport(id: string): Promise<VenueStoryReportRecord | undefined>;
  resolveReport(id: string, adminId: string, resolution: ReportResolution, note: string | null, at: Date): Promise<boolean>;
  /** Quantas pessoas diferentes têm denúncia ainda aberta contra stories deste local, desde `since`. */
  countOpenReporters(venueId: string, since: Date): Promise<number>;
  /** "Não tenho interesse": o local deixa de aparecer para a pessoa. */
  setMuted(userId: string, venueId: string, muted: boolean): Promise<void>;
  listMuted(userId: string): Promise<string[]>;
  getPrefs(userId: string): Promise<VenueStoryPrefs>;
  setPrefs(userId: string, prefs: VenueStoryPrefs): Promise<void>;
}

/** Lista VIP (nome na lista) dos eventos de locais. */
export interface GuestListRepository {
  get(eventId: string): Promise<GuestListRecord | undefined>;
  /** Liga ou ajusta a lista. false se o evento não existe. */
  upsert(list: GuestListRecord): Promise<boolean>;
  /** Desliga a lista e apaga os nomes. */
  remove(eventId: string): Promise<boolean>;
  /**
   * Põe o nome (ou troca os acompanhantes). Com `limit`, recusa um nome novo quando a lista já está cheia.
   * 'full' é lista cheia; 'created' e 'updated' dizem se a pessoa já estava.
   */
  join(entry: { eventId: string; userId: string; companions: number; at: Date }, limit: number | null): Promise<'created' | 'updated' | 'full'>;
  leave(eventId: string, userId: string): Promise<boolean>;
  find(eventId: string, userId: string): Promise<GuestListEntryRecord | undefined>;
  /** Na ordem em que entraram (mais antigo primeiro). */
  list(eventId: string): Promise<GuestListEntryRecord[]>;
  count(eventId: string): Promise<number>;
  /** Marca (ou desmarca) que a pessoa entrou. false se ela não está na lista. */
  setCheckedIn(eventId: string, userId: string, at: Date | null): Promise<boolean>;
}

/** Lista de compras e divisão de gastos dos eventos criados por pessoas. Apagar o evento apaga tudo. */
export interface EventShoppingRepository {
  get(eventPostId: string): Promise<EventShoppingRecord | undefined>;
  /** Liga ou ajusta. false se o evento (post com título de evento) não existe. */
  upsert(record: EventShoppingRecord): Promise<boolean>;
  /** Desliga e apaga itens e gastos (com os anexos). */
  remove(eventPostId: string): Promise<boolean>;
  /** Na ordem em que foram criados. */
  listItems(eventPostId: string): Promise<ShoppingItemRecord[]>;
  findItem(id: string): Promise<ShoppingItemRecord | undefined>;
  addItem(item: ShoppingItemRecord): Promise<void>;
  updateItem(id: string, patch: Partial<Pick<ShoppingItemRecord, 'title' | 'quantity' | 'boughtById' | 'boughtAt'>>): Promise<boolean>;
  deleteItem(id: string): Promise<boolean>;
  /** Sem os bytes dos anexos, na ordem em que foram lançados. */
  listExpenses(eventPostId: string): Promise<EventExpenseRecord[]>;
  findExpense(id: string): Promise<EventExpenseRecord | undefined>;
  addExpense(expense: EventExpenseRecord, data: Uint8Array | null): Promise<void>;
  updateExpense(id: string, patch: Partial<Pick<EventExpenseRecord, 'amountCents' | 'payerId' | 'note'>>): Promise<boolean>;
  deleteExpense(id: string): Promise<boolean>;
  expenseFile(id: string): Promise<{ mime: string; name: string; data: Uint8Array } | undefined>;
}

/** Corridas até o evento (no chat do grupo de um evento particular). Apagar o evento ou a conversa apaga as corridas. */
export interface EventRaceRepository {
  /** Cria a corrida já com quem propôs inscrito. false se a pessoa já corre (ou correu) neste grupo neste dia. */
  create(race: RaceRecord, firstRunner: RaceRunnerRecord): Promise<boolean>;
  find(id: string): Promise<RaceRecord | undefined>;
  /** Corridas do grupo propostas desde `since` ou ainda não acabadas, da mais nova para a mais antiga. */
  listForConversation(conversationId: string, since: Date): Promise<RaceRecord[]>;
  /** PROPOSED e RUNNING de todos os grupos (para a limpeza periódica). */
  listOpen(limit: number): Promise<RaceRecord[]>;
  /** Muda a situação só se ela ainda for `from` (duas pessoas encerrando juntas não encerram duas vezes). */
  updateStatus(id: string, from: RaceStatus, patch: Partial<Pick<RaceRecord, 'status' | 'startedAt' | 'finishedAt' | 'endedById'>>): Promise<boolean>;
  /** Na ordem de inscrição. */
  listRunners(raceId: string): Promise<RaceRunnerRecord[]>;
  /** false se a pessoa já corre (ou correu) neste grupo neste dia. */
  addRunner(runner: RaceRunnerRecord): Promise<boolean>;
  updateRunner(raceId: string, userId: string, patch: Partial<Pick<RaceRunnerRecord, 'status' | 'startDistanceM' | 'lastDistanceM' | 'lastFixAt' | 'arrivedAt' | 'place'>>): Promise<boolean>;
  removeRunner(raceId: string, userId: string): Promise<boolean>;
  /** Corridas em que a pessoa entrou (inclusive as canceladas), da mais nova para a mais antiga. */
  listForUser(userId: string, limit: number): Promise<{ race: RaceRecord; runners: RaceRunnerRecord[] }[]>;
}

/** Município ou estado do Brasil (malha do IBGE), para mandar notificação por localização. */
export interface AreaShape {
  kind: 'CITY' | 'STATE';
  /** Código IBGE do município (7 dígitos) ou sigla do estado. */
  code: string;
  /** "Campinas, SP" ou "São Paulo (estado)". */
  label: string;
  box: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  contains(lat: number, lng: number): boolean;
}

export interface AreaCatalog {
  /** Municípios e estados pelo nome (sem acento), estados primeiro. */
  search(query: string, limit: number): { kind: 'CITY' | 'STATE'; code: string; label: string }[];
  find(kind: 'CITY' | 'STATE', code: string): AreaShape | undefined;
  /** Município onde fica o ponto ("Campinas, SP"). */
  locate(lat: number, lng: number): string | undefined;
}

/** "Quero ir", dicas dos locais, locais com horário perto e as contas do Top 10 (funções para os dias sem evento). */
export interface DiscoveryRepository {
  /** Salva o local na lista "Quero ir". false se já estava. */
  addWish(userId: string, venueId: string, at: Date): Promise<boolean>;
  /** Tira da lista. false se não estava. */
  removeWish(userId: string, venueId: string): Promise<boolean>;
  hasWish(userId: string, venueId: string): Promise<boolean>;
  /** Lista "Quero ir" da pessoa, mais recente primeiro. */
  listWishes(userId: string, limit: number): Promise<VenueWishRecord[]>;
  countWishes(userId: string): Promise<number>;
  /** Quem, entre `userIds`, também quer ir ao local. */
  listWishersAmong(venueId: string, userIds: readonly string[]): Promise<string[]>;
  /** Marca que o par (em qualquer ordem) já foi avisado do match neste local. false se já tinha sido. */
  claimWishMatch(venueId: string, a: string, b: string, at: Date): Promise<boolean>;
  /** Marca "Já fui" no local. false se já estava marcado ou o local não existe. */
  addBeen(userId: string, venueId: string, at: Date): Promise<boolean>;
  /** Tira a marca "Já fui". false se não estava. */
  removeBeen(userId: string, venueId: string): Promise<boolean>;
  hasBeen(userId: string, venueId: string): Promise<boolean>;
  /** Grava a dica e a foto (quando houver). */
  createTip(tip: VenueTipRecord, photo: { mime: string; data: Uint8Array } | null): Promise<void>;
  /** Dicas do local, mais nova primeiro. */
  listTips(venueId: string, limit: number): Promise<VenueTipRecord[]>;
  findTip(id: string): Promise<VenueTipRecord | undefined>;
  /** Apaga a dica e a foto. false se não existia. */
  deleteTip(id: string): Promise<boolean>;
  findTipPhoto(id: string): Promise<{ mime: string; data: Uint8Array } | undefined>;
  /** Quantas dicas a pessoa escreveu desde `since` (limite por dia). */
  countTipsSince(authorId: string, since: Date): Promise<number>;
  /** Locais (não de exemplo) com horário de funcionamento a até `radiusM` metros, sem ordem garantida. */
  listVenuesWithHoursNear(center: { lat: number; lng: number }, radiusM: number, limit: number): Promise<VenueRecord[]>;
  /** Locais de verdade no raio, com ou sem horário (o Descobrir escolhe pelo clima). */
  listVenuesNear(center: { lat: number; lng: number }, radiusM: number, limit: number): Promise<VenueRecord[]>;
  /** Endereços dos locais de verdade (sem exemplo), para montar a lista de cidades do Descobrir. */
  listVenueAddresses(limit: number): Promise<{ address: string; lat: number; lng: number }[]>;
  /**
   * Locais com alguma nota, check-in desde `since` ou alguém que quer ir, com essas contas. Fora os de exemplo e as
   * organizações. Os com mais avaliações primeiro (até `limit`).
   */
  topCandidates(since: Date, limit: number): Promise<VenueTopCandidate[]>;
  /** Quem fez check-in no local entre `from` e `to` (cada pessoa uma vez), para "Quem estava lá". */
  listCheckinUserIds(venueId: string, from: Date, to: Date, limit: number): Promise<string[]>;
  /** Check-ins da pessoa desde `since`, do mais novo ao mais antigo. */
  listCheckinsOf(userId: string, since: Date, limit: number): Promise<{ venueId: string; createdAt: Date }[]>;
  /** Check-ins do local desde `since` (para os números do dono), do mais novo ao mais antigo. */
  listVenueCheckinsSince(venueId: string, since: Date, limit: number): Promise<{ userId: string; createdAt: Date }[]>;
  /** Cardápio do local com a lista de arquivos (sem os bytes). undefined se nunca teve. */
  getMenu(venueId: string): Promise<VenueMenuRecord | undefined>;
  /** Grava o texto do cardápio (null apaga o texto, mantendo os arquivos). */
  setMenuText(venueId: string, text: string | null, at: Date): Promise<void>;
  /** Acrescenta um arquivo no fim do cardápio. false se o local já tem `max` arquivos. */
  addMenuFile(file: Omit<VenueMenuFileRecord, 'position' | 'size'>, data: Uint8Array, max: number): Promise<boolean>;
  /** Tira um arquivo do cardápio do local. false se não era dele. */
  deleteMenuFile(venueId: string, fileId: string, at: Date): Promise<boolean>;
  /** Bytes de um arquivo do cardápio. */
  findMenuFile(fileId: string): Promise<{ venueId: string; mime: string; data: Uint8Array } | undefined>;
  /** Marca que a pessoa abriu a página do local nesse dia (uma vez por dia; false se já tinha). */
  recordVenueVisit(visit: { venueId: string; userId: string; day: string; at: Date; closed: boolean }): Promise<boolean>;
  /** Visitas à página do local desde `since`, da mais nova à mais antiga. */
  listVenueVisitsSince(venueId: string, since: Date, limit: number): Promise<{ userId: string; at: Date; closed: boolean }[]>;
  /** Quantas pessoas têm o local na lista "Quero ir". */
  countVenueWishers(venueId: string): Promise<number>;
}

export interface CoreDeps {
  /** Instagram e LinkedIn da marca (Gestão > Redes sociais). Sem isto, a página mostra que não está configurado. */
  social?: import('./social-service.ts').SocialDeps;
  /** Blog do site de apresentação (Gestão > Blog do site). Sem isto, a página mostra que não está configurado. */
  blog?: import('./blog-service.ts').BlogDeps;
  /** Enquetes do dia no feed. Sem isto, o feed só não mostra enquete. */
  feedPolls?: import('./feed-poll-ports.ts').FeedPollRepository;
  /** Retenção legal, registros de acesso e dados para ordem judicial. Sem isto, a proteção judicial fica desligada. */
  judicial?: JudicialRepository;
  /** Notificações da gestão (agendador). Sem isto, o agendador fica indisponível. */
  adminPushes?: AdminPushRepository;
  /** Registro das notificações automáticas (as que o sistema manda sozinho). Sem isto, nada é registrado. */
  autoPushes?: AutoPushRepository;
  /** Limites por pessoa do "Quem topa hoje?". Sem isto, o envio vai para todo mundo com o app (como antes). */
  nowNudgeAudience?: NowNudgeAudienceRepository;
  /** Registro de logins (último login, quantos e o aparelho, em Pessoas na gestão). Sem isto, nada é registrado. */
  logins?: LoginEventRepository;
  /** Números das lojas (App Store e Google Play) para a página Lojas da gestão. Sem isto, os blocos aparecem desligados. */
  storeAnalytics?: StoreAnalyticsSource;
  /** PageSpeed Insights do Google para a página Velocidade dos sites da gestão. Sem isto, a medição avisa que está desligada. */
  siteSpeed?: import('./site-speed.ts').SiteSpeedSource;
  /** Municípios e estados (IBGE) para a notificação por localização. Sem isto, só dá para usar raio. */
  areas?: AreaCatalog;
  /** Reels do perfil dos locais. Sem isto, o local não tem reels próprios (só os dos álbuns). */
  venueReels?: VenueReelRepository;
  venueStories: VenueStoryRepository;
  /** Denúncias vistas por quem denunciou e as respostas da gestão. */
  reportInbox: ReportInboxRepository;
  /** Alertas automáticos do filtro de palavras (Gestão > Filtro de palavras). */
  contentAlerts: ContentAlertRepository;
  /** E-mail para a equipe a cada alerta do filtro de palavras. Sem ele, o alerta fica só na gestão. */
  contentAlertNotifier?: ContentAlertNotifier;
  eventShopping: EventShoppingRepository;
  eventRaces: EventRaceRepository;
  albums: AlbumRepository;
  guestLists: GuestListRepository;
  activity: ActivityRepository;
  notifier: Notifier;
  users: UserRepository;
  follows: FollowRepository;
  blocks: BlockRepository;
  availability: AvailabilityRepository;
  flash: FlashRepository;
  conversations: ConversationRepository;
  meetups: MeetupRepository;
  scheduling: SchedulingRepository;
  profileEvents: ProfileEventRepository;
  posts: PostRepository;
  eventRoom: EventRoomRepository;
  feed: FeedRepository;
  places: PlaceRepository;
  claims: VenueClaimRepository;
  /** Inscrições de bares pelo site. Sem isto, o formulário do site responde que está indisponível. */
  venueSignups?: VenueSignupRepository;
  /** Acessos dos sites e cadastros por dia (Gestão > Acessos e cadastros). Sem isto, a contagem é ignorada. */
  siteStats?: SiteStatsRepository;
  calendars: CalendarRepository;
  calendarFetcher: CalendarFetcher;
  personalCalendars: PersonalCalendarRepository;
  /** Google Agenda. Sem ele (falta GOOGLE_CLIENT_SECRET), a opção do Google não aparece. */
  googleCalendar?: OAuthCalendarClient;
  /** Outlook (Microsoft Graph). Sem ele (falta MICROSOFT_CLIENT_ID/SECRET), a opção do Outlook fica "em breve". */
  microsoftCalendar?: OAuthCalendarClient;
  oauthStates: OAuthStateTokens;
  admin: AdminRepository;
  placeSource: PlaceSource;
  /** Rotas do encontro Flash até o lugar escolhido. Opcional: sem ela o app mostra só a linha reta. */
  routes?: RouteSource;
  /** Cadastro pela gestão a partir do Google (só com a chave do Google Places). */
  googlePicker?: GooglePlacePicker;
  /** GIFs nos comentários (Giphy). Opcional: sem a chave GIPHY_API_KEY o recurso fica desligado. */
  gifs?: GifSource;
  /** Previsão do tempo na página do evento (WeatherKit ou Open-Meteo). Opcional: sem ela o quadro não aparece. */
  weather?: WeatherSource;
  /** Busca de fotos na web para a capa (Pexels). Opcional: sem a chave PEXELS_API_KEY o recurso fica desligado. */
  webImages?: WebImageSource;
  pending: PendingSignupRepository;
  passwordResets: PasswordResetRepository;
  phoneCodes: PhoneCodeRepository;
  /** SMS. Sem ele (provedor não configurado), o login por celular fica desligado e o app esconde a aba. */
  sms?: SmsSender;
  mfa: MfaRepository;
  secretBox: SecretBox;
  mfaChallenges: MfaChallengeTokens;
  /** Responder mensagem pela notificação do app. Sem ele, os avisos saem sem o campo de resposta. */
  pushReplies?: PushReplyTokens;
  /** Live Activity da chegada no iPhone. Sem ele, a chegada vai como aviso comum. */
  liveActivityTokens?: LiveActivityTokens;
  boosts: BoostRepository;
  boostStats: BoostStatsRepository;
  offers: OfferRepository;
  /** "Quero ir", dicas dos locais, "Aberto agora" e Top 10. */
  discovery: DiscoveryRepository;
  dwell: DwellRepository;
  /** Opcional: sem ele a busca não gera sinal de gosto. */
  searchSignals?: SearchSignalRepository;
  regions: RegionRepository;
  consents: ConsentRepository;
  cloakroom: CloakroomRepository;
  account: AccountRepository;
  payments: PaymentGateway;
  settings: AppSettingsRepository;
  /** Conferência das compras dentro do app. Sem ela, só a compra pela web funciona. */
  storeVerifier?: StorePurchaseVerifier;
  referrals: ReferralRepository;
  identities: IdentityRepository;
  verifier: IdentityVerifier;
  mailer: EmailSender;
  codes: OneTimeCodes;
  hasher: PasswordHasher;
  tokens: TokenService;
  clock: Clock;
  ids: IdGenerator;
}
