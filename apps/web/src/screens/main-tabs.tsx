import { BoltIcon, CalendarIcon } from '../components/icons.tsx';
import { EmptyState, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useUser } from '../auth.tsx';
import { ForYou } from '../components/for-you.tsx';
import { DiscoverHead, SuggestedVenues, useDiscover, VENUES_AFTER_EVENTS } from '../components/discover.tsx';
import { OfferBanner } from '../components/offer-banner.tsx';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { readPersonalize } from '../lib/dwell.ts';
import { positionWithin } from '../lib/position.ts';
import { lazyWithReload } from '../lib/chunk-reload.ts';
import { feedFillNodes } from '../components/feed-fill.tsx';
import { feedQuery } from '../lib/feed-place.ts';
import { agendaEvents, nextPlan, planWhenLabel } from '../lib/agenda.ts';
import { useCachedAsync, useRefreshOnReturn, useTitle } from '../hooks.ts';
import { setCacheOwner } from '../lib/screen-cache.ts';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { formatRemaining, minutesLeft } from '../lib/flash.ts';
import { showFlashCard } from '../lib/age.ts';
import { PostList } from '../components/post.tsx';
import { Link } from '../router.tsx';
import { SuggestedPeople } from '../components/suggested-people.tsx';
import { FriendStories } from '../components/friend-stories.tsx';
import { VenueStoriesStrip } from '../components/venue-story.tsx';
import { RecentRecap } from '../components/recent-recap.tsx';
import { EventCard } from './explore.tsx';
import { t } from '../lib/i18n/index.ts';
import { useWideDesktop } from '../lib/use-desktop.ts';

const FOR_YOU_AFTER_EVENTS = 15;
// A roleta "Não sei o que fazer hoje" vem num pedaço à parte, para não pesar a Home.
// Oculta da Home por enquanto: para religar, troque para true.
const SHOW_ROULETTE = false as boolean;
const RouletteCard = lazyWithReload(() => import('./discovery.tsx').then((m) => ({ default: m.RouletteCard })));

