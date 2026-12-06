import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../client.ts';
import { Button } from './ui.tsx';
import { EventCard } from '../screens/explore.tsx';
import { Link } from '../router.tsx';
import { safeImage } from '../lib/explore.ts';
import { formatDistance } from '../lib/flash.ts';
import { toApiError } from '../lib/errors.ts';
import { positionWithin } from '../lib/position.ts';
import type { ExploreEvent, SuggestedVenue } from '../lib/types.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';

/** Depois deste tanto de eventos do "Veja mais" entra o "Para você" de locais. */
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

/**
 * "Veja mais": todos os eventos públicos que estão acontecendo ou ainda vão acontecer, sem limite de data. Com a posição
 * da pessoa, os mais perto vêm primeiro. Serve para a Home de quem acabou de entrar não ficar vazia. Depois de 15 eventos
 * entra o "Para você" de locais para seguir.
 */
export function DiscoverSection({ reloadKey, now }: { reloadKey?: string; now: Date }) {
  const [events, setEvents] = useState<ExploreEvent[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const where = useRef<{ lat: number; lng: number } | undefined>(undefined);

  const load = useCallback(async (offset: number, replace: boolean) => {
    setLoading(true);
    setFailed(false);
    try {
      if (replace) where.current = await positionWithin(3000);
      const r = await api.discoverEvents({ ...(where.current ?? {}), offset });
      setEvents((prev) => {
        if (replace) return r.events;
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...r.events.filter((e) => !seen.has(e.id))];
      });
      setHasMore(r.hasMore);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(0, true);
  }, [load, reloadKey]);

  // Chegou perto do fim da lista: carrega a próxima página sozinho (o botão fica como reserva).
  const sentinel = useRef<HTMLDivElement | null>(null);
  const count = events.length;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || loading || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void load(count, false);
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, count, load]);

  const venuesAt = Math.min(events.length, VENUES_AFTER_EVENTS);
  // Com 15 eventos ou mais, os locais entram depois do 15º; com menos (e sem mais páginas), no fim da lista.
  const venuesInline = events.length >= VENUES_AFTER_EVENTS;
  const venuesAtEnd = !venuesInline && !hasMore && !loading;

  return (
    <>
      {events.length > 0 ? (
        <section className="section enter" aria-labelledby="veja-mais-titulo">
          <div className="section__head">
            <h2 id="veja-mais-titulo" className="section__title">
              {t('Veja mais')}
            </h2>
          </div>
          <ul className="evposters">
            {events.map((event, i) => (
              <Fragment key={event.id}>
                <EventCard event={event} now={now} poster />
                {venuesInline && i === venuesAt - 1 ? (
                  <li className="evposters__insert">
                    <SuggestedVenues reloadKey={reloadKey} />
                  </li>
                ) : null}
              </Fragment>
            ))}
          </ul>
          {hasMore ? (
            <div ref={sentinel} className="explore__more" aria-live="polite">
              {loading ? <span className="muted">{t('Carregando mais…')}</span> : <Button small variant="secondary" onClick={() => void load(events.length, false)}>{t('Ver mais eventos')}</Button>}
            </div>
          ) : null}
          {failed ? (
            <p className="muted" role="alert">
              {t('Não deu para carregar agora.')}
            </p>
          ) : null}
        </section>
      ) : null}
      {venuesAtEnd ? <SuggestedVenues reloadKey={reloadKey} /> : null}
    </>
  );
}
