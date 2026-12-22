import { IbgeAreaCatalog } from '../infra/geo/ibge-area-catalog.ts';
import { InstagramClient } from '../infra/social/instagram-client.ts';
import { LinkedInClient } from '../infra/social/linkedin-client.ts';
import { RssFeedReader } from '../infra/blog/rss-reader.ts';
import { HttpArticleReader } from '../infra/blog/article-reader.ts';
import { GeminiBlogWriter } from '../infra/blog/gemini-writer.ts';
import { RenderSitePublisher } from '../infra/blog/site-publisher.ts';
import { AppleJwsPurchaseVerifier } from '../infra/store/apple-purchase-verifier.ts';
import { GooglePlayPurchaseVerifier, StorePurchaseRouter } from '../infra/store/google-play-verifier.ts';
import { GoogleAccessTokens } from '../infra/google/service-account.ts';
import { StoreAnalyticsFetcher } from '../infra/store/store-analytics-source.ts';
import { FcmSender, NativePushRouter } from '../infra/push/fcm-sender.ts';
import type { PrismaClient } from '@prisma/client';
import { AesGcmSecretBox, HmacMfaChallengeTokens, HmacOAuthStateTokens, HmacPushReplyTokens, HmacLiveActivityTokens, HmacOneTimeCodes, Hs256TokenService, ScryptPasswordHasher } from '../core/adapters/crypto.ts';
import { SystemClock, UuidGenerator } from '../core/adapters/system.ts';
import { createCore } from '../core/index.ts';
import {
  PrismaAvailabilityRepository,
  PrismaBlockRepository,
  PrismaConversationRepository,
  PrismaMeetupRepository,
  PrismaSchedulingRepository,
  PrismaNotificationRepository,
  PrismaEventRoomRepository,
  PrismaAlbumRepository,
  PrismaVenueStoryRepository,
  PrismaFeedRepository,
  PrismaGuestListRepository,
  PrismaEventShoppingRepository,
  PrismaEventRaceRepository,
  PrismaProfileEventRepository,
  PrismaPostRepository,
  PrismaPushSubscriptionRepository, PrismaAdminPushRepository, PrismaSocialPostRepository, PrismaBlogPostRepository, PrismaBlogNewsRepository, PrismaFeedPollRepository,
  PrismaPlaceRepository,
  PrismaVenueClaimRepository,
  PrismaVenueSignupRepository,
  PrismaSiteStatsRepository,
  PrismaCalendarRepository,
  PrismaAdminRepository,
  PrismaReportInboxRepository,
  PrismaContentAlertRepository,
  PrismaFlashRepository,
  PrismaFollowRepository,
  PrismaPasswordResetRepository,
  PrismaPhoneCodeRepository,
  PrismaMfaRepository,
  PrismaBoostRepository,
  PrismaBoostStatsRepository,
  PrismaOfferRepository,
  PrismaDiscoveryRepository,
  PrismaAppSettingsRepository,
  PrismaReferralRepository,
  PrismaDwellRepository,
  PrismaSearchSignalRepository, PrismaRegionRepository, PrismaConsentRepository, PrismaCloakroomRepository, PrismaAccountRepository, PrismaJudicialRepository, PrismaAutoPushRepository, PrismaNowNudgeAudienceRepository, PrismaLoginEventRepository,
  PrismaActivityRepository,
  PrismaPendingSignupRepository,
  PrismaIdentityRepository,
  PrismaUserRepository,
} from '../infra/prisma/index.ts';
import { ApnsSender, CompositePushSender } from '../infra/push/apns-sender.ts';
import { DisabledPushSender, WebPushSender } from '../infra/push/web-push-sender.ts';
import { OidcIdentityVerifier } from '../infra/identity/oidc-verifier.ts';
import { GooglePlaceSource } from '../infra/google/google-place-source.ts';
import { FallbackPlaceSource } from '../infra/places/fallback-place-source.ts';
import { OverpassPlaceSource } from '../infra/overpass/overpass-place-source.ts';
import { OsrmRouteSource } from '../infra/routing/osrm-route-source.ts';
import { GiphyGifSource } from '../infra/giphy/giphy-gif-source.ts';
import { PrismaWeatherForecastStore } from '../infra/prisma/prisma-weather-forecast.repository.ts';
import { CachedWeatherSource, DailyStoredWeatherSource, FallbackWeatherSource, MetNorwaySource, OpenMeteoSource, WeatherKitSource } from '../infra/weather/weather-sources.ts';
import type { WeatherSource } from '../core/weather.ts';
import { PageSpeedInsightsSource } from '../infra/google/pagespeed-source.ts';
import { PexelsImageSource } from '../infra/pexels/pexels-image-source.ts';
import { SandboxPaymentGateway, UnconfiguredPaymentGateway } from '../infra/payments/sandbox-payment-gateway.ts';
import { StripePaymentGateway } from '../infra/payments/stripe-payment-gateway.ts';
import { ConsoleEmailSender } from './console-email-sender.ts';
import { ConsoleSmsSender } from '../infra/sms/console-sms-sender.ts';
import { TwilioSmsSender } from '../infra/sms/twilio-sms-sender.ts';
import { ResendEmailSender } from '../infra/email/resend-email-sender.ts';
import { moderationRecipients } from './support/moderation-recipients.ts';
import { HttpCalendarFetcher } from '../infra/calendar/http-calendar-fetcher.ts';
import { HttpGoogleCalendarClient } from '../infra/google/google-calendar-client.ts';
import { GraphMicrosoftCalendarClient } from '../infra/microsoft/microsoft-calendar-client.ts';
import { PrismaPersonalCalendarRepository } from '../infra/prisma/prisma-personal-calendar.repository.ts';
import type { AppConfig } from './support/config.ts';
import { PhotoSigner } from './support/photo-signing.ts';
import { CONFIG, CORE, PLACE_PHOTOS, PRISMA } from './tokens.ts';