export function HomeScreen() {
  useTitle(t('Home'));
  const user = useUser();
  // O feed usa o cache deste aparelho: ao voltar, aparece o que já estava e o novo chega por trás.
  setCacheOwner(user.profile.userId);
  const flash = useCachedAsync('home.flash', () => api.flashStatus(), []);
  const me = useCachedAsync(`home.me.${user.profile.username}`, () => api.getProfile(user.profile.username), []);
  const flashOn = flash.data?.active === true;
  // Eventos criados pelos amigos vêm no topo, antes dos eventos dos locais.
  const friendsEv = useCachedAsync('home.friendsEvents', async () => api.friendsEvents({ personalize: readPersonalize(user.profile.userId), ...(await feedPosition()) }), []);
  const friendsEvents = friendsEv.data?.events ?? [];
  const followed = useCachedAsync('home.followedEvents', async () => api.followedEvents({ personalize: readPersonalize(user.profile.userId), ...(await feedPosition()) }), []);
  const followedEvents = followed.data?.events ?? [];
  // "Para você" entra depois do 15º evento; com menos eventos que isso, continua no meio dos posts.
  const forYouInEvents = followedEvents.length >= FOR_YOU_AFTER_EVENTS;
  const sponsored = useCachedAsync('home.sponsored', () => api.sponsoredEvents(), []);
  const sponsoredEvents = sponsored.data?.events ?? [];
  const now = new Date();
  const [feedKey, setFeedKey] = useState(0);
  // "Veja mais": eventos públicos que entram no meio dos posts, cada um na data em que foi publicado.
  const discover = useDiscover(String(feedKey), 'home.discover');
  // Ordem do feed principal: por relevância (padrão) ou do mais novo ao mais antigo. A escolha fica neste aparelho.
  const [feedOrder, setFeedOrder] = useState<'relevance' | 'recent'>(() => {
    try {
      return window.localStorage.getItem('askout.feedOrder') === 'recent' ? 'recent' : 'relevance';
    } catch {
      return 'relevance';
    }
  });
  const chooseOrder = (order: 'relevance' | 'recent') => {
    setFeedOrder(order);
    try {
      window.localStorage.setItem('askout.feedOrder', order);
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
  };
  const meetups = useCachedAsync('home.meetups', () => api.myMeetups(), []);
  const going = useCachedAsync('home.going', () => api.myGoingEvents(), []);
  const stories = useCachedAsync('home.stories', () => api.profileStories(), []);
  const venueStories = useCachedAsync('home.venueStories', () => api.venueStoriesHome(), []);
  const wide = useWideDesktop();
  const agenda = useMemo(() => agendaEvents(meetups.data?.items ?? [], going.data?.items ?? []), [meetups.data, going.data]);
  const plan = useMemo(() => nextPlan(agenda, new Date()), [agenda]);
  // Posts automáticos do AskouT onde faltam eventos, na cidade e no raio escolhidos no feed.
  const fill = useCachedAsync('home.fill', async () => api.feedFill(feedQuery(discover.place, (await feedPosition()).position)), [discover.place, feedKey]);
  // O convite espera a agenda chegar, para não chamar para um dia que já tem plano.
  const fillNodes = useMemo(() => (meetups.data && going.data ? feedFillNodes(fill.data?.items ?? [], agenda, new Date()) : []), [fill.data, agenda, meetups.data, going.data]);

  // Próximo plano e NOW: no celular ficam no meio do feed; no computador largo, na coluna da direita.
  const highlights = (
    <>
        {plan ? (
          <Link to="/agenda" className="nextplan enter" aria-label={t('Seu próximo plano: {now}, {title}. Abrir a agenda', { now: planWhenLabel(plan, now), title: plan.title })}>
            <span className="nextplan__icon" aria-hidden="true">
              <CalendarIcon />
            </span>
            <span className="nextplan__text">
              <strong>{planWhenLabel(plan, now)}</strong> · {plan.title}
            </span>
          </Link>
        ) : null}

        {showFlashCard(me.data?.counts.following) ? (
          <Link to="/now" className={`flashcta enter${flashOn ? ' flashcta--on' : ''}${flashOn && flash.data?.expiresAt && minutesLeft(flash.data.expiresAt, Date.now()) <= 10 ? ' flashcta--ending' : ''}`}>
            <span className="flashcta__icon">
              <BoltIcon filled />
            </span>
            <span className="flashcta__text">
              <span className="flashcta__title">{flashOn ? t('NOW ligado') : t('NOW: estou livre agora')}</span>
              <span className="flashcta__sub">
                {flashOn && flash.data?.expiresAt
                  ? t('Faltam {now}. Veja quem mais está livre.', { now: formatRemaining(minutesLeft(flash.data.expiresAt, Date.now())) })
                  : t('Avise seus amigos que dá para sair agora.')}
              </span>
            </span>
          </Link>
        ) : null}

        {SHOW_ROULETTE ? (
          <Suspense fallback={null}>
            <RouletteCard />
          </Suspense>
        ) : null}
    </>
  );

  // Puxar a tela para baixo ou voltar ao app depois de um tempo fora: tudo busca de novo, mas o que está
  // na tela só troca quando os dados novos chegam (sem tela de carregamento no meio).
  const refreshAll = () => {
    setFeedKey((k) => k + 1);
    flash.reload();
    me.reload();
    friendsEv.reload();
    followed.reload();
    sponsored.reload();
    meetups.reload();
    going.reload();
    stories.reload();
    venueStories.reload();
  };
  useRefreshOnReturn(refreshAll);

  return (
    <PullRefresh
      onRefresh={async () => {
        refreshAll();
        await new Promise((resolve) => setTimeout(resolve, 700));
      }}
    >
      <div className="homegrid">
      <div className="homegrid__main">
      <FriendStories groups={stories.data?.groups ?? []} onChanged={stories.reload} />
      <VenueStoriesStrip groups={venueStories.data?.groups ?? []} onChanged={venueStories.reload} />

      {/* Rolês dos últimos dias em que você foi: fotos para pôr e para curtir. No topo, como nas redes sociais. */}
      <RecentRecap reloadKey={String(feedKey)} />

      <OfferBanner reloadKey={feedKey} />

      {wide ? null : highlights}

      {friendsEvents.length > 0 ? (
        <section className="section enter" aria-labelledby="amigos-eventos-titulo">
          <div className="section__head">
            <h2 id="amigos-eventos-titulo" className="section__title">
              {t('Eventos dos seus amigos')}
            </h2>
          </div>
          <ul className="evposters">
            {friendsEvents.map((event) => (
              <EventCard key={event.id} event={event} now={now} poster />
            ))}
          </ul>
        </section>
      ) : null}

      {followedEvents.length > 0 ? (
        <section className="section enter" aria-labelledby="seguindo-titulo">
          <div className="section__head">
            <h2 id="seguindo-titulo" className="section__title">
              {t('Eventos dos locais que você segue')}
            </h2>
          </div>
          <ul className="evposters">
            {followedEvents.map((event, i) => (
              <Fragment key={event.id}>
                <EventCard event={event} now={now} poster />
                {i === FOR_YOU_AFTER_EVENTS - 1 ? <li className="evposters__insert"><ForYou reloadKey={String(feedKey)} /></li> : null}
              </Fragment>
            ))}
          </ul>
        </section>
      ) : null}

      {sponsoredEvents.length > 0 ? (
        <section className="section enter" aria-labelledby="patrocinado-titulo">
          <div className="section__head">
            <h2 id="patrocinado-titulo" className="section__title">
              {t('Locais em destaque')}
            </h2>
            <span className="tag-sponsored">{t('Patrocinado')}</span>
          </div>
          <ul className="evposters">
            {sponsoredEvents.map((event) => (
              <EventCard key={event.id} event={event} now={now} poster />
            ))}
          </ul>
        </section>
      ) : null}

      {/* Posts de quem você segue e os eventos do "Veja mais" numa lista só, do publicado mais recente ao mais antigo. */}
      <section className="section" aria-labelledby={discover.events.length > 0 ? 'veja-mais-titulo' : undefined} aria-label={discover.events.length > 0 ? undefined : t('Posts de quem você segue')}>
        <DiscoverHead feed={discover} />
        {/* Na página inicial, os posts seguem o desenho dos eventos: nome de quem postou em cima, ações embaixo. */}
        <div className="segmented homeorder" role="group" aria-label={t('Ordem do feed')}>
          <button type="button" className={`segmented__tab${feedOrder === 'relevance' ? ' segmented__tab--on' : ''}`} aria-pressed={feedOrder === 'relevance'} onClick={() => chooseOrder('relevance')}>
            {t('Para você')}
          </button>
          <button type="button" className={`segmented__tab${feedOrder === 'recent' ? ' segmented__tab--on' : ''}`} aria-pressed={feedOrder === 'recent'} onClick={() => chooseOrder('recent')}>
            {t('Recentes')}
          </button>
        </div>
        <PostList
          key={feedOrder}
          cacheKey={`home.feed.${feedOrder}`}
          dateRail={feedOrder === 'recent'}
          enter
          poster={false}
          load={async (offset, before) => api.homeFeed({ limit: 6, offset }, feedOrder === 'recent' ? before : undefined, feedOrder === 'relevance' ? { personalize: readPersonalize(user.profile.userId), ...(await feedPosition()) } : undefined)}
          emptyTitle={t('Ainda não há posts')}
          emptyHint={t('Seus posts e os de quem você segue aparecem aqui.')}
          extras={{
            events: discover.events,
            hasMore: discover.hasMore,
            loading: discover.loading,
            ready: discover.ready,
            loadMore: discover.loadMore,
            render: (event) => (
              <ul className="evposters evposters--one">
                <EventCard event={event} now={now} poster />
              </ul>
            ),
          }}
          inject={[
            ...(forYouInEvents ? [] : [{ after: 2, node: <ForYou reloadKey={String(feedKey)} /> }]),
            ...(wide ? [] : [{ after: 5, node: <SuggestedPeople /> }]),
            { after: VENUES_AFTER_EVENTS, node: <SuggestedVenues reloadKey={String(feedKey)} /> },
          ]}
          fill={fillNodes}
          reloadKey={String(feedKey)}
        />
      </section>
      </div>
      {wide ? (
        <aside className="homegrid__side" aria-label={t('Seus planos e sugestões')}>
          {highlights}
          <SuggestedPeople />
          <footer className="homegrid__foot">
            <Link to="/termos-de-uso">{t('Termos de Uso')}</Link>
            <Link to="/politica-de-privacidade">{t('Política de Privacidade')}</Link>
            <span>© {new Date().getFullYear()} {t('AskouT')}</span>
          </footer>
        </aside>
      ) : null}
      </div>
    </PullRefresh>
  );
}

export function SoonScreen({ title, text }: { title: string; text: string }) {
  useTitle(title);
  return (
    <>
      <PageHead title={title} />
      <EmptyState title={t('Ainda não está disponível')}>{text}</EmptyState>
    </>
  );
}


/** Posição para ordenar o feed por proximidade: pedida uma vez (até 3 s) e reaproveitada nas páginas seguintes. Sem ela, só não conta a distância. */
let feedPositionAsked: Promise<{ position?: { lat: number; lng: number } }> | undefined;
function feedPosition(): Promise<{ position?: { lat: number; lng: number } }> {
  feedPositionAsked ??= positionWithin(3000)
    .then((p) => (p ? { position: { lat: p.lat, lng: p.lng } } : {}))
    .catch(() => ({}));
  return feedPositionAsked;
}
