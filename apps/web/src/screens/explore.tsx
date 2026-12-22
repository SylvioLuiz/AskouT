import { useEventTypes } from '../lib/use-event-types.ts';
import { OpenInMaps } from '../components/open-in-maps.tsx';
import { ExploreViews } from '../components/explore-views.tsx';
import { ExploreSearch } from '../components/explore-search.tsx';
import { NEAR_KM, PlanCard, RefineChips, SearchShortcuts, SearchSuggestions } from '../components/search-extras.tsx';
import type { PlanChoice, Shortcut } from '../components/search-extras.tsx';
import { parseSearch } from '../lib/search-words.ts';
import type { SearchFilters } from '../lib/search-words.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { WheelPicker } from '../components/wheel-picker.tsx';
import { CreateMeetupSheet } from '../components/meetup.tsx';
import { ShareEventSheet } from '../components/share-event.tsx';
import { MEETUP_ACTION_LABEL } from '../lib/meetup.ts';
import { ClockIcon, EventKindIcon, LocationIcon } from '../components/icons.tsx';
import { PlacePhoto, Rating, SampleBadge } from '../components/suggestions.tsx';
import { Button, EmptyState, ErrorState, Loading, PersonRow } from '../components/ui.tsx';
import { PrivateEventHint } from '../components/private-event-hint.tsx';
import { api } from '../client.ts';
import { useIsVisitor, useOptionalUser, useUser } from '../auth.tsx';
import { useVisitorCity } from '../components/visitor.tsx';
import { CityPicker } from '../components/city-picker.tsx';
import { cityLabel } from '../lib/discovery.ts';
import { safeStorage } from '../lib/hints.ts';
import { addRecent, buildSuggestions, readRecent, removeRecent, saveRecent } from '../lib/recent-searches.ts';
import { filterByThemes, tastesFirst, themeFilter, themesOfCategory, themesOfEvent, userThemes } from '../lib/themes.ts';
import type { ThemeId } from '../lib/themes.ts';
import { useThemes } from '../lib/use-themes.ts';
import { isLiveNow, liveFirst } from '../lib/live-events.ts';
import { LiveTag } from '../components/live-tag.tsx';
import { EndGlow } from '../components/end-glow.tsx';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { useAsync, useDebounced, useTitle } from '../hooks.ts';
import { formatRating, formatWhen, formatWhenCard } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import {
  KINDS,
  RADIUS_DEFAULT_KM,
  RADIUS_MAX_KM,
  RADIUS_MIN_KM,
  RANGES,
  activeFilterCount,
  HOT_MIN_GOING,
  coverShape,
  effectiveQuery,
  kindLabel,
  rangeFor,
  DEFAULT_RANGE,
  rangeLabel,
  widenSteps,
  safeImage,
  sourceName,
} from '../lib/explore.ts';
import { eventTone } from '../lib/explore.ts';
import type { RangeId } from '../lib/explore.ts';
import { formatDistance } from '../lib/flash.ts';
import { pluralize } from '../lib/format.ts';
import type { EventKind, ExploreEvent, ExplorePlace, ExploreResult } from '../lib/types.ts';
import { useHoldPreview } from '../components/hold-preview.ts';
import { createPortal } from 'react-dom';
import { trackClick, useDwell } from '../components/dwell.tsx';
import { trackSponsoredOpen, useSponsoredView } from '../components/sponsored-view.tsx';
import { Link, currentHistoryIndex, navigate, onRouteChange, useSearch } from '../router.tsx';
import { VenueLink } from '../components/venue-link.tsx';
import { DateBadge, PosterEvent } from '../components/poster.tsx';
import { OtherDates } from '../components/other-dates.tsx';
import { VenueLogo } from '../components/venue-logo.tsx';
import { openStatus } from '../lib/venue-profile.ts';
import { t } from '../lib/i18n/index.ts';
import { cachedPosition, requestPosition } from '../lib/position.ts';
import type { Position } from '../lib/position.ts';

// ---------- Posição (uma só para o app; pedida logo depois do login, ver lib/position.ts) ----------

type LocationState = { status: 'asking' | 'denied' | 'unavailable'; position?: undefined } | { status: 'ok'; position: Position };

/**
 * A posição do aparelho: a que o app já pediu depois do login, ou pede agora se ainda não pediu.
 * Visitante (sem conta): nunca pede a localização; vale a cidade escolhida à mão (sem ela, fica indisponível).
 */
export function useCurrentPosition(): LocationState {
  const visitor = useIsVisitor();
  const city = useVisitorCity();
  const device = useDevicePosition(!visitor);
  if (visitor) return city ? { status: 'ok', position: city.position } : { status: 'unavailable' };
  return device;
}

