import { EventPlacesService } from './event-places-service.ts';
import { AdminPushService } from './admin-push-service.ts';
import { SocialService } from './social-service.ts';
import { BlogService } from './blog-service.ts';
import { NowNudgeService } from './now-nudge-service.ts';
import { AutoPushService } from './auto-push-service.ts';
import { LoginLogService } from './login-log.ts';
import { ActivityService } from './activity-service.ts';
import { AvailabilityService } from './availability-service.ts';
import { AuthService } from './auth-service.ts';
import { BlockService } from './block-service.ts';
import { FlashService } from './flash-service.ts';
import { ConversationService } from './conversation-service.ts';
import { CommunityService } from './community-service.ts';
import { PresenceService } from './presence-service.ts';
import { StoryReactionService } from './story-reaction-service.ts';
import { FollowService } from './follow-service.ts';
import { MeetupService } from './meetup-service.ts';
import { WidgetService } from './widget-service.ts';
import { SchedulingService } from './scheduling-service.ts';
import { ProfileEventService } from './profile-event-service.ts';
import { PostService } from './post-service.ts';
import { AlbumService } from './album-service.ts';
import { VenueEventPhotosService } from './venue-event-photos.ts';
import { VenueStoryService } from './venue-story-service.ts';
import { EventPageService } from './event-page-service.ts';
import { FeedService } from './feed-service.ts';
import { FeedFillService } from './feed-fill-service.ts';
import { FeedPollService } from './feed-poll-service.ts';
import { GuestListService } from './guest-list-service.ts';
import { EventShoppingService } from './event-shopping-service.ts';
import { EventRaceService } from './event-race-service.ts';
import { EventReminderService } from './event-reminder-service.ts';
import { ExploreService } from './explore-service.ts';
import { PublicService } from './public-service.ts';
import { VenueService } from './venue-service.ts';
import { CalendarImportService } from './calendar-import-service.ts';
import { CalendarSyncService } from './calendar-sync-service.ts';
import { BoostService } from './boost-service.ts';
import { BoostStatsService } from './boost-stats-service.ts';
import { AdminService } from './admin-service.ts';
import { SuggestionService } from './suggestion-service.ts';
import { DwellService } from './dwell-service.ts';
import { InterestService } from './interest-service.ts';
import { MatchService } from './match-service.ts';
import { OfferService } from './offer-service.ts';
import { DiscoveryService } from './discovery-service.ts';
import { WhoWasThereService } from './who-was-there-service.ts';
import { VenueMenuService } from './venue-menu-service.ts';
import { VenueInsightsService } from './venue-insights-service.ts';
import { PaymentsSwitch } from './payments-switch.ts';
import { EventExtrasCatalog } from './event-extras.ts';
import { AppReleaseService, loadAppVersion } from './app-version.ts';
import { StoreAnalyticsService } from './store-analytics.ts';
import { SiteSpeedService } from './site-speed.ts';
import { TastesCatalog } from './tastes.ts';
import { EventTypesCatalog } from './event-types.ts';
import { ConsentService } from './consent-service.ts';
import { CloakroomService } from './cloakroom-service.ts';
import { RecoExperiment } from './reco-experiment.ts';
import { RegionService } from './region-service.ts';
import { AccountService } from './account-service.ts';
import { JudicialService } from './judicial-service.ts';
import { AgeService } from './age-service.ts';
import { GifService } from './gif.ts';
import { WeatherService } from './weather.ts';
import { WebImageService } from './web-image.ts';
import { RecommendationService } from './recommendation-service.ts';
import type { CoreDeps, NotificationRepository, PushSender, PushSubscriptionRepository } from './ports.ts';
import { NotificationService, StoredNotifier } from './notification-service.ts';
import { ProfileService } from './profile-service.ts';
import { ReferralService } from './referral-service.ts';
import { BadgeService } from './badge-service.ts';
import { VenueSignupService } from './venue-signup-service.ts';
import { SiteStatsService } from './site-stats-service.ts';
import { ReportInboxService } from './report-inbox.ts';

