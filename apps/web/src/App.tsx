import { Suspense, useEffect, useState } from 'react';
import { OpenInAppPrompts } from './components/open-in-app.tsx';
import { AppUpdatePrompt } from './components/app-update-prompt.tsx';
import { OutboxFlusher } from './components/outbox-flusher.tsx';
import { FlashPresenceProvider } from './components/flash-presence.tsx';
import { OnlinePresenceProvider } from './components/online-presence.tsx';
import { AuthProvider, useAuthContext, useUser } from './auth.tsx';
import { Shell } from './components/Shell.tsx';
import { TermsGate } from './components/terms-gate.tsx';
import { CompleteProfileScreen } from './components/complete-profile.tsx';
import { Onboarding } from './components/onboarding.tsx';
import { PushAutoAsk } from './components/push-auto-ask.tsx';
import { PhonePrompt } from './components/phone-prompt.tsx';
import { ReportReplyPrompt } from './components/report-reply-prompt.tsx';
import { PositionAutoAsk } from './components/position-auto-ask.tsx';
import { RingLoader } from './components/ring-loader.tsx';
import { VisitorHomeScreen, VisitorShell } from './components/visitor.tsx';
import { BirthDateGate } from './components/birth-date-gate.tsx';
import { takeLoginReturn } from './lib/visitor-city.ts';
import { ErrorBoundary } from './components/error-boundary.tsx';
import { Button, EmptyState } from './components/ui.tsx';
import { useTitle } from './hooks.ts';
import { Link, navigate, resolveRoute, usePathname } from './router.tsx';
import type { RouteDef } from './router.tsx';
import { HomeScreen } from './screens/main-tabs.tsx';
import { rememberCheckinReturn, takeCheckinReturn } from './lib/checkin.ts';
import { safeStorage } from './lib/hints.ts';
import { t } from './lib/i18n/index.ts';
import { lazyWithReload } from './lib/chunk-reload.ts';
import { ShareInScreen } from './screens/share-in.tsx';