function useDevicePosition(enabled: boolean): LocationState {
  const [state, setState] = useState<LocationState>(() => {
    const cached = cachedPosition();
    return cached ? { status: 'ok', position: cached } : { status: 'asking' };
  });
  useEffect(() => {
    if (!enabled || state.status === 'ok') return;
    let alive = true;
    void requestPosition().then((result) => {
      if (!alive) return;
      setState(result.status === 'ok' ? { status: 'ok', position: result.position } : { status: result.status });
    });
    return () => {
      alive = false;
    };
    // Roda uma vez ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}

// ---------- Peças de tela ----------

function EventCover({ event, shape, badge = false, live = false }: { event: ExploreEvent; shape: string; badge?: boolean; live?: boolean }) {
  const [failed, setFailed] = useState(false);
  const image = failed ? null : safeImage(event.imageUrl);
  return (
    <div className={`evcover evcover--${shape} evcover--${event.kind.toLowerCase()} evtone evtone-${eventTone(event.id)}`}>
      {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span className="evcover__fallback" aria-hidden="true"><EventKindIcon kind={event.kind} /><span className="evcover__kind">{kindLabel(event.kind)}</span></span>}
      {badge ? <DateBadge startsAt={event.startsAt} endsAt={event.endsAt} mini /> : null}
      <span className="evcover__tags">
        {live ? <LiveTag /> : null}
        {event.sponsored ? <span className="tag-sponsored">{t('Patrocinado')}</span> : null}
        {event.isFree && !badge ? <span className="tag tag--free">{t('Grátis')}</span> : null}
        {event.sample ? <SampleBadge /> : null}
      </span>
      {event.isFree && badge ? <span className="tag tag--free evcover__free">{t('Grátis')}</span> : null}
    </div>
  );
}

export function EventCard({ event, now, poster }: { event: ExploreEvent; now: Date; poster?: boolean }) {
  if (poster) return <PosterEventCard event={event} now={now} />;
  return <ListEventCard event={event} now={now} />;
}

/** Evento em lista (Explorar). */
function ListEventCard({ event, now }: { event: ExploreEvent; now: Date }) {
  const adRef = useSponsoredView<HTMLLIElement>(event.sponsored === true, 'EXPLORE', { eventId: event.id });
  // Segurar o card abre uma prévia do evento (como ele fica aberto); soltar o dedo fecha.
  const [preview, setPreview] = useState(false);
  const press = useHoldPreview(() => setPreview(true), () => setPreview(false));
  return (
    <li className={`evcard${isLiveNow(event, now) ? ' evcard--live' : ''}`} ref={adRef}>
      <Link to={`/eventos/${encodeURIComponent(event.id)}`} className="evcard__link" {...press} onClick={(ev) => { press.onClick?.(ev); if (ev.defaultPrevented) return; if (event.sponsored) trackSponsoredOpen('EXPLORE', { eventId: event.id }); }}>
        <EventCover event={event} shape={coverShape(event.id)} badge live={isLiveNow(event, now)} />
        <div className="evcard__body">
          <h3 className="evcard__title">{event.title}</h3>
          {event.venue.name ? (
            <p className="evcard__venue">
              <VenueLink venueId={event.venue.id} name={event.venue.name} nested />
            </p>
          ) : null}
          {event.author ? <p className="evcard__author">{t('Criado por @{username}', { username: event.author.username })}</p> : null}
          <EventWhen event={event} now={now} />
          {event.goingCount !== undefined ? <p className="evcard__hot">{t('{n} confirmados agora', { n: event.goingCount })}</p> : null}
          {event.distanceM !== null ? <p className="evcard__dist">{t('a {distance}', { distance: formatDistance(event.distanceM) })}</p> : null}
        </div>
      </Link>
      <OtherDates dates={event.otherDates} className="evcard__dates" />
      {preview ? <EventPreview event={event} now={now} /> : null}
    </li>
  );
}

/** Prévia que aparece enquanto o card é segurado: um mini "evento aberto". Não recebe toques (soltar o dedo fecha). */
/** Data e horário do card em duas linhas: "Amanhã, 5 de Dez" e, embaixo, "12h às 16h". */
function EventWhen({ event, now }: { event: ExploreEvent; now: Date }) {
  const w = formatWhenCard(event.startsAt, event.endsAt, now);
  return (
    <p className="evcard__when">
      <span className="evcard__day">{w.day}</span>
      {w.time ? <span className="evcard__time">{w.time}</span> : null}
      {event.cancelled ? <span className="vevent__cancelled">{t('Cancelado')}</span> : null}
    </p>
  );
}

function EventPreview({ event, now }: { event: ExploreEvent; now: Date }) {
  const image = safeImage(event.imageUrl);
  const where = [event.venue.name, (event.venue.address ?? '').split(',')[0]?.trim()].filter(Boolean).join(' · ');
  return createPortal(
    <div className="evpreview" aria-hidden="true">
      <div className={`evpreview__card evtone evtone-${eventTone(event.id)}`}>
        <div className="evpreview__cover">
          {image ? <img src={image} alt="" referrerPolicy="no-referrer" /> : <EventKindIcon kind={event.kind} />}
          <div className="evpreview__shade" />
          <div className="evpreview__head">
            <span className="evhero__pill">{kindLabel(event.kind)}</span>
            {event.isFree ? <span className="evhero__pill">{t('Grátis')}</span> : null}
            <h3 className="evpreview__title">{event.title}</h3>
            {where ? <p className="evpreview__place"><LocationIcon /><span>{where}</span></p> : null}
          </div>
        </div>
        <div className="evpreview__body">
          <p className="evpreview__when">{formatWhen(event.startsAt, event.endsAt, now)}</p>
          {event.goingCount !== undefined ? <p>{t('{n} confirmados agora', { n: event.goingCount })}</p> : null}
          {event.description ? <p className="evpreview__desc">{event.description}</p> : null}
          {event.tags.length > 0 ? <p className="evpreview__tags">{event.tags.slice(0, 5).map((tg) => `#${tg}`).join(' ')}</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Evento em formato de cartaz (Home): foto inteira, data em destaque e "Eu vou". */
function PosterEventCard({ event, now }: { event: ExploreEvent; now: Date }) {
  // Também aparece na Home de quem não entrou (sem usuário): aí o "Eu vou" sempre aparece e pede login.
  const me = useOptionalUser();
  const [sharing, setSharing] = useState(false);
  const [posted, setPosted] = useState(event.postedByMe === true);
  const dwellRef = useDwell<HTMLLIElement>('EVENT', event.id, 'FEED');
  // O cartaz patrocinado aparece na Home ("Locais em destaque").
  useSponsoredView<HTMLLIElement>(event.sponsored === true, 'HOME', { eventId: event.id }, dwellRef);
  return (
    <li className="poster-item" ref={dwellRef} onClickCapture={(ev) => { if ((ev.target as Element).closest('a')) { trackClick('EVENT', event.id, 'FEED'); if (event.sponsored) trackSponsoredOpen('HOME', { eventId: event.id }); } }}>
      <PosterEvent
        eventId={event.id}
        title={event.title}
        startsAt={event.startsAt}
        endsAt={event.endsAt}
        whenText={formatWhen(event.startsAt, event.endsAt, now)}
        venue={<VenueLink venueId={event.venue.id} name={event.venue.name} />}
        image={safeImage(event.imageUrl)}
        fallback={
          <span className={`evcover evcover--${event.kind.toLowerCase()} evtone evtone-${eventTone(event.id)} poster__fallback`} aria-hidden="true">
            <EventKindIcon kind={event.kind} />
            <span className="evcover__kind">{kindLabel(event.kind)}</span>
          </span>
        }
        count={event.goingCount}
        otherDates={event.otherDates}
        hideGoing={me !== undefined && event.author?.userId === me.id}
        onShare={() => setSharing(true)}
        tags={
          <>
            {isLiveNow(event, now) ? <LiveTag /> : null}
            {event.sponsored ? <span className="tag-sponsored">{t('Patrocinado')}</span> : null}
            {event.isFree ? <span className="tag tag--free">{t('Grátis')}</span> : null}
            {event.sample ? <SampleBadge /> : null}
          </>
        }
      />
      {sharing ? (
        // Sem conta: só os atalhos de fora do app (WhatsApp, copiar link...).
        <ShareEventSheet eventId={event.id} title={event.title} posted={posted} onPostedChange={setPosted} inApp={me !== undefined} onClose={() => setSharing(false)} />
      ) : null}
    </li>
  );
}

/** O toque caiu num botão ou link do cartão (Seguir, Rota, Mapa...): esse controle cuida do clique, o cartão não abre a página. */
function tappedControl(target: EventTarget): boolean {
  return target instanceof Element && target.closest('a, button, input, label') !== null;
}

/** Capa do local no card do Explorar; sem capa (ou se falhar), o logo, e sem nenhum, as iniciais. */
function PlaceCover({ name, coverUrl, logoUrl }: { name: string; coverUrl: string | null; logoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : safeImage(coverUrl);
  if (!src) return <VenueLogo name={name} logoUrl={logoUrl} size={64} />;
  return <img className="placerow__cover" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

/** Abre a página do local. Do AskouT: a chave é `askout:<id>`. De fora (Google/OSM): o servidor confere na fonte e cria a página na primeira vez. */
async function openPlacePage(place: ExplorePlace): Promise<void> {
  if (place.source === 'ASKOUT') {
    navigate(`/bares/${encodeURIComponent(place.key.replace(/^askout:/, ''))}`);
    return;
  }
  const { venueId } = await api.openExternalVenue({ key: place.key, lat: place.lat, lng: place.lng });
  navigate(`/bares/${encodeURIComponent(venueId)}`);
}

function PlaceRow({ place }: { place: ExplorePlace }) {
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  async function openPage() {
    setProblem(undefined);
    if (place.source !== 'ASKOUT') setOpening(true);
    try {
      await openPlacePage(place);
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setOpening(false);
    }
  }

  const venue = place.source === 'ASKOUT' ? place.venue : null;
  const adRef = useSponsoredView<HTMLLIElement>(place.sponsored === true && venue !== null, 'EXPLORE', { venueId: venue?.id });
  const [following, setFollowing] = useState(venue?.following ?? false);
  const [followers, setFollowers] = useState(venue?.followerCount ?? 0);
  const [busy, setBusy] = useState(false);
  async function toggleFollow() {
    if (!venue) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const r = following ? await api.unfollowVenue(venue.id) : await api.followVenue(venue.id);
      setFollowing(r.following);
      setFollowers(r.followerCount);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  if (venue) {
    const status = openStatus(venue.hours, new Date());
    return (
      <li className="placerow placerow--venue placerow--tap" ref={adRef} onClick={(ev) => { if (!tappedControl(ev.target)) { if (place.sponsored) trackSponsoredOpen('EXPLORE', { venueId: venue.id }); void openPage(); } }}>
        <button type="button" className="placerow__profile" onClick={() => { if (place.sponsored) trackSponsoredOpen('EXPLORE', { venueId: venue.id }); void openPage(); }} aria-label={t('Abrir página de {name}', { name: place.name })}>
          <PlaceCover name={place.name} coverUrl={venue.coverUrl ?? null} logoUrl={venue.logoUrl} />
          <span className="placerow__info">
            <span className="placerow__name">{place.name}{place.sponsored ? <span className="tag-sponsored">{t('Patrocinado')}</span> : null}</span>
            <span className="placerow__line">
              {[place.category ?? t('Local'), place.rating !== null ? `★ ${formatRating(place.rating)}${place.ratingCount ? ` (${place.ratingCount})` : ''}` : null, pluralize(followers, t('seguidor'), t('seguidores')), status?.short, place.distanceM !== null ? t('a {d}', { d: formatDistance(place.distanceM) }) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </button>
        <Button small variant={following ? 'quiet' : 'primary'} loading={busy} onClick={() => toggleFollow()}>
          {following ? t('Seguindo') : t('Seguir')}
        </Button>
        <div className="placerow__actions">
          <OpenInMaps className="btn btn--quiet btn--small" mode="route" lat={place.lat} lng={place.lng} label={place.name}>
            {t('Rota')}
          </OpenInMaps>
          <OpenInMaps className="btn btn--quiet btn--small" lat={place.lat} lng={place.lng} label={place.name} googleUrl={place.mapsUri}>
            {t('Mapa')}
          </OpenInMaps>
        </div>
        {problem ? <p className="field__error">{problem}</p> : null}
      </li>
    );
  }

  return (
    <li className="placerow placerow--tap" onClick={(ev) => { if (!opening && !tappedControl(ev.target)) void openPage(); }}>
      {place.photoPath ? <PlacePhoto path={place.photoPath} author={place.photoAuthor} /> : null}
      <div className="sugcard__tags">
        <span className={`tag tag--${place.source === 'ASKOUT' ? 'event' : place.source === 'GOOGLE' ? 'google' : 'osm'}`}>{sourceName(place.source)}</span>
        {place.sample ? <SampleBadge /> : null}
      </div>
      <h3 className="placerow__name">
        <button type="button" className="placerow__open" disabled={opening} onClick={() => void openPage()} aria-label={t('Abrir página de {name}', { name: place.name })}>
          {place.name}
        </button>
      </h3>
      {place.address ? <p className="placerow__line">{place.address}</p> : null}
      {place.rating !== null ? <Rating rating={place.rating} count={place.ratingCount} /> : null}
      <p className="placerow__line">
        {place.category ? `${place.category}` : t('Local')}
        {place.distanceM !== null ? ` · a ${formatDistance(place.distanceM)}` : ''}
      </p>
      {problem ? <p className="field__error">{problem}</p> : null}
      <div className="sugcard__actions">
        <Button small loading={opening} onClick={() => openPage()}>
          {t('Ver página')}
        </Button>
        <OpenInMaps className="btn btn--quiet btn--small" mode="route" lat={place.lat} lng={place.lng} label={place.name}>
          {t('Rota')}
        </OpenInMaps>
        <OpenInMaps className="btn btn--quiet btn--small" lat={place.lat} lng={place.lng} label={place.name} googleUrl={place.mapsUri}>
          {t('Mapa')}
        </OpenInMaps>
      </div>
    </li>
  );
}

type Tab = 'all' | 'events' | 'places' | 'people' | 'tags';

/** Com gostos marcados, a tela busca mais páginas até ter pelo menos isto de eventos... */
const THEME_FILL_MIN = 20;
/** ...ou até ter olhado tantos eventos do servidor. */
const THEME_FILL_MAX_SCAN = 600;

/** Sem filtro de gostos (busca por texto). */
const NO_THEMES: ReadonlySet<ThemeId> = new Set();

// ---------- Buscar em outra cidade ----------

/** Cidade escolhida na busca do Explorar: o centro dela vale no lugar da posição do aparelho. */
type SearchCity = { label: string; lat: number; lng: number };

/** Raio da busca com texto numa cidade escolhida (sem a cidade, o texto procura em qualquer distância). */
const CITY_SEARCH_KM = 30;

/** Fica enquanto a pessoa abre um resultado (evento, local, perfil) e volta; indo para outra parte do app, zera. */
let savedSearchCity: SearchCity | null = null;
if (typeof window !== 'undefined') {
  onRouteChange(() => {
    const path = window.location.pathname;
    if (path !== '/explorar' && !path.startsWith('/bares/') && !path.startsWith('/eventos/') && !path.startsWith('/u/')) {
      savedSearchCity = null;
      savedExplore = null;
    }
  });
}

/**
 * O que a tela do Explorar mostrava (texto, filtros, aba e resultados), guardado ao sair para um resultado.
 * Volta igual só quando a pessoa volta para a mesma entrada do histórico (botão voltar); abrir o Explorar de novo pelo menu começa do zero.
 */
type ExploreSnapshot = {
  index: number;
  query: string;
  range: RangeId;
  kind: EventKind | null;
  free: boolean;
  hot: boolean;
  near: boolean;
  themes: ThemeId[];
  radiusKm: number;
  tab: Tab;
  googleFor: string | null;
  widenedFor: { q: string; removed: string[] } | null;
  autoNote: { themes: boolean; radiusKm: number } | null;
  raw: ExploreResult | null | undefined;
  more: { events: ExploreEvent[]; hasMore: boolean | undefined };
};
let savedExplore: ExploreSnapshot | null = null;
function takeSavedExplore(): ExploreSnapshot | null {
  const saved = savedExplore;
  return saved && saved.index === currentHistoryIndex() ? saved : null;
}

// ---------- Tela ----------

/** "Quando" em roleta, como a de horário do iPhone: gira até a opção e confirma em Aplicar. */
function WhenWheel({ initial, onApply }: { initial: RangeId | 'hot'; onApply: (id: RangeId | 'hot') => void }) {
  const [draft, setDraft] = useState<RangeId | 'hot'>(initial);
  const options = useMemo(() => [...RANGES, { id: 'hot' as const, label: t('Bombando') }], []);
  return (
    <div className="rollsheet">
      <WheelPicker options={options} value={draft} onChange={setDraft} label={t('Quando')} />
      <Button full onClick={() => onApply(draft)}>
        {t('Aplicar')}
      </Button>
    </div>
  );
}

export function ExploreScreen() {
  useTitle(t('Explorar'));
  const initialQuery = useSearch().get('q') ?? '';
  // Voltou de um evento, local ou perfil aberto daqui: tudo como estava (busca, filtros, aba, resultados e rolagem).
  const [restored] = useState(takeSavedExplore);
  const myIndex = useRef(currentHistoryIndex());
  const [query, setQuery] = useState(restored?.query ?? initialQuery.slice(0, 80));
  const [range, setRange] = useState<RangeId>(restored?.range ?? DEFAULT_RANGE);
  const [kind, setKind] = useState<EventKind | null>(restored?.kind ?? null);
  useEventTypes();
  const [free, setFree] = useState(restored?.free ?? false);
  const [hot, setHot] = useState(restored?.hot ?? false);
  // "Perto de mim" (palavra "perto", atalho ou refinar): raio curto, que vale também para a busca com texto.
  const [near, setNear] = useState(restored?.near ?? false);
  const me = useUser();
  const visitorMode = useIsVisitor();
  const [focused, setFocused] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [recent, setRecent] = useState<string[]>(() => readRecent(safeStorage(), me.id));
  function commitSearch(term: string) {
    setRecent((current) => {
      const next = addRecent(current, term);
      saveRecent(safeStorage(), me.id, next);
      return next;
    });
  }
  function forgetSearch(term?: string) {
    setRecent((current) => {
      const next = term === undefined ? [] : removeRecent(current, term);
      saveRecent(safeStorage(), me.id, next);
      return next;
    });
  }
  const allThemes = useThemes();
  // Os gostos escolhidos no começo não filtram a lista: só fazem os eventos deles aparecerem antes no mesmo dia.
  // O filtro de tema começa vazio e só vale o que a pessoa marcar aqui.
  const liked = useMemo(() => themeFilter(userThemes(safeStorage(), me)), [me]);
  const [themes, setThemes] = useState<ReadonlySet<ThemeId>>(() => new Set(restored?.themes ?? []));
  const [radiusKm, setRadiusKm] = useState(restored?.radiusKm ?? RADIUS_DEFAULT_KM);
  const [sheet, setSheet] = useState<'range' | 'kind' | 'categories' | 'city' | null>(null);
  const [tab, setTab] = useState<Tab>(restored?.tab ?? 'all');
  const inputRef = useRef<HTMLInputElement>(null);

  const where = useCurrentPosition();
  // "Buscar em outra cidade": troca o centro da busca pelo da cidade escolhida.
  const [searchCity, setSearchCityState] = useState<SearchCity | null>(savedSearchCity);
  function setSearchCity(next: SearchCity | null) {
    savedSearchCity = next;
    setSearchCityState(next);
  }
  const [cityText, setCityText] = useState('');
  // Palavras que viram filtro ("samba hoje" → "samba" + Hoje): saem do campo e viram etiqueta com ×.
  function applyWordFilters(filters: SearchFilters) {
    if (filters.range) {
      setRange(filters.range);
      setHot(false);
    }
    if (filters.free) setFree(true);
    if (filters.near && where.position) setNear(true);
  }
  function typeQuery(value: string, complete = false) {
    const parsed = parseSearch(value, complete);
    if (Object.keys(parsed.filters).length > 0) applyWordFilters(parsed.filters);
    setQuery(parsed.text);
  }
  // Parou de digitar com a palavra no fim ("samba hoje"): vira filtro do mesmo jeito.
  const settled = useDebounced(query, 900);
  useEffect(() => {
    if (settled !== query) return;
    const parsed = parseSearch(settled, true);
    if (Object.keys(parsed.filters).length === 0) return;
    applyWordFilters(parsed.filters);
    setQuery(parsed.text);
    // Só quando o texto parado muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  const debounced = useDebounced(query, 300);
  const q = effectiveQuery(debounced);
  // Ainda digitando: a busca de verdade sai quando a pessoa para por um instante.
  const typing = effectiveQuery(query) !== '' && effectiveQuery(query) !== q;
  const position = searchCity ? { lat: searchCity.lat, lng: searchCity.lng } : where.position;
  const waiting = !searchCity && where.status === 'asking';
  // Na cidade escolhida, o texto também fica dentro dela (raio da cidade, ou o "Perto de mim"/raio que a pessoa mexeu).
  const textRadiusKm = near ? NEAR_KM : radiusKm !== RADIUS_DEFAULT_KM ? radiusKm : CITY_SEARCH_KM;
  const searchRadius = (text: string): number | undefined =>
    !position ? undefined : !text ? (near ? NEAR_KM : radiusKm) : searchCity ? textRadiusKm : near ? NEAR_KM : undefined;
  const searchArea = (text: string): true | undefined => (text && (near || searchCity) ? true : undefined);

  // "Procurar no Google": vale só para o texto em que a pessoa pediu; mudou o texto, volta à busca normal.
  const [googleFor, setGoogleFor] = useState<string | null>(restored?.googleFor ?? null);
  const google = q !== '' && googleFor === q;
  const result = useAsync<ExploreResult | null>(async () => {
    if (waiting) return null;
    const { from, to } = rangeFor(range, new Date());
    return api.explore({
      q: q || undefined,
      google: google || undefined,
      lat: position?.lat,
      lng: position?.lng,
      // Sem texto vale o raio escolhido (padrão 100 km). Busca por nome ou # procura em qualquer distância, a não ser com "Perto de mim" ou outra cidade.
      radiusKm: searchRadius(q),
      area: searchArea(q),
      anyDate: q && range === DEFAULT_RANGE ? true : undefined,
      from: from.toISOString(),
      to: to.toISOString(),
      kind: kind ?? undefined,
      free,
      hot,
    });
  }, [q, google, range, kind, free, hot, near, radiusKm, position?.lat, position?.lng, waiting, searchCity], restored?.raw ?? undefined);

  const raw = result.data;
  // "Carregar mais" ao rolar: páginas seguintes dos eventos, somadas à primeira (que vem do useAsync acima).
  const [more, setMore] = useState<{ events: ExploreEvent[]; hasMore: boolean | undefined; loading: boolean }>(() =>
    restored?.raw ? { ...restored.more, loading: false } : { events: [], hasMore: undefined, loading: false },
  );
  const keptMore = useRef(restored?.raw ? restored.raw : undefined);
  useEffect(() => {
    // Primeira lista ao voltar é a guardada: mantém as páginas que já tinham sido carregadas.
    if (keptMore.current !== undefined && keptMore.current === raw) return;
    keptMore.current = undefined;
    setMore({ events: [], hasMore: undefined, loading: false });
  }, [raw]);
  // Posição na lista do servidor: conta só os eventos de locais (os de pessoas vêm junto em cada página, por fora da contagem).
  const serverCount = [...(raw?.events ?? []), ...more.events].filter((e) => !e.author).length;
  const canLoadMore = !!raw && !hot && (more.hasMore ?? raw.hasMore) === true;
  const loadMore = useCallback(async () => {
    if (!raw || more.loading) return;
    setMore((m) => ({ ...m, loading: true }));
    try {
      const { from, to } = rangeFor(range, new Date());
      const page = await api.explore({
        q: q || undefined,
        lat: position?.lat,
        lng: position?.lng,
        radiusKm: searchRadius(q),
        area: searchArea(q),
        anyDate: q && range === DEFAULT_RANGE ? true : undefined,
        from: from.toISOString(),
        to: to.toISOString(),
        kind: kind ?? undefined,
        free,
        offset: serverCount,
      });
      setMore((m) => ({ events: [...m.events, ...page.events.filter((e) => !m.events.some((x) => x.id === e.id) && !raw.events.some((x) => x.id === e.id))], hasMore: page.hasMore === true, loading: false }));
    } catch {
      setMore((m) => ({ ...m, hasMore: false, loading: false }));
    }
  }, [raw, more.loading, range, q, position?.lat, position?.lng, radiusKm, near, kind, free, serverCount, searchCity]);
  // Quando o fim da lista chega perto da tela, busca a próxima página.
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !canLoadMore || more.loading || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void loadMore();
    }, { rootMargin: '600px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [canLoadMore, more.loading, loadMore, serverCount]);
  // Tema é filtro de tela: a API devolve tudo e aqui fica só o que é dos gostos escolhidos. Quem digitou uma busca
  // quer o que digitou, de qualquer tipo: os gostos só filtram a lista sem busca.
  const themeFilterNow = q === '' ? themes : NO_THEMES;
  const data = useMemo(
    () =>
      raw
        ? {
            ...raw,
            events: liveFirst(tastesFirst(filterByThemes([...raw.events, ...more.events], themeFilterNow, themesOfEvent), q === '' ? liked : NO_THEMES, themesOfEvent), new Date()),
            places: filterByThemes(raw.places, themeFilterNow, (p) => themesOfCategory(p.category)),
          }
        : raw,
    [raw, more.events, themeFilterNow, liked, q],
  );
  // Os gostos filtram aqui uma página de 40 eventos do servidor: sobrando poucos, já busca as próximas páginas sozinho
  // (antes a lista parava em 2 ou 3 eventos, ou aparecia vazia, mesmo com muitos outros dos gostos mais adiante).
  const filling = !!data && themeFilterNow.size > 0 && canLoadMore && data.events.length < THEME_FILL_MIN && serverCount < THEME_FILL_MAX_SCAN;
  useEffect(() => {
    if (filling && !more.loading) void loadMore();
  }, [filling, more.loading, loadMore]);
  const now = useMemo(() => new Date(), [data]);
  const searching = q !== '';
  const filters = activeFilterCount({ range, kind, free, radiusKm, hot }) + (themeFilterNow.size > 0 ? 1 : 0) + (near ? 1 : 0);

  function toggleTheme(id: ThemeId) {
    setThemes((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearFilters() {
    setThemes(new Set());
    setRange(DEFAULT_RANGE);
    setKind(null);
    setFree(false);
    setHot(false);
    setNear(false);
    setRadiusKm(RADIUS_DEFAULT_KM);
  }

  function pickShortcut(sc: Shortcut) {
    if (sc === 'tonight') {
      setRange('tonight');
      setHot(false);
    } else if (sc === 'weekend') {
      setRange('weekend');
      setHot(false);
    } else if (sc === 'free') setFree(true);
    else if (sc === 'near') setNear(true);
    else setHot(true);
    inputRef.current?.blur();
  }

  function applyPlan(choice: PlanChoice) {
    setRange(choice.range);
    setHot(false);
    setKind(choice.kind);
    setNear(choice.near && position !== undefined);
  }

  // Busca sem nada: tira os filtros sozinha (período, grátis, perto, tipo) e avisa o que tirou. Uma vez por texto.
  const [widenedFor, setWidenedFor] = useState<{ q: string; removed: string[] } | null>(restored?.widenedFor ?? null);

  function searchTag(tag: string) {
    setQuery(`#${tag}`);
    setTab('events');
    inputRef.current?.focus();
  }

  // Abriu sem nada nesta semana: procura sozinho o primeiro filtro mais amplo que tenha evento e já deixa selecionado (uma vez só, e só se a pessoa ainda não mexeu em nada).
  const autoTried = useRef(restored !== null);
  const alive = useRef(true);
  const [autoNote, setAutoNote] = useState<{ themes: boolean; radiusKm: number } | null>(restored?.autoNote ?? null);
  // Enquanto procura um período mais amplo, a tela segue "buscando" em vez de piscar o vazio antes da troca.
  // 'found': achou e trocou os filtros; segue buscando até o resultado novo chegar (o antigo, vazio, ainda está em `raw`).
  const [widening, setWidening] = useState<false | 'searching' | 'found'>(false);
  const staleRaw = useRef<ExploreResult | null | undefined>(undefined);
  const untouched = q === '' && range === DEFAULT_RANGE && kind === null && !free && !hot && !near && radiusKm === RADIUS_DEFAULT_KM;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Guarda o que está na tela; ao sair, fica para o "voltar" desta mesma entrada do histórico.
  const snapshot = useRef<ExploreSnapshot | null>(null);
  snapshot.current = {
    index: myIndex.current,
    query,
    range,
    kind,
    free,
    hot,
    near,
    themes: [...themes],
    radiusKm,
    tab,
    googleFor,
    widenedFor,
    autoNote,
    raw: result.loading ? undefined : raw,
    more: { events: more.events, hasMore: more.hasMore },
  };
  useEffect(
    () => () => {
      savedExplore = snapshot.current;
    },
    [],
  );
  useEffect(() => {
    if (autoTried.current || waiting || result.loading || !raw) return;
    autoTried.current = true;
    // Tem mais páginas: os eventos dos gostos podem estar nelas (a tela já vai buscá-las), então não troca o período.
    if (!untouched || raw.hasMore || filterByThemes(raw.events, themes, themesOfEvent).length > 0) return;
    setWidening('searching');
    void (async () => {
      for (const step of widenSteps({ hasThemes: themes.size > 0, located: position !== undefined })) {
        const { from, to } = rangeFor(step.range, new Date());
        try {
          const r = await api.explore({
            lat: position?.lat,
            lng: position?.lng,
            radiusKm: position ? step.radiusKm : undefined,
            from: from.toISOString(),
            to: to.toISOString(),
            free: false,
            hot: false,
          });
          if (!alive.current) return;
          const events = step.clearThemes ? r.events : filterByThemes(r.events, themes, themesOfEvent);
          if (events.length > 0) {
            staleRaw.current = raw;
            setWidening('found');
            if (step.clearThemes) setThemes(new Set());
            if (step.radiusKm !== RADIUS_DEFAULT_KM) setRadiusKm(step.radiusKm);
            setRange(step.range);
            setAutoNote({ themes: step.clearThemes, radiusKm: step.radiusKm });
            return;
          }
        } catch {
          if (alive.current) setWidening(false);
          return;
        }
      }
      if (alive.current) setWidening(false);
    })();
    // Roda uma vez, quando o primeiro resultado chega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, waiting, result.loading]);
  useEffect(() => {
    if (widening === 'found' && !result.loading && (raw !== staleRaw.current || result.error)) setWidening(false);
  }, [widening, result.loading, raw]);
  // Primeiro desenho com o vazio de hoje, antes de o efeito acima começar a procurar: já conta como buscando.
  const autoPending =
    !autoTried.current && !waiting && !result.loading && !!raw && untouched && !raw.hasMore && filterByThemes(raw.events, themes, themesOfEvent).length === 0;
  const busy = waiting || result.loading || widening !== false || autoPending || (filling && data?.events.length === 0);

  const hasResults = data !== undefined && data !== null && data.events.length + data.places.length + data.people.length > 0;
  // Buscou, achou e ficou na tela: entra nas recentes (sem salvar cada letra digitada).
  useEffect(() => {
    if (q === '' || !hasResults) return;
    const timer = setTimeout(() => commitSearch(q), 1500);
    return () => clearTimeout(timer);
    // commitSearch só usa o setter e o id do usuário.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, hasResults]);
  const suggestions = buildSuggestions({ tags: raw?.tags ?? [], places: raw?.places ?? [], recent });
  const showPanel = focused && query.trim() === '';
  const showSuggest = focused && !visitorMode && effectiveQuery(query) !== '';
  function pick(term: string) {
    clearTimeout(blurTimer.current);
    setQuery(term);
    setFocused(false);
    commitSearch(term);
  }

  const counts = data ? { events: data.events.length, places: data.places.length, people: data.people.length, tags: data.tags.length } : null;
  const tabs: { id: Tab; label: string; n: number | null }[] = [
    { id: 'all', label: t('Tudo'), n: null },
    { id: 'events', label: t('Eventos'), n: counts?.events ?? null },
    { id: 'places', label: t('Locais'), n: counts?.places ?? null },
    { id: 'people', label: t('Pessoas'), n: counts?.people ?? null },
    { id: 'tags', label: '#', n: counts?.tags ?? null },
  ];
  const show = (section: Exclude<Tab, 'all'>) => tab === 'all' || tab === section;
  // Busca por nome sem o local certo: a pessoa pede para procurar também no Google (pago, só quando ela pede ou nada perto combina).
  const googlePrompt =
    data?.canSearchGoogle && !google ? (
      <p className="placesearch__google">
        <span>{data.places.length > 0 ? t('Não é nenhum desses?') : t('Não achou?')}</span>
        <button type="button" className="linkbtn" disabled={result.loading} onClick={() => setGoogleFor(q)}>
          {t('Procurar no Google')}
        </button>
      </p>
    ) : null;
  const nothing = data && data.events.length + data.places.length + data.people.length + data.tags.length === 0;
  const narrowed = range !== DEFAULT_RANGE || free || near || kind !== null || hot;
  useEffect(() => {
    if (!searching || !nothing || !narrowed || result.loading || widenedFor?.q === q) return;
    const removed = [
      ...(hot ? [t('Bombando')] : range !== DEFAULT_RANGE ? [rangeLabel(range)] : []),
      ...(near ? [t('Perto de mim')] : []),
      ...(free ? [t('Grátis')] : []),
      ...(kind ? [kindLabel(kind)] : []),
    ];
    setWidenedFor({ q, removed });
    setRange(DEFAULT_RANGE);
    setHot(false);
    setNear(false);
    setFree(false);
    setKind(null);
    // Só quando chega um resultado vazio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, nothing, narrowed, result.loading, q]);

  return (
    <>
    <EndGlow />
    {/* Puxar para baixo no topo busca a lista de novo (com os mesmos filtros). */}
    <PullRefresh
      onRefresh={async () => {
        result.reload();
        await new Promise((resolve) => setTimeout(resolve, 700));
      }}
    >
    {/* No celular é transparente (display: contents); no computador vira a coluna larga do Explorar. */}
    <div className="explore">
      {/* Sem título visível: a aba do rodapé já diz que é o Explorar. */}
      <h1 className="visually-hidden">{t('Explorar')}</h1>

      {/* Busca sempre no topo: fica presa logo abaixo da barra do app enquanto a lista rola. */}
      <div className="explore__sticky">
        <ExploreSearch
          id="busca"
          inputRef={inputRef}
          value={query}
          onChange={(value) => typeQuery(value)}
          onSubmit={(value) => {
            const parsed = parseSearch(value, true);
            applyWordFilters(parsed.filters);
            setQuery(parsed.text);
            if (effectiveQuery(parsed.text)) commitSearch(parsed.text);
          }}
          onFocus={() => {
            clearTimeout(blurTimer.current);
            setFocused(true);
          }}
          onBlur={() => {
            // No iOS o campo perde o foco antes do toque valer: o painel espera um instante para o item receber o clique.
            blurTimer.current = setTimeout(() => setFocused(false), 200);
          }}
          busy={typing || (searching && result.loading)}
        />

        {showPanel ? (
          // onPointerDown evita que o campo perca o foco (e o painel suma) antes do toque valer.
          <div className="searchpanel" onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onTouchStart={(event) => { if (event.target === event.currentTarget) event.preventDefault(); }}>
            <SearchShortcuts onPick={pickShortcut} located={position !== undefined} />
            {recent.length > 0 ? (
              <section aria-label={t('Buscas recentes')}>
                <div className="searchpanel__head">
                  <h2 className="searchpanel__h">{t('Recentes')}</h2>
                  <button type="button" className="searchpanel__clear" onClick={() => forgetSearch()}>
                    {t('Limpar')}
                  </button>
                </div>
                <ul className="searchpanel__list">
                  {recent.map((term) => (
                    <li key={term} className="searchpanel__row">
                      <button type="button" className="searchpanel__item" onClick={() => pick(term)}>
                        <ClockIcon />
                        <span>{term}</span>
                      </button>
                      <button type="button" className="searchpanel__x" aria-label={t('Apagar a busca {term}', { term })} onClick={() => forgetSearch(term)}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {suggestions.length > 0 ? (
              <section aria-label={t('Sugestões')}>
                <h2 className="searchpanel__h">{t('Sugestões')}</h2>
                <ul className="tagchips">
                  {suggestions.map((s) => (
                    <li key={s.term}>
                      <button
                        type="button"
                        className="fchip"
                        onClick={() => {
                          const place = s.place;
                          // Local sugerido: vai direto para a página dele, sem passar pela lista da busca.
                          if (place) {
                            inputRef.current?.blur();
                            void openPlacePage(place).catch(() => pick(s.term));
                          } else pick(s.term);
                        }}
                      >
                        {s.term}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
        {showSuggest ? (
          <div onPointerDown={(event) => event.preventDefault()}>
            <SearchSuggestions query={query} position={position} onTag={(tag) => searchTag(tag)} />
          </div>
        ) : null}
      </div>
      <ExploreViews current="list" />

      {/* Três filtros na mesma linha: Onde? (já vem em "Perto de você"), Quando? e Categorias. */}
      <div className="explore__bar" role="group" aria-label={t('Filtros')}>
        <button
          type="button"
          className={`fchip${searchCity ? ' fchip--on' : ''}`}
          aria-haspopup="dialog"
          onClick={() => {
            setCityText('');
            setSheet('city');
          }}
        >
          <span className="explore__barlabel">{searchCity ? t('Em {city}', { city: searchCity.label }) : position ? t('Perto de você') : t('Onde?')}</span> <span aria-hidden="true">▾</span>
        </button>
        <button type="button" className={`fchip${hot || range !== DEFAULT_RANGE ? ' fchip--on' : ''}`} aria-haspopup="dialog" onClick={() => setSheet('range')}>
          <span className="explore__barlabel">{hot ? t('Bombando') : range !== DEFAULT_RANGE ? rangeLabel(range) : t('Quando?')}</span> <span aria-hidden="true">▾</span>
        </button>
        <button type="button" className={`fchip${themes.size > 0 || kind || free ? ' fchip--on' : ''}`} aria-haspopup="dialog" onClick={() => setSheet('categories')}>
          <span className="explore__barlabel">{themes.size + (kind ? 1 : 0) + (free ? 1 : 0) > 0 ? `${t('Categorias')} (${themes.size + (kind ? 1 : 0) + (free ? 1 : 0)})` : t('Categorias')}</span> <span aria-hidden="true">▾</span>
        </button>
      </div>

      {!searching && untouched && themes.size === 0 ? <PlanCard located={position !== undefined} onDone={applyPlan} /> : null}

      {searching ? (
        <RefineChips
          state={{ range, defaultRange: DEFAULT_RANGE, free, near, kind, hot, located: position !== undefined }}
          onChange={(patch) => {
            if (patch.range !== undefined) setRange(patch.range);
            if (patch.free !== undefined) setFree(patch.free);
            if (patch.near !== undefined) setNear(patch.near);
            if (patch.kind !== undefined) setKind(patch.kind);
            if (patch.hot !== undefined) setHot(patch.hot);
            setWidenedFor(null);
          }}
          onMore={() => setSheet('kind')}
        />
      ) : null}

      {!searchCity && (where.status === 'denied' || where.status === 'unavailable') ? (
        <p className="muted explore__note">
          {where.status === 'denied'
            ? t('Sem a sua localização não dá para mostrar o que está perto. Os eventos aparecem sem distância; libere a localização nas configurações do navegador.')
            : t('Não foi possível pegar a sua localização. Os eventos aparecem sem distância.')}
        </p>
      ) : null}

      {searching ? (
        <div className="segtabs" role="tablist" aria-label={t('Resultados')}>
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="segtabs__tab" onClick={() => setTab(t.id)}>
              {t.label}
              {t.n !== null ? <span className="segtabs__n">{t.n}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {busy ? <Loading shape="tiles" label={waiting ? t('Buscando a sua localização') : t('Buscando')} /> : null}
      {!waiting && result.error ? <ErrorState message={result.error.message} onRetry={result.reload} /> : null}

      {!busy && data ? (
        <>
          {!searching ? (
            data.events.length === 0 ? (
              <>
              <EmptyState
                title={hot ? t('Nada bombando agora') : t('Nenhum evento por aqui')}
                action={
                  filters > 0 || range !== 'any' ? (
                    <Button small variant="secondary" onClick={() => (filters > 0 ? clearFilters() : setRange('any'))}>
                      {filters > 0 ? t('Limpar filtros') : t('Ver os próximos 30 dias')}
                    </Button>
                  ) : undefined
                }
              >
                {hot
                  ? (data.located ? t('Nenhum evento acontecendo agora tem {n} ou mais pessoas confirmadas a até {km} km.', { n: HOT_MIN_GOING, km: data.radiusKm }) : t('Nenhum evento acontecendo agora tem {n} ou mais pessoas confirmadas.', { n: HOT_MIN_GOING }))
                  : (data.located ? t('Ainda não há eventos cadastrados a até {km} km neste período. Busque por um local, uma pessoa ou uma #.', { km: data.radiusKm }) : t('Ainda não há eventos cadastrados neste período. Busque por um local, uma pessoa ou uma #.'))}
              </EmptyState>
              {/* Nada na região: sugere criar um evento privado com os amigos. */}
              {!hot && filters === 0 ? <PrivateEventHint /> : null}
              </>
            ) : (
              <>
                {autoNote !== null && radiusKm === autoNote.radiusKm && themes.size === 0 ? (
                  <p className="muted explore__auto" role="status">
                    {autoNote.radiusKm !== RADIUS_DEFAULT_KM ? t('Nada por perto. Mostrando eventos em até {km} km.', { km: autoNote.radiusKm }) : t('Nada dos gostos marcados. Mostrando todos os tipos.')}
                  </p>
                ) : null}
                <p className="muted explore__count" aria-live="polite">
                  {pluralize(data.events.length, t('evento'), t('eventos'))} {hot ? t('bombando agora') : data.located ? t('a até {km} km', { km: data.radiusKm }) : t('no período')}
                </p>
                <ul className="evgrid">
                  {data.events.map((e) => (
                    <EventCard key={e.id} event={e} now={now} />
                  ))}
                </ul>
                {canLoadMore ? (
                  <div ref={sentinel} className="explore__more" aria-live="polite">
                    {more.loading ? <span className="muted">{t('Carregando mais…')}</span> : <Button small variant="secondary" onClick={() => void loadMore()}>{t('Ver mais eventos')}</Button>}
                  </div>
                ) : null}
              </>
            )
          ) : nothing ? (
            <EmptyState
              title={t('Nada encontrado')}
              action={
                <Button small variant="secondary" onClick={() => navigate('/descobrir')}>
                  {t('Descobrir um lugar')}
                </Button>
              }
            >
              {q.startsWith('#')
                ? t('Nenhum evento com essa #.')
                : widenedFor?.q === q
                  ? t('Nem tirando os filtros apareceu algo. Tente outra palavra ou só o nome do lugar.')
                  : t('Tente outra palavra ou só o nome do lugar.')}
              {googlePrompt}
            </EmptyState>
          ) : (
            <div className="results">
              {widenedFor?.q === q && widenedFor.removed.length > 0 ? (
                <p className="muted explore__auto" role="status">
                  {t('Nada com {filters}. Mostrando sem esses filtros.', { filters: widenedFor.removed.join(', ') })}
                </p>
              ) : null}
              {show('tags') && data.tags.length > 0 ? (
                <section aria-label={t('Hashtags')}>
                  <h2 className="results__h">{t('Hashtags')}</h2>
                  <ul className="tagchips">
                    {data.tags.map((t) => (
                      <li key={t.tag}>
                        <button type="button" className="fchip" onClick={() => searchTag(t.tag)}>
                          #{t.tag} <span className="segtabs__n">{t.count}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {show('events') && data.events.length > 0 ? (
                <section aria-label={t('Eventos')}>
                  <h2 className="results__h">{t('Eventos')}</h2>
                  <ul className="evgrid">
                    {data.events.map((e) => (
                      <EventCard key={e.id} event={e} now={now} />
                    ))}
                  </ul>
                  {canLoadMore ? (
                    <div ref={sentinel} className="explore__more" aria-live="polite">
                    {more.loading ? <span className="muted">{t('Carregando mais…')}</span> : <Button small variant="secondary" onClick={() => void loadMore()}>{t('Ver mais eventos')}</Button>}
                    </div>
                  ) : null}
                </section>
              ) : null}
              {show('places') && data.places.length > 0 ? (
                <section aria-label={t('Locais')}>
                  <h2 className="results__h">{t('Locais')}</h2>
                  <ul className="placelist">
                    {data.places.map((p) => (
                      <PlaceRow key={p.key} place={p} />
                    ))}
                  </ul>
                </section>
              ) : null}
              {show('places') ? googlePrompt : null}
              {show('places') && data.googlePaused && !data.places.some((p) => p.source === 'GOOGLE') ? <p className="muted">{t('A busca no Google atingiu o limite de hoje. Mostrando só o AskouT e o OpenStreetMap.')}</p> : null}
              {show('places') && !data.placesAvailable ? <p className="muted">{t('A fonte de locais de fora não respondeu agora. Os locais do AskouT aparecem normalmente.')}</p> : null}
              {show('people') && data.people.length > 0 ? (
                <section aria-label={t('Pessoas')}>
                  <h2 className="results__h">{t('Pessoas')}</h2>
                  <ul className="list">
                    {data.people.map((profile) => (
                      <PersonRow key={profile.userId} profile={profile} />
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          )}
        </>
      ) : null}

      {sheet === 'range' ? (
        <Sheet title={t('Quando')} onClose={() => setSheet(null)}>
          <WhenWheel
            initial={hot ? 'hot' : range}
            onApply={(id) => {
              if (id === 'hot') setHot(true);
              else {
                setRange(id);
                setHot(false);
              }
              setSheet(null);
            }}
          />
        </Sheet>
      ) : null}

      {sheet === 'kind' ? (
        <Sheet title={t('Tipo de evento')} onClose={() => setSheet(null)}>
          <ul className="optlist">
            <li>
              <button
                type="button"
                className="optlist__item"
                aria-pressed={kind === null}
                onClick={() => {
                  setKind(null);
                  setSheet(null);
                }}
              >
                {t('Todos os tipos')}
              </button>
            </li>
            {KINDS.map((k) => (
              <li key={k.id}>
                <button
                  type="button"
                  className="optlist__item"
                  aria-pressed={kind === k.id}
                  onClick={() => {
                    setKind(k.id);
                    setSheet(null);
                  }}
                >
                  {k.label}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}

      {sheet === 'city' ? (
        <Sheet title={t('Buscar em outra cidade')} onClose={() => setSheet(null)}>
          <CityPicker
            value={cityText}
            onChange={setCityText}
            emptyHint={t('Ainda não temos locais nessa cidade.')}
            onPick={(c) => {
              if (c.lat === undefined || c.lng === undefined) return;
              setSearchCity({ label: cityLabel(c), lat: c.lat, lng: c.lng });
              setNear(false);
              setSheet(null);
            }}
          />
          {position ? (
            <label className="radius" htmlFor="raio">
              <span className="radius__value">Raio: {near ? NEAR_KM : radiusKm} km</span>
              <input
                id="raio"
                type="range"
                min={RADIUS_MIN_KM}
                max={RADIUS_MAX_KM}
                step={1}
                value={near ? NEAR_KM : radiusKm}
                onChange={(e) => {
                  setNear(false);
                  setRadiusKm(Number(e.target.value));
                }}
              />
              <span className="radius__scale">
                <span>{RADIUS_MIN_KM} km</span>
                <span>{RADIUS_MAX_KM} km</span>
              </span>
            </label>
          ) : null}
          {searchCity && where.position ? (
            <Button
              full
              variant="secondary"
              onClick={() => {
                setSearchCity(null);
                setSheet(null);
              }}
            >
              <LocationIcon /> {t('Buscar perto de você')}
            </Button>
          ) : null}
        </Sheet>
      ) : null}
      {sheet === 'categories' ? (
        <Sheet title={t('Categorias')} onClose={() => setSheet(null)}>
          <div className="catsheet">
            <label className="catsheet__field" htmlFor="cat-theme">
              <span className="catsheet__title">{t('Categoria')}</span>
              <select
                id="cat-theme"
                className="field__input"
                value={[...themes][0] ?? ''}
                onChange={(e) => setThemes(e.target.value === '' ? new Set() : new Set([e.target.value as ThemeId]))}
              >
                <option value="">{t('Todas as categorias')}</option>
                {allThemes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="catsheet__field" htmlFor="cat-kind">
              <span className="catsheet__title">{t('Tipo de evento')}</span>
              <select id="cat-kind" className="field__input" value={kind ?? ''} onChange={(e) => setKind(e.target.value === '' ? null : (e.target.value as EventKind))}>
                <option value="">{t('Todos os tipos')}</option>
                {KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="catsheet__title">{t('Preço')}</span>
            <div className="catsheet__chips">
              <button type="button" className="fchip" aria-pressed={free} onClick={() => setFree((v) => !v)}>
                {t('Grátis')}
              </button>
            </div>
            <div className="catsheet__actions">
              <Button
                variant="secondary"
                onClick={() => {
                  setThemes(new Set());
                  setKind(null);
                  setFree(false);
                }}
              >
                {t('Limpar')}
              </Button>
              <Button onClick={() => setSheet(null)}>{t('Aplicar')}</Button>
            </div>
          </div>
        </Sheet>
      ) : null}
    </div>
    </PullRefresh>
    </>
  );
}