export type CoreInput = Omit<CoreDeps, 'notifier'> & {
  /** Valor do impulsionamento por dia, em centavos. */
  boostPricePerDayCents?: number;
  /** Valor por dia na compra dentro do app (tabela de preços da loja), em centavos. Padrão: o mesmo da web. */
  boostStorePricePerDayCents?: number;
  /** Valor inicial da chave de pagamento, até a gestão escolher pelo painel. Padrão: ligada (a configuração do servidor define o valor real). */
  boostsEnabled?: boolean;
  notifications: NotificationRepository;
  pushSubscriptions: PushSubscriptionRepository;
  push: PushSender;
};

export function createCore(input: CoreInput) {
  const notifier = new StoredNotifier(input);
  const notifications = new NotificationService(input, notifier);
  const deps: CoreDeps = { ...input, notifier };
  const logins = new LoginLogService(deps);
  const flash = new FlashService(deps);
  const referrals = new ReferralService(deps);
  const badges = new BadgeService(deps, referrals);
  const profiles = new ProfileService(deps, referrals, badges);
  const venues = new VenueService(deps);
  const auth = new AuthService(deps);
  const posts = new PostService(deps, profiles);
  const follows = new FollowService(deps);
  const feedPolls = new FeedPollService(deps, follows);
  const eventPages = new EventPageService(deps, profiles, input.notifications);
  const scheduling = new SchedulingService(deps);
  const judicial = new JudicialService(deps);
  const conversations = new ConversationService(deps, flash, judicial);
  const interests = new InterestService(deps);
  const match = new MatchService(deps, interests);
  const venueStories = new VenueStoryService(deps, interests);
  const paymentsSwitch = new PaymentsSwitch(deps, input.boostsEnabled ?? true);
  const recoExperiment = new RecoExperiment(deps);
  const boosts = new BoostService(
    deps,
    {
      ...(input.boostPricePerDayCents === undefined ? {} : { pricePerDayCents: input.boostPricePerDayCents }),
      ...(input.boostStorePricePerDayCents === undefined ? {} : { storePricePerDayCents: input.boostStorePricePerDayCents }),
    },
    match,
    paymentsSwitch,
  );
  const cloakroom = new CloakroomService(deps, paymentsSwitch);
  const explore = new ExploreService(deps, profiles, boosts);
  const meetups = new MeetupService(deps);
  const albums = new AlbumService(deps, posts, eventPages);
  const weather = new WeatherService(deps, eventPages, scheduling);
  const eventRaces = new EventRaceService(deps, (text) => weather.geocode(text));
  badges.useRaces(eventRaces);
  return {
    boosts,
    boostStats: new BoostStatsService(deps),
    offers: new OfferService(deps),
    /** Dias sem evento: "Quero ir", dicas dos locais, "Aberto agora", roleta, "Descobrir" e Top 10 por nicho. */
    discovery: new DiscoveryService(deps),
    /** "Quem estava lá": quem esteve no mesmo evento, só com quem deixou ligado. */
    whoWasThere: new WhoWasThereService(deps),
    venueMenus: new VenueMenuService(deps),
    venueInsights: new VenueInsightsService(deps),
    auth,
    referrals,
    badges,
    profiles,
    follows,
    /** Enquete do dia no feed: quem vota igual, na mesma região, aparece como sugestão de amizade. */
    feedPolls,
    /** Posts automáticos do AskouT onde faltam eventos. */
    feedFill: new FeedFillService(deps, feedPolls),
    blocks: new BlockService(deps),
    availability: new AvailabilityService(deps),
    flash,
    conversations,
    /** Grupos de amigos: convite com aceite e eventos criados dentro do grupo. */
    communities: new CommunityService(deps),
    presence: new PresenceService(deps),
    storyReactions: new StoryReactionService(deps, eventPages, conversations),
    suggestions: new SuggestionService(deps, flash),
    explore,
    publicReads: new PublicService(explore, eventPages, venues),
    eventPages,
    feed: new FeedService(deps, eventPages, albums),
    guestList: new GuestListService(deps, eventPages),
    /** Lista de compras e divisão de gastos dos eventos criados por pessoas. */
    eventShopping: new EventShoppingService(deps, eventPages),
    /** Corrida até o evento no chat do grupo de um evento particular, com ranking, histórico e troféus. */
    eventRaces,
    /** "Lugares bons para todos": sugestões de lugar que atendem a localização de quem vai ao evento. */
    eventPlaces: new EventPlacesService(deps, eventPages),
    eventReminders: new EventReminderService(deps, input.notifications),
    /** Instagram e LinkedIn da marca: conectar e publicar as novidades. */
    social: new SocialService(deps),
    /** Blog do site: pesquisar notícias, gerar com a IA, revisar e publicar. */
    blog: new BlogService(deps),
    adminPushes: new AdminPushService({ ...deps, pushSubscriptions: input.pushSubscriptions, push: input.push }),
    /** "Quem topa hoje?": chamada para ligar o NOW nos dias e horas de pico que a gestão marca. */
    nowNudge: new NowNudgeService(deps),
    /** Notificações automáticas (as que o sistema manda sozinho): para quem, situação e aparelhos. */
    autoPushes: new AutoPushService(deps),
    /** Logins de cada pessoa (último, quantos e o aparelho). */
    logins,
    venues,
    calendarImport: new CalendarImportService(deps, venues),
    calendarSync: new CalendarSyncService(deps),
    admin: new AdminService(deps, venues, auth, paymentsSwitch, recoExperiment),
    /** Formulário "Cadastre seu bar" do site e a fila de aprovação na gestão. */
    venueSignups: new VenueSignupService(deps),
    /** Acessos dos sites (contagem anônima) e cadastros no app por período. */
    siteStats: new SiteStatsService(deps),
    reportInbox: new ReportInboxService(deps),
    meetups,
    /** Widgets da tela inicial e da tela bloqueada (iPhone e Android). */
    widgets: new WidgetService(deps, { flash, meetups, eventPages, conversations }),
    scheduling,
    profileEvents: new ProfileEventService(deps, profiles),
    posts,
    eventExtras: new EventExtrasCatalog(deps),
    /** Versões das lojas para o aviso de atualização ao abrir o app (a gestão edita em AdminService). */
    appVersion: { get: () => loadAppVersion(deps) },
    /** Automações das lojas (GitHub Actions e aviso da Apple) que atualizam a versão mais recente. */
    appReleases: new AppReleaseService(deps),
    /** Análise das lojas (Gestão › Relatórios › Lojas): notas, avaliações, downloads e falhas. */
    storeAnalytics: new StoreAnalyticsService(deps),
    /** Velocidade dos sites (Gestão › Relatórios), igual ao PageSpeed Insights. */
    siteSpeed: new SiteSpeedService(deps),
    tastes: new TastesCatalog(deps),
    eventTypes: new EventTypesCatalog(deps),
    albums,
    venueEventPhotos: new VenueEventPhotosService(deps),
    venueStories,
    dwell: new DwellService(deps),
    activity: new ActivityService(deps),
    recommendations: new RecommendationService(deps, posts, match, recoExperiment),
    regions: new RegionService(deps),
    consents: new ConsentService(deps),
    cloakroom,
    /**
     * Aviso (webhook) do provedor de pagamento, para tudo que se paga por ele (impulsionamento e chapelaria).
     * Aviso inválido é ignorado. A cobrança é procurada pelo id em cada lugar; repetir o aviso não paga duas vezes.
     */
    paymentWebhook: async (headers: Record<string, string | undefined>, rawBody: string): Promise<{ accepted: boolean }> => {
      const parsed = await deps.payments.parseWebhook(headers, rawBody);
      if (!parsed) return { accepted: false };
      if (parsed.paid) {
        const ticket = await cloakroom.confirmCharge(parsed.chargeId, parsed.amountCents);
        if (!ticket.found) await boosts.confirmCharge(parsed.chargeId, parsed.amountCents);
      }
      return { accepted: true };
    },
    account: new AccountService(deps, auth, judicial),
    /** Proteção judicial: retenção legal, registros de acesso (Marco Civil) e exportação para ordem judicial. */
    judicial,
    age: new AgeService(deps),
    gifs: new GifService(deps),
    /** Previsão do tempo para o dia e o lugar do evento. */
    weather,
    /** Busca de fotos na web (Pexels) para a capa do evento. */
    webImages: new WebImageService(deps),
    notifications,
    /** "Responder" na notificação do app: confere o token e manda o texto como mensagem de quem recebeu o aviso. */
    replyFromPush: async (token: unknown, body: unknown) => {
      const { userId, conversationId } = await notifications.replier(token);
      return conversations.send(userId, conversationId, { body });
    },
    /** Espera os pushes em andamento (testes e desligamento). */
    flushNotifications: () => notifier.flush(),
  };
}

