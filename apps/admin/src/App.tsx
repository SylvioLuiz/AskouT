import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api, session, setUnauthorizedHandler } from './api.ts';
import { APPLE_BUTTON_URL, appleIdToken } from './apple-login.ts';
import { MeContext, useDesktop } from './hooks.ts';
import { DRAWER_BREAKPOINT } from './labels.ts';
import { readCollapsed, saveCollapsed } from './side-menu.ts';
import { Icon } from './icons.tsx';
import { ROUTE_ICONS } from './route-icons.ts';
import { TabBar, useScrolled, useTableCards } from './mobile.tsx';
import { AuditPage } from './pages/audit.tsx';
import { ClaimsPage } from './pages/claims.tsx';
import { VenueSignupsPage } from './pages/venue-signups.tsx';
import { DashboardPage } from './pages/dashboard.tsx';
import { EventsPage } from './pages/events.tsx';
import { PostsPage } from './pages/posts.tsx';
import { FeedPollsPage } from './pages/feed-polls.tsx';
import { FeedPage } from './pages/feed.tsx';
import { HunterPage } from './pages/hunter.tsx';
import { PaymentsPage } from './pages/payments.tsx';
import { AppVersionPage } from './pages/app-version.tsx';
import { EventExtrasPage } from './pages/event-extras.tsx';
import { EventTypesPage } from './pages/event-types.tsx';
import { useEventKinds } from './event-kinds.ts';
import { TastesPage } from './pages/tastes.tsx';
import { WordFilterPage } from './pages/word-filter.tsx';
import { RetentionPage } from './pages/retention.tsx';
import { GrowthPage } from './pages/growth.tsx';
import { StoresPage } from './pages/stores.tsx';
import { SiteSpeedPage } from './pages/site-speed.tsx';
import { ReferralsPage } from './pages/referrals.tsx';
import { PushesPage } from './pages/pushes.tsx';
import { AutoPushesPage } from './pages/auto-pushes.tsx';
import { NowNudgePage } from './pages/now-nudge.tsx';
import { SocialPage } from './pages/social.tsx';
import { BlogPage } from './pages/blog.tsx';
import { VenueTopPage } from './pages/venue-top.tsx';
import { ReportsPage } from './pages/reports.tsx';
import { UsersPage } from './pages/users.tsx';
import { VenuesPage } from './pages/venues.tsx';
import { ActionDialog, CHANGED_EVENT, Modal } from './ui.tsx';
import { RecordsProvider } from './record.tsx';
import { UserDetail, disableMfaAction } from './pages/user-dialogs.tsx';
import { VenueDetail } from './pages/venues.tsx';
import { EventDetailModal } from './pages/events.tsx';
import { PostDetail } from './pages/posts.tsx';

/** Detalhe de cada tipo de registro, aberto de qualquer tela (link de pessoa, local, evento ou post). */
const RECORD_RENDERERS = {
  user: (id: string, close: () => void) => <UserDetail id={id} onClose={close} />,
  venue: (id: string, close: () => void) => <VenueDetail id={id} onClose={close} />,
  event: (id: string, close: () => void) => <EventDetailModal id={id} onClose={close} />,
  post: (id: string, close: () => void) => <PostDetail id={id} onClose={close} />,
};
import { go, useRoute } from './router.ts';
import { MENU_GROUPS, MENU_TOP, groupOf, routeLabel } from './routes.ts';
import type { RoutePath } from './routes.ts';
import type { SessionUser } from './types.ts';

type Admin = SessionUser;

