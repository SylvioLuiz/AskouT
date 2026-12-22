import { InMemoryJudicialRepository } from './in-memory-judicial.ts';
import { FakeSocialClient, InMemorySocialPostRepository } from './social-fakes.ts';
import { InMemoryFeedPollRepository } from './feed-poll-fakes.ts';
import { FakeArticleReader, FakeBlogWriter, FakeFeedReader, FakeSitePublisher, InMemoryBlogNewsRepository, InMemoryBlogPostRepository } from './blog-fakes.ts';
import { AesGcmSecretBox, HmacMfaChallengeTokens, HmacOneTimeCodes, HmacPushReplyTokens, HmacLiveActivityTokens, Hs256TokenService, ScryptPasswordHasher } from '../adapters/crypto.ts';
import { createCore } from '../index.ts';
import { InMemoryReportInboxRepository } from './in-memory-report-inbox.ts';
import { FakeContentAlertNotifier, InMemoryContentAlertRepository } from './in-memory-content-alerts.ts';
import { FakeGoogleCalendarClient, FakeOAuthStates, InMemoryPersonalCalendarRepository } from './calendar-sync-fakes.ts';
import type { AreaCatalog, GifSource, GooglePlacePicker, RouteSource, WebImageSource } from '../ports.ts';
import type { WeatherSource } from '../weather.ts';
import type { AuthResult, MfaChallenge } from '../auth-service.ts';
import {
  FakeClock,
  FakePlaceSource,
  InMemoryConversationRepository, InMemoryMeetupRepository,
  InMemoryNotificationRepository,
  InMemoryProfileEventRepository,
  InMemoryPostRepository,
  InMemoryEventRoomRepository,
  InMemoryAlbumRepository,
  InMemoryVenueStoryRepository,
  InMemoryFeedRepository,
  InMemoryGuestListRepository,
  InMemoryEventShoppingRepository,
  InMemoryEventRaceRepository,
  InMemorySchedulingRepository,
  InMemoryPushSubscriptionRepository, InMemoryAdminPushRepository, InMemoryAutoPushRepository, InMemoryLoginEventRepository,
  FakePushSender,
  InMemoryPlaceRepository,
  InMemoryAvailabilityRepository,
  InMemoryFlashRepository,
  FakeEmailSender,
  InMemoryBlockRepository,
  InMemoryFollowRepository,
  InMemoryPasswordResetRepository,
  InMemoryPhoneCodeRepository,
  FakeSmsSender,
  InMemoryMfaRepository,
  InMemoryBoostRepository,
  InMemoryOfferRepository,
  InMemoryDiscoveryRepository,
  InMemoryActivityRepository,
  InMemoryDwellRepository,
  InMemorySearchSignalRepository,
  InMemoryBoostStatsRepository,
  InMemoryConsentRepository, InMemoryCloakroomRepository, InMemoryRegionRepository,
  InMemoryAccountRepository,
  FakePaymentGateway,
  FakeStoreVerifier,
  InMemoryAppSettingsRepository,
  InMemoryPendingSignupRepository,
  InMemoryIdentityRepository,
  FakeIdentityVerifier,
  InMemoryVenueClaimRepository,
  InMemoryVenueSignupRepository,
  InMemorySiteStatsRepository,
  InMemoryCalendarRepository,
  FakeCalendarFetcher,
  InMemoryAdminRepository,
  InMemoryUserRepository,
  InMemoryReferralRepository,
  SequentialIds,
} from './in-memory.ts';

export const TEST_SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
export const PASSWORD = 'uma-senha-forte-123';

