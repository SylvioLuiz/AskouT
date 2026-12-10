import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../client.ts';
import { Button, Notice } from './ui.tsx';
import { Sheet } from './agenda.tsx';
import { MoreIcon } from './icons.tsx';
import { TastePicker, toggleTaste } from './tastes.tsx';
import { useAuthContext, useUser } from '../auth.tsx';
import { saveThemes, THEMES, userThemes } from '../lib/themes.ts';
import type { ThemeId } from '../lib/themes.ts';
import { useThemes } from '../lib/use-themes.ts';
import { Link } from '../router.tsx';
import { safeImage } from '../lib/explore.ts';
import { formatDistance } from '../lib/flash.ts';
import { toApiError } from '../lib/errors.ts';
import { positionWithin } from '../lib/position.ts';
import type { ExploreEvent, SuggestedVenue } from '../lib/types.ts';
import { FeedPlaceButton } from './feed-place.tsx';
import { feedQuery, isDefaultFeedPlace, readFeedPlace, saveFeedPlace } from '../lib/feed-place.ts';
import type { FeedPlace } from '../lib/feed-place.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';

/** Depois deste tanto de itens do feed da Home entra o "Para você" de locais. */
export const VENUES_AFTER_EVENTS = 15;

/** Capa do local: https ou caminho enviado da API; sem capa, o logo; sem nenhum, só o nome. */
function venueImage(v: SuggestedVenue): string | null {
  return safeImage(v.coverUrl) ?? safeImage(v.logoUrl);
}