/** Fonte do Google, só se houver chave. Compartilhada entre a busca de lugares e o proxy de fotos. */
export const googleProvider = {
  provide: 'GOOGLE_SOURCE',
  inject: [CONFIG],
  useFactory: (config: AppConfig) =>
    config.googlePlacesKey ? new GooglePlaceSource({ apiKey: config.googlePlacesKey, dailyLimit: config.googleDailyLimit }) : undefined,
};

export const placePhotosProvider = {
  provide: PLACE_PHOTOS,
  inject: [CONFIG, 'GOOGLE_SOURCE'],
  useFactory: (config: AppConfig, google: GooglePlaceSource | undefined) => ({ google, signer: new PhotoSigner(config.codeSecret) }),
};

/** Endereço do portal de gestão (link dos e-mails de alerta). */
const ADMIN_WEB_URL = (process.env['ADMIN_WEB_URL']?.trim() || 'https://gestao.askout.com.br').replace(/\/+$/, '');

function contentAlertMailer(config: AppConfig, prisma: PrismaClient) {
  const sender = new ResendEmailSender({ ...config.resend!, siteUrl: config.webBaseUrl });
  const recipients = moderationRecipients(prisma, config.moderationEmail);
  return {
    notify: async (a: { alertId: string; what: string; author: string; text: string; terms: string[]; blocked: boolean }) => {
      const link = `${ADMIN_WEB_URL}/filtro-palavras?alerta=${a.alertId}`;
      for (const to of await recipients()) await sender.sendContentAlert({ to, what: a.what, author: a.author, text: a.text, terms: a.terms, blocked: a.blocked, link }).catch(() => undefined);
    },
  };
}

/**
 * Previsão do tempo, em ordem: WeatherKit (com chave), Open-Meteo (só no plano pago) e MET Norway (grátis, uso comercial
 * permitido). Se uma não tem chave ou falha, vale a próxima. Cada lugar é buscado no máximo uma vez por dia (guardado
 * no banco); na frente, 30 min em memória para não ir ao banco a cada página aberta.
 */
function weatherDeps(config: AppConfig, prisma: PrismaClient) {
  const sources: WeatherSource[] = [];
  if (config.weatherKit) sources.push(new WeatherKitSource({ config: config.weatherKit }));
  if (config.openMeteo) sources.push(new OpenMeteoSource({ apiKey: config.openMeteo.apiKey }));
  if (config.metNorway) sources.push(new MetNorwaySource({ userAgent: `AskouT/1.0 ${config.osmContact ?? config.webBaseUrl}` }));
  if (sources.length === 0) return {};
  const chain = sources.length === 1 ? sources[0]! : new FallbackWeatherSource(...sources);
  return { weather: new CachedWeatherSource(new DailyStoredWeatherSource(chain, new PrismaWeatherForecastStore(prisma))) };
}