/** Monta o núcleo com repositórios em memória e hash rápido (custo baixo, só para testes). */
export function makeWorld(options: { payments?: FakePaymentGateway; boostsEnabled?: boolean; store?: FakeStoreVerifier; storePricePerDayCents?: number; pricePerDayCents?: number; routes?: RouteSource; gifs?: GifSource; weather?: WeatherSource; webImages?: WebImageSource; googlePicker?: GooglePlacePicker; areas?: AreaCatalog; noGoogleCalendar?: boolean; noSms?: boolean; noSocial?: boolean; noBlog?: boolean; noBlogWriter?: boolean; noBlogSite?: boolean } = {}) {
  const blocks = new InMemoryBlockRepository();
  const users = new InMemoryUserRepository();
  const follows = new InMemoryFollowRepository(blocks, users);
  const availability = new InMemoryAvailabilityRepository();
  const flash = new InMemoryFlashRepository();
  const conversations = new InMemoryConversationRepository();
  const meetups = new InMemoryMeetupRepository();
  const scheduling = new InMemorySchedulingRepository();
  const profileEvents = new InMemoryProfileEventRepository();
  const posts = new InMemoryPostRepository();
  const albums = new InMemoryAlbumRepository();
  const venueStories = new InMemoryVenueStoryRepository();
  const notifications = new InMemoryNotificationRepository();
  const pushSubscriptions = new InMemoryPushSubscriptionRepository();
  const push = new FakePushSender();
  const adminPushes = new InMemoryAdminPushRepository(users);
  const autoPushes = new InMemoryAutoPushRepository();
  const logins = new InMemoryLoginEventRepository();
  const places = new InMemoryPlaceRepository();
  const eventRoom = new InMemoryEventRoomRepository(posts, places);
  const claims = new InMemoryVenueClaimRepository();
  const venueSignups = new InMemoryVenueSignupRepository();
  const siteStats = new InMemorySiteStatsRepository(users);
  const feed = new InMemoryFeedRepository(posts, places);
  const guestLists = new InMemoryGuestListRepository(places);
  const eventShopping = new InMemoryEventShoppingRepository(posts);
  const eventRaces = new InMemoryEventRaceRepository();
  const calendars = new InMemoryCalendarRepository();
  const calendarFetcher = new FakeCalendarFetcher();
  const placeSource = new FakePlaceSource();
  const referrals = new InMemoryReferralRepository(users);
  const identitiesRepo = new InMemoryIdentityRepository();
  const admin = new InMemoryAdminRepository({ users, posts, conversations, places, claims, eventRoom, identities: identitiesRepo, follows });
  const reportInbox = new InMemoryReportInboxRepository({ users, posts, conversations, eventRoom, venueStories, feed, places });
  const contentAlerts = new InMemoryContentAlertRepository({ users, posts, feed });
  const contentAlertNotifier = new FakeContentAlertNotifier();
  const pending = new InMemoryPendingSignupRepository();
  const passwordResets = new InMemoryPasswordResetRepository();
  const phoneCodes = new InMemoryPhoneCodeRepository();
  const sms = new FakeSmsSender();
  const mfa = new InMemoryMfaRepository();
  const boosts = new InMemoryBoostRepository();
  const boostStats = new InMemoryBoostStatsRepository();
  const offers = new InMemoryOfferRepository();
  const discovery = new InMemoryDiscoveryRepository(places);
  const dwell = new InMemoryDwellRepository();
  const searchSignals = new InMemorySearchSignalRepository();
  const activity = new InMemoryActivityRepository({ posts, feed, eventRoom, follows, places });
  const regions = new InMemoryRegionRepository();
  const consents = new InMemoryConsentRepository();
  const cloakroom = new InMemoryCloakroomRepository();
  const judicial = new InMemoryJudicialRepository(users, conversations);
  const account = new InMemoryAccountRepository(users, follows, blocks, regions, identitiesRepo, consents);
  const payments = options.payments ?? new FakePaymentGateway();
  const store = options.store;
  const settings = new InMemoryAppSettingsRepository();
  const identities = identitiesRepo;
  const personalCalendars = new InMemoryPersonalCalendarRepository(identitiesRepo);
  const googleCalendar = options.noGoogleCalendar ? undefined : new FakeGoogleCalendarClient();
  const microsoftCalendar = options.noGoogleCalendar ? undefined : new FakeGoogleCalendarClient();
  const oauthStates = new FakeOAuthStates();
  const verifier = new FakeIdentityVerifier();
  const mailer = new FakeEmailSender();
  const clock = new FakeClock();
  const ids = new SequentialIds();
  const hasher = new ScryptPasswordHasher({ N: 2 ** 10 });
  const tokens = new Hs256TokenService({ secret: TEST_SECRET, nowMs: () => clock.now().getTime() });
  const secretBox = new AesGcmSecretBox({ secret: TEST_SECRET });
  const mfaChallenges = new HmacMfaChallengeTokens({ secret: TEST_SECRET, nowMs: () => clock.now().getTime() });
  const pushReplies = new HmacPushReplyTokens({ secret: TEST_SECRET, nowMs: () => clock.now().getTime() });
  const liveActivityTokens = new HmacLiveActivityTokens({ secret: TEST_SECRET, nowMs: () => clock.now().getTime() });
  // Códigos previsíveis nos testes (100001, 100002, ...), mas com o HMAC de verdade.
  let codeCounter = 100000;
  const socialPosts = new InMemorySocialPostRepository();
  const instagram = new FakeSocialClient('INSTAGRAM', () => clock.now());
  const linkedin = new FakeSocialClient('LINKEDIN', () => clock.now());
  const social = options.noSocial ? undefined : { clients: [instagram, linkedin], posts: socialPosts, publicApiBase: 'https://api.exemplo.com' };
  const codes = new HmacOneTimeCodes({ secret: TEST_SECRET, generate: () => String((codeCounter += 1)) });
  const blogPosts = new InMemoryBlogPostRepository();
  const blogFeeds = new FakeFeedReader();
  const blogNews = new InMemoryBlogNewsRepository();
  const blogArticles = new FakeArticleReader();
  const blogWriter = new FakeBlogWriter();
  const blogSite = new FakeSitePublisher();
  const blog = options.noBlog ? undefined : { posts: blogPosts, news: blogNews, feeds: blogFeeds, articles: blogArticles, ...(options.noBlogWriter ? {} : { writer: blogWriter }), ...(options.noBlogSite ? {} : { site: blogSite }), siteUrl: 'https://site.exemplo.com' };
  const feedPolls = new InMemoryFeedPollRepository(follows);
  const core = createCore({ feedPolls, ...(social ? { social } : {}), ...(blog ? { blog } : {}), users, follows, blocks, availability, flash, conversations, meetups, scheduling, profileEvents, posts, eventRoom, albums, venueStories, feed, guestLists, eventShopping, eventRaces, notifications, pushSubscriptions, push, adminPushes, autoPushes, logins, places, claims, venueSignups, siteStats, calendars, calendarFetcher, personalCalendars, ...(googleCalendar ? { googleCalendar } : {}), ...(microsoftCalendar ? { microsoftCalendar } : {}), oauthStates, admin, reportInbox, contentAlerts, contentAlertNotifier, placeSource, ...(options.routes ? { routes: options.routes } : {}), ...(options.gifs ? { gifs: options.gifs } : {}), ...(options.weather ? { weather: options.weather } : {}), ...(options.webImages ? { webImages: options.webImages } : {}), ...(options.googlePicker ? { googlePicker: options.googlePicker } : {}), ...(options.areas ? { areas: options.areas } : {}), pending, passwordResets, phoneCodes, ...(options.noSms ? {} : { sms }), mfa, secretBox, mfaChallenges, pushReplies, liveActivityTokens, boosts, offers, discovery, boostStats, dwell, searchSignals, activity, regions, consents, cloakroom, account, judicial, payments, settings, referrals, ...(store ? { storeVerifier: store } : {}), ...(options.boostsEnabled === undefined ? {} : { boostsEnabled: options.boostsEnabled }), ...(options.pricePerDayCents === undefined ? {} : { boostPricePerDayCents: options.pricePerDayCents }), ...(options.storePricePerDayCents === undefined ? {} : { boostStorePricePerDayCents: options.storePricePerDayCents }), identities, verifier, mailer, codes, hasher, tokens, clock, ids });

  /** Cadastro completo (dados -> código por e-mail -> confirmação). Devolve a sessão. */
  async function signUp(username: string, extra: { displayName?: string; email?: string; minor?: boolean } = {}): Promise<AuthResult> {
    clock.tick(1000);
    const email = (extra.email ?? `${username}@exemplo.com`).toLowerCase();
    // Nos testes, todo mundo é maior de idade. `minor` simula uma conta ANTIGA de 17 anos (o cadastro novo recusa menores).
    await core.auth.startSignup({ email, username, displayName: extra.displayName ?? username, password: PASSWORD, birthDate: '1990-01-01', acceptTerms: true });
    const session = await core.auth.confirmSignup({ email, code: mailer.lastCodeFor(email) });
    if (extra.minor) users.users.set(session.user.id, { ...users.users.get(session.user.id)!, birthDate: `${clock.now().getUTCFullYear() - 17}-01-01` });
    return session;
  }

  /** Cria vários usuários de uma vez e devolve os ids por username. */
  async function signUpMany<N extends string>(...names: N[]): Promise<Record<N, string> & Record<string, string | undefined>> {
    const out = {} as Record<N, string>;
    for (const name of names) out[name] = (await signUp(name)).user.id;
    return out;
  }

  return { feedPolls, blogPosts, blogNews, blogFeeds, blogArticles, blogWriter, blogSite, socialPosts, instagram, linkedin, judicial, reportInbox, contentAlerts, contentAlertNotifier, liveActivityTokens, personalCalendars, googleCalendar, microsoftCalendar, oauthStates, mfa, secretBox, mfaChallenges, core, users, follows, blocks, availability, flash, conversations, meetups, scheduling, profileEvents, posts, eventRoom, albums, venueStories, feed, guestLists, eventShopping, eventRaces, notifications, pushSubscriptions, push, adminPushes, autoPushes, logins, places, claims, venueSignups, siteStats, calendars, calendarFetcher, admin, placeSource, pending, passwordResets, phoneCodes, sms, boosts, offers, discovery, boostStats, dwell, searchSignals, regions, consents, cloakroom, account, payments, settings, referrals, identities, verifier, mailer, clock, ids, hasher, tokens, codes, signUp, signUpMany };
}

/** Nos testes sem verificação em duas etapas, o login sempre devolve a sessão. */
export async function asSession(pending: Promise<AuthResult | MfaChallenge>): Promise<AuthResult> {
  const result = await pending;
  if ('mfaRequired' in result) throw new Error('Esperava sessão, veio desafio de MFA');
  return result;
}
