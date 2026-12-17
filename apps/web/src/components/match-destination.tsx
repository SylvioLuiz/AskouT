import type { ReactNode } from 'react';
import { Button, Loading, Notice, EmptyState } from './ui.tsx';
import { formatDistance, formatTravel } from '../lib/flash.ts';
import { PlaceCarousel, type MorePlaces } from './suggestions.tsx';
import { OpenInMaps } from './open-in-maps.tsx';
import type { FlashLeg, FlashMatch, SuggestionItem, Suggestions } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';

interface PlacesProps {
  bothShared: boolean;
  loading: boolean;
  error: string | undefined;
  suggestions: Suggestions | undefined;
  places: readonly SuggestionItem[];
  otherName: string;
  selectedKey: string | undefined;
  busy: boolean;
  onSelect: (key: string) => void;
  onChoose: (item: SuggestionItem) => void;
  /** Lugares que você já sugeriu no chat e ainda esperam resposta. */
  openKeys?: ReadonlySet<string>;
  /** Lugares que o amigo sugeriu e você ainda não respondeu no chat. */
  theirKeys?: ReadonlySet<string>;
  /** Local já combinado: mandar outro lugar é uma mudança de local. */
  changing?: string | undefined;
  /** Onde fica o local combinado: o cartão dele aparece marcado como o local atual. */
  changingAt?: { lat: number; lng: number } | undefined;
  /** "Ver mais" no fim da lista. */
  more?: MorePlaces | undefined;
  /** A busca pelo nome, no topo. */
  search?: ReactNode;
  /** Há uma busca pelo nome: os lugares do meio do caminho saem da frente. */
  searching?: boolean;
  /** Os botões de raio (automático, 2 km...). */
  radius?: ReactNode;
  /** No fim da seção (ex.: "Voltar ao local combinado"). */
  footer?: ReactNode;
}

/**
 * "Lugares entre vocês" na página do encontro: a busca pelo nome no topo, o raio e os cartões com rolagem horizontal,
 * numerados como os pins do mapa. "Mandar para {name}" manda o cartão para a conversa.
 */
export function MatchPlaces({ bothShared, loading, error, suggestions, places, otherName, selectedKey, busy, onSelect, onChoose, openKeys, theirKeys, changing, changingAt, more, search, searching = false, radius, footer }: PlacesProps) {
  return (
    <section className="matchplaces" aria-labelledby="lugares-entre-voces">
      <h2 id="lugares-entre-voces" className="matchplaces__h">
        {changing ? t('Mudar o local') : t('Lugares entre vocês')}
      </h2>
      {changing ? (
        <p className="matchplaces__current">
          <span>{t('Local atual')}</span>
          <strong>{changing}</strong>
        </p>
      ) : null}
      <p className="muted">
        {changing
          ? t('Proponha outro lugar para {name}: se {name} aceitar, o encontro muda para lá.', { name: otherName })
          : t('Mande um para {name}. Quando {name} aceitar, ele vira o ponto de encontro.', { name: otherName })}
      </p>
      {search}
      {searching ? null : !bothShared ? (
        <p className="muted">{t('Quando os dois compartilharem a localização, os bares e eventos no meio do caminho aparecem aqui e no mapa.')}</p>
      ) : (
        <>
          {radius}
          {loading && !suggestions ? <Loading shape="carousel" label={t('Buscando locais')} /> : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          {suggestions && suggestions.reason === null && places.length === 0 ? <EmptyState compact title={t('Nenhum evento ou local encontrado por perto agora.')} /> : null}
          <PlaceCarousel
            items={places}
            otherName={otherName}
            picked={selectedKey}
            onPick={onSelect}
            more={more}
            action={(item) =>
              changingAt && Math.abs(item.lat - changingAt.lat) < 1e-5 && Math.abs(item.lng - changingAt.lng) < 1e-5 ? (
                <span className="tag tag--current" role="status">
                  {t('Local atual')}
                </span>
              ) : openKeys?.has(item.key) ? (
                <span className="tag tag--open" role="status">
                  {t('Aguardando {name}', { name: otherName })}
                </span>
              ) : theirKeys?.has(item.key) ? (
                <span className="tag tag--open" role="status">
                  {t('{name} sugeriu · responda no chat', { name: otherName })}
                </span>
              ) : (
                <Button small loading={busy && item.key === selectedKey} disabled={busy} onClick={() => onChoose(item)}>
                  {changing ? t('Propor mudança') : t('Mandar para {name}', { name: otherName })}
                </Button>
              )
            }
          />
          {suggestions && !suggestions.placesAvailable ? <p className="muted">{t('Não foi possível buscar locais agora. Mostrando só eventos do AskouT.')}</p> : null}
        </>
      )}
      {footer}
    </section>
  );
}

interface DestinationProps {
  match: FlashMatch;
  mode: 'foot' | 'driving';
  onMode: (mode: 'foot' | 'driving') => void;
  me: FlashLeg | null | undefined;
  them: FlashLeg | null | undefined;
  routesLoading: boolean;
  busy: boolean;
  onClear: () => void;
}

/** O ponto de encontro combinado, com a rota (tempo e distância) de cada um e o botão que abre o trajeto no app de mapas. */
export function MatchDestination({ match, mode, onMode, me, them, routesLoading, busy, onClear }: DestinationProps) {
  const dest = match.destination;
  if (!dest) return null;
  const other = match.other.username;
  return (
    <section className="matchdest" aria-label={t('Ponto de encontro')}>
      <div className="matchdest__head">
        <p className="matchdest__title">
          <span className="matchdest__kicker">{t('Ponto de encontro')}</span>
          <strong>{dest.name}</strong>
        </p>
        <span className="tag tag--agreed">{t('Combinado')}</span>
      </div>
      <div className="segtabs" role="tablist" aria-label={t('Como ir')}>
        <button type="button" role="tab" aria-selected={mode === 'foot'} className="segtabs__tab" onClick={() => onMode('foot')}>
          {t('A pé')}
        </button>
        <button type="button" role="tab" aria-selected={mode === 'driving'} className="segtabs__tab" onClick={() => onMode('driving')}>
          {t('De carro')}
        </button>
      </div>
      {routesLoading && !me && !them ? <Loading shape="inline" label={t('Calculando a rota')} /> : null}
      <ul className="matchdest__legs">
        <li className="matchdest__leg matchdest__leg--me">
          <span className="matchdest__dot" aria-hidden="true" />
          <span>
            <strong>{t('Você')}</strong>
            <span className="muted">{me ? t('{time} · {distance}', { time: formatTravel(me.durationS), distance: formatDistance(me.distanceM) }) : t('Compartilhe sua localização para ver a rota')}</span>
          </span>
        </li>
        <li className="matchdest__leg matchdest__leg--them">
          <span className="matchdest__dot" aria-hidden="true" />
          <span>
            <strong>{other}</strong>
            <span className="muted">{them ? t('{time} · {distance}', { time: formatTravel(them.durationS), distance: formatDistance(them.distanceM) }) : t('Sem localização de {other} ainda', { other })}</span>
          </span>
        </li>
      </ul>
      <div className="row-actions">
        <OpenInMaps className="btn btn--primary btn--small" mode="route" lat={dest.lat} lng={dest.lng} label={dest.name} travel={mode === 'driving' ? 'driving' : 'walking'}>
          {t('Abrir minha rota')}
        </OpenInMaps>
        <Button small variant="quiet" loading={busy} onClick={onClear}>
          {t('Tirar lugar')}
        </Button>
      </div>
    </section>
  );
}
