import { Suspense, useEffect, useRef, useState } from 'react';
import { Avatar, Button, EmptyState, ErrorState, Loading, Notice, PageHead } from '../components/ui.tsx';
import { PlacePhoto, SampleBadge } from '../components/suggestions.tsx';
import { OpenInMaps } from '../components/open-in-maps.tsx';
import { RingLoader } from '../components/ring-loader.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { lazyWithReload } from '../lib/chunk-reload.ts';
import { toApiError } from '../lib/errors.ts';
import { formatDistance } from '../lib/flash.ts';
import { discoverIcon, discoverLabel } from '../lib/discovery.ts';
import { formatRating } from '../lib/chat.ts';
import { tasteIconPaths } from '../lib/taste-icons.ts';
import { useThemes } from '../lib/use-themes.ts';
import { t } from '../lib/i18n/index.ts';
import { Link } from '../router.tsx';
import type { EventPlaceItem } from '../lib/types.ts';

const MatchMap = lazyWithReload(() => import('../components/match-map.tsx'));

/** Climas que a API entende (os mesmos ids do Descobrir). */
const VIBES = ['CALM', 'MUSIC', 'MEET', 'BUDGET', 'RATED'] as const;

/** Posição do aparelho para compartilhar com o evento. */
function devicePosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error(t('Este aparelho não informa a localização.')));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => reject(new Error(t('Não deu para pegar sua localização. Libere a localização para o AskouT e tente de novo.'))),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  });
}

function sourceText(source: EventPlaceItem['source']): string {
  return source === 'EVENT' ? t('Evento no AskouT') : source === 'VENUE' ? t('Local no AskouT') : source === 'GOOGLE' ? t('Local do Google') : t('Local do OpenStreetMap');
}

function whenText(item: EventPlaceItem): string | null {
  if (!item.startsAt) return null;
  const start = new Date(item.startsAt);
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(start);
}