function LoginScreen({ onLogin, expired }: { onLogin: (u: Admin) => void; expired: boolean }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [appleClientId, setAppleClientId] = useState<string>();
  const [appleImageFailed, setAppleImageFailed] = useState(false);
  const [mfaToken, setMfaToken] = useState<string>();
  const [code, setCode] = useState('');
  const idId = useId();
  const pwId = useId();

  // Sem APPLE_CLIENT_ID na API (ou se a consulta falhar), o botão simplesmente não aparece.
  useEffect(() => {
    let cancelled = false;
    api.socialProviders()
      .then((r) => {
        if (!cancelled) setAppleClientId(r.items.find((p) => p.provider === 'APPLE')?.clientId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function withApple() {
    if (busy || !appleClientId) return;
    setBusy(true);
    setError(undefined);
    try {
      const idToken = await appleIdToken(appleClientId);
      if (!idToken) {
        setBusy(false); // a pessoa fechou a janela
        return;
      }
      const result = await api.appleLogin(idToken);
      if ('mfaRequired' in result) {
        setMfaToken(result.mfaToken);
        setBusy(false);
        return;
      }
      session.set(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo deu errado. Tente de novo.');
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.login(identifier.trim(), password);
      if ('mfaRequired' in result) {
        setMfaToken(result.mfaToken);
        setBusy(false);
        return;
      }
      if (result.user.role !== 'ADMIN') throw new ApiError(403, 'FORBIDDEN', 'Acesso restrito a administradores');
      session.set(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Algo deu errado. Tente de novo.');
      setBusy(false);
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (busy || !mfaToken) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.mfaVerify(mfaToken, code.trim());
      session.set(result.token);
      onLogin(result.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        // O comprovante da senha vale poucos minutos: expirou, entra de novo.
        setMfaToken(undefined);
        setCode('');
        setError('O tempo para digitar o código acabou. Entre de novo.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Algo deu errado. Tente de novo.');
      }
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <section className="login__hero">
        <img className="login__scene" src="/auth-hero.jpg" alt="AskouT" width="780" height="540" />
        <p className="login__headline">Menos tempo combinando. Mais tempo juntos.</p>
      </section>
      <form className="login__card" onSubmit={mfaToken ? submitCode : submit}>
        <div className="login__brand">
          <img className="login__logo" src="/logo.png" alt="" width="40" height="40" />
          <span>AskouT Gestão</span>
        </div>
        <h1>{mfaToken ? 'Verificação em duas etapas' : 'Entrar'}</h1>
        <p className="login__sub">{mfaToken ? 'Digite o código de 6 dígitos do app autenticador (ou um código de recuperação).' : 'Acesso restrito a administradores.'}</p>
        {expired && !mfaToken ? <p className="notice">Sua sessão acabou. Entre de novo.</p> : null}
        {mfaToken ? (
          <div className="field">
            <label htmlFor={idId}>Código</label>
            <input id={idId} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={12} autoFocus required />
          </div>
        ) : null}
        {mfaToken ? null : <div className="field">
          <label htmlFor={idId}>E-mail ou @usuário</label>
          <input id={idId} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" autoFocus required />
        </div>}
        {mfaToken ? null : <div className="field">
          <label htmlFor={pwId}>Senha</label>
          <input id={pwId} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>}
        {error ? (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn btn--primary btn--block login__submit" aria-busy={busy || undefined} disabled={busy || (mfaToken ? code.trim() === '' : identifier.trim() === '' || password === '')}>
          {busy ? 'Entrando…' : mfaToken ? 'Confirmar' : 'Entrar'}
        </button>
        {mfaToken ? (
          <button type="button" className="btn btn--block" disabled={busy} onClick={() => { setMfaToken(undefined); setCode(''); setError(undefined); }}>
            Voltar
          </button>
        ) : null}
        {appleClientId && !mfaToken ? (
          <>
            <p className="login__or">ou</p>
            {appleImageFailed ? (
              <button type="button" className="btn btn--block" disabled={busy} onClick={() => void withApple()}>
                Continuar com a Apple
              </button>
            ) : (
              <button type="button" className="login__apple" aria-label="Continuar com a Apple" disabled={busy} onClick={() => void withApple()}>
                <img src={APPLE_BUTTON_URL} alt="" width="316" height="40" onError={() => setAppleImageFailed(true)} />
              </button>
            )}
          </>
        ) : null}
      </form>
    </main>
  );
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const currentId = useId();
  const nextId = useId();
  const repeatId = useId();
  const mismatch = repeat !== '' && next !== repeat;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || current === '' || next === '' || next !== repeat) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Modal title="Trocar senha" onClose={onClose}>
        <p className="notice" role="status">Senha alterada. Use a nova senha na próxima entrada.</p>
        <div className="modal__actions">
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Trocar senha" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor={currentId}>Senha atual</label>
          <input id={currentId} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus required />
        </div>
        <div className="field">
          <label htmlFor={nextId}>Nova senha</label>
          <input id={nextId} type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          <span className="muted small">Pelo menos 8 caracteres.</span>
        </div>
        <div className="field">
          <label htmlFor={repeatId}>Repita a nova senha</label>
          <input id={repeatId} type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
          {mismatch ? <span className="muted small">As senhas não são iguais.</span> : null}
        </div>
        {error ? (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="modal__actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" aria-busy={busy || undefined} disabled={busy || current === '' || next === '' || next !== repeat}>
            {busy ? 'Aguarde…' : 'Trocar senha'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Page({ route }: { route: RoutePath }) {
  switch (route) {
    case '/pedidos':
      return <ClaimsPage />;
    case '/inscricoes-bares':
      return <VenueSignupsPage />;
    case '/denuncias':
      return <ReportsPage />;
    case '/filtro-palavras':
      return <WordFilterPage />;
    case '/pessoas':
      return <UsersPage />;
    case '/locais':
      return <VenuesPage />;
    case '/eventos':
      return <EventsPage />;
    case '/tipos-evento':
      return <EventTypesPage />;
    case '/config-eventos':
      return <EventExtrasPage />;
    case '/gostos':
      return <TastesPage />;
    case '/posts':
      return <PostsPage />;
    case '/feed':
      return <FeedPage />;
    case '/acessos':
      return <GrowthPage />;
    case '/retencao':
      return <RetentionPage />;
    case '/lojas':
      return <StoresPage />;
    case '/velocidade-sites':
      return <SiteSpeedPage />;
    case '/convites':
      return <ReferralsPage />;
    case '/notificacoes':
      return <PushesPage />;
    case '/notificacoes-automaticas':
      return <AutoPushesPage />;
    case '/top-locais':
      return <VenueTopPage />;
    case '/enquetes':
      return <FeedPollsPage />;
    case '/quem-topa-hoje':
      return <NowNudgePage />;
    case '/redes-sociais':
      return <SocialPage />;
    case '/blog':
      return <BlogPage />;
    case '/pagamentos':
      return <PaymentsPage />;
    case '/hunter':
      return <HunterPage />;
    case '/versao-app':
      return <AppVersionPage />;
    case '/auditoria':
      return <AuditPage />;
    default:
      return <DashboardPage />;
  }
}

/** Ícone de três linhas (menu) e de painel lateral, desenhados em SVG para seguir a cor do texto. */
function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function CollapseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.6" fill="none" />
      <path d="M7.5 3.5v13" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13.5 8l-2 2 2 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/**
 * Menu lateral no formato dos painéis internos: ícone e nome em cada item, seções fixas (sempre abertas)
 * e Configurações por último. Com o menu recolhido no computador, sobra a faixa de ícones (nome no title).
 */
function SideNav({ route, badge, compact, onNavigate }: { route: RoutePath; badge: (path: RoutePath) => number; compact: boolean; onNavigate: () => void }) {
  const link = (path: RoutePath) => {
    const count = badge(path);
    const label = routeLabel(path);
    return (
      <a
        key={path}
        href={path}
        className={'nav' + (path === route ? ' nav--on' : '')}
        aria-current={path === route ? 'page' : undefined}
        aria-label={compact ? (count > 0 ? `${label} (${count} pendentes)` : label) : undefined}
        title={compact ? label : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // nova aba continua funcionando
          e.preventDefault();
          go(path);
          onNavigate();
        }}
      >
        <Icon d={ROUTE_ICONS[path]} />
        <span className="nav__label">{label}</span>
        {count > 0 ? <span className="nav__count">{count}</span> : null}
      </a>
    );
  };

  return (
    <nav aria-label="Seções" className="sidenav">
      <div className="navsection">{MENU_TOP.map(link)}</div>
      {MENU_GROUPS.map((g) => (
        <div key={g.id} className={'navsection' + (g.id === 'configuracoes' ? ' navsection--end' : '')} role="group" aria-labelledby={`menu-${g.id}`}>
          <span id={`menu-${g.id}`} className="navsection__title">{g.label}</span>
          {g.items.map(link)}
        </div>
      ))}
    </nav>
  );
}

/** Iniciais do nome para o avatar do rodapé do menu. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Rodapé do menu: foto (iniciais) e nome; abre o menu da conta com Trocar senha, 2 etapas e Sair. */
function AccountMenu({ admin, compact, mfa, onPassword, onDisableMfa, onLogout }: { admin: Admin; compact: boolean; mfa: boolean; onPassword: () => void; onDisableMfa: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    box.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="account" ref={box}>
      {open ? (
        <div className="account__menu" role="menu" id={menuId} aria-label="Conta">
          <div className="account__head">
            <strong>{admin.profile.displayName}</strong>
            <span className="muted small">@{admin.profile.username} · Admin</span>
          </div>
          <button type="button" role="menuitem" className="account__item" onClick={pick(onPassword)}>Trocar senha</button>
          {mfa ? <button type="button" role="menuitem" className="account__item" onClick={pick(onDisableMfa)}>Desligar verificação em 2 etapas</button> : null}
          <button type="button" role="menuitem" className="account__item account__item--danger" onClick={pick(onLogout)}>Sair</button>
        </div>
      ) : null}
      <button
        ref={btn}
        type="button"
        className="account__btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={compact ? `Conta de ${admin.profile.displayName}` : undefined}
        title={compact ? admin.profile.displayName : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="account__avatar" aria-hidden="true">{initials(admin.profile.displayName)}</span>
        <span className="account__who">
          <strong>{admin.profile.displayName}</strong>
          <span>@{admin.profile.username}</span>
        </span>
        <svg className="account__chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 15l5-5 5 5" /></svg>
      </button>
    </div>
  );
}

function Shell({ admin, onLogout }: { admin: Admin; onLogout: () => void }) {
  // Nome dos tipos de evento (catálogo da gestão) em todas as telas; redesenha quando a lista chega ou muda.
  useEventKinds();
  const route = useRoute();
  const [pending, setPending] = useState<{ claims: number; signups: number; reports: number }>({ claims: 0, signups: 0, reports: 0 });
  const [changingPassword, setChangingPassword] = useState(false);
  const closePassword = useCallback(() => setChangingPassword(false), []);
  // Verificação em duas etapas da própria conta: o botão de desligar só aparece quando está ligada.
  const [myMfa, setMyMfa] = useState(false);
  const [disablingMfa, setDisablingMfa] = useState(false);
  const loadMyMfa = useCallback(() => {
    api.myMfa().then((s) => setMyMfa(s.enabled), () => {});
  }, []);
  useEffect(() => {
    loadMyMfa();
    window.addEventListener(CHANGED_EVENT, loadMyMfa);
    return () => window.removeEventListener(CHANGED_EVENT, loadMyMfa);
  }, [loadMyMfa]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.stats().then(
        (s) => alive && setPending({ claims: s.pendingClaims, signups: s.pendingVenueSignups ?? 0, reports: s.openPostReports + s.openConversationReports + (s.openStoryReports ?? 0) + (s.openUserReports ?? 0) + (s.openFeedReports ?? 0) }),
        () => {},
      );
    void load();
    const t = setInterval(load, 60_000);
    const onChanged = () => void load();
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener(CHANGED_EVENT, onChanged);
    };
  }, [route]);

  const badge = (path: RoutePath) => (path === '/pedidos' ? pending.claims : path === '/inscricoes-bares' ? pending.signups : path === '/denuncias' ? pending.reports : 0);
  const totalPending = pending.claims + pending.signups + pending.reports;
  const section = MENU_GROUPS.find((g) => g.id === groupOf(route))?.label ?? 'Visão geral';

  // Menu lateral: no computador recolhe por inteiro (e lembra); abaixo de DRAWER_BREAKPOINT vira gaveta.
  const wide = useDesktop(DRAWER_BREAKPOINT);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const sideOpen = wide ? true : drawer;
  // No computador, recolher deixa só a faixa de ícones.
  const compact = wide && collapsed;

  useEffect(() => saveCollapsed(collapsed), [collapsed]);
  // Gaveta fecha ao trocar de página e ao alargar a janela.
  useEffect(() => setDrawer(false), [route, wide]);

  const closeDrawer = useCallback(() => {
    setDrawer(false);
    menuBtn.current?.focus();
  }, []);
  const toggleMenu = useCallback(() => {
    if (wide) {
      // O botão que estava focado some ao recolher/abrir: o foco passa para o botão que aparece.
      // O botão de recolher continua na faixa de ícones, então o foco fica nele.
      setCollapsed((c) => !c);
    } else setDrawer((d) => !d);
  }, [wide]);

  // Ctrl+B (⌘B no Mac) mostra e esconde o menu; Esc fecha a gaveta.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleMenu();
      } else if (e.key === 'Escape' && drawer && !wide && !document.querySelector('.scrim')) {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMenu, closeDrawer, drawer, wide]);

  // Com a gaveta aberta a página de trás não rola, e o foco vai para o botão de fechar.
  useEffect(() => {
    if (!drawer || wide) return;
    closeBtn.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawer, wide]);

  // Celular: tabelas em cartões e título na barra do topo depois de rolar.
  useTableCards(!wide);
  const scrolled = useScrolled();
  const shellClass = 'shell' + (wide ? (collapsed ? ' shell--collapsed' : '') : ' shell--mobile') + (!wide && drawer ? ' shell--drawer' : '');

  return (
    <div className={shellClass}>
      {wide ? null : (
        <header className={'topbar' + (scrolled ? ' topbar--scrolled' : '')}>
          <button
            ref={menuBtn}
            type="button"
            className="iconbtn topbar__menu"
            aria-label={totalPending > 0 ? `Abrir menu (${totalPending} pendentes)` : 'Abrir menu'}
            aria-expanded={sideOpen}
            aria-controls="side"
            onClick={toggleMenu}
          >
            <MenuIcon />
            {totalPending > 0 ? <span className="topbar__dot" aria-hidden="true" /> : null}
          </button>
          <img src="/logo.png" alt="" width="24" height="24" className="topbar__logo" />
          <span className="topbar__title">{routeLabel(route)}</span>
        </header>
      )}
      {!wide && drawer ? <div className="side-scrim" onClick={closeDrawer} aria-hidden="true" /> : null}
      <aside id="side" className="side" aria-label="Menu" aria-hidden={!sideOpen || undefined}>
        <div className="side__brand">
          <img src="/logo.png" alt="" width="28" height="28" />
          <span className="side__name">AskouT<small>Gestão</small></span>
          <button
            ref={closeBtn}
            type="button"
            className="iconbtn side__toggle"
            aria-label={wide ? (collapsed ? 'Abrir menu' : 'Recolher menu') : 'Fechar menu'}
            aria-expanded={wide ? !collapsed : sideOpen}
            aria-controls="side"
            title={wide ? (collapsed ? 'Abrir menu (Ctrl+B)' : 'Recolher menu (Ctrl+B)') : undefined}
            onClick={wide ? toggleMenu : closeDrawer}
            tabIndex={sideOpen ? undefined : -1}
          >
            {wide ? <CollapseIcon /> : <CloseIcon />}
          </button>
        </div>
        <SideNav route={route} badge={badge} compact={compact} onNavigate={() => setDrawer(false)} />
        <AccountMenu
          admin={admin}
          compact={compact}
          mfa={myMfa}
          onPassword={() => { setDrawer(false); setChangingPassword(true); }}
          onDisableMfa={() => { setDrawer(false); setDisablingMfa(true); }}
          onLogout={onLogout}
        />
      </aside>
      <main className="main">
        {wide ? (
          <nav className="crumbs" aria-label="Caminho">
            {section !== routeLabel(route) ? (
              <>
                <span>{section}</span>
                <span aria-hidden="true">/</span>
              </>
            ) : null}
            <strong aria-current="page">{routeLabel(route)}</strong>
          </nav>
        ) : null}
        <MeContext.Provider value={admin.id}>
          <RecordsProvider renderers={RECORD_RENDERERS}>
            <Page route={route} />
          </RecordsProvider>
        </MeContext.Provider>
      </main>
      {wide ? null : <TabBar route={route} badge={badge} menuOpen={drawer} menuDot={pending.claims + pending.signups > 0} onMenu={toggleMenu} />}
      {changingPassword ? <ChangePasswordDialog onClose={closePassword} /> : null}
      {disablingMfa ? <ActionDialog spec={disableMfaAction({ id: admin.id, username: admin.profile.username }, true)} onClose={() => setDisablingMfa(false)} onDone={loadMyMfa} /> : null}
    </div>
  );
}

export function App() {
  const [admin, setAdmin] = useState<Admin>();
  const [checking, setChecking] = useState(() => session.get() !== undefined);
  const [expired, setExpired] = useState(false);

  const logout = useCallback(() => {
    session.clear();
    setAdmin(undefined);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      session.clear();
      setAdmin(undefined);
      setExpired(true);
    });
  }, []);

  // Sessão guardada no navegador: confirma que ainda vale e que a conta continua sendo de admin, e renova o prazo.
  // Só sai de vez quando a API recusa o token (401); falha de rede ou API fora do ar mantém o token para a próxima vez.
  useEffect(() => {
    if (session.get() === undefined) return;
    let alive = true;
    api.me().then(
      (me) => {
        if (!alive) return;
        if (me.role === 'ADMIN') {
          setAdmin(me);
          api.refreshSession().catch(() => undefined);
        } else session.clear();
        setChecking(false);
      },
      (err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) session.clear();
        setChecking(false);
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  if (checking) return <div className="state muted">Carregando…</div>;
  if (!admin) return <LoginScreen onLogin={(u) => { setExpired(false); setAdmin(u); }} expired={expired} />;
  return <Shell admin={admin} onLogout={logout} />;
}
