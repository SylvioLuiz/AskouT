import { AppReleaseController } from './controllers/app-release.controller.ts';
import { AdultContentInterceptor } from './adult-content.interceptor.ts';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ResendEmailSender } from '../infra/email/resend-email-sender.ts';
import { MODERATION_ALERT, ReportAlertInterceptor } from './report-alert.interceptor.ts';
import { LoginRecorderInterceptor } from './login-recorder.interceptor.ts';
import { moderationRecipients } from './support/moderation-recipients.ts';
import type { AppConfig } from './support/config.ts';
import type { PrismaClient } from '@prisma/client';
import { AuthGuard } from './auth.guard.ts';
import { RateLimitGuard } from './rate-limit.guard.ts';
import { ActivityController } from './controllers/activity.controller.ts';
import { AuthController } from './controllers/auth.controller.ts';
import { AvailabilityController } from './controllers/availability.controller.ts';
import { BlocksController } from './controllers/blocks.controller.ts';
import { ConversationsController } from './controllers/conversations.controller.ts';
import { GroupsController } from './controllers/groups.controller.ts';
import { MeetupsController } from './controllers/meetups.controller.ts';
import { WidgetsController } from './controllers/widgets.controller.ts';
import { DatePollsController } from './controllers/date-polls.controller.ts';
import { NotificationsController } from './controllers/notifications.controller.ts';
import { PostsController } from './controllers/posts.controller.ts';
import { ExploreController } from './controllers/explore.controller.ts';
import { PublicController } from './controllers/public.controller.ts';
import { GifsController } from './controllers/gifs.controller.ts';
import { WebImagesController } from './controllers/web-images.controller.ts';
import { FeedController } from './controllers/feed.controller.ts';
import { FeedPollsController } from './controllers/feed-polls.controller.ts';
import { GuestListController } from './controllers/guest-list.controller.ts';
import { EventShoppingController } from './controllers/event-shopping.controller.ts';
import { EventPlacesController } from './controllers/event-places.controller.ts';
import { AdminController } from './controllers/admin.controller.ts';
import { VenuesController } from './controllers/venues.controller.ts';
import { RecommendationsController } from './controllers/recommendations.controller.ts';
import { AccountController } from './controllers/account.controller.ts';
import { RegionController } from './controllers/region.controller.ts';
import { CloakroomController } from './controllers/cloakroom.controller.ts';
import { BoostsController } from './controllers/boosts.controller.ts';
import { OffersController } from './controllers/offers.controller.ts';
import { DiscoveryController } from './controllers/discovery.controller.ts';
import { HealthController } from './controllers/health.controller.ts';
import { FlashController } from './controllers/flash.controller.ts';
import { PresenceController } from './controllers/presence.controller.ts';
import { ReferralsController } from './controllers/referrals.controller.ts';
import { VenueSignupsController } from './controllers/venue-signups.controller.ts';
import { SiteStatsController } from './controllers/site-stats.controller.ts';
import { FollowsController } from './controllers/follows.controller.ts';
import { ProfilesController, AvatarController } from './controllers/profiles.controller.ts';
import { PlacesController } from './controllers/places.controller.ts';
import { coreProvider, googleProvider, placePhotosProvider } from './core.provider.ts';
import { FlashPurge } from './flash-purge.ts';
import { RaceSweep } from './race-sweep.ts';
import { EventRacesController } from './controllers/event-races.controller.ts';
import { AccessLogPurge } from './access-log-purge.ts';
import { SiteSpeedJob } from './site-speed-job.ts';
import { AutoPushPurge } from './auto-push-purge.ts';
import { EventReminders } from './event-reminders.ts';
import { GroupStreakJob } from './group-streak-job.ts';
import { AdminPushJob } from './admin-push-job.ts';
import { SocialPostJob } from './social-post-job.ts';
import { BlogNewsJob } from './blog-news-job.ts';
import { SocialController } from './controllers/social.controller.ts';
import { BlogController } from './controllers/blog.controller.ts';
import { NowNudgeJob } from './now-nudge-job.ts';
import { AlbumJobs } from './album-jobs.ts';
import { AlbumsController } from './controllers/albums.controller.ts';
import { VenueStoriesController } from './controllers/venue-stories.controller.ts';
import { CalendarImportJob } from './calendar-import-job.ts';
import { CalendarSyncJob } from './calendar-sync-job.ts';
import { CalendarsController } from './controllers/calendars.controller.ts';
import { HunterSync } from './hunter/hunter-feed.ts';
import { HunterLog } from './hunter/hunter-log.ts';
import { HunterAdminController, HunterServiceController, hunterBridgeProvider } from './hunter/hunter.controller.ts';
import { PollDeadlines } from './poll-deadlines.ts';
import { PrismaShutdown, prismaProvider } from './prisma.provider.ts';
import { loadConfig } from './support/config.ts';
import { CONFIG, PRISMA } from './tokens.ts';

@Module({
  controllers: [ActivityController, AuthController, ProfilesController, FollowsController, BlocksController, AvailabilityController, CalendarsController, FlashController, PresenceController, ConversationsController, GroupsController, PlacesController, ExploreController, PublicController, GifsController, WebImagesController, FeedController, FeedPollsController, GuestListController, EventShoppingController, EventRacesController, EventPlacesController, VenuesController, BoostsController, OffersController, DiscoveryController, CloakroomController, HealthController, RecommendationsController, RegionController, AccountController, MeetupsController, DatePollsController, NotificationsController, AvatarController, PostsController, AlbumsController, VenueStoriesController, AdminController, ReferralsController, VenueSignupsController, SiteStatsController, HunterServiceController, HunterAdminController, WidgetsController, AppReleaseController, SocialController, BlogController],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig(process.env) },
    prismaProvider,
    googleProvider,
    placePhotosProvider,
    coreProvider,
    hunterBridgeProvider,
    PrismaShutdown,
    FlashPurge,
    RaceSweep,
    AccessLogPurge,
    SiteSpeedJob,
    AutoPushPurge,
    PollDeadlines,
    EventReminders,
    GroupStreakJob,
    AdminPushJob,
    SocialPostJob,
    BlogNewsJob,
    NowNudgeJob,
    AlbumJobs,
    CalendarImportJob,
    CalendarSyncJob,
    HunterSync,
    HunterLog,
    {
      provide: MODERATION_ALERT,
      inject: [CONFIG, PRISMA],
      useFactory: (config: AppConfig, prisma: PrismaClient) => ({ alerter: config.resend ? new ResendEmailSender({ ...config.resend, siteUrl: config.webBaseUrl }) : undefined, recipients: moderationRecipients(prisma, config.moderationEmail) }),
    },
    { provide: APP_INTERCEPTOR, useClass: ReportAlertInterceptor },
    { provide: APP_INTERCEPTOR, useClass: LoginRecorderInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AdultContentInterceptor },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
