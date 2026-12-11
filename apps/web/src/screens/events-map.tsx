import { OpenInMaps } from '../components/open-in-maps.tsx';
import { lazyWithReload } from '../lib/chunk-reload.ts';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ExploreViews, switchView } from '../components/explore-views.tsx';
import { ExploreSearch } from '../components/explore-search.tsx';
import { VenueLink } from '../components/venue-link.tsx';
import { VenueLogo } from '../components/venue-logo.tsx';
import { Button, EmptyState } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced, useTitle } from '../hooks.ts';
import { kindLabel, safeImage } from '../lib/explore.ts';
import { distanceMeters, formatDistance } from '../lib/flash.ts';
import { eventsByPlace } from '../lib/map-pins.ts';
import { liveEvents, timeRange } from '../lib/live-events.ts';
import { Rating } from '../components/suggestions.tsx';
import { toApiError } from '../lib/errors.ts';
import type { ExploreEvent, ExplorePlace } from '../lib/types.ts';
import type { OpenNowItem } from '../lib/discovery.ts';
import { Link, navigate, useSearch } from '../router.tsx';
import { matchesWords } from '../lib/search-words.ts';
import { useCurrentPosition } from './explore.tsx';
import { BackIcon, BoltIcon, CalendarIcon, FilterIcon, LocationIcon, MinusIcon, PlusIcon, RouteIcon, SearchIcon } from '../components/icons.tsx';
import type { MapView } from '../components/map-engine.ts';
import { t } from '../lib/i18n/index.ts';
import { trackSponsoredOpen, useSponsoredView } from '../components/sponsored-view.tsx';
import { Sheet } from '../components/agenda.tsx';
import { CityPicker } from '../components/city-picker.tsx';
import { cityLabel } from '../lib/discovery.ts';

const EventsMap = lazyWithReload(() => import('../components/events-map.tsx'));

const RADIUS_KM = 30;
const PLACES_RADIUS_KM = 10;
/** Limites do raio aceito pela API do Explorar. */
const MIN_AREA_KM = 1;
const MAX_AREA_KM = 100;
/** Área buscada ao escolher outra cidade no mapa (o mapa se enquadra nos locais achados). */
const CITY_AREA_KM = 15;

type Mode = 'places' | 'events' | 'open';

const ONLY_EVENTS_KEY = 'askout.map.onlyEvents';
function readOnlyWithEvents(): boolean {
  try {
    return window.localStorage.getItem(ONLY_EVENTS_KEY) === '1';
  } catch {
    return false;
  }
}
function saveOnlyWithEvents(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(ONLY_EVENTS_KEY, '1');
    else window.localStorage.removeItem(ONLY_EVENTS_KEY);
  } catch {
    // sem armazenamento: vale só nesta visita
  }
}

/** Área escolhida com "Pesquisar nesta área": centro e raio da parte visível do mapa. */
interface Area {
  lat: number;
  lng: number;
  radiusKm: number;
}

function toArea(view: MapView): Area {
  const radiusKm = Math.min(MAX_AREA_KM, Math.max(MIN_AREA_KM, Math.round(view.radiusKm * 10) / 10));
  return { lat: view.center.lat, lng: view.center.lng, radiusKm };
}

/**
 * O mapa saiu da área já buscada? Mesmo critério do Google Maps: arrastou para longe,
 * afastou (área bem maior) ou aproximou bastante (área bem menor).
 */
function leftSearchedArea(view: MapView, searched: Area | undefined): boolean {
  if (!searched) return true;
  const offsetKm = distanceMeters(view.center, searched) / 1000;
  return offsetKm > searched.radiusKm * 0.35 || view.radiusKm > searched.radiusKm * 1.4 || view.radiusKm < searched.radiusKm * 0.4;
}

/** Quando a busca é de outra área, a distância mostrada continua sendo a partir de você. */
function distanceFromYou(from: { lat: number; lng: number } | undefined, to: { lat: number; lng: number }): number | null {
  return from ? distanceMeters(from, to) : null;
}

/** Imagem que aparece aos poucos depois de carregar, em vez de surgir de uma vez. */
function FadeImage({ className, src, onError }: { className?: string; src: string; onError: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      className={`${className ?? ''} fadeimg${loaded ? ' fadeimg--on' : ''}`.trim()}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={onError}
    />
  );
}