// Cada tela vira um arquivo separado, baixado só quando é aberta (antes tudo vinha junto na primeira carga).
// A Home fica no pacote principal por ser a primeira tela; as outras são aquecidas em segundo plano (ver warmScreens).
const DatePollScreen = lazyWithReload(() => import('./screens/date-poll.tsx').then((m) => ({ default: m.DatePollScreen })));
const AgendaScreen = lazyWithReload(() => import('./screens/agenda.tsx').then((m) => ({ default: m.AgendaScreen })));
const AccountDeletionInfoScreen = lazyWithReload(() => import('./screens/legal.tsx').then((m) => ({ default: m.AccountDeletionInfoScreen })));
const CsaeStandardsScreen = lazyWithReload(() => import('./screens/legal.tsx').then((m) => ({ default: m.CsaeStandardsScreen })));
const LegalScreen = lazyWithReload(() => import('./screens/legal.tsx').then((m) => ({ default: m.LegalScreen })));
const InviteLandingScreen = lazyWithReload(() => import('./screens/invite-landing.tsx').then((m) => ({ default: m.InviteLandingScreen })));
const SupportScreen = lazyWithReload(() => import('./screens/legal.tsx').then((m) => ({ default: m.SupportScreen })));
const DeleteAccountScreen = lazyWithReload(() => import('./screens/delete-account.tsx').then((m) => ({ default: m.DeleteAccountScreen })));
const ChangePasswordScreen = lazyWithReload(() => import('./screens/change-password.tsx').then((m) => ({ default: m.ChangePasswordScreen })));
const LinkedAccountsScreen = lazyWithReload(() => import('./screens/linked-accounts.tsx').then((m) => ({ default: m.LinkedAccountsScreen })));
const MfaSettingsScreen = lazyWithReload(() => import('./screens/mfa-settings.tsx').then((m) => ({ default: m.MfaSettingsScreen })));
const ActivityScreen = lazyWithReload(() => import('./screens/activity.tsx').then((m) => ({ default: m.ActivityScreen })));
const ForgotPasswordScreen = lazyWithReload(() => import('./screens/auth.tsx').then((m) => ({ default: m.ForgotPasswordScreen })));
const LoginScreen = lazyWithReload(() => import('./screens/auth.tsx').then((m) => ({ default: m.LoginScreen })));
const SignupScreen = lazyWithReload(() => import('./screens/auth.tsx').then((m) => ({ default: m.SignupScreen })));
const ConversationsRoute = lazyWithReload(() => import('./screens/conversations.tsx').then((m) => ({ default: m.ConversationsRoute })));
const ConversationsScreen = lazyWithReload(() => import('./screens/conversations.tsx').then((m) => ({ default: m.ConversationsScreen })));
const MessageRequestsScreen = lazyWithReload(() => import('./screens/conversations.tsx').then((m) => ({ default: m.MessageRequestsScreen })));
const FlashScreen = lazyWithReload(() => import('./screens/flash.tsx').then((m) => ({ default: m.FlashScreen })));
const MatchScreen = lazyWithReload(() => import('./screens/flash.tsx').then((m) => ({ default: m.MatchScreen })));
const DatePollCreateScreen = lazyWithReload(() => import('./components/date-poll-create.tsx').then((m) => ({ default: m.DatePollCreateScreen })));
const ChatInfoScreen = lazyWithReload(() => import('./screens/chat-info.tsx').then((m) => ({ default: m.ChatInfoScreen })));
const GroupScreen = lazyWithReload(() => import('./screens/group.tsx').then((m) => ({ default: m.GroupScreen })));
const GroupsScreen = lazyWithReload(() => import('./screens/groups.tsx').then((m) => ({ default: m.GroupsScreen })));
const VenueCalendarScreen = lazyWithReload(() => import('./screens/venue-calendar.tsx').then((m) => ({ default: m.VenueCalendarScreen })));
const VenueOffersScreen = lazyWithReload(() => import('./screens/venue-offers.tsx').then((m) => ({ default: m.VenueOffersScreen })));
const CheckinScreen = lazyWithReload(() => import('./screens/checkin.tsx').then((m) => ({ default: m.CheckinScreen })));
const AlbumsScreen = lazyWithReload(() => import('./screens/albums.tsx').then((m) => ({ default: m.AlbumsScreen })));
const AlbumScreen = lazyWithReload(() => import('./screens/albums.tsx').then((m) => ({ default: m.AlbumScreen })));
const CloakroomPanelScreen = lazyWithReload(() => import('./screens/cloakroom-panel.tsx').then((m) => ({ default: m.CloakroomPanelScreen })));
const VenueAdminHomeScreen = lazyWithReload(() => import('./screens/venue-admin.tsx').then((m) => ({ default: m.VenueAdminHomeScreen })));
const VenueAdminEventsScreen = lazyWithReload(() => import('./screens/venue-admin.tsx').then((m) => ({ default: m.VenueAdminEventsScreen })));
const VenueTeamScreen = lazyWithReload(() => import('./screens/venue-admin.tsx').then((m) => ({ default: m.VenueTeamScreen })));
const BoostScreen = lazyWithReload(() => import('./screens/boost.tsx').then((m) => ({ default: m.BoostScreen })));
const discovery = () => import('./screens/discovery.tsx');
const DiscoverScreen = lazyWithReload(() => discovery().then((m) => ({ default: m.DiscoverScreen })));
const TopScreen = lazyWithReload(() => discovery().then((m) => ({ default: m.TopScreen })));
const VenueInsightsScreen = lazyWithReload(() => discovery().then((m) => ({ default: m.VenueInsightsScreen })));
const VenueMenuEditorScreen = lazyWithReload(() => discovery().then((m) => ({ default: m.VenueMenuEditorScreen })));
const WishListScreen = lazyWithReload(() => discovery().then((m) => ({ default: m.WishListScreen })));
const VenuePageScreen = lazyWithReload(() => import('./screens/venue-page.tsx').then((m) => ({ default: m.VenuePageScreen })));
const VenuesScreen = lazyWithReload(() => import('./screens/venues.tsx').then((m) => ({ default: m.VenuesScreen })));
const EventScreen = lazyWithReload(() => import('./screens/event.tsx').then((m) => ({ default: m.EventScreen })));
const EventPlacesScreen = lazyWithReload(() => import('./screens/event-places.tsx').then((m) => ({ default: m.EventPlacesScreen })));
const ExploreScreen = lazyWithReload(() => import('./screens/explore.tsx').then((m) => ({ default: m.ExploreScreen })));
const EventsMapScreen = lazyWithReload(() => import('./screens/events-map.tsx').then((m) => ({ default: m.EventsMapScreen })));
const ContactsScreen = lazyWithReload(() => import('./screens/contacts.tsx').then((m) => ({ default: m.ContactsScreen })));
const PrivacyDataScreen = lazyWithReload(() => import('./screens/privacy-data.tsx').then((m) => ({ default: m.PrivacyDataScreen })));
const AccountInfoScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.AccountInfoScreen })));
const BlockedScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.BlockedScreen })));
const EditProfileScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.EditProfileScreen })));
const FriendsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.FriendsScreen })));
const HelpScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.HelpScreen })));
const InteractionsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.InteractionsScreen })));
const NotificationSettingsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.NotificationSettingsScreen })));
const NowSettingsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.NowSettingsScreen })));
const MyMeetupsScreen = lazyWithReload(() => import('./screens/my-meetups.tsx').then((m) => ({ default: m.MyMeetupsScreen })));
const MyReportsScreen = lazyWithReload(() => import('./screens/my-reports.tsx').then((m) => ({ default: m.MyReportsScreen })));
const RacesScreen = lazyWithReload(() => import('./screens/races.tsx').then((m) => ({ default: m.RacesScreen })));
const TaggedPostsScreen = lazyWithReload(() => import('./screens/tagged-posts.tsx').then((m) => ({ default: m.TaggedPostsScreen })));
const EditTastesScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.EditTastesScreen })));
const TastesSettingsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.TastesSettingsScreen })));
const PrivacyScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.PrivacyScreen })));
const SettingsScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.SettingsScreen })));
const ThemeScreen = lazyWithReload(() => import('./screens/me.tsx').then((m) => ({ default: m.ThemeScreen })));
const ConnectionsScreen = lazyWithReload(() => import('./screens/profile.tsx').then((m) => ({ default: m.ConnectionsScreen })));
const ProfileScreen = lazyWithReload(() => import('./screens/profile.tsx').then((m) => ({ default: m.ProfileScreen })));
const ArchivedScreen = lazyWithReload(() => import('./screens/posts.tsx').then((m) => ({ default: m.ArchivedScreen })));
const CreatePostScreen = lazyWithReload(() => import('./screens/posts.tsx').then((m) => ({ default: m.CreatePostScreen })));
const PostScreen = lazyWithReload(() => import('./screens/posts.tsx').then((m) => ({ default: m.PostScreen })));