/** Monta o núcleo com os adaptadores reais (Postgres via Prisma, scrypt, JWT, relógio e UUID do sistema). */
export const coreProvider = {
  provide: CORE,
  inject: [CONFIG, PRISMA, 'GOOGLE_SOURCE'],
  useFactory: (config: AppConfig, prisma: PrismaClient, google: GooglePlaceSource | undefined) => {
    const googleTokens = config.googleServiceAccount ? new GoogleAccessTokens({ credentials: config.googleServiceAccount }) : undefined;
    return createCore({
      users: new PrismaUserRepository(prisma),
      follows: new PrismaFollowRepository(prisma),
      blocks: new PrismaBlockRepository(prisma),
      availability: new PrismaAvailabilityRepository(prisma),
      flash: new PrismaFlashRepository(prisma),
      conversations: new PrismaConversationRepository(prisma),
      meetups: new PrismaMeetupRepository(prisma),
      scheduling: new PrismaSchedulingRepository(prisma),
      profileEvents: new PrismaProfileEventRepository(prisma),
      posts: new PrismaPostRepository(prisma),
      eventRoom: new PrismaEventRoomRepository(prisma),
      albums: new PrismaAlbumRepository(prisma),
      venueStories: new PrismaVenueStoryRepository(prisma),
      feed: new PrismaFeedRepository(prisma),
      guestLists: new PrismaGuestListRepository(prisma),
      eventShopping: new PrismaEventShoppingRepository(prisma),
      eventRaces: new PrismaEventRaceRepository(prisma),
      notifications: new PrismaNotificationRepository(prisma),
      pushSubscriptions: new PrismaPushSubscriptionRepository(prisma),
      adminPushes: new PrismaAdminPushRepository(prisma),
      // Instagram e LinkedIn da marca: a página aparece sempre; cada rede só conecta com o app dela configurado.
      social: {
        clients: [
          ...(config.social.instagram ? [new InstagramClient(config.social.instagram)] : []),
          ...(config.social.linkedin ? [new LinkedInClient(config.social.linkedin)] : []),
        ],
        posts: new PrismaSocialPostRepository(prisma),
        publicApiBase: config.social.publicApiBase,
      },
      // Blog do site: a página aparece sempre; gerar com IA e atualizar o site sozinho dependem das variáveis.
      blog: {
        posts: new PrismaBlogPostRepository(prisma),
        news: new PrismaBlogNewsRepository(prisma),
        feeds: new RssFeedReader(),
        articles: new HttpArticleReader(),
        ...(config.blog.gemini ? { writer: new GeminiBlogWriter(config.blog.gemini) } : {}),
        ...(config.blog.deployHookUrl ? { site: new RenderSitePublisher({ deployHookUrl: config.blog.deployHookUrl, siteUrl: config.blog.siteUrl, indexNowKey: config.blog.indexNowKey }) } : {}),
        siteUrl: config.blog.siteUrl,
      },
      feedPolls: new PrismaFeedPollRepository(prisma),
      autoPushes: new PrismaAutoPushRepository(prisma),
      nowNudgeAudience: new PrismaNowNudgeAudienceRepository(prisma),
      logins: new PrismaLoginEventRepository(prisma),
      areas: new IbgeAreaCatalog(),
      push: new CompositePushSender(config.vapid ? new WebPushSender({ keys: { publicKey: config.vapid.publicKey, privateKey: config.vapid.privateKey }, subject: config.vapid.subject }) : new DisabledPushSender(), googleTokens || config.apns ? new NativePushRouter({ apns: config.apns ? new ApnsSender({ config: config.apns }) : undefined, fcm: googleTokens ? new FcmSender({ tokens: googleTokens, projectId: config.fcmProjectId }) : undefined }) : undefined),
      places: new PrismaPlaceRepository(prisma),
      claims: new PrismaVenueClaimRepository(prisma),
      venueSignups: new PrismaVenueSignupRepository(prisma),
      siteStats: new PrismaSiteStatsRepository(prisma),
      calendars: new PrismaCalendarRepository(prisma),
      calendarFetcher: new HttpCalendarFetcher(),
      personalCalendars: new PrismaPersonalCalendarRepository(prisma),
      ...(config.googleCalendar ? { googleCalendar: new HttpGoogleCalendarClient(config.googleCalendar) } : {}),
      ...(config.microsoftCalendar ? { microsoftCalendar: new GraphMicrosoftCalendarClient(config.microsoftCalendar) } : {}),
      oauthStates: new HmacOAuthStateTokens({ secret: config.codeSecret }),
      admin: new PrismaAdminRepository(prisma),
      reportInbox: new PrismaReportInboxRepository(prisma),
      contentAlerts: new PrismaContentAlertRepository(prisma),
      // Filtro de palavras: e-mail para os mesmos destinatários das denúncias (admins ativos; reserva MODERATION_EMAIL).
      ...(config.resend ? { contentAlertNotifier: contentAlertMailer(config, prisma) } : {}),
      placeSource: google ? new FallbackPlaceSource(google, new OverpassPlaceSource({ contact: config.osmContact })) : new OverpassPlaceSource({ contact: config.osmContact }),
      ...(google ? { googlePicker: google } : {}),
      ...(config.giphyApiKey ? { gifs: new GiphyGifSource({ apiKey: config.giphyApiKey }) } : {}),
      ...weatherDeps(config, prisma),
      ...(config.pexelsApiKey ? { webImages: new PexelsImageSource({ apiKey: config.pexelsApiKey }) } : {}),
      routes: new OsrmRouteSource({ baseUrl: process.env['OSRM_URL']?.trim() || undefined }),
      pending: new PrismaPendingSignupRepository(prisma),
      passwordResets: new PrismaPasswordResetRepository(prisma),
      phoneCodes: new PrismaPhoneCodeRepository(prisma),
      // SMS desligado por padrão (SMS_TRANSPORT=off): o login pelo celular usa o código do app autenticador.
      ...(config.smsTransport === 'twilio' && config.twilio ? { sms: new TwilioSmsSender(config.twilio) } : config.smsTransport === 'console' ? { sms: new ConsoleSmsSender() } : {}),
      // Verificação em duas etapas (TOTP): grátis, sem serviço externo. As chaves saem do CODE_SECRET.
      mfa: new PrismaMfaRepository(prisma),
      secretBox: new AesGcmSecretBox({ secret: config.codeSecret }),
      mfaChallenges: new HmacMfaChallengeTokens({ secret: config.codeSecret }),
      pushReplies: new HmacPushReplyTokens({ secret: config.codeSecret }),
      liveActivityTokens: new HmacLiveActivityTokens({ secret: config.codeSecret }),
      boosts: new PrismaBoostRepository(prisma),
      boostStats: new PrismaBoostStatsRepository(prisma),
      offers: new PrismaOfferRepository(prisma),
      discovery: new PrismaDiscoveryRepository(prisma),
      settings: new PrismaAppSettingsRepository(prisma),
      referrals: new PrismaReferralRepository(prisma),
      dwell: new PrismaDwellRepository(prisma),
      searchSignals: new PrismaSearchSignalRepository(prisma),
      activity: new PrismaActivityRepository(prisma),
      regions: new PrismaRegionRepository(prisma),
      consents: new PrismaConsentRepository(prisma),
      cloakroom: new PrismaCloakroomRepository(prisma),
      account: new PrismaAccountRepository(prisma),
      judicial: new PrismaJudicialRepository(prisma),
      payments: config.stripe ? new StripePaymentGateway(config.stripe) : config.paymentProvider === 'sandbox' ? new SandboxPaymentGateway() : new UnconfiguredPaymentGateway(),
      ...(config.boostPricePerDayCents === undefined ? {} : { boostPricePerDayCents: config.boostPricePerDayCents }),
      ...(config.boostStorePricePerDayCents === undefined ? {} : { boostStorePricePerDayCents: config.boostStorePricePerDayCents }),
      boostsEnabled: config.paymentsEnabled,
      // Compra pela App Store só liga com o bundle id do app (APPLE_APP_ID); no Google Play, com a conta de serviço (GOOGLE_SERVICE_ACCOUNT_JSON).
      ...(config.appleAppId || googleTokens
        ? {
            storeVerifier: new StorePurchaseRouter({
              ...(config.appleAppId ? { APPLE: new AppleJwsPurchaseVerifier({ bundleId: config.appleAppId }) } : {}),
              ...(googleTokens ? { GOOGLE: new GooglePlayPurchaseVerifier({ packageName: config.googlePlayPackage, tokens: googleTokens }) } : {}),
            }),
          }
        : {}),
      // Página Lojas da gestão: nota pública da App Store sempre; o resto liga com a chave do App Store Connect e a conta de serviço do Google.
      storeAnalytics: new StoreAnalyticsFetcher({
        apple: { bundleId: config.apns?.bundleId ?? config.appleAppId ?? 'br.com.askout', ...(config.appStoreConnect ? { asc: config.appStoreConnect } : {}) },
        google: { packageName: config.googlePlayPackage, ...(googleTokens ? { tokens: googleTokens } : {}), ...(config.googlePlayReportsBucket ? { reportsBucket: config.googlePlayReportsBucket } : {}) },
      }),
      // Velocidade dos sites (PageSpeed Insights): PAGESPEED_API_KEY, ou a chave do Places se ela tiver a API ativa.
      siteSpeed: new PageSpeedInsightsSource({ ...(config.pageSpeedKey ? { apiKey: config.pageSpeedKey } : {}) }),
      identities: new PrismaIdentityRepository(prisma),
      verifier: new OidcIdentityVerifier({ googleClientId: config.googleClientId, googleIosClientId: config.googleIosClientId, appleClientId: config.appleClientId, appleAppId: config.appleAppId }),
      mailer: config.resend ? new ResendEmailSender({ ...config.resend, siteUrl: config.webBaseUrl }) : new ConsoleEmailSender(),
      codes: new HmacOneTimeCodes({ secret: config.codeSecret }),
      hasher: new ScryptPasswordHasher(),
      tokens: new Hs256TokenService({ secret: config.jwtSecret, ttlSeconds: config.tokenTtlSeconds }),
      clock: new SystemClock(),
      ids: new UuidGenerator(),
    });
  },
};