export type Core = ReturnType<typeof createCore>;

export { AuthService } from './auth-service.ts';
export { CONSENT_PURPOSES, ConsentService } from './consent-service.ts';
export type { ConsentHistoryItem, ConsentStatus, ConsentView } from './consent-service.ts';
export {
  CODE_TTL_MINUTES,
  MAX_CODE_ATTEMPTS,
  MAX_CODE_SENDS,
  RESEND_COOLDOWN_SECONDS,
} from './auth-service.ts';
export { CloakroomService, cloakroomTicketPrice } from './cloakroom-service.ts';
export type { CloakroomOwnTicketView, CloakroomPanel, CloakroomPublicView, CloakroomStaffTicket, CloakroomTicketView } from './cloakroom-service.ts';
export { MfaService } from './mfa-service.ts';
export type { MfaRecoveryCodes, MfaSetup, MfaStatus } from './mfa-service.ts';
export type {
  AuthResult,
  MfaChallenge,
  ConfirmSignupInput,
  LoginInput,
  SessionUser,
  SignupInput,
  SignupStarted,
} from './auth-service.ts';
export { AvailabilityService } from './availability-service.ts';
export {
  DEFAULT_TIME_ZONE,
  MAX_ACTIVE_SLOTS,
  MAX_FRIENDS_PER_QUERY,
  MAX_RANGE_DAYS,
  MAX_SLOT_HOURS,
} from './availability-service.ts';
export type {
  BestDatesInput,
  CompatibilityView,
  FriendAvailability,
  ParticipantView,
  SlotInput,
  SlotView,
} from './availability-service.ts';
export { FlashService } from './flash-service.ts';
export {
  FLASH_HOURS,
  FLASH_NOTE_MAX,
  INVITE_TTL_MINUTES,
  POSITION_STALE_SECONDS,
} from './flash-service.ts';
export type {
  AvailableFriendView,
  FlashStatusView,
  InviteDirection,
  InviteView,
  InvitesOverview,
  MatchView,
  PositionView,
} from './flash-service.ts';
export { ConversationService, MESSAGE_MAX, MESSAGES_PER_MINUTE, parseSuggestion } from './conversation-service.ts';
export { CommunityService, COMMUNITY_MAX_MEMBERS, COMMUNITY_NAME_MAX } from './community-service.ts';
export type { CommunityInviteView, CommunityPendingView, CommunitySummaryView, CommunityView } from './community-service.ts';
export type { ConversationListItem, ConversationView, GroupDetails, MessageView } from './conversation-service.ts';
export { RecommendationService } from './recommendation-service.ts';
export type { RecommendationItem, RecommendationsView } from './recommendation-service.ts';
export { DwellService } from './dwell-service.ts';
export { ActivityService, ACTIVITY_ACTIONS, ACTIVITY_PAGE_DEFAULT, ACTIVITY_PAGE_MAX } from './activity-service.ts';
export type { ActivityItemView, ActivityPage } from './activity-service.ts';
export { SuggestionService, SUGGESTION_RADIUS_M, SUGGESTION_MAX_RADIUS_M, suggestionRadiusM } from './suggestion-service.ts';
export type { SuggestionItem, SuggestionsView } from './suggestion-service.ts';
export { GuestListService, GUEST_LIST_COMPANIONS_MAX, GUEST_LIST_LIMIT_MAX } from './guest-list-service.ts';
export type { GuestListView, GuestListOwnerView, GuestListEntryView, GuestListConfigView } from './guest-list-service.ts';
export { EventRaceService, rankRunners, raceTrophyCounts, raceDay, RACE_WINS_GOAL, RACE_LAST_GOAL } from './event-race-service.ts';
export type { RaceBoardView, RaceView, RaceHistoryView } from './event-race-service.ts';
export { EventShoppingService, computeSplit, SHOPPING_ITEMS_MAX, EXPENSES_MAX } from './event-shopping-service.ts';
export type { EventShoppingView, ShoppingItemView, ExpenseView, SplitView } from './event-shopping-service.ts';
export { EventPageService } from './event-page-service.ts';
export { EventReminderService } from './event-reminder-service.ts';
export type { EventPageView, EventCoverView } from './event-page-service.ts';
export type { FeedCommentView, FeedCommentsPage, FeedPageView, FeedPostView, FeedReactionsView, FeedSettingsView } from './feed-service.ts';
export { OfferService, OFFER_TEXT_MAX, OFFER_MAX_PER_DAY, OFFER_MAX_MINUTES, OFFER_RADIUS_M } from './offer-service.ts';
export type { OfferView, NearbyOfferView, OfferLimits } from './offer-service.ts';
export { BoostService, BOOST_DAY_OPTIONS, BOOST_DEFAULT_PRICE_PER_DAY_CENTS, BOOST_DEFAULT_PACKAGE_PRICES_CENTS, boostPhase, boostProductId } from './boost-service.ts';
export type { BoostPricing, BoostView, BoostPhase } from './boost-service.ts';
export { BoostStatsService, BOOST_TRACK_BATCH_MAX, BOOST_STATS_MATCH_FLOOR, statDay } from './boost-stats-service.ts';
export type { BoostReport, BoostStatsDay, BoostStatValue } from './boost-stats-service.ts';
export { ExploreService, EXPLORE_DEFAULT_RADIUS_KM, EXPLORE_MAX_RADIUS_KM } from './explore-service.ts';
export type { ExploreEventItem, ExplorePlaceItem, ExploreView } from './explore-service.ts';
export { MeetupService, MEETUP_MAX_GUESTS } from './meetup-service.ts';
export type { MeetupView } from './meetup-view.ts';
export { distanceMeters, midpoint, boundingBox } from './geo.ts';
export { NotificationService, StoredNotifier } from './notification-service.ts';
export type { NotificationView } from './notification-service.ts';
export { ProfileEventService } from './profile-event-service.ts';
export { VenueStoryService } from './venue-story-service.ts';
export { AlbumService, ALBUM_LIST_DAYS, ALBUM_RECAP_DAYS, ALBUM_PHOTOS_PER_USER, ALBUM_SUMMARY_HOUR } from './album-service.ts';
export type { AlbumRecapView, AlbumSummaryView, AlbumView, AlbumPhotoView } from './album-service.ts';
export { PostService, POST_IMAGES_MAX, POST_CAPTION_MAX } from './post-service.ts';
export type { PostedEventsPage, PostedEventView } from './profile-event-service.ts';
export type { EventCardView } from './event-card.ts';
export { BlockService } from './block-service.ts';
export { FollowService } from './follow-service.ts';
export type { ConnectionsPage, FollowResult, FollowedVenue, FollowedVenuesPage } from './follow-service.ts';
export { ReferralService, REFERRAL_BADGE_THRESHOLD } from './referral-service.ts';
export { BadgeService, BADGE_IDS, ORGANIZER_MIN_GUESTS, REGULAR_MIN_EVENTS, NOW_MIN_PEOPLE } from './badge-service.ts';
export type { BadgeId, ProfileBadgeView } from './badge-service.ts';
export type { ReferralOverview, ReferralPersonView, TopInviterView } from './referral-service.ts';
export { ProfileService } from './profile-service.ts';
export type { ProfilePatch, ProfileView, RelationState } from './profile-service.ts';
export { DomainError } from './errors.ts';
export type { ErrorCode } from './errors.ts';
export { evaluateFriendship } from './friendship.ts';
export { HmacOneTimeCodes, Hs256TokenService, ScryptPasswordHasher } from './adapters/crypto.ts';
export type {
  AvailabilityRepository,
  BlockRepository,
  Clock,
  CoreDeps,
  EmailSender,
  ConversationRepository,
  FlashRepository,
  FollowRepository,
  PlaceRepository,
  PlaceSource,
  IdGenerator,
  OneTimeCodes,
  PasswordHasher,
  PasswordResetRepository,
  PendingSignupRepository,
  ReferralRecord,
  ReferralRepository,
  TokenClaims,
  TokenService,
  UserRepository,
} from './ports.ts';
export type {
  Actor,
  AvailabilitySlotRecord,
  FlashInviteRecord,
  FlashInviteStatus,
  FlashPositionRecord,
  FlashSessionRecord,
  ConversationRecord,
  ConversationSummaryRecord,
  ExternalPlace,
  MessageRecord,
  PlaceEventRecord,
  SuggestionCard,
  VenueRecord,
  SlotState,
  Direction,
  Follow,
  FollowStatus,
  Page,
  PendingSignup,
  Profile,
  PublicProfile,
  User,
  UserRole,
  UserStatus,
} from './types.ts';