/** Esqueleto no formato dos cartões enquanto a primeira busca não volta: o rodapé já nasce na altura certa. */
function StripSkeleton({ mode }: { mode: Mode }) {
  return (
    <div className="evmap__strip evmap__strip--skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">{t('Carregando')}…</span>
      {[0, 1].map((i) => (
        <div key={i} className="evmap__slide" aria-hidden="true">
          {mode === 'places' ? (
            <div className="evmapcard evmapcard--place evmapcard--skeleton">
              <div className="evmapplace__row">
                <span className="evmapplace__info evskel__lines">
                  <span className="evskel evskel--line" />
                  <span className="evskel evskel--line evskel--short" />
                </span>
                <span className="evskel evskel--button evskel--quiet" />
              </div>
            </div>
          ) : (
            <div className="evmapcard evmapcard--skeleton">
              <span className="evskel evskel--cover" />
              <div className="evmapcard__bar">
                <span className="evskel evskel--line" />
                <span className="evskel evskel--line evskel--short" />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Os primeiros cartões entram um pouco depois do anterior; os de fora da tela, sem espera. */
function enterDelay(index: number): CSSProperties {
  return { animationDelay: `${Math.min(index, 3) * 50}ms` };
}

/** Toque no cartão (fora dos links e botões) destaca o cartão e leva o mapa até ele. */
function selectOnTap(id: string, onSelect: (id: string) => void) {
  return (event: MouseEvent<HTMLLIElement>) => {
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    onSelect(id);
  };
}

function MapCard({ event, selected, index, onSelect }: { event: ExploreEvent; selected: boolean; index: number; onSelect: (id: string) => void }) {
  const [failed, setFailed] = useState(false);
  const image = failed ? null : safeImage(event.imageUrl);
  return (
    <li className={`evmap__slide${selected ? ' evmap__slide--on' : ''}`} data-id={`e:${event.id}`} style={enterDelay(index)} onClick={selectOnTap(`e:${event.id}`, onSelect)}>
      <article className="evmapcard">
        <Link to={`/eventos/${encodeURIComponent(event.id)}`} className="evmapcard__link" aria-label={t('Abrir evento {title}', { title: event.title })}>
          <span className={`evmapcard__cover evcover--${event.kind.toLowerCase()}`}>
            {image ? <FadeImage src={image} onError={() => setFailed(true)} /> : null}
            <span className="evmapcard__shade" />
            <strong className="evmapcard__title">{event.title}</strong>
          </span>
        </Link>
        <div className="evmapcard__bar">
          <span className="evmapcard__venue">
            <VenueLogo name={event.venue.name} logoUrl={event.venue.logoUrl} size={32} />
            <VenueLink venueId={event.venue.id} name={event.venue.name} />
          </span>
          <span className="evmapcard__facts">
            <span>{timeRange(event.startsAt, event.endsAt)}</span>
            {event.distanceM !== null ? <span>{t('a {distance}', { distance: formatDistance(event.distanceM) })}</span> : null}
            <span>{kindLabel(event.kind)}</span>
          </span>
        </div>
      </article>
    </li>
  );
}

function PlaceCard({ place, selected, index, onSelect }: { place: ExplorePlace; selected: boolean; index: number; onSelect: (id: string) => void }) {
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const adRef = useSponsoredView<HTMLLIElement>(place.sponsored === true && place.venue !== null && place.venue !== undefined, 'EXPLORE', { venueId: place.venue?.id });

  // Local do AskouT abre direto; de fora (Google/OSM) ganha página na primeira vez.
  async function openPage() {
    setProblem(undefined);
    if (place.sponsored && place.venue) trackSponsoredOpen('EXPLORE', { venueId: place.venue.id });
    if (place.source === 'ASKOUT') {
      navigate(`/bares/${encodeURIComponent(place.key.replace(/^askout:/, ''))}`);
      return;
    }
    setOpening(true);
    try {
      const { venueId } = await api.openExternalVenue({ key: place.key, lat: place.lat, lng: place.lng });
      navigate(`/bares/${encodeURIComponent(venueId)}`);
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setOpening(false);
    }
  }

  // Capa enviada para o local (a imagem que temos baixada) primeiro; sem ela, a foto do Google.
  const cover = failed ? null : safeImage(place.venue?.coverUrl ?? null);
  const google = failed || !place.photoPath ? null : api.assetUrl(place.photoPath);
  const photo = cover ?? google;

  return (
    <li ref={adRef} className={`evmap__slide${selected ? ' evmap__slide--on' : ''}`} data-id={`p:${place.key}`} style={enterDelay(index)} onClick={selectOnTap(`p:${place.key}`, onSelect)}>
      <article className={`evmapcard evmapcard--place${photo ? ' evmapcard--photo' : ''}`}>
        {photo ? <img className="evmapplace__bg" src={photo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} /> : null}
        <div className="evmapplace__row">
          <span className="evmapplace__info">
            <button type="button" className="evmapplace__name" disabled={opening} onClick={() => void openPage()} aria-label={t('Abrir a página de {name}', { name: place.name })}>
              {place.name}
            </button>
            <span className="evmapplace__line">
              {[place.category ?? 'Local', place.distanceM !== null ? `a ${formatDistance(place.distanceM)}` : null].filter(Boolean).join(' · ')}
            </span>
            {place.rating !== null ? <Rating rating={place.rating} count={place.ratingCount} /> : null}
            {place.sponsored ? <span className="tag-sponsored">{t('Patrocinado')}</span> : null}
          </span>
          <OpenInMaps className="btn btn--quiet btn--small evmapplace__route" mode="route" lat={place.lat} lng={place.lng} label={place.name}>
            <RouteIcon />
            {t('Rota')}
          </OpenInMaps>
        </div>
        {problem ? <p className="field__error">{problem}</p> : null}
        {!cover && google && place.photoAuthor ? <span className="evmapplace__credit">{t('Foto: {author}', { author: place.photoAuthor })}</span> : null}
      </article>
    </li>
  );
}

/** Local do AskouT aberto agora, com a oferta do momento quando houver. */
function OpenCard({ item, selected, index, onSelect }: { item: OpenNowItem; selected: boolean; index: number; onSelect: (id: string) => void }) {
  const [failed, setFailed] = useState(false);
  const { venue } = item;
  const id = `o:${venue.id}`;
  const photo = failed ? null : safeImage(venue.coverUrl);
  return (
    <li className={`evmap__slide${selected ? ' evmap__slide--on' : ''}`} data-id={id} style={enterDelay(index)} onClick={selectOnTap(id, onSelect)}>
      <article className={`evmapcard evmapcard--place${photo ? ' evmapcard--photo' : ''}`}>
        {photo ? <img className="evmapplace__bg" src={photo} alt="" loading="lazy" onError={() => setFailed(true)} /> : null}
        <div className="evmapplace__row">
          <span className="evmapplace__info">
            <Link to={`/bares/${encodeURIComponent(venue.id)}`} className="evmapplace__name">
              {venue.name}
            </Link>
            <span className="evmapplace__line">
              {[item.openUntil ? t('aberto até {time}', { time: item.openUntil }) : t('aberto agora'), `a ${formatDistance(item.distanceM)}`].join(' · ')}
            </span>
            {item.offer ? <span className="evmapopen__offer">{item.offer.text}</span> : item.event ? <span className="evmapplace__line">{t('Agora: {title}', { title: item.event.title })}</span> : null}
          </span>
          <OpenInMaps className="btn btn--quiet btn--small evmapplace__route" mode="route" lat={venue.lat} lng={venue.lng} label={venue.name}>
            <RouteIcon />
            {t('Rota')}
          </OpenInMaps>
        </div>
      </article>
    </li>
  );
}

/**
 * Busca no topo do mapa: os pins e o carrossel mudam enquanto a pessoa digita (no que já está no mapa e, logo depois, no
 * que a busca acha nesta área). Enter ou "Ver na lista" leva o mesmo texto para a lista do Explorar.
 */
function MapSearch({ value, onChange, busy }: { value: string; onChange: (value: string) => void; busy: boolean }) {
  return (
    <div className="evmap__search">
      <ExploreSearch
        id="busca-mapa"
        value={value}
        onChange={onChange}
        busy={busy}
        // Enter continua abrindo a lista do Explorar com o texto, como antes; enquanto digita, só os pins mudam.
        onSubmit={(typed) => {
          const q = typed.trim();
          if (q) switchView(`/explorar?q=${encodeURIComponent(q)}`);
        }}
      />
      {value.trim().length >= 2 ? (
        <button type="button" className="evmap__tolist" onClick={() => switchView(`/explorar?q=${encodeURIComponent(value.trim())}`)}>
          {t('Ver na lista')}
        </button>
      ) : null}
    </div>
  );
}

/** Mapa em tela cheia com os locais perto e os eventos acontecendo agora; embaixo, o carrossel do que estiver escolhido. */
export function EventsMapScreen() {
  useTitle(t('Mapa do Explorar'));
  const where = useCurrentPosition();
  const waiting = where.status === 'asking';
  const position = where.position;
  const [mapFailed, setMapFailed] = useState(false);
  const params = useSearch();
  const [mode, setMode] = useState<Mode>(() => (params.get('aberto') === '1' ? 'open' : 'places'));
  // Texto da busca do mapa: filtra os pins na hora; a busca na área (API) vem logo depois.
  const [mapQuery, setMapQuery] = useState(() => (params.get('q') ?? '').slice(0, 80));
  const typedText = useDebounced(mapQuery.trim(), 120);
  const serverText = useDebounced(mapQuery.trim(), 400);
  const filterText = typedText.length >= 2 ? typedText : '';
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const strip = useRef<HTMLUListElement>(null);
  const scrolling = useRef(false);
  // Área escolhida com "Pesquisar nesta área" (sem ela, a busca é em volta de você) e a área visível ainda não buscada.
  const [area, setArea] = useState<Area | undefined>();
  // "Buscar em outra cidade" (o mesmo do Explorar em lista): nome da cidade cuja área está sendo mostrada.
  const [areaCity, setAreaCity] = useState<string | undefined>();
  const [cityOpen, setCityOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [cityText, setCityText] = useState('');
  const [moved, setMoved] = useState<MapView | undefined>();
  // O mapa só se enquadra sozinho até a pessoa escolher uma área ou centralizar em si.
  const [manual, setManual] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [zoomStep, setZoomStep] = useState<{ delta: number; seq: number } | undefined>();
  const zoom = (delta: number) => setZoomStep((prev) => ({ delta, seq: (prev?.seq ?? 0) + 1 }));
  // Logo depois de "Centralizar na minha localização": o mapa fica em você até a pessoa escolher um cartão ou pin.
  const [atMe, setAtMe] = useState(false);
  const [meHint, setMeHint] = useState(0);
  useEffect(() => {
    if (meHint === 0) return;
    const timer = window.setTimeout(() => setMeHint(0), 2600);
    return () => window.clearTimeout(timer);
  }, [meHint]);

  const eventsResult = useAsync<{ events: ExploreEvent[] } | null>(async () => {
    if (waiting) return null;
    const at = new Date();
    const center = area ?? position;
    const r = await api.explore({
      lat: center?.lat,
      lng: center?.lng,
      radiusKm: area ? area.radiusKm : position ? RADIUS_KM : undefined,
      from: at.toISOString(),
      to: new Date(at.getTime() + 60_000).toISOString(),
    });
    const events = liveEvents(r.events, at);
    return { events: area ? events.map((e) => ({ ...e, distanceM: distanceFromYou(position, e.venue) })) : events };
  }, [waiting, position?.lat, position?.lng, area]);

  const placesResult = useAsync<{ places: ExplorePlace[]; placesAvailable: boolean } | null>(async () => {
    const center = area ?? position;
    if (waiting || !center) return null;
    const r = await api.explorePlaces({ lat: center.lat, lng: center.lng, radiusKm: area ? area.radiusKm : PLACES_RADIUS_KM });
    return area ? { ...r, places: r.places.map((p) => ({ ...p, distanceM: distanceFromYou(position, p) })) } : r;
  }, [waiting, position?.lat, position?.lng, area]);

  // Busca com texto nesta área (ou perto de você): locais do AskouT e eventos dos próximos 30 dias que o mapa ainda não tem.
  const textResult = useAsync<{ places: ExplorePlace[]; events: ExploreEvent[] } | null>(async () => {
    const center = area ?? position;
    if (waiting || !center || serverText.length < 2) return null;
    const at = new Date();
    const r = await api.explore({ q: serverText, lat: center.lat, lng: center.lng, radiusKm: Math.max(MIN_AREA_KM, Math.min(MAX_AREA_KM, Math.round(area ? area.radiusKm : PLACES_RADIUS_KM))), area: true, from: at.toISOString(), to: new Date(at.getTime() + 30 * 86_400_000).toISOString() });
    return { places: r.places.map((p) => ({ ...p, distanceM: distanceFromYou(position, p) })), events: r.events };
  }, [waiting, position?.lat, position?.lng, area, serverText]);
  const textEvents = useMemo(() => (filterText && textResult.data ? textResult.data.events : []), [filterText, textResult.data]);
  const eventMatches = useCallback((e: ExploreEvent) => !filterText || matchesWords(filterText, e.title, e.venue.name, e.venue.address, e.tags.join(' ')), [filterText]);
  const events = useMemo(() => (eventsResult.data?.events ?? []).filter(eventMatches), [eventsResult.data, eventMatches]);
  // Sem nada acontecendo agora, a aba some; se ela estava aberta, volta para Locais.
  const noLiveEvents = eventsResult.data != null && events.length === 0;
  useEffect(() => {
    if (noLiveEvents) setMode((m) => (m === 'events' ? 'places' : m));
  }, [noLiveEvents]);
  const allPlaces = useMemo(() => {
    const loaded = placesResult.data?.places ?? [];
    if (!filterText) return loaded;
    // Com texto: o que bate pelo nome, tipo ou endereço, mais os locais que a busca na área achou.
    const fromText = textResult.data?.places ?? [];
    const keys = new Set(fromText.map((p) => p.key));
    return [...fromText, ...loaded.filter((p) => !keys.has(p.key) && matchesWords(filterText, p.name, p.category, p.address))];
  }, [placesResult.data, filterText, textResult.data]);

  // "Aberto agora": locais do AskouT abertos neste momento, com as ofertas. Só busca com o filtro ligado.
  const openOn = mode === 'open';
  const openResult = useAsync<{ items: OpenNowItem[] } | null>(async () => {
    const center = area ?? position;
    if (!openOn || waiting || !center) return null;
    const r = await api.openNow({ lat: center.lat, lng: center.lng }, area ? Math.min(area.radiusKm, 50) : PLACES_RADIUS_KM);
    return area ? { items: r.items.map((i) => ({ ...i, distanceM: distanceFromYou(position, i.venue) ?? i.distanceM })) } : r;
  }, [openOn, waiting, position?.lat, position?.lng, area]);
  const openItems = useMemo(() => openResult.data?.items ?? [], [openResult.data]);

  // Próximos eventos da área (30 dias): contam no pin de cada local; os que estão num lugar fora da lista de locais
  // (não está no Google) ganham pin próprio, de outra cor.
  const upcomingResult = useAsync<ExploreEvent[] | null>(async () => {
    const center = area ?? position;
    if (waiting || !center) return null;
    const at = new Date();
    const r = await api.explore({ lat: center.lat, lng: center.lng, radiusKm: area ? area.radiusKm : PLACES_RADIUS_KM, from: at.toISOString(), to: new Date(at.getTime() + 30 * 86_400_000).toISOString() });
    return r.events;
  }, [waiting, position?.lat, position?.lng, area]);
  const upcoming = useMemo(() => {
    const loaded = upcomingResult.data ?? [];
    if (!filterText) return loaded;
    const ids = new Set(textEvents.map((e) => e.id));
    return [...textEvents, ...loaded.filter((e) => !ids.has(e.id) && eventMatches(e))];
  }, [upcomingResult.data, filterText, textEvents, eventMatches]);
  const { countByPlace, loose } = useMemo(() => eventsByPlace(allPlaces, upcoming), [allPlaces, upcoming]);
  // "Só com evento": no mapa e no carrossel ficam os locais com evento agora ou nos próximos 30 dias. A escolha fica salva.
  const [onlyWithEvents, setOnlyWithEvents] = useState(() => readOnlyWithEvents());
  function toggleOnlyWithEvents() {
    setOnlyWithEvents((on) => {
      saveOnlyWithEvents(!on);
      return !on;
    });
    setSelectedId(undefined);
  }
  // Com texto, um local também entra se tem evento que bate com a busca (o nome do local não precisa ter a palavra).
  const places = useMemo(() => {
    const base = onlyWithEvents ? allPlaces.filter((p) => (countByPlace.get(p.key) ?? 0) > 0) : allPlaces;
    if (!filterText) return base;
    const keys = new Set(base.map((p) => p.key));
    const withEvent = (placesResult.data?.places ?? []).filter((p) => !keys.has(p.key) && (countByPlace.get(p.key) ?? 0) > 0);
    return [...base, ...withEvent];
  }, [onlyWithEvents, allPlaces, countByPlace, filterText, placesResult.data]);

  // Quantos filtros fora do padrão estão ligados (aparece no botão).
  const activeFilters = (mode === 'events' ? 1 : 0) + (openOn ? 1 : 0) + (mode === 'places' && onlyWithEvents ? 1 : 0) + (area ? 1 : 0);

  const pins = useMemo(
    () => openOn ? openItems.map((i) => ({ id: `o:${i.venue.id}`, lat: i.venue.lat, lng: i.venue.lng, kind: 'place' as const, count: i.offer ? 1 : 0, label: t('Ver {name}', { name: i.venue.name }) })) : [
      ...places.map((p) => {
        const count = countByPlace.get(p.key) ?? 0;
        return { id: `p:${p.key}`, lat: p.lat, lng: p.lng, kind: 'place' as const, count, label: count > 0 ? t('Ver {name}, {count} eventos', { name: p.name, count }) : t('Ver {name}', { name: p.name }) };
      }),
      ...events.map((e) => ({ id: `e:${e.id}`, lat: e.venue.lat, lng: e.venue.lng, kind: 'event' as const, label: t('Ver evento {title}', { title: e.title }) })),
      ...loose.map((l) => ({ id: `l:${l.eventId}`, lat: l.lat, lng: l.lng, kind: 'loose' as const, count: l.count, label: t('{count} eventos em {name}', { count: l.count, name: l.name }) })),
    ],
    [openOn, openItems, places, events, countByPlace, loose],
  );

  const ids = useMemo(() => (mode === 'open' ? openItems.map((i) => `o:${i.venue.id}`) : mode === 'places' ? places.map((p) => `p:${p.key}`) : events.map((e) => `e:${e.id}`)), [mode, openItems, places, events]);
  // Centralizado em você: nenhum cartão destacado até a pessoa tocar num cartão ou pin.
  const current = atMe ? undefined : selectedId && ids.includes(selectedId) ? selectedId : ids[0];

  // Pin tocado → troca para a lista do tipo dele e leva o carrossel até o cartão.
  function pick(id: string) {
    // Lugar fora da lista de locais: abre a página do local (se é um local do AskouT) ou o evento.
    if (id.startsWith('l:')) {
      const spot = loose.find((l) => `l:${l.eventId}` === id);
      if (spot) navigate(spot.venueId && spot.count > 1 ? `/bares/${encodeURIComponent(spot.venueId)}` : `/eventos/${encodeURIComponent(spot.eventId)}`);
      return;
    }
    setAtMe(false);
    const nextMode: Mode = id.startsWith('o:') ? 'open' : id.startsWith('p:') ? 'places' : 'events';
    setMode(nextMode);
    setSelectedId(id);
    const scrollTo = () => {
      const el = strip.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      if (!el) return;
      scrolling.current = true;
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      window.setTimeout(() => {
        scrolling.current = false;
      }, 500);
    };
    if (nextMode === mode) scrollTo();
    else window.setTimeout(scrollTo, 60);
  }

  // Carrossel rolado à mão → o cartão mais ao centro vira o escolhido.
  useEffect(() => {
    const list = strip.current;
    if (!list) return;
    let timer: number | undefined;
    const onScroll = () => {
      if (scrolling.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const mid = list.getBoundingClientRect().left + list.clientWidth / 2;
        let best: { id: string; d: number } | undefined;
        for (const item of list.querySelectorAll<HTMLElement>('[data-id]')) {
          const r = item.getBoundingClientRect();
          const d = Math.abs(r.left + r.width / 2 - mid);
          if (!best || d < best.d) best = { id: item.dataset['id'] ?? '', d };
        }
        if (best?.id) {
          setAtMe(false);
          setSelectedId(best.id);
        }
      }, 80);
    };
    list.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      list.removeEventListener('scroll', onScroll);
    };
  }, [ids.length, mode]);

  const active = mode === 'open' ? openResult : mode === 'places' ? placesResult : eventsResult;
  // Filtrando por evento, os locais só fazem sentido depois que os eventos da área chegaram.
  const loading = waiting || (active.loading && !active.data) || (mode === 'places' && onlyWithEvents && upcomingResult.loading && !upcomingResult.data);
  const noLocation = (mode === 'places' || mode === 'open') && !position && !area && !waiting;
  // Nova busca com cartões já na tela: eles ficam (esmaecidos) até os novos chegarem, sem o rodapé sumir e voltar.
  const refreshing = active.loading && !!active.data;

  // Área já buscada no modo atual, para saber se o mapa saiu dela.
  const searched: Area | undefined = area ?? (position ? { ...position, radiusKm: mode === 'events' ? RADIUS_KM : PLACES_RADIUS_KM } : undefined);
  const searchedRef = useRef(searched);
  searchedRef.current = searched;
  const onUserMove = useCallback((view: MapView) => {
    setMoved(leftSearchedArea(view, searchedRef.current) ? view : undefined);
  }, []);

  function searchHere() {
    if (!moved) return;
    setArea(toArea(moved));
    setAreaCity(undefined);
    setManual(true);
    setMoved(undefined);
    setSelectedId(undefined);
  }

  // Volta para a busca em volta de você e leva o mapa até a sua posição.
  function centerOnMe() {
    setManual(true);
    setArea(undefined);
    setAreaCity(undefined);
    setMoved(undefined);
    setSelectedId(undefined);
    setRecenter((n) => n + 1);
    setAtMe(true);
    setMeHint((n) => n + 1);
  }

  // Escolheu uma cidade: busca em volta do centro dela e deixa o mapa se enquadrar nos locais de lá.
  function goToCity(label: string, lat: number, lng: number) {
    setArea({ lat, lng, radiusKm: CITY_AREA_KM });
    setAreaCity(label);
    setManual(false);
    setMoved(undefined);
    setSelectedId(undefined);
    setAtMe(false);
    setCityOpen(false);
  }

  const searching = !!area && refreshing;
  const resultsKey = `${mode}:${area ? `${area.lat},${area.lng},${area.radiusKm}` : 'perto'}`;
  const count = ids.length;
  const resultsLabel =
    filterText && mode === 'places'
      ? count === 1
        ? t('1 local para “{q}”', { q: filterText })
        : t('{n} locais para “{q}”', { n: count, q: filterText })
      : mode === 'open'
      ? count === 1
        ? t(area ? '1 local aberto nesta área' : '1 local aberto agora')
        : t(area ? '{n} locais abertos nesta área' : '{n} locais abertos agora', { n: count })
      : mode === 'places'
      ? count === 1
        ? onlyWithEvents
          ? t(area ? '1 local com evento nesta área' : '1 local com evento por perto')
          : t(area ? '1 local nesta área' : '1 local por perto')
        : onlyWithEvents
          ? t(area ? '{n} locais com evento nesta área' : '{n} locais com evento por perto', { n: count })
          : t(area ? '{n} locais nesta área' : '{n} locais por perto', { n: count })
      : count === 1
        ? t(area ? '1 evento agora nesta área' : '1 evento agora')
        : t(area ? '{n} eventos agora nesta área' : '{n} eventos agora', { n: count });

  return (
    <div className="evmap">
      {mapFailed ? (
        <div className="evmap__canvas evmap__canvas--off">
          <EmptyState title={t('Não foi possível carregar o mapa')}>{t('Confira a conexão e tente de novo. Os locais e eventos continuam na lista do Explorar.')}</EmptyState>
        </div>
      ) : (
        <Suspense fallback={<div className="evmap__canvas" />}>
          <EventsMap
            pins={pins}
            me={position}
            selectedId={current}
            onSelect={pick}
            onFail={() => setMapFailed(true)}
            autoFit={!manual}
            nearMe={!area}
            onUserMove={onUserMove}
            recenter={recenter}
            followSelection={!atMe}
            zoomStep={zoomStep}
          />
        </Suspense>
      )}
      <header className="evmap__top">
        <button type="button" className="evmap__back" onClick={() => navigate('/explorar', { replace: true })} aria-label={t('Voltar')} title={t('Voltar')}>
          <BackIcon />
        </button>
        <MapSearch value={mapQuery} onChange={setMapQuery} busy={filterText !== '' && textResult.loading} />
        <ExploreViews current="map" floating />
        {/* Um botão só de filtro: abre as opções (locais ou acontecendo agora, perto de você, só com evento, aberto agora). */}
        <button type="button" className={`evmap__filter evmap__filter--main${activeFilters > 0 ? ' is-on' : ''}`} aria-haspopup="dialog" onClick={() => setFilterOpen(true)}>
          <FilterIcon />
          {t('Filtros')}
          {activeFilters > 0 ? <span className="evmap__badge">{activeFilters}</span> : null}
        </button>
        {meHint && !moved && !searching ? (
          <p key={meHint} className="evmap__hint" role="status">
            <LocationIcon />
            {t('Mostrando a sua localização')}
          </p>
        ) : null}
        {moved || searching ? (
          <button type="button" className="evmap__area" onClick={searchHere} disabled={searching} aria-busy={searching || undefined}>
            {searching ? <span className="evmap__spin" aria-hidden="true" /> : <SearchIcon />}
            {searching ? t('Buscando nesta área…') : t('Pesquisar nesta área')}
          </button>
        ) : null}
      </header>
      {filterOpen ? (
        <Sheet title={t('Filtros')} onClose={() => setFilterOpen(false)}>
          <div className="evmap__fsheet">
            {/* Só com eventos acontecendo agora há o que escolher; sozinho, "Locais" não fazia nada. */}
            {eventsResult.data && events.length > 0 ? (
              <div className="evmap__seg" role="group" aria-label={t('O que mostrar no carrossel')}>
                <button type="button" aria-pressed={mode === 'places'} className={mode === 'places' ? 'is-on' : ''} onClick={() => setMode('places')}>
                  {t('Locais')}
                </button>
                <button type="button" aria-pressed={mode === 'events'} className={mode === 'events' ? 'is-on' : ''} onClick={() => setMode('events')}>
                  {t('Acontecendo agora {n}', { n: events.length })}
                </button>
              </div>
            ) : null}
            <div className="evmap__fopts">
              <button
                type="button"
                className={`evmap__filter${!area ? ' is-on' : ''}`}
                aria-pressed={!area}
                disabled={!position}
                onClick={() => {
                  if (area) centerOnMe();
                }}
              >
                <LocationIcon />
                {t('Perto de você')}
              </button>
              {mode === 'places' ? (
                <button type="button" className={`evmap__filter${onlyWithEvents ? ' is-on' : ''}`} aria-pressed={onlyWithEvents} onClick={toggleOnlyWithEvents}>
                  <CalendarIcon />
                  {t('Só com evento')}
                </button>
              ) : null}
              {mode !== 'events' ? (
                <button
                  type="button"
                  className={`evmap__filter evmap__filter--open${openOn ? ' is-on' : ''}`}
                  aria-pressed={openOn}
                  onClick={() => {
                    setSelectedId(undefined);
                    setMode(openOn ? 'places' : 'open');
                  }}
                >
                  <BoltIcon />
                  {t('Aberto agora')}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className={`evmap__filter evmap__filter--city${areaCity ? ' is-on' : ''}`}
              aria-haspopup="dialog"
              onClick={() => {
                setFilterOpen(false);
                setCityText('');
                setCityOpen(true);
              }}
            >
              <LocationIcon />
              <span className="evmap__citylabel">{areaCity ? t('Em {city}', { city: areaCity }) : t('Buscar em outra cidade')}</span>
              <span aria-hidden="true">▾</span>
            </button>
            <Button full onClick={() => setFilterOpen(false)}>
              {t('Aplicar')}
            </Button>
          </div>
        </Sheet>
      ) : null}
      {cityOpen ? (
        <Sheet title={t('Buscar em outra cidade')} onClose={() => setCityOpen(false)}>
          <CityPicker
            value={cityText}
            onChange={setCityText}
            emptyHint={t('Ainda não temos locais nessa cidade.')}
            onPick={(c) => {
              if (c.lat === undefined || c.lng === undefined) return;
              goToCity(cityLabel(c), c.lat, c.lng);
            }}
          />
          {area && position ? (
            <Button
              full
              variant="secondary"
              onClick={() => {
                setCityOpen(false);
                centerOnMe();
              }}
            >
              <LocationIcon /> {t('Buscar perto de você')}
            </Button>
          ) : null}
        </Sheet>
      ) : null}
      <section className="evmap__bottom" aria-label={mode === 'events' ? t('Eventos mais próximos') : t('Locais mais próximos')}>
        {mapFailed ? null : (
          <div className="evmap__tools">
            {/* + e − só no computador (CSS); no celular o zoom é com os dedos. */}
            <div className="evmap__zoom" role="group" aria-label={t('Zoom do mapa')}>
              <button type="button" onClick={() => zoom(1)} aria-label={t('Aproximar')} title={t('Aproximar')}>
                <PlusIcon />
              </button>
              <button type="button" onClick={() => zoom(-1)} aria-label={t('Afastar')} title={t('Afastar')}>
                <MinusIcon />
              </button>
            </div>
            {position ? (
              <button type="button" className="evmap__locate" onClick={centerOnMe} aria-label={t('Centralizar na minha localização')} title={t('Centralizar na minha localização')}>
                <LocationIcon />
              </button>
            ) : null}
          </div>
        )}
        {noLocation ? (
          <div className="evmap__status">
            <p>{t('Ative a localização para ver os locais perto de você.')}</p>
            <Button small variant="secondary" onClick={() => setMode('events')}>
              {t('Ver eventos de agora')}
            </Button>
          </div>
        ) : loading ? (
          <StripSkeleton mode={mode} />
        ) : active.error ? (
          <div className="evmap__status">
            <p>{active.error.message}</p>
            <Button small onClick={active.reload}>
              {t('Tentar de novo')}
            </Button>
          </div>
        ) : ids.length === 0 ? (
          <div className="evmap__status">
            {filterText && mode !== 'open' ? (
              <p>{textResult.loading ? t('Buscando…') : area ? t('Nada para “{q}” nesta área. Arraste o mapa e toque em Pesquisar nesta área.', { q: filterText }) : t('Nada para “{q}” por perto. Arraste o mapa até outro bairro e pesquise nesta área.', { q: filterText })}</p>
            ) : mode === 'open' ? (
              <p>{area ? t('Nenhum local do AskouT aberto agora nesta área.') : t('Nenhum local do AskouT aberto agora por perto.')}</p>
            ) : mode === 'places' ? (
              <p>
                {onlyWithEvents && allPlaces.length > 0
                  ? area
                    ? t('Nenhum local com evento nesta área.')
                    : t('Nenhum local com evento por perto.')
                  : placesResult.data?.placesAvailable === false
                  ? t('A busca de locais de fora está indisponível agora.')
                  : area
                    ? t('Nenhum local encontrado nesta área.')
                    : t('Nenhum local encontrado por perto.')}
              </p>
            ) : (
              <p>{area ? t('Nenhum evento acontecendo agora nesta área.') : `Nenhum evento acontecendo agora${position ? ' por perto' : ''}.`}</p>
            )}
            {mode === 'events' ? (
              <Button small variant="secondary" onClick={() => navigate('/explorar')}>
                {t('Ver eventos de hoje')}
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <p className="evmap__count" aria-live="polite">
              {resultsLabel}
            </p>
            <ul ref={strip} key={resultsKey} className={`evmap__strip${refreshing ? ' evmap__strip--stale' : ''}`} aria-busy={refreshing || undefined}>
              {mode === 'open'
                ? openItems.map((item, i) => <OpenCard key={item.venue.id} item={item} index={i} selected={`o:${item.venue.id}` === current} onSelect={pick} />)
                : mode === 'places'
                ? places.map((p, i) => <PlaceCard key={p.key} place={p} index={i} selected={`p:${p.key}` === current} onSelect={pick} />)
                : events.map((e, i) => <MapCard key={e.id} event={e} index={i} selected={`e:${e.id}` === current} onSelect={pick} />)}
            </ul>
          </>
        )}
        {where.status === 'denied' || where.status === 'unavailable' ? <p className="evmap__note">{t('Sem a sua localização, os eventos não estão ordenados por distância.')}</p> : null}
      </section>
    </div>
  );
}