const warmScreens = [
  () => import('./components/date-poll-create.tsx'),
  () => import('./screens/activity.tsx'),
  () => import('./screens/agenda.tsx'),
  () => import('./screens/auth.tsx'),
  () => import('./screens/boost.tsx'),
  () => import('./screens/change-password.tsx'),
  () => import('./screens/chat-info.tsx'),
  () => import('./screens/cloakroom-panel.tsx'),
  () => import('./screens/contacts.tsx'),
  () => import('./screens/conversations.tsx'),
  () => import('./screens/date-poll.tsx'),
  () => import('./screens/delete-account.tsx'),
  () => import('./screens/event.tsx'),
  () => import('./screens/events-map.tsx'),
  () => import('./screens/explore.tsx'),
  () => import('./screens/flash.tsx'),
  () => import('./screens/group.tsx'),
  () => import('./screens/legal.tsx'),
  () => import('./screens/me.tsx'),
  () => import('./screens/mfa-settings.tsx'),
  () => import('./screens/my-meetups.tsx'),
  () => import('./screens/my-reports.tsx'),
  () => import('./screens/posts.tsx'),
  () => import('./screens/privacy-data.tsx'),
  () => import('./screens/profile.tsx'),
  () => import('./screens/venue-calendar.tsx'),
  () => import('./screens/venue-page.tsx'),
  () => import('./screens/venues.tsx'),
];

/** Depois que o app abriu, baixa as telas em segundo plano para que trocar de tela seja instantâneo. */
function warmUp(): void {
  const run = () => {
    for (const load of warmScreens) void load().catch(() => undefined);
  };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 2000);
}

// Telas para quem ainda não entrou.
/** Páginas legais: abrem com ou sem login, fora do Shell. */
const LEGAL_ROUTES: RouteDef[] = [
  { path: '/politica-de-privacidade', render: () => <LegalScreen doc="privacy" /> },
  { path: '/termos-de-uso', render: () => <LegalScreen doc="terms" /> },
  { path: '/suporte', render: () => <SupportScreen /> },
  { path: '/excluir-conta', render: () => <AccountDeletionInfoScreen /> },
  { path: '/padroes-de-seguranca-infantil', render: () => <CsaeStandardsScreen /> },
  // Link do convite: abre o app (ou a loja) e, no app, leva ao cadastro com quem convidou.
  { path: '/convite/:username', render: (p) => <InviteLandingScreen username={p['username'] ?? ''} /> },
];

