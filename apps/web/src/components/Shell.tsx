import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useUser } from '../auth.tsx';
import { api } from '../client.ts';
import { PUSH_EVENT, useAsync, useHiddenPolling, useLiveRefresh } from '../hooks.ts';
import { setTabBadge } from '../lib/tab-badge.ts';
import { CHAT_ALERTS_EVENT, readChatAlerts, unreadMessages } from '../lib/chat-alerts.ts';
import { loadIncomingShare, setIncomingShare, shareInBridge } from '../lib/share-in.ts';
import { CHATS_CHANGED_EVENT } from '../lib/chat.ts';
import { FLASH_CHANGED_EVENT } from '../lib/flash.ts';
import { hasNewActivity, NOTIFICATIONS_CHANGED_EVENT, readActivitySeen } from '../lib/notifications.ts';
import { Link, navigate, usePathname, useSearch } from '../router.tsx';
import { BellIcon, BoltIcon, CalendarIcon, ChatIcon, ChevronLeftIcon, HomeIcon, ListIcon, PlusBigIcon, SearchIcon, UserIcon, UsersIcon } from './icons.tsx';
import { venueAdminRoute, venueAdminTabs } from '../lib/venue-admin-mode.ts';
import type { VenueAdminRoute, VenueAdminSection } from '../lib/venue-admin-mode.ts';
import { clearTrayFor } from '../lib/tray.ts';
import { takePushOpened } from '../lib/push-opened.ts';
import { Avatar } from './ui.tsx';
import { CreateChooser } from './create-chooser.tsx';
import { StoryCreator } from './story-creator.tsx';
import { NowInviteToast } from './now-invite.tsx';
import { InAppNotices } from './in-app-notice.tsx';
import { t } from '../lib/i18n/index.ts';
import { TopbarBrand } from './topbar-title.tsx';
import { tabDirection } from '../lib/tab-transition.ts';

