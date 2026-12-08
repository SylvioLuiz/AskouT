import { defineRepositoryContract } from '../../core/testing/contracts.ts';
import type { RepoHarness } from '../../core/testing/contracts.ts';
import type { UserStatus } from '../../core/types.ts';
import {
  PrismaAvailabilityRepository,
  PrismaRegionRepository,
  PrismaBlockRepository,
  PrismaAppSettingsRepository,
  PrismaReferralRepository,
  PrismaBoostRepository,
  PrismaBoostStatsRepository,
  PrismaOfferRepository,
  PrismaDiscoveryRepository,
  PrismaConversationRepository,
  PrismaMeetupRepository,
  PrismaNotificationRepository,
  PrismaProfileEventRepository,
  PrismaPostRepository,
  PrismaEventRoomRepository,
  PrismaAlbumRepository,
  PrismaVenueStoryRepository,
  PrismaFeedRepository,
  PrismaGuestListRepository,
  PrismaEventShoppingRepository,
  PrismaSchedulingRepository,
  PrismaPushSubscriptionRepository,
  PrismaPlaceRepository,
  PrismaVenueClaimRepository,
  PrismaCalendarRepository,
  PrismaAdminRepository,
  PrismaFlashRepository,
  PrismaFollowRepository,
  PrismaPasswordResetRepository,
  PrismaDwellRepository,
  PrismaPendingSignupRepository,
  PrismaUserRepository,
} from './index.ts';

/**
 * Roda a suíte de contrato nos repositórios Prisma, contra um Postgres de TESTE.
 *
 * ATENÇÃO: a cada teste todas as tabelas são APAGADAS (TRUNCATE). Por isso:
 *  - usa uma variável própria, ASKOUT_TEST_DATABASE_URL (nunca a DATABASE_URL de desenvolvimento);
 *  - recusa rodar se o nome do banco não terminar em "_test".
 *
 * Sem a variável, os testes são pulados (é o que acontece no `npm test` comum).
 */
const url = process.env.ASKOUT_TEST_DATABASE_URL;

function assertSafeDatabase(raw: string): void {
  const dbName = new URL(raw).pathname.replace(/^\//, '').split('?')[0] ?? '';
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Recusado: o banco "${dbName}" não termina em "_test". Os testes apagam todos os dados; use um banco só para testes.`,
    );
  }
}

async function makePrismaHarness(): Promise<RepoHarness> {
  assertSafeDatabase(url!);
  const { PrismaClient } = await import('@prisma/client');
  // Folga nos tempos de conexão: com os outros testes rodando em paralelo (hash de senha usa muito
  // processador), abrir várias conexões ao mesmo tempo pode passar do limite padrão de 5 s do Prisma.
  const dbUrl = new URL(url!);
  if (!dbUrl.searchParams.has('connect_timeout')) dbUrl.searchParams.set('connect_timeout', '30');
  if (!dbUrl.searchParams.has('pool_timeout')) dbUrl.searchParams.set('pool_timeout', '30');
  const prisma = new PrismaClient({ datasourceUrl: dbUrl.toString() });
  await prisma.$connect();

  return {
    users: new PrismaUserRepository(prisma),
    follows: new PrismaFollowRepository(prisma),
    blocks: new PrismaBlockRepository(prisma),
    pending: new PrismaPendingSignupRepository(prisma),
    passwordResets: new PrismaPasswordResetRepository(prisma),
    boosts: new PrismaBoostRepository(prisma),
    boostStats: new PrismaBoostStatsRepository(prisma),
    offers: new PrismaOfferRepository(prisma),
    discovery: new PrismaDiscoveryRepository(prisma),
    settings: new PrismaAppSettingsRepository(prisma),
    referrals: new PrismaReferralRepository(prisma),
    dwell: new PrismaDwellRepository(prisma),
    regions: new PrismaRegionRepository(prisma),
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
    notifications: new PrismaNotificationRepository(prisma),
    pushSubscriptions: new PrismaPushSubscriptionRepository(prisma),
    places: new PrismaPlaceRepository(prisma),
    claims: new PrismaVenueClaimRepository(prisma),
    calendars: new PrismaCalendarRepository(prisma),
    admin: new PrismaAdminRepository(prisma),
    async setUserStatus(userId: string, status: UserStatus) {
      await prisma.user.update({ where: { id: userId }, data: { status } });
    },
    async reset() {
      // CASCADE leva junto todas as tabelas que referenciam "User"; PendingSignup e Venue não têm chave estrangeira para User.
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "User", "PendingSignup", "Venue", "Album" CASCADE');
    },
    async close() {
      await prisma.$disconnect();
    },
  };
}

defineRepositoryContract('Prisma/Postgres', makePrismaHarness, {
  skip: url ? false : 'defina ASKOUT_TEST_DATABASE_URL (um Postgres de TESTE, banco terminado em _test) para rodar',
});