const GUEST_ROUTES: RouteDef[] = [
  { path: '/entrar', render: () => <LoginScreen /> },
  { path: '/cadastro', render: () => <SignupScreen /> },
  { path: '/esqueci-senha', render: () => <ForgotPasswordScreen /> },
];

/**
 * Modo visitante (sem conta): só a Home com os eventos dos locais da cidade escolhida, a página do evento (de local, ou de pessoa
 * quando é público e o perfil dela também) e a do local.
 * Na Home, sem cidade escolhida à mão, nada carrega (pede a cidade ou o login); evento e local abrem direto. Qualquer outra tela leva ao login.
 */
const VISITOR_ROUTES: RouteDef[] = [
  { path: '/', render: () => <VisitorHomeScreen /> },
  // Link de evento ou local aberto sem conta: mostra direto, sem pedir cidade nem localização.
  { path: '/eventos/:id', render: (p) => <EventScreen key={p['id']} eventId={p['id'] ?? ''} /> },
  { path: '/bares/:id', render: (p) => <VenuePageScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/locais/:id', render: (p) => <Redirect to={`/bares/${encodeURIComponent(p['id'] ?? '')}`} /> },
];

function OwnProfile() {
  const user = useUser();
  return <ProfileScreen key={user.profile.username} username={user.profile.username} />;
}

// Telas do app, dentro da navegação principal.
const PRIVATE_ROUTES: RouteDef[] = [
  { path: '/', render: () => <HomeScreen /> },
  { path: '/explorar', render: () => <ExploreScreen /> },
  { path: '/explorar/mapa', render: () => <EventsMapScreen /> },
  { path: '/eventos/:id', render: (p) => <EventScreen key={p['id']} eventId={p['id'] ?? ''} /> },
  { path: '/eventos/:id/lugares', render: (p) => <EventPlacesScreen key={p['id']} eventId={p['id'] ?? ''} /> },
  { path: '/conversas', render: () => <ConversationsRoute /> },
  { path: '/conversas/solicitacoes', render: () => <MessageRequestsScreen /> },
  { path: '/conversas/arquivadas', render: () => <ConversationsScreen archived /> },
  { path: '/conversas/:id/info', render: (p) => <ChatInfoScreen key={p['id']} conversationId={p['id'] ?? ''} /> },
  { path: '/grupos', render: () => <GroupsScreen /> },
  { path: '/conversas/:id/grupo', render: (p) => <GroupScreen key={p['id']} conversationId={p['id'] ?? ''} /> },
  { path: '/conversas/:id', render: (p) => <ConversationsRoute conversationId={p['id'] ?? ''} /> },
  { path: '/planejar/nova/:id', render: (p) => <DatePollCreateScreen key={p['id']} conversationId={p['id'] ?? ''} /> },
  // Votação da data de um evento sem data: abre num grupo com todos os convidados do evento.
  { path: '/planejar/evento/:id', render: (p) => <DatePollCreateScreen key={`evento-${p['id']}`} eventPostId={p['id'] ?? ''} /> },
  { path: '/planejar/:id', render: (p) => <DatePollScreen key={p['id']} pollId={p['id'] ?? ''} /> },
  { path: '/agenda', render: () => <AgendaScreen /> },
  { path: '/now', render: () => <FlashScreen /> },
  { path: '/now/encontro/:id', render: (p) => <MatchScreen inviteId={p['id'] ?? ''} /> },
  // Endereços antigos (o NOW se chamava Flash): avisos já enviados e links salvos continuam funcionando.
  { path: '/flash', render: () => <Redirect to="/now" /> },
  { path: '/flash/encontro/:id', render: (p) => <Redirect to={`/now/encontro/${encodeURIComponent(p['id'] ?? '')}`} /> },
  { path: '/atividades', render: () => <ActivityScreen /> },
  { path: '/criar', render: () => <CreatePostScreen /> },
  { path: '/posts/:id', render: (p) => <PostScreen key={p['id']} postId={p['id'] ?? ''} /> },
  { path: '/perfil', render: () => <OwnProfile /> },
  { path: '/perfil/editar', render: () => <EditProfileScreen /> },
  { path: '/perfil/editar/gostos', render: () => <EditTastesScreen /> },
  { path: '/configuracao', render: () => <SettingsScreen /> },
  { path: '/configuracao/senha', render: () => <ChangePasswordScreen /> },
  { path: '/configuracao/contas-vinculadas', render: () => <LinkedAccountsScreen /> },
  { path: '/configuracao/verificacao-em-duas-etapas', render: () => <MfaSettingsScreen /> },
  { path: '/configuracao/conta', render: () => <AccountInfoScreen /> },
  { path: '/configuracao/notificacoes', render: () => <NotificationSettingsScreen /> },
  { path: '/configuracao/now', render: () => <NowSettingsScreen /> },
  { path: '/configuracao/publicacoes-marcadas', render: () => <TaggedPostsScreen /> },
  { path: '/corridas', render: () => <RacesScreen /> },
  { path: '/configuracao/denuncias', render: () => <MyReportsScreen /> },
  { path: '/configuracao/encontros', render: () => <MyMeetupsScreen /> },
  { path: '/configuracao/gostos', render: () => <TastesSettingsScreen /> },
  { path: '/configuracao/agenda', render: () => <Redirect to="/agenda" /> },
  { path: '/privacidade', render: () => <PrivacyScreen /> },
  { path: '/configuracao/privacidade-e-dados', render: () => <PrivacyDataScreen /> },
  { path: '/privacidade/apagar-conta', render: () => <DeleteAccountScreen /> },
  { path: '/albuns', render: () => <AlbumsScreen /> },
  { path: '/albuns/:id', render: (p) => <AlbumScreen key={p['id']} albumId={p['id'] ?? ''} /> },
  { path: '/arquivados', render: () => <ArchivedScreen /> },
  { path: '/interacoes', render: () => <InteractionsScreen /> },
  { path: '/ajuda', render: () => <HelpScreen /> },
  { path: '/tema', render: () => <ThemeScreen /> },
  { path: '/locais', render: () => <VenuesScreen /> },
  { path: '/bares/:id/eventos/:eventId/chapelaria', render: (p) => <CloakroomPanelScreen key={p['eventId']} venueId={p['id'] ?? ''} eventId={p['eventId'] ?? ''} /> },
  { path: '/bares/:id/painel', render: (p) => <VenueAdminHomeScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id/eventos', render: (p) => <VenueAdminEventsScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id/equipe', render: (p) => <VenueTeamScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/checkin/:id', render: (p) => <CheckinScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id/agenda', render: (p) => <VenueCalendarScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/locais/:id/agenda', render: (p) => <Redirect to={`/bares/${encodeURIComponent(p['id'] ?? '')}/agenda`} /> },
  { path: '/bares/:id/oferta', render: (p) => <VenueOffersScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id/cardapio', render: (p) => <VenueMenuEditorScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id/numeros', render: (p) => <VenueInsightsScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/quero-ir', render: () => <WishListScreen /> },
  { path: '/descobrir', render: () => <DiscoverScreen /> },
  { path: '/top', render: () => <TopScreen /> },
  { path: '/bares/:id/impulsionar', render: (p) => <BoostScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/bares/:id', render: (p) => <VenuePageScreen key={p['id']} venueId={p['id'] ?? ''} /> },
  { path: '/locais/:id', render: (p) => <Redirect to={`/bares/${encodeURIComponent(p['id'] ?? '')}`} /> },
  { path: '/compartilhar', render: () => <ShareInScreen /> },
  { path: '/amigos', render: () => <FriendsScreen /> },
  { path: '/amigos/contatos', render: () => <ContactsScreen /> },
  { path: '/bloqueados', render: () => <BlockedScreen /> },
  { path: '/u/:username', render: (p) => <ProfileScreen username={p['username'] ?? ''} /> },
  { path: '/u/:username/seguidores', render: (p) => <ConnectionsScreen username={p['username'] ?? ''} direction="followers" /> },
  { path: '/u/:username/seguindo', render: (p) => <ConnectionsScreen username={p['username'] ?? ''} direction="following" /> },
];

/** Endereços antigos continuam funcionando: leva ao novo e não deixa o antigo no histórico. */
function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

function NotFoundScreen() {
  useTitle(t('Página não encontrada'));
  return (
    <EmptyState
      title={t('Página não encontrada')}
      action={
        <Link to="/" className="btn btn--primary">
          {t('Ir para a Home')}
        </Link>
      }
    >
      {t('O endereço não existe ou mudou de lugar.')}
    </EmptyState>
  );
}

/** A abertura foi mostrada nesta carga: na saída, ela encolhe e some por cima da tela em vez de cortar seco. */
let splashShown = false;

function Splash() {
  splashShown = true;
  return (
    <div className="splash splash--night">
      <RingLoader size={176} />
    </div>
  );
}

/** Quando a conta termina de carregar, a abertura sai suave (anel encolhe, fundo some) por cima da primeira tela. */
function SplashExit() {
  const { state } = useAuthContext();
  const [phase, setPhase] = useState<'waiting' | 'leaving' | 'gone'>('waiting');
  useEffect(() => {
    if (phase !== 'waiting' || state.status === 'loading') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!splashShown || reduce) {
      setPhase('gone');
      return;
    }
    setPhase('leaving');
  }, [state.status, phase]);
  useEffect(() => {
    if (phase !== 'leaving') return;
    const done = window.setTimeout(() => setPhase('gone'), 420);
    return () => window.clearTimeout(done);
  }, [phase]);
  if (phase !== 'leaving') return null;
  return (
    <div className="splash splash--night splash--out" aria-hidden="true">
      <RingLoader size={176} />
    </div>
  );
}

function ScreenFallback() {
  return (
    <div className="screen-fallback" aria-busy="true">
      <RingLoader size={72} />
    </div>
  );
}

function AppRoutes() {
  const { state, retry } = useAuthContext();
  const pathname = usePathname();
  const guest = resolveRoute(GUEST_ROUTES, pathname);
  const priv = resolveRoute(PRIVATE_ROUTES, pathname);
  const legal = resolveRoute(LEGAL_ROUTES, pathname);
  const visitor = resolveRoute(VISITOR_ROUTES, pathname);

  useEffect(() => {
    if (state.status === 'user') warmUp();
  }, [state.status]);

  useEffect(() => {
    if (legal) return;
    if (state.status === 'user' && guest) navigate(takeCheckinReturn(safeStorage()) ?? takeLoginReturn(safeStorage()) ?? '/', { replace: true });
    if (state.status === 'guest' && !guest && !visitor) {
      // Quem abriu o QR do local sem ter entrado volta ao check-in depois do login.
      rememberCheckinReturn(safeStorage(), window.location.pathname + window.location.search);
      navigate('/entrar', { replace: true });
    }
  }, [state.status, guest, legal, visitor, pathname]);

  if (legal) return <Suspense fallback={<Splash />}>{legal.route.render(legal.params)}</Suspense>;
  if (state.status === 'loading') return <Splash />;

  if (state.status === 'failed') {
    return (
      <div className="splash">
        <EmptyState title={t('Não foi possível abrir o AskouT')}>{state.message}</EmptyState>
        <Button onClick={retry}>{t('Tentar de novo')}</Button>
      </div>
    );
  }

  if (state.status === 'guest') {
    if (guest) return <Suspense fallback={<Splash />}>{guest.route.render(guest.params)}</Suspense>;
    if (visitor) {
      return (
        <VisitorShell>
          <Suspense fallback={<ScreenFallback />}>{visitor.route.render(visitor.params)}</Suspense>
        </VisitorShell>
      );
    }
    return null;
  }

  if (guest) return null; // redirecionando para a Home

  // Conta nova do Google/Apple: até escolher o nome de usuário e informar a data de nascimento, só esta etapa aparece.
  if (state.user.profilePending) return <CompleteProfileScreen />;

  return (
    <FlashPresenceProvider>
      <OnlinePresenceProvider>
      <TermsGate>
        <BirthDateGate>
        <Shell>
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<ScreenFallback />}>{priv ? priv.route.render(priv.params) : <NotFoundScreen />}</Suspense>
          </ErrorBoundary>
        </Shell>
        </BirthDateGate>
        <Onboarding />
        <PositionAutoAsk />
        <PushAutoAsk />
        <PhonePrompt />
        <ReportReplyPrompt />
      </TermsGate>
      </OnlinePresenceProvider>
    </FlashPresenceProvider>
  );
}

export function App() {
  return (
    <ErrorBoundary full>
      <AuthProvider>
        <AppRoutes />
        <SplashExit />
        <OpenInAppPrompts />
        <AppUpdatePrompt />
        <OutboxFlusher />
      </AuthProvider>
    </ErrorBoundary>
  );
}