function toggle(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/**
 * "Lugares bons para todos" de um evento: cada participante compartilha a localização aproximada e o app sugere lugares
 * que ficam bem para o grupo inteiro (perto na média e sem deixar ninguém muito longe), com filtro de clima e tipo de rolê.
 */
export function EventPlacesScreen({ eventId }: { eventId: string }) {
  const event = useAsync(() => api.eventPage(eventId), [eventId]);
  useTitle(t('Lugares bons para todos'));
  const themes = useThemes();
  const [vibes, setVibes] = useState<string[]>([]);
  const [tastes, setTastes] = useState<string[]>([]);
  const places = useAsync(() => api.eventPlaces(eventId, { vibes, tastes }), [eventId, vibes.join(), tastes.join()]);
  const [me, setMe] = useState<{ lat: number; lng: number } | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [picked, setPicked] = useState<string | undefined>();
  const [mapFailed, setMapFailed] = useState(false);
  const cards = useRef(new Map<string, HTMLLIElement>());

  useEffect(() => {
    if (picked) cards.current.get(picked)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [picked]);

  const back = `/eventos/${encodeURIComponent(eventId)}`;
  const title = event.data?.title;

  async function share() {
    setBusy(true);
    setProblem(undefined);
    try {
      const at = await devicePosition();
      await api.shareEventPlacePosition(eventId, at);
      setMe(at);
      places.reload();
    } catch (e) {
      setProblem(e instanceof Error && !('code' in e) ? e.message : toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api.stopEventPlacePosition(eventId);
      setMe(undefined);
      places.reload();
    } catch (e) {
      setProblem(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (places.loading && !places.data) {
    return (
      <>
        <PageHead title={t('Lugares bons para todos')} back={back} {...(title ? { subtitle: title } : {})} />
        <Loading label={t('Buscando lugares')} />
      </>
    );
  }
  if (!places.data) return <ErrorState message={places.error?.message ?? t('Não deu para carregar as sugestões.')} onRetry={places.reload} />;

  const view = places.data;
  const missing = Math.max(0, 2 - view.sharedCount);

  return (
    <>
      <PageHead title={t('Lugares bons para todos')} back={back} {...(title ? { subtitle: title } : {})} />
      <div className="evplaces">
        <section className="evplaces__share" aria-label={t('Sua localização')}>
          <div className="evplaces__who">
            <ul className="evplaces__faces" aria-hidden="true">
              {view.sharers.slice(0, 6).map((p) => (
                <li key={p.userId}>
                  <Avatar profile={p} size={32} />
                </li>
              ))}
            </ul>
            <p>
              <strong>{t('{n} de {total} compartilharam a localização', { n: view.sharedCount, total: view.participantCount })}</strong>
              <span className="muted">{t('Ninguém vê onde você está: a localização fica arredondada (uns 1 km) e só entra na conta das distâncias.')}</span>
            </p>
          </div>
          {view.shared ? (
            <div className="evplaces__actions">
              <Button small variant="secondary" loading={busy} onClick={() => void share()}>
                {t('Atualizar minha localização')}
              </Button>
              <Button small variant="quiet" disabled={busy} onClick={() => void stop()}>
                {t('Parar de compartilhar')}
              </Button>
            </div>
          ) : (
            <Button full loading={busy} onClick={() => void share()}>
              {t('Compartilhar minha localização')}
            </Button>
          )}
          {problem ? <Notice tone="error">{problem}</Notice> : null}
        </section>

        <section className="evplaces__filters" aria-label={t('Filtros')}>
          <h2 className="evplaces__h">{t('Qual a vibe?')}</h2>
          <div className="chips" role="group" aria-label={t('Qual a vibe?')}>
            {VIBES.map((v) => (
              <button key={v} type="button" className="chip" aria-pressed={vibes.includes(v)} onClick={() => setVibes((cur) => toggle(cur, v))}>
                <span aria-hidden="true">{discoverIcon(v)} </span>
                {v === 'MEET' ? t('Bom para grupo') : v === 'RATED' ? t('Bem avaliado') : discoverLabel(v)}
              </button>
            ))}
          </div>
          <h2 className="evplaces__h">{t('Tipo de rolê')}</h2>
          <div className="chips" role="group" aria-label={t('Tipo de rolê')}>
            {themes.map((theme) => (
              <button key={theme.id} type="button" className="chip" aria-pressed={tastes.includes(theme.id)} onClick={() => setTastes((cur) => toggle(cur, theme.id))}>
                <svg className="evplaces__chipicon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  {tasteIconPaths(theme.icon).map((d) => (
                    <path key={d} d={d} />
                  ))}
                </svg>
                {theme.label}
              </button>
            ))}
          </div>
        </section>

        {view.reason === 'NEED_MORE' ? (
          <EmptyState compact title={missing === 1 ? t('Falta 1 pessoa compartilhar') : t('Faltam {n} pessoas compartilharem', { n: missing })}>
            <p className="muted">{t('Com ao menos duas pessoas, o AskouT cruza as distâncias de todo mundo e sugere lugares que ficam bem para o grupo. Chame a turma no grupo do evento.')}</p>
          </EmptyState>
        ) : (
          <>
            {!mapFailed && view.center ? (
              <Suspense fallback={<div className="matchmap matchmap--loading"><RingLoader size={72} label={t('Carregando o mapa')} /></div>}>
                <MatchMap me={me} others={[]} places={view.items.map((i) => ({ key: i.key, name: i.venueName, lat: i.lat, lng: i.lng }))} selectedKey={picked} onPick={setPicked} destination={{ lat: view.center.lat, lng: view.center.lng, name: t('Meio do caminho do grupo') }} framePlaces onFail={() => setMapFailed(true)} />
              </Suspense>
            ) : null}
            <p className="muted evplaces__how">{t('Ordenado por quem fica bem para todos: perto na média e sem deixar ninguém muito longe (em linha reta).')}</p>
            {places.loading ? <Loading shape="list" rows={2} label={t('Buscando lugares')} /> : null}
            {!view.placesAvailable ? <Notice>{t('A busca de lugares de fora está fora do ar agora. Mostrando só o que está no AskouT.')}</Notice> : null}
            {view.items.length === 0 ? (
              <EmptyState compact title={t('Nenhum lugar com esses filtros perto do grupo.')}>
                <p className="muted">{t('Tire um filtro para ver mais opções.')}</p>
              </EmptyState>
            ) : (
              <ol className="evplaces__list">
                {view.items.map((item, index) => (
                  <li
                    key={item.key}
                    ref={(el) => {
                      if (el) cards.current.set(item.key, el);
                      else cards.current.delete(item.key);
                    }}
                  >
                    <PlaceCard item={item} n={index + 1} picked={picked === item.key} onPick={() => setPicked(item.key)} />
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </>
  );
}

function PlaceCard({ item, n, picked, onPick }: { item: EventPlaceItem; n: number; picked: boolean; onPick: () => void }) {
  const when = whenText(item);
  return (
    <article className={`sugcard evplaces__card${picked ? ' sugcard--picked' : ''}`} onClick={onPick}>
      {item.photoPath ? <PlacePhoto path={item.photoPath} author={item.photoAuthor} /> : null}
      <div className="sugcard__tags">
        <span className="sugcard__num" aria-hidden="true">{n}</span>
        <span className={`tag tag--${item.source === 'EVENT' || item.source === 'VENUE' ? 'event' : item.source === 'GOOGLE' ? 'google' : 'osm'}`}>{sourceText(item.source)}</span>
        {item.sample ? <SampleBadge /> : null}
      </div>
      <h3 className="sugcard__title">{item.eventId ? <Link to={`/eventos/${encodeURIComponent(item.eventId)}`}>{item.title}</Link> : item.venueId && item.source === 'VENUE' ? <Link to={`/bares/${encodeURIComponent(item.venueId)}`}>{item.title}</Link> : item.title}</h3>
      {item.venueName !== item.title ? <p className="sugcard__venue">{item.venueId ? <Link to={`/bares/${encodeURIComponent(item.venueId)}`}>{item.venueName}</Link> : item.venueName}</p> : null}
      {when ? <p className="sugcard__when">{when}</p> : null}
      {item.rating !== null ? (
        <p className="muted">
          ★ {formatRating(item.rating)}
          {item.ratingCount !== null ? ` (${item.ratingCount})` : ''} · AskouT
        </p>
      ) : null}
      {item.reasons.length > 0 ? (
        <ul className="evplaces__reasons">
          {item.reasons.map((r) => (
            <li key={r} className="tag">
              {t(r)}
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="sugcard__routes" aria-label={t('Distância até o local, em linha reta')}>
        {item.myDistanceM !== null ? (
          <li>
            <strong>{t('Você')}</strong> {t('a {d}', { d: formatDistance(item.myDistanceM) })}
          </li>
        ) : null}
        <li>
          <strong>{t('Média do grupo')}</strong> {formatDistance(item.avgDistanceM)}
        </li>
        <li>
          <strong>{t('Quem fica mais longe')}</strong> {formatDistance(item.maxDistanceM)}
        </li>
      </ul>
      <div className="sugcard__actions" onClick={(e) => e.stopPropagation()}>
        <OpenInMaps className="btn btn--quiet btn--small" mode="route" lat={item.lat} lng={item.lng} label={item.venueName}>
          {t('Rota')}
        </OpenInMaps>
        <OpenInMaps className="btn btn--quiet btn--small" lat={item.lat} lng={item.lng} label={item.venueName} googleUrl={item.mapsUri}>
          {t('Mapa')}
        </OpenInMaps>
      </div>
    </article>
  );
}
