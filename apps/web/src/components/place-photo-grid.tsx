import { useState } from 'react';
import { EmptyState, ErrorState, Field, Loading, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import type { ExplorePlace } from '../lib/types.ts';
import { useCurrentPosition } from '../screens/explore.tsx';
import { t } from '../lib/i18n/index.ts';

/** Busca lugares perto de você. Com `withPhoto`, só os que têm foto do Google. */
function usePlaceSearch(q: string, withPhoto: boolean) {
  const term = useDebounced(q.trim(), 350);
  const where = useCurrentPosition();
  const position = where.status === 'ok' ? where.position : undefined;
  const result = useAsync(
    () => (term.length >= 2 && position ? api.explore({ q: term, lat: position.lat, lng: position.lng }) : Promise.resolve(null)),
    [term, position?.lat, position?.lng],
  );
  const places = (result.data?.places ?? []).filter((p) => !withPhoto || p.photoPath);
  return { term, where, result, places };
}

function LocationNotice({ status }: { status: string }) {
  return status === 'denied' || status === 'unavailable' ? <Notice tone="error">{t('Para achar locais perto de você, permita a localização no navegador.')}</Notice> : null;
}

/** Grade com as fotos dos lugares perto de você. */
export function PlacePhotoGrid({ picked, onPick }: { picked: string | undefined; onPick: (place: ExplorePlace) => void }) {
  const [q, setQ] = useState('');
  const { term, where, result, places } = usePlaceSearch(q, true);
  return (
    <>
      <Field label={t('Buscar local')} type="search" value={q} onChange={setQ} autoComplete="off" hint={t('Ex.: bar, balada, show')} />
      <LocationNotice status={where.status} />
      {term.length < 2 ? <p className="muted">{t('Digite o nome ou o tipo do local para ver as fotos.')}</p> : null}
      {result.loading && !result.data ? <Loading shape="grid" rows={6} /> : null}
      {result.error ? <ErrorState message={result.error.message} onRetry={result.reload} /> : null}
      {result.data && !result.data.placesAvailable ? <Notice>{t('A busca de locais com foto ainda não está ligada neste ambiente.')}</Notice> : null}
      {result.data && result.data.placesAvailable && places.length === 0 ? <EmptyState compact title={t('Nenhum local com foto para essa busca.')} /> : null}
      <ul className="placegrid" aria-label={t('Fotos de locais')}>
        {places.map((p) => (
          <li key={p.key}>
            <button type="button" className="placegrid__item" aria-pressed={picked === p.name} onClick={() => onPick(p)}>
              <img src={api.assetUrl(p.photoPath as string)} alt="" referrerPolicy="no-referrer" />
              <span className="placegrid__name">{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">{t('Fotos de locais são do Google, com o crédito de quem tirou.')}</p>
    </>
  );
}
