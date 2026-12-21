import { useEffect, useRef, useState } from 'react';
import { EndGlow } from '../components/end-glow.tsx';
import { CalendarIcon, CameraIcon, ChevronDownIcon, LockIcon, MoreIcon, ShareIcon } from '../components/icons.tsx';
import { ProfileBadges } from '../components/profile-badges.tsx';
import { StoryViewer } from '../components/event-story.tsx';
import { ProfileActions, ShareProfileSheet } from '../components/profile-actions.tsx';
import { ProfileMenu } from '../components/profile-menu.tsx';
import { PostedEvents } from '../components/profile-events.tsx';
import { AttendedEvents } from '../components/profile-attended.tsx';
import { MutualFriends } from '../components/profile-mutual.tsx';
import { TogetherLine } from './discovery.tsx';
import { PostGrid } from '../components/post.tsx';
import { ChatButton } from '../components/chat-button.tsx';
import { PhotoPickerSheet } from '../components/photo-picker.tsx';
import { AvatarViewer } from '../components/photo-viewer.tsx';
import { useAuthContext } from '../auth.tsx';
import { AvatarCropper } from '../components/avatar-cropper.tsx';
import { Avatar, Button, Confirm, EmptyState, ErrorState, Loading, Notice, PageHead, PersonRow, PageHeadSkeleton } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced, useTitle } from '../hooks.ts';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { PeopleSearch } from '../components/people-search.tsx';
import { peopleQuery } from '../lib/people-search.ts';
import { toApiError } from '../lib/errors.ts';
import type { ApiError } from '../lib/errors.ts';
import { formatCount, pluralize } from '../lib/format.ts';
import { hasIncomingRequest, profileAction, relationNote } from '../lib/relations.ts';
import type { ConnectionsPage, FollowedVenuesPage } from '../lib/types.ts';
import { VenueLogo } from '../components/venue-logo.tsx';
import { FOLLOW_HINT, safeStorage, takeFirstFollowHint } from '../lib/hints.ts';
import { Link, useSearch } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { ProfileSkeleton } from '../components/skeletons.tsx';
import { useMediaQuery } from '../lib/use-desktop.ts';
import { swipeTarget } from '../lib/swipe-tabs.ts';

type Pending = 'unfollow' | undefined;

const DESKTOP_QUERY = '(min-width: 900px)';