function VenueCard({ venue }: { venue: SuggestedVenue }) {
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const image = venueImage(venue);
  async function follow() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api.followVenue(venue.id);
      setFollowing(true);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  const meta = [venue.category, venue.distanceM !== null ? t('a {distance}', { distance: formatDistance(venue.distanceM) }) : null].filter(Boolean).join(' · ');
  const next = venue.next ? new Date(venue.next.startsAt).toLocaleDateString(intlLocale(), { day: '2-digit', month: 'short' }) : null;
  return (
    <li className="foryou__card">
      <div className="foryou__poster">
        <Link to={`/bares/${encodeURIComponent(venue.id)}`} className="foryou__link">
          <span className="foryou__cover">{image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}</span>
          <span className="foryou__caption">
            <strong className="foryou__title">{venue.name}</strong>
            {meta ? <span className="foryou__meta">{meta}</span> : null}
            {venue.next && next ? <span className="foryou__meta">{t('Próximo: {title} · {date}', { title: venue.next.title, date: next })}</span> : null}
          </span>
        </Link>
      </div>
      <div className="foryou__follow">
        {following ? (
          <span className="foryou__followed">{t('Seguindo')}</span>
        ) : (
          <Button small variant="secondary" loading={busy} onClick={() => follow()} aria-label={t('Seguir {label}', { label: venue.name })}>
            {t('Seguir')}
          </Button>
        )}
        {problem ? (
          <span className="foryou__followerr" role="alert">
            {problem}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/** "Para você" de locais: quem acabou de entrar vê locais perto dele para seguir, cada um com o botão Seguir. */
export function SuggestedVenues({ reloadKey }: { reloadKey?: string }) {
  const [venues, setVenues] = useState<SuggestedVenue[]>([]);
  useEffect(() => {
    let cancelled = false;
    positionWithin(3000)
      .then((position) => api.suggestedVenues(position ?? {}))
      .then(
        (r) => {
          if (!cancelled) setVenues(r.venues);
        },
        () => {
          if (!cancelled) setVenues([]);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);
  if (venues.length === 0) return null;
  return (
    <section className="foryou enter" aria-labelledby="foryou-locais-titulo">
      <div className="foryou__head">
        <h2 id="foryou-locais-titulo" className="section__title">
          {t('Para você')}
        </h2>
        <p className="foryou__sub">{t('Locais para seguir perto de você')}</p>
      </div>
      <ul className="foryou__list">
        {venues.map((v) => (
          <VenueCard key={v.id} venue={v} />
        ))}
      </ul>
    </section>
  );
}

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Os três pontinhos do "Veja mais": abre a escolha de tipos (a mesma do cadastro) para ligar ou desligar um tipo. Cada
 * toque já salva na conta; a lista abaixo recarrega com os tipos escolhidos primeiro.
 */
function TypesMenu({ onChanged }: { onChanged: () => void }) {
  const user = useUser();
  const { setSessionUser } = useAuthContext();
  useThemes();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<ThemeId>>(() => new Set(userThemes(storage(), user)));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  async function toggle(ids: readonly ThemeId[]) {
    const before = chosen;
    const next = toggleTaste(chosen, ids);
    setChosen(next);
    setSaving(true);
    setProblem(undefined);
    try {
      const saved = await api.setTastes(THEMES.map((theme) => theme.id).filter((x) => next.has(x)));
      saveThemes(storage(), user.id, saved.tastes as ThemeId[]);
      setSessionUser({ ...user, tastes: saved.tastes });
      onChanged();
    } catch (failure) {
      setChosen(before);
      setProblem(toApiError(failure).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="iconbtn" onClick={() => setOpen(true)} aria-label={t('Escolher os tipos de rolê')} aria-haspopup="dialog">
        <MoreIcon />
      </button>
      {open ? (
        <Sheet title={t('Tipos de rolê')} onClose={() => setOpen(false)}>
          <p className="setting__help">{t('Os rolês dos tipos marcados aparecem primeiro. Sem nenhum marcado, mostramos tudo.')}</p>
          <TastePicker chosen={chosen} onToggle={toggle} disabled={saving} />
          {problem ? <Notice tone="error">{problem}</Notice> : null}
        </Sheet>
      ) : null}
    </>
  );
}

/** O "Veja mais" carregado para a Home: os eventos (do publicado mais recente ao mais antigo) e a cidade/raio escolhidos. */
export interface DiscoverFeed {
  events: ExploreEvent[];
  hasMore: boolean;
  loading: boolean;
  /** A primeira página já chegou (ou falhou): antes disso a Home não mostra o feed, para nada entrar por cima depois. */
  ready: boolean;
  failed: boolean;
  located: boolean;
  place: FeedPlace;
  setPlace: (next: FeedPlace) => void;
  loadMore: () => void;
  reload: () => void;
}

/**
 * "Veja mais": todos os eventos públicos que estão acontecendo ou ainda vão acontecer, sem limite de data. Vêm do publicado
 * mais recente ao mais antigo, para a Home encaixar cada um entre os posts de quem você segue pela data de publicação.
 */
export function useDiscover(reloadKey?: string): DiscoverFeed {
  const [events, setEvents] = useState<ExploreEvent[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const where = useRef<{ lat: number; lng: number } | undefined>(undefined);
  const [located, setLocated] = useState(false);
  // Ícone de localização: perto de você (padrão) ou outra cidade, com raio. Guardado neste aparelho.
  const [place, setPlaceState] = useState<FeedPlace>(() => readFeedPlace(storage()));
  const placeRef = useRef(place);
  placeRef.current = place;
  const count = useRef(0);
  const busy = useRef(false);
  // Cada recarga ganha um número: resposta de uma busca antiga (antes de trocar a cidade) é ignorada.
  const round = useRef(0);

  const load = useCallback(async (replace: boolean) => {
    if (busy.current && !replace) return;
    const mine = replace ? ++round.current : round.current;
    busy.current = true;
    setLoading(true);
    setFailed(false);
    if (replace) {
      setReady(false);
      setEvents([]);
      count.current = 0;
    }
    try {
      if (replace) {
        where.current = await positionWithin(3000);
        setLocated(where.current !== undefined);
      }
      const r = await api.discoverEvents({ ...feedQuery(placeRef.current, where.current), offset: replace ? 0 : count.current, sort: 'recent' });
      if (mine !== round.current) return;
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        const next = [...prev, ...r.events.filter((e) => !seen.has(e.id))];
        count.current = next.length;
        return next;
      });
      setHasMore(r.hasMore);
    } catch {
      if (mine !== round.current) return;
      setFailed(true);
      // Sem os eventos, o feed segue só com os posts (senão ficaria tentando para sempre).
      setHasMore(false);
    } finally {
      if (mine === round.current) {
        busy.current = false;
        setLoading(false);
        setReady(true);
      }
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load, reloadKey]);

  function setPlace(next: FeedPlace) {
    saveFeedPlace(storage(), next);
    placeRef.current = next;
    setPlaceState(next);
    void load(true);
  }

  return { events, hasMore, loading, ready, failed, located, place, setPlace, loadMore: () => void load(false), reload: () => void load(true) };
}

/** Cabeçalho do "Veja mais" na Home: título, cidade/raio e tipos de rolê. Os eventos em si vão no meio dos posts. */
export function DiscoverHead({ feed }: { feed: DiscoverFeed }) {
  const { place, events, loading, failed, located } = feed;
  const filtered = !isDefaultFeedPlace(place);
  if (events.length === 0 && !filtered) return null;
  return (
    <>
      <div className="section__head">
        <h2 id="veja-mais-titulo" className="section__title">
          {place.city ? t('Veja mais em {city}', { city: place.city.label }) : t('Veja mais')}
        </h2>
        <div className="section__tools">
          <FeedPlaceButton place={place} located={located} onChange={feed.setPlace} />
          {/* No feed por data, os tipos não mudam a ordem: salvar não precisa recarregar a lista. */}
          <TypesMenu onChanged={() => undefined} />
        </div>
      </div>
      {filtered && events.length === 0 && !loading && !failed ? (
        <p className="muted section__empty">
          {place.city
            ? t('Nenhum evento em {city} neste raio por enquanto. Aumente o raio ou escolha outra cidade.', { city: place.city.label })
            : t('Nenhum evento neste raio por enquanto. Aumente o raio ou escolha outra cidade.')}
        </p>
      ) : null}
    </>
  );
}