/** Ao trocar de aba principal, a tela nova entra deslizando do lado da aba tocada (sem isso ia de uma para outra a seco). */
function useTabTransition(pathname: string) {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef(pathname);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = pathname;
    const el = ref.current;
    const direction = tabDirection(from, pathname);
    if (!el || direction === 0 || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const animation = el.animate(
      [
        { opacity: 0, transform: `translateX(${direction * 28}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
    return () => animation.cancel();
  }, [pathname]);
  return ref;
}

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  /** Prefixos de caminho que também deixam o item ativo. */
  also?: string[];
}

const HOME: NavItem = { to: '/', label: t('Home'), icon: <HomeIcon /> };
const EXPLORE: NavItem = { to: '/explorar', label: t('Explorar'), icon: <SearchIcon /> };
const AGENDA: NavItem = { to: '/agenda', label: t('Agenda'), icon: <CalendarIcon /> };
const CHATS: NavItem = { to: '/conversas', label: t('Conversas'), icon: <ChatIcon /> };

function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/') return pathname === '/';
  return [item.to, ...(item.also ?? [])].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function NavLink({ item, pathname, badge, tour, ring = 0 }: { item: NavItem; pathname: string; badge?: boolean; tour?: string; ring?: number }) {
  const active = isActive(item, pathname);
  return (
    <Link to={item.to} className={`navlink${active ? ' navlink--active' : ''}`} aria-current={active ? 'page' : undefined} data-tour={tour}>
      <span key={ring} className={`navlink__icon${ring > 0 ? ' navlink__icon--ring' : ''}`}>
        {item.icon}
        {badge ? <span className="navlink__badge" aria-hidden="true" /> : null}
      </span>
      <span className="navlink__label">{item.label}</span>
    </Link>
  );
}

const ADMIN_ICONS: Record<VenueAdminSection, ReactNode> = {
  painel: <HomeIcon />,
  eventos: <CalendarIcon />,
  agenda: <ListIcon />,
  equipe: <UsersIcon />,
  impulsionar: <BoltIcon />,
};

/**
 * Modo estabelecimento: o app vira outra área, com menu próprio embaixo (painel, eventos, agenda, equipe, impulsionar).
 * O único caminho de volta é o botão "Voltar para o perfil".
 */
function VenueAdminShell({ route, children }: { route: VenueAdminRoute; children: ReactNode }) {
  const profile = useAsync(() => api.venueProfile(route.venueId), [route.venueId]);
  const topbarRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = topbarRef.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`);
    apply();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : undefined;
    observer?.observe(el);
    window.addEventListener('resize', apply);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, []);
  const tabs = venueAdminTabs(route.venueId, profile.data?.isOwner === true, { painel: t('Painel'), eventos: t('Eventos'), agenda: t('Agenda'), equipe: t('Equipe'), impulsionar: t('Impulsionar') });
  const name = profile.data?.name;
  const back = (
    <Link to="/perfil" className="vadminback">
      <ChevronLeftIcon />
      <span>{t('Voltar para o perfil')}</span>
    </Link>
  );
  const link = (tab: (typeof tabs)[number]) => {
    const active = tab.section === route.section;
    return (
      <Link key={tab.section} to={tab.to} className={`navlink${active ? ' navlink--active' : ''}`} aria-current={active ? 'page' : undefined}>
        <span className="navlink__icon">{ADMIN_ICONS[tab.section]}</span>
        <span className="navlink__label">{tab.label}</span>
      </Link>
    );
  };
  return (
    <div className="shell shell--venueadmin">
      <a className="skip" href="#conteudo">
        {t('Ir para o conteúdo')}
      </a>
      <aside className="rail">
        {back}
        {name ? <p className="rail__venue">{name}</p> : null}
        <nav className="rail__nav" aria-label={t('Estabelecimento')}>
          {tabs.map(link)}
        </nav>
      </aside>
      <header className="topbar topbar--venueadmin" ref={topbarRef}>
        {back}
        {name ? <span className="topbar__venue">{name}</span> : null}
      </header>
      <main id="conteudo" className="content" tabIndex={-1}>
        {children}
      </main>
      <nav className="tabbar tabbar--venueadmin" aria-label={t('Estabelecimento')} style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
        {tabs.map(link)}
      </nav>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const route = venueAdminRoute(usePathname());
  return route ? <VenueAdminShell route={route}>{children}</VenueAdminShell> : <MainShell>{children}</MainShell>;
}

function MainShell({ children }: { children: ReactNode }) {
  const user = useUser();
  const pathname = usePathname();
  const contentRef = useTabTransition(pathname);
  // Outro app compartilhou com o AskouT (foto, PDF, link...): abre "Enviar para…". Vale ao abrir o app pelo
  // compartilhamento e quando ele chega com o app já aberto.
  useEffect(() => {
    const bridge = shareInBridge();
    if (!bridge) return undefined;
    const capacitor = (window as unknown as { Capacitor?: { convertFileSrc?: (path: string) => string } }).Capacitor;
    const read = async (path: string) => (await fetch(capacitor?.convertFileSrc ? capacitor.convertFileSrc(path) : path)).blob();
    const check = () => {
      void bridge
        .take()
        .then(async (raw) => {
          if (!raw || (raw.items.length === 0 && !raw.text)) return;
          setIncomingShare(await loadIncomingShare(raw, read));
          navigate('/compartilhar');
        })
        .catch(() => undefined);
    };
    check();
    return bridge.onShare(check);
  }, []);
  // Abriu a tela de um aviso no app (pela lista ou não): o aviso dela sai da bandeja do celular. Vale também ao voltar
  // para o app já nessa tela.
  useEffect(() => {
    clearTrayFor(pathname);
    const onVisible = () => {
      if (document.visibilityState === 'visible') clearTrayFor(window.location.pathname);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [pathname]);
  // Faixas coladas no topo (como o cabeçalho da conversa) precisam saber a altura da barra do app.
  const topbarRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = topbarRef.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`);
    apply();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : undefined;
    observer?.observe(el);
    window.addEventListener('resize', apply);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, []);
  // Solicitações de seguir pendentes: alimentam a bolinha em Atividades.
  const pending = useAsync(() => api.followRequests({ limit: 1 }), [pathname]);
  // As bolinhas (avisos, NOW, conversas) não pedem de novo a cada troca de tela: já atualizam por polling e por eventos.
  const unreadNews = useAsync(() => api.unreadNotifications(), []);
  // Também na hora em que chega um push com o app aberto: o aviso desce do topo (InAppNotices).
  useLiveRefresh(unreadNews.reload, 20_000);
  // O sino só mostra bolinha para o que chegou depois da última vez que Atividades foi aberta.
  const [, setSeenTick] = useState(0);
  // O + pergunta antes: postagem ou evento.
  const [choosing, setChoosing] = useState(false);
  /** Flash aberto pelo +, já no evento escolhido. */
  const [flashEventId, setFlashEventId] = useState<string | undefined>();
  useEffect(() => {
    const onChange = () => {
      unreadNews.reload();
      setSeenTick((n) => n + 1);
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChange);
  }, [unreadNews.reload]);
  // Tocou numa notificação da gestão (o link traz `pn`): avisa a API, para a gestão ver quem abriu, e limpa a URL.
  // Olha toda troca de endereço, não só `popstate`: com o app aberto, o toque chega pelo service worker e vira um
  // `navigate` (que não dispara `popstate`), e o toque se perdia. O id é lido aqui, na montagem da tela, porque as
  // telas de dentro rodam antes e algumas trocam o endereço logo de cara (redirecionamento de caminho antigo), levando o `pn` junto.
  const openedParam = useSearch().get('pn');
  useEffect(() => {
    if (!openedParam) return;
    takePushOpened();
    const id = openedParam.trim();
    if (id !== '' && id.length <= 64) api.pushOpened(id).catch(() => undefined);
  }, [openedParam]);
  // Tocar num aviso do aparelho com o app aberto: o service worker pede para abrir a tela certa.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; url?: unknown } | null;
      if (data?.type === 'askout:navigate' && typeof data.url === 'string' && data.url.startsWith('/')) navigate(data.url);
      // Chegou um aviso com o app aberto: as telas que escutam (ex.: lista de conversas) atualizam na hora.
      if (data?.type === 'askout:push') window.dispatchEvent(new CustomEvent(PUSH_EVENT, { detail: { url: typeof data.url === 'string' ? data.url : '/' } }));
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  const hasPending = hasNewActivity({ latestUnreadAt: unreadNews.data?.latestUnreadAt ?? null, requests: user.profile.isPrivate ? pending.data?.total ?? 0 : 0 }, readActivitySeen(storage, user.id));
  // Chegou notificação com a tela aberta: o sino balança uma vez (a primeira leitura não conta).
  const latestNews = unreadNews.data?.latestUnreadAt ?? null;
  const lastNews = useRef<string | null | undefined>(undefined);
  const [ring, setRing] = useState(0);
  useEffect(() => {
    if (unreadNews.data === undefined) return;
    const before = lastNews.current;
    lastNews.current = latestNews;
    if (before !== undefined && latestNews && latestNews !== before) setRing((n) => n + 1);
  }, [latestNews, unreadNews.data]);
  // Flash: o raio fica cheio com o Flash ligado e ganha uma bolinha quando alguém te convida.
  const flash = useAsync(() => api.flashStatus(), []);
  const flashInvites = useAsync(() => api.flashInvites(), []);
  const reloadFlash = () => {
    flash.reload();
    flashInvites.reload();
  };
  // Convite do NOW vale só 15 minutos: confere com frequência para o aviso descer logo.
  useLiveRefresh(reloadFlash, 15_000);
  useEffect(() => {
    window.addEventListener(FLASH_CHANGED_EVENT, reloadFlash);
    return () => window.removeEventListener(FLASH_CHANGED_EVENT, reloadFlash);
  });
  // Conversas: bolinha quando há mensagem não lida.
  const convs = useAsync(() => api.conversations(), []);
  useLiveRefresh(convs.reload, 15_000);
  useEffect(() => {
    window.addEventListener(CHATS_CHANGED_EVENT, convs.reload);
    return () => window.removeEventListener(CHATS_CHANGED_EVENT, convs.reload);
  }, [convs.reload]);
  // Solicitação de mensagem com mensagem nova também acende o ícone (sem aviso de mensagem, como no Instagram).
  const unreadChats = (convs.data?.items ?? []).filter((c) => c.unread > 0 && c.archived !== true).length + (convs.data?.requestUnread ?? 0);
  const hasUnread = unreadChats > 0;
  // Aba do navegador, como no WhatsApp Web: "(2) …" no título e bolinha no ícone. Conversas silenciadas não contam.
  // Com a aba escondida a lista continua sendo conferida (a cada 30 s), senão o aviso só chegaria ao voltar.
  // Com as notificações do navegador ligadas, confere mais vezes para o aviso chegar logo.
  const [alertsOn, setAlertsOn] = useState(() => readChatAlerts() === 'on');
  useEffect(() => {
    const sync = () => setAlertsOn(readChatAlerts() === 'on');
    window.addEventListener(CHAT_ALERTS_EVENT, sync);
    return () => window.removeEventListener(CHAT_ALERTS_EVENT, sync);
  }, []);
  useHiddenPolling(convs.reload, alertsOn ? 15_000 : 30_000);
  // O número na aba é o total de mensagens não lidas ("(5) Bia · AskouT"), com o nome da conversa aberta.
  const tabCount = unreadMessages(convs.data?.items ?? []);
  useEffect(() => {
    setTabBadge(tabCount);
  }, [tabCount]);
  useEffect(() => () => setTabBadge(0), []);
  // Conversa aberta (não a lista de Solicitações, que tem topo próprio e ficava cortada sem a barra de cima).
  const inChat = /^\/conversas\/[^/]+$/.test(pathname) && pathname !== '/conversas/solicitacoes' && pathname !== '/conversas/arquivadas';
  const inEvent = /^\/eventos\/[^/]+$/.test(pathname);
  // Criar publicação: tela cheia, como nos apps de foto (sem a barra de cima e a de baixo).
  const inCompose = pathname === '/criar';
  const flashOn = flash.data?.active === true;
  const flashInvited = (flashInvites.data?.received.length ?? 0) > 0;

  const flashItem: NavItem = { to: '/now', label: t('NOW'), icon: <BoltIcon filled={flashOn} />, also: ['/now/encontro'] };
  const activities: NavItem = { to: '/atividades', label: t('Notificações'), icon: <BellIcon /> };
  const profile: NavItem = {
    to: '/perfil',
    label: t('Perfil'),
    icon: <UserIcon />,
    // O próprio perfil também abre por /u/<usuario> (ex.: link do avatar).
    also: ['/amigos', '/bloqueados', '/configuracao', '/configuracao/senha', '/configuracao/conta', '/configuracao/notificacoes', '/configuracao/now', '/privacidade', '/privacidade/apagar-conta', '/interacoes', '/arquivados', '/albuns', '/ajuda', '/tema', `/u/${user.profile.username}`, `/u/${encodeURIComponent(user.profile.username)}`],
  };

  return (
    <div className={`shell${inChat ? ' shell--chat' : ''}${inEvent ? ' shell--detail' : ''}${inCompose ? ' shell--compose' : ''}`}>
      <a className="skip" href="#conteudo">
        {t('Ir para o conteúdo')}
      </a>

      <NowInviteToast received={flashInvites.data?.received ?? []} enabled={!pathname.startsWith('/now')} />
      <InAppNotices pathname={pathname} chats={convs.data?.items} latestUnreadAt={unreadNews.data?.latestUnreadAt} />

      <aside className="rail">
        <Link to="/" className="wordmark" aria-label={t('AskouT, ir para a Home')}>
          {t('AskouT')}
        </Link>
        <nav className="rail__nav" aria-label={t('Principal')}>
          <NavLink item={HOME} pathname={pathname} tour="home" />
          <NavLink item={EXPLORE} pathname={pathname} tour="explore" />
          <button type="button" className={`navlink navlink--button navlink--create${inCompose ? ' navlink--active' : ''}`} onClick={() => setChoosing(true)} aria-haspopup="dialog" data-tour="create">
            <span className="navlink__icon">
              <PlusBigIcon />
            </span>
            <span className="navlink__label">{t('Criar')}</span>
          </button>
          <NavLink item={flashItem} pathname={pathname} badge={flashInvited} tour="now" />
          <NavLink item={AGENDA} pathname={pathname} tour="agenda" />
          <NavLink item={CHATS} pathname={pathname} badge={hasUnread} tour="chats" />
          <NavLink item={activities} pathname={pathname} badge={hasPending} ring={ring} />
          <NavLink item={profile} pathname={pathname} tour="profile" />
        </nav>
        <Link to={`/u/${encodeURIComponent(user.profile.username)}`} className="rail__me">
          <Avatar profile={user.profile} size={36} />
          <span className="rail__who">
            <span className="rail__name">{user.profile.displayName}</span>
            <span className="rail__handle">@{user.profile.username}</span>
          </span>
        </Link>
      </aside>

      <header className="topbar" ref={topbarRef}>
        <TopbarBrand />
        <nav className="topbar__actions" aria-label={t('Conta')}>
          <Link to="/atividades" className="iconbtn" aria-label={hasPending ? t('Notificações, há novidades') : t('Notificações')} aria-current={pathname === '/atividades' ? 'page' : undefined}>
            <span key={ring} className={`topbar__bell${ring > 0 ? ' navlink__icon--ring' : ''}`}>
              <BellIcon />
            </span>
            {hasPending ? <span className="navlink__badge" aria-hidden="true" /> : null}
          </Link>
          <Link to="/perfil" data-tour="profile" className="iconbtn" aria-label={t('Perfil')} aria-current={isActive(profile, pathname) ? 'page' : undefined}>
            <Avatar profile={user.profile} size={30} />
          </Link>
        </nav>
      </header>

      <main id="conteudo" className="content" tabIndex={-1} ref={contentRef}>
        {children}
      </main>

      <nav className="tabbar" aria-label={t('Principal')}>
        <NavLink item={HOME} pathname={pathname} tour="home" />
        <NavLink item={EXPLORE} pathname={pathname} tour="explore" />
        <button type="button" className={`tabbar__create${inCompose ? ' tabbar__create--active' : ''}${choosing ? ' tabbar__create--open' : ''}`} aria-label={t('Criar postagem ou evento')} aria-haspopup="dialog" onClick={() => setChoosing(true)} data-tour="create">
          <PlusBigIcon />
        </button>
        <NavLink item={CHATS} pathname={pathname} badge={hasUnread} tour="chats" />
        <NavLink item={flashItem} pathname={pathname} badge={flashInvited} tour="now" />
      </nav>
      {choosing ? <CreateChooser onClose={() => setChoosing(false)} onFlash={setFlashEventId} /> : null}
      {flashEventId ? (
        <StoryCreator
          eventId={flashEventId}
          onClose={() => setFlashEventId(undefined)}
          onCreated={() => {
            setFlashEventId(undefined);
            // Abre o evento para ver o flash no ar junto com os dos outros.
            navigate(`/eventos/${flashEventId}`);
          }}
        />
      ) : null}
    </div>
  );
}