function NotFoundProfile({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  if (error.code === 'NOT_FOUND') {
    return (
      <EmptyState
        title={t('Perfil não encontrado')}
        action={
          <Link to="/explorar" className="btn btn--secondary">
            {t('Buscar pessoas')}
          </Link>
        }
      >
        {t('Esse @usuário não existe ou não está disponível para você.')}
      </EmptyState>
    );
  }
  return <ErrorState message={error.message} onRetry={onRetry} />;
}

export function ProfileScreen({ username }: { username: string }) {
  const view = useAsync(() => api.getProfile(username), [username]);
  const data = view.data;
  useTitle(data ? data.profile.displayName : 'Perfil');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const [pending, setPending] = useState<Pending>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [cropFile, setCropFile] = useState<File>();
  const { setOwnProfile, state: authState } = useAuthContext();
  const ownUsername = authState.status === 'user' ? authState.user.profile.username : undefined;
  const search = useSearch();
  const initialTab = search.get('aba');
  const [tab, setTab] = useState<'events' | 'posts' | 'attended'>(initialTab === 'posts' ? 'posts' : initialTab === 'participou' ? 'attended' : 'events');
  // Cabeçalho do perfil saiu da tela (rolou para baixo): mostra o nome compacto junto das abas presas no topo.
  const headerRef = useRef<HTMLElement>(null);
  const swipe = useRef<{ x: number; y: number } | undefined>(undefined);
  const [stuck, setStuck] = useState(false);
  const loaded = data !== undefined;
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // A barra do topo do app cobre o começo da tela: o cabeçalho "saiu" quando passa por baixo dela.
    const top = Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 0);
    const io = new IntersectionObserver(([entry]) => setStuck(entry ? !entry.isIntersecting && entry.boundingClientRect.top < top : false), { threshold: 0, rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [loaded, username]);
  const [eventTotal, setEventTotal] = useState<number | undefined>();
  const [storyOpen, setStoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // Stories que a pessoa publicou no perfil para os amigos (os mesmos da faixa da página inicial).
  const stories = useAsync(() => api.profileStories(), [username]);
  // Muda a cada puxar-para-atualizar: a aba aberta monta de novo e busca a lista outra vez.
  const [refreshKey, setRefreshKey] = useState(0);
  // No computador o cartão do perfil vai para o topo, largo: a foto cresce junto (no celular continua 88).
  const avatarSize = useMediaQuery(DESKTOP_QUERY) ? 128 : 88;

  useEffect(() => {
    setMessage(undefined);
    setPending(undefined);
    setMenuOpen(false);
    setPhotoOpen(false);
    setTab('events');
    setEventTotal(undefined);
    setStoryOpen(false);
    setShareOpen(false);
  }, [username]);

  async function run<R>(action: () => Promise<R>, success?: string | ((result: R) => string | undefined)) {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await action();
      const text = typeof success === 'function' ? success(result) : success;
      if (text) setMessage({ tone: 'ok', text });
      setPending(undefined);
      view.reload();
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  async function changePhoto(image: string | null): Promise<boolean> {
    setPhotoBusy(true);
    setMessage(undefined);
    try {
      const updated = await api.setProfilePhoto(image);
      setOwnProfile({ userId: updated.userId, username: updated.username, displayName: updated.displayName, avatarUrl: updated.avatarUrl, isPrivate: updated.isPrivate });
      setMessage({ tone: 'ok', text: image ? t('Foto atualizada.') : t('Foto removida.') });
      view.reload();
      return true;
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
      return false;
    } finally {
      setPhotoBusy(false);
    }
  }

  if (view.loading && !data) return <ProfileSkeleton self={ownUsername === username} />;
  if (view.error && !data) return <NotFoundProfile error={view.error} onRetry={view.reload} />;
  if (!data) return null;

  const { profile, counts, relationship, canViewContent } = data;
  const action = profileAction(relationship);
  // A aba "Participa" é só da dona do perfil.
  const showAttended = relationship.isSelf;
  const activeTab = tab === 'attended' && !showAttended ? 'events' : tab;
  const tabOrder = showAttended ? (['events', 'posts', 'attended'] as const) : (['events', 'posts'] as const);
  function onPanelTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    // Não rouba o gesto de carrosséis ou listas que rolam para o lado, nem o "voltar" da borda.
    const inScroller = event.target instanceof Element && scrollsSideways(event.target, event.currentTarget);
    swipe.current = event.touches.length === 1 && touch && touch.clientX > 24 && !inScroller ? { x: touch.clientX, y: touch.clientY } : undefined;
  }
  function onPanelTouchEnd(event: React.TouchEvent) {
    const start = swipe.current;
    const touch = event.changedTouches[0];
    swipe.current = undefined;
    if (!start || !touch) return;
    const next = swipeTarget(tabOrder, activeTab, touch.clientX - start.x, touch.clientY - start.y);
    if (next) setTab(next);
  }
  const tabLabel = activeTab === 'events' ? 'aba-eventos' : activeTab === 'posts' ? 'aba-posts' : 'aba-participou';
  const note = relationNote(relationship);
  const base = `/u/${encodeURIComponent(profile.username)}`;
  const storyGroup = stories.data?.groups.find((g) => g.author.userId === profile.userId);
  const hasStory = Boolean(storyGroup && storyGroup.items.length > 0 && !relationship.blockedByViewer);
  const storyLabel = relationship.isSelf ? t('Ver o seu flash') : t('Ver o flash de {username}', { username: profile.username });

  return (
    <>
      {menuOpen ? <ProfileMenu onClose={() => setMenuOpen(false)} /> : null}
      {shareOpen ? <ShareProfileSheet username={profile.username} onClose={() => setShareOpen(false)} /> : null}
      {storyOpen && storyGroup ? (
        <StoryViewer
          groups={[storyGroup]}
          start={{ group: 0, item: 0 }}
          onClose={() => setStoryOpen(false)}
          onChanged={() => {
            setStoryOpen(false);
            stories.reload();
          }}
        />
      ) : null}
      {photoOpen ? <PhotoPickerSheet hasPhoto={profile.avatarUrl !== null} onPick={setCropFile} onRemove={() => void changePhoto(null)} onView={() => setViewOpen(true)} onClose={() => setPhotoOpen(false)} /> : null}
      {cropFile ? (
        <AvatarCropper
          file={cropFile}
          onCancel={() => setCropFile(undefined)}
          onDone={async (image) => {
            if (await changePhoto(image)) setCropFile(undefined);
            else throw new Error(t('Não foi possível salvar a foto. Tente de novo.'));
          }}
        />
      ) : null}
      {viewOpen && profile.avatarUrl ? <AvatarViewer url={profile.avatarUrl} onClose={() => setViewOpen(false)} /> : null}
      {/* Puxar a tela para baixo, no topo, busca de novo o perfil, os flashes e a aba aberta (eventos, posts ou participou). */}
      <PullRefresh
        onRefresh={async () => {
          view.reload();
          stories.reload();
          setRefreshKey((k) => k + 1);
          await new Promise((resolve) => setTimeout(resolve, 700));
        }}
      >
      {/* No celular os blocos são transparentes (display: contents); no computador, o cartão do perfil fica no topo, largo, e o conteúdo embaixo. */}
      <div className="profilepage">
      <div className="profilepage__side">
      <header className="profile" ref={headerRef}>
        {relationship.isSelf ? (
          <div className="avatarbtn__wrap">
            {hasStory ? (
              <button type="button" className="avatarbtn avatarbtn--story" onClick={() => setStoryOpen(true)} aria-label={storyLabel} aria-haspopup="dialog">
                <span className="storyring">
                  <Avatar profile={profile} size={avatarSize} />
                </span>
              </button>
            ) : (
              <button type="button" className="avatarbtn" onClick={() => setPhotoOpen(true)} disabled={photoBusy} aria-label={profile.avatarUrl ? t('Trocar foto') : t('Subir foto')} aria-haspopup="dialog" aria-busy={photoBusy}>
                <Avatar profile={profile} size={avatarSize} />
              </button>
            )}
            <button type="button" className="avatarbtn__badge" onClick={() => setPhotoOpen(true)} disabled={photoBusy} aria-label={profile.avatarUrl ? t('Trocar foto') : t('Subir foto')} aria-haspopup="dialog">
              <CameraIcon />
            </button>
          </div>
        ) : hasStory ? (
          <button type="button" className="avatarbtn avatarbtn--story" onClick={() => setStoryOpen(true)} aria-label={storyLabel} aria-haspopup="dialog">
            <span className="storyring">
              <Avatar profile={profile} size={avatarSize} />
            </span>
          </button>
        ) : profile.avatarUrl ? (
          <button type="button" className="avatarbtn" onClick={() => setViewOpen(true)} aria-label={t('Ver foto de perfil')} aria-haspopup="dialog">
            <Avatar profile={profile} size={avatarSize} />
          </button>
        ) : (
          <Avatar profile={profile} size={avatarSize} />
        )}
        <div className="profile__id">
          <h1 className="profile__name">
            {profile.displayName}
            {profile.isPrivate ? (
              <span className="profile__lock" title={t('Perfil privado')}>
                <LockIcon />
                <span className="visually-hidden">{t('Perfil privado')}</span>
              </span>
            ) : null}
          </h1>
          <p className="profile__handle">@{profile.username}</p>
          <ProfileBadges
            badges={data.badges ?? (data.referralBadge ? [{ id: 'REFERRAL', count: data.referralBadge, threshold: data.referralBadge, hidden: false }] : [])}
            isSelf={relationship.isSelf}
            onChanged={() => view.reload()}
          />
          {note ? <p className="profile__note">{note}</p> : null}
        </div>
        {relationship.isSelf ? (
          <div className="profile__tools">
            <button type="button" className="iconbtn" onClick={() => setMenuOpen(true)} aria-label={t('Abrir menu')} aria-haspopup="dialog">
              <MoreIcon />
            </button>
            <Link to="/agenda" className="iconbtn" data-tour="agenda" aria-label={t('Agenda')}>
              <CalendarIcon />
            </Link>
          </div>
        ) : !relationship.isSelf ? (
          <ProfileActions
            profile={profile}
            relationship={relationship}
            onChanged={(notice) => {
              setMessage({ tone: 'ok', text: notice });
              view.reload();
            }}
          />
        ) : null}
      </header>

      {profile.bio ? <p className="profile__bio">{profile.bio}</p> : null}

      {!relationship.blockedByViewer ? (
        <p className="profile__counts">
          {canViewContent ? (
            <>
              <Link to={`${base}/seguidores`}>
                <strong>{formatCount(counts.followers)}</strong> {counts.followers === 1 ? t('seguidor') : t('seguidores')}
              </Link>
              <Link to={`${base}/seguindo`}>
                <strong>{formatCount(counts.following)}</strong> {t('seguindo')}
              </Link>
            </>
          ) : (
            <>
              <span>
                <strong>{formatCount(counts.followers)}</strong> {counts.followers === 1 ? t('seguidor') : t('seguidores')}
              </span>
              <span>
                <strong>{formatCount(counts.following)}</strong> {t('seguindo')}
              </span>
            </>
          )}
          <span>
            <strong>{formatCount(eventTotal ?? counts.events)}</strong> {(eventTotal ?? counts.events) === 1 ? t('evento') : t('eventos')}
          </span>
        </p>
      ) : null}

      {!relationship.isSelf && !relationship.blockedByViewer ? <MutualFriends userId={profile.userId} /> : null}
      {!relationship.isSelf && !relationship.blockedByViewer ? <TogetherLine userId={profile.userId} /> : null}

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {hasIncomingRequest(relationship) ? (
        <div className="callout">
          <p className="callout__text">
            <strong>@{profile.username}</strong> {t('pediu para seguir você.')}
          </p>
          <div className="row-actions">
            <Button small loading={busy} onClick={() => run(() => api.approveRequest(profile.userId), t('Pedido aprovado.'))}>
              {t('Aprovar')}
            </Button>
            <Button small variant="secondary" disabled={busy} onClick={() => run(() => api.rejectRequest(profile.userId), t('Pedido recusado.'))}>
              {t('Recusar')}
            </Button>
          </div>
        </div>
      ) : null}

      {!relationship.isSelf ? (
        <div className="profile__actions">
          {action.kind === 'follow' ? (
            <Button small loading={busy} onClick={() => run(() => api.follow(profile.userId), (r) => (!r.isFriend && takeFirstFollowHint(safeStorage()) ? FOLLOW_HINT : undefined))}>
              {action.label}
            </Button>
          ) : null}
          {action.kind === 'requested' ? (
            <Button small variant="secondary" loading={busy} onClick={() => run(() => api.unfollow(profile.userId), t('Pedido cancelado.'))}>
              {action.label}
            </Button>
          ) : null}
          {action.kind === 'following' ? (
            <Button small variant="secondary" disabled={busy} onClick={() => setPending(pending === 'unfollow' ? undefined : 'unfollow')} aria-expanded={pending === 'unfollow'}>
              {action.label}
              <ChevronDownIcon />
            </Button>
          ) : null}
          {(relationship.message ? relationship.message !== 'NONE' : relationship.isFriend) && action.kind !== 'blocked' ? <ChatButton userId={profile.userId} variant="secondary" small label={t('Mensagem')} onError={(text) => setMessage({ tone: 'error', text })} /> : null}
          {action.kind === 'blocked' ? (
            <Button small variant="secondary" loading={busy} onClick={() => run(() => api.unblock(profile.userId), t('Você desbloqueou @{username}.', { username: profile.username }))}>
              {t('Desbloquear')}
            </Button>
          ) : (
            <button type="button" className="btn btn--secondary btn--small profile__square" onClick={() => setShareOpen(true)} aria-label={t('Compartilhar perfil')} aria-haspopup="dialog">
              <ShareIcon />
            </button>
          )}
        </div>
      ) : null}

      {pending === 'unfollow' ? (
        <Confirm
          question={relationship.isFriend ? t('Deixar de seguir @{username}? Vocês deixam de ser amigos.', { username: profile.username }) : t('Deixar de seguir @{username}?', { username: profile.username })}
          confirmLabel={t('Deixar de seguir')}
          busy={busy}
          onCancel={() => setPending(undefined)}
          onConfirm={() => run(() => api.unfollow(profile.userId), t('Você deixou de seguir @{username}.', { username: profile.username }))}
        />
      ) : null}
      </div>

      <div className="profilepage__main">
      {relationship.blockedByViewer ? (
        <EmptyState title={t('Você bloqueou @{username}', { username: profile.username })}>{t('Desbloqueie para ver o perfil de novo ou seguir.')}</EmptyState>
      ) : !canViewContent ? (
        <EmptyState title={t('Este perfil é privado')}>
          {relationship.following === 'PENDING' ? t('Seu pedido foi enviado. Você vê o conteúdo quando @{username} aprovar.', { username: profile.username }) : t('Peça para seguir e aguarde a aprovação para ver o conteúdo.')}
        </EmptyState>
      ) : (
        <>
          {/* Como no Instagram: ao rolar, o nome (compacto) e as abas ficam presos no topo. */}
          <div className={`profile__sticky${stuck ? ' profile__sticky--on' : ''}`}>
          {stuck ? (
            <div className="profile__mini" aria-hidden="true">
              <Avatar profile={profile} size={28} />
              <strong>{profile.displayName}</strong>
              <span className="muted">@{profile.username}</span>
            </div>
          ) : null}
          <div className={`tabs${showAttended ? ' tabs--3' : ''}`} role="tablist" aria-label={t('Conteúdo do perfil')}>
            <button type="button" role="tab" id="aba-eventos" aria-selected={activeTab === 'events'} aria-controls="painel-perfil" className={`tabs__tab${activeTab === 'events' ? ' tabs__tab--on' : ''}`} onClick={() => setTab('events')}>
              {t('Eventos')}
            </button>
            <button type="button" role="tab" id="aba-posts" aria-selected={activeTab === 'posts'} aria-controls="painel-perfil" className={`tabs__tab${activeTab === 'posts' ? ' tabs__tab--on' : ''}`} onClick={() => setTab('posts')}>
              {t('Posts')}
            </button>
            {showAttended ? (
              <button type="button" role="tab" id="aba-participou" aria-selected={activeTab === 'attended'} aria-controls="painel-perfil" className={`tabs__tab${activeTab === 'attended' ? ' tabs__tab--on' : ''}`} onClick={() => setTab('attended')}>
                <span className="tabs__label" title={t('Só você vê')}>
                  <LockIcon /> {t('Participa')}
                </span>
              </button>
            ) : null}
          </div>
          </div>
          <div id="painel-perfil" role="tabpanel" aria-labelledby={tabLabel} onTouchStart={onPanelTouchStart} onTouchEnd={onPanelTouchEnd} onTouchCancel={() => { swipe.current = undefined; }}>
            {activeTab === 'events' ? (
              <PostedEvents key={refreshKey} username={profile.username} mine={relationship.isSelf} onCount={setEventTotal} />
            ) : activeTab === 'posts' ? (
              <PostGrid key={refreshKey} username={profile.username} kind="post" />
            ) : (
              <AttendedEvents key={refreshKey} username={profile.username} />
            )}
            <EndGlow />
          </div>
        </>
      )}
      </div>
      </div>
      </PullRefresh>
    </>
  );
}

const PAGE_SIZE = 30;

/** Aba Locais de Seguidores/Seguindo: seguindo = locais que a pessoa segue; seguidores = nenhum (local não segue pessoa). */
function VenuesTab({ userId, direction }: { userId: string; direction: 'followers' | 'following' }) {
  const [page, setPage] = useState<FollowedVenuesPage | undefined>();
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);

  async function load(offset: number) {
    setLoading(true);
    setError(undefined);
    try {
      const next = await api.followingVenues(userId, { limit: PAGE_SIZE, offset });
      setPage((current) => (offset === 0 || !current ? next : { ...next, items: [...current.items, ...next.items] }));
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPage(undefined);
    if (direction === 'following') void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, direction]);

  if (direction === 'followers') return <EmptyState title={t('Locais não seguem pessoas')}>{t('Quem segue este perfil são pessoas. Os locais que ele segue estão em Seguindo.')}</EmptyState>;
  if (error) return error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND' ? <EmptyState title={t('Você não pode ver esta lista')}>{t('Só quem segue este perfil privado, com aprovação, vê as conexões.')}</EmptyState> : <ErrorState message={error.message} onRetry={() => void load(page?.items.length ?? 0)} />;
  if (!page) return loading ? <Loading /> : null;
  if (page.items.length === 0) return <EmptyState title={t('Não segue nenhum local ainda')} />;
  const hasMore = page.items.length < page.total;
  return (
    <>
      <p className="muted">{pluralize(page.total, 'local', 'locais')}</p>
      <ul className="list">
        {page.items.map((venue) => (
          <li key={venue.id} className="person">
            <Link to={`/bares/${encodeURIComponent(venue.id)}`} className="person__link">
              <VenueLogo name={venue.name} logoUrl={venue.logoUrl} size={44} />
              <span className="person__body">
                <span className="person__name">{venue.name}</span>
                {venue.category || venue.address ? <span className="person__handle">{[venue.category, venue.address].filter(Boolean).join(' · ')}</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {hasMore ? (
        <div className="more">
          <Button variant="secondary" loading={loading} onClick={() => load(page.items.length)}>
            {t('Carregar mais')}
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function ConnectionsScreen({ username, direction }: { username: string; direction: 'followers' | 'following' }) {
  const view = useAsync(() => api.getProfile(username), [username]);
  const [tab, setTab] = useState<'people' | 'venues'>('people');
  const [page, setPage] = useState<ConnectionsPage | undefined>();
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const term = peopleQuery(useDebounced(query, 300));
  // Total sem filtro: decide se a busca aparece (some numa lista vazia, fica enquanto há termo).
  const [unfilteredTotal, setUnfilteredTotal] = useState<number | undefined>();
  // Só a resposta da busca mais recente vale; uma lenta não sobrescreve a atual.
  const latest = useRef(0);

  const userId = view.data?.profile.userId;
  const title = direction === 'followers' ? t('Seguidores') : t('Seguindo');
  useTitle(t('{title} de @{username}', { title, username }));

  async function load(offset: number) {
    if (!userId) return;
    const call = ++latest.current;
    setLoading(true);
    setError(undefined);
    try {
      const fetcher = direction === 'followers' ? api.followers : api.following;
      const next = await fetcher(userId, { limit: PAGE_SIZE, offset }, term || undefined);
      if (call !== latest.current) return;
      if (!term) setUnfilteredTotal(next.total);
      setPage((current) => (offset === 0 || !current ? next : { ...next, items: [...current.items, ...next.items] }));
    } catch (failure) {
      if (call === latest.current) setError(toApiError(failure));
    } finally {
      if (call === latest.current) setLoading(false);
    }
  }

  // Trocar de perfil ou de lista limpa a tela; trocar só o termo mantém a lista atual até a resposta chegar.
  useEffect(() => {
    setPage(undefined);
    setUnfilteredTotal(undefined);
  }, [userId, direction]);

  useEffect(() => {
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, direction, term]);

  const back = `/u/${encodeURIComponent(username)}`;
  if (view.loading && !view.data) return (<><PageHeadSkeleton title={title} back={back} subtitle /><Loading /></>);
  if (view.error) return <NotFoundProfile error={view.error} onRetry={view.reload} />;

  const hasMore = page ? page.items.length < page.total && page.items.length > 0 : false;
  const peopleTab = tab === 'people';

  return (
    <>
      <EndGlow />
      <PageHead title={title} back={back} subtitle={`@${username}`} />
      <div className="segtabs segtabs--fill" role="tablist" aria-label={title}>
        <button type="button" role="tab" aria-selected={tab === 'people'} className="segtabs__tab" onClick={() => setTab('people')}>
          {t('Pessoas')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'venues'} className="segtabs__tab" onClick={() => setTab('venues')}>
          {t('Locais')}
        </button>
      </div>
      {tab === 'venues' && userId ? <VenuesTab userId={userId} direction={direction} /> : null}
      {peopleTab && error ? (
        error.code === 'FORBIDDEN' || error.code === 'NOT_FOUND' ? (
          <EmptyState title={t('Você não pode ver esta lista')}>{t('Só quem segue este perfil privado, com aprovação, vê as conexões.')}</EmptyState>
        ) : (
          <ErrorState message={error.message} onRetry={() => void load(page?.items.length ?? 0)} />
        )
      ) : null}
      {peopleTab && ((unfilteredTotal ?? 0) > 0 || query) ? <PeopleSearch value={query} onChange={setQuery} /> : null}
      {peopleTab && !page && loading ? <Loading /> : null}
      {peopleTab && page && page.items.length === 0 && term ? <EmptyState title={t('Ninguém encontrado')}>{t('Confira o nome ou o @ digitado.')}</EmptyState> : null}
      {peopleTab && page && page.items.length === 0 && !term ? <EmptyState title={direction === 'followers' ? t('Ninguém segue este perfil ainda') : t('Não segue ninguém ainda')} /> : null}
      {peopleTab && page && page.items.length > 0 ? (
        <>
          <p className="muted">{term ? pluralize(page.total, t('resultado'), t('resultados')) : pluralize(page.total, direction === 'followers' ? t('seguidor') : t('pessoa'), direction === 'followers' ? t('seguidores') : t('pessoas'))}</p>
          <ul className="list">
            {page.items.map((profile) => (
              <PersonRow key={profile.userId} profile={profile} />
            ))}
          </ul>
          {hasMore ? (
            <div className="more">
              <Button variant="secondary" loading={loading} onClick={() => load(page.items.length)}>
                {t('Carregar mais')}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** Diz se o toque começou dentro de algo que rola na horizontal (até o painel). */
function scrollsSideways(target: Element, stop: Element): boolean {
  for (let el: Element | null = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
  }
  return false;
}
