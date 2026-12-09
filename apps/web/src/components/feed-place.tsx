import { useState } from 'react';
import { Sheet } from './agenda.tsx';
import { CityPicker } from './city-picker.tsx';
import { Button } from './ui.tsx';
import { LocationFilledIcon, LocationIcon } from './icons.tsx';
import { cityLabel } from '../lib/discovery.ts';
import { DEFAULT_FEED_PLACE, FEED_RADIUS_MAX_KM, FEED_RADIUS_MIN_KM, isDefaultFeedPlace, withCity } from '../lib/feed-place.ts';
import type { FeedPlace } from '../lib/feed-place.ts';
import { t } from '../lib/i18n/index.ts';

/** Posição do controle depois do maior raio: "Qualquer distância". */
const ANY = FEED_RADIUS_MAX_KM + 1;

/**
 * Ícone de localização do feed: abre a janela com o lugar principal da busca (perto de você ou a cidade escolhida) e o
 * raio. Trocou a cidade ou o raio, o ícone fica rosa e preenchido para mostrar que o feed está filtrado.
 */
export function FeedPlaceButton({ place, located, onChange }: { place: FeedPlace; located: boolean; onChange: (next: FeedPlace) => void }) {
  const [open, setOpen] = useState(false);
  const changed = !isDefaultFeedPlace(place);
  const label = place.city
    ? t('Eventos em {city}, raio de {n} km. Trocar a localização', { city: place.city.label, n: place.radiusKm ?? 0 })
    : place.radiusKm !== null
      ? t('Eventos perto de você, raio de {n} km. Trocar a localização', { n: place.radiusKm })
      : t('Eventos perto de você. Trocar a localização');
  return (
    <>
      <button type="button" className={`iconbtn feedplace__btn${changed ? ' feedplace__btn--on' : ''}`} onClick={() => setOpen(true)} aria-label={label} title={label} aria-haspopup="dialog">
        {changed ? <LocationFilledIcon /> : <LocationIcon />}
      </button>
      {open ? <FeedPlaceSheet place={place} located={located} onClose={() => setOpen(false)} onChange={onChange} /> : null}
    </>
  );
}

function FeedPlaceSheet({ place, located, onClose, onChange }: { place: FeedPlace; located: boolean; onClose: () => void; onChange: (next: FeedPlace) => void }) {
  // O raio só vale ao fechar (ou em "Ver eventos"), para o feed não recarregar a cada passo do controle.
  const [radius, setRadius] = useState(place.radiusKm ?? ANY);
  const [choosing, setChoosing] = useState(false);
  const [cityText, setCityText] = useState('');
  const draft: FeedPlace = { ...place, radiusKm: radius === ANY ? null : radius };
  const hasCenter = place.city !== null || located;
  function close(next: FeedPlace = draft) {
    if (next.city !== place.city || next.radiusKm !== place.radiusKm) onChange(next);
    onClose();
  }
  return (
    <Sheet title={t('Localização do feed')} onClose={() => close()}>
      <div className="feedplace">
        <p className="dstep__label">{t('Buscando eventos em')}</p>
        <div className={`feedplace__where${place.city ? ' feedplace__where--on' : ''}`}>
          {place.city ? <LocationFilledIcon /> : <LocationIcon />}
          <span className="feedplace__text">
            <strong>{place.city ? place.city.label : t('Perto de você')}</strong>
            <span className="muted">
              {place.city ? t('Cidade escolhida por você') : located ? t('Sua localização atual') : t('Sem a sua localização: os eventos aparecem sem distância')}
            </span>
          </span>
        </div>

        {hasCenter ? (
          <label className="radius feedplace__radius" htmlFor="feed-raio">
            <span className="dstep__label">{t('Raio')}</span>
            <span className="radius__value">{radius === ANY ? t('Qualquer distância') : `${radius} km`}</span>
            <input id="feed-raio" type="range" min={FEED_RADIUS_MIN_KM} max={ANY} step={1} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
            <span className="radius__scale">
              <span>{FEED_RADIUS_MIN_KM} km</span>
              <span>{t('Qualquer distância')}</span>
            </span>
          </label>
        ) : null}

        {choosing ? (
          <CityPicker
            value={cityText}
            onChange={setCityText}
            emptyHint={t('Ainda não temos locais nessa cidade.')}
            onPick={(c) => {
              if (c.lat === undefined || c.lng === undefined) return;
              const next = withCity(draft, { label: cityLabel(c), lat: c.lat, lng: c.lng });
              close(next);
            }}
          />
        ) : (
          <Button full variant="secondary" onClick={() => setChoosing(true)}>
            <LocationIcon /> {place.city ? t('Trocar de cidade') : t('Ver eventos de outra cidade')}
          </Button>
        )}

        <Button full onClick={() => close()}>
          {t('Ver eventos')}
        </Button>
        {!isDefaultFeedPlace(place) || radius !== ANY ? (
          <button type="button" className="linkbtn feedplace__reset" onClick={() => close(DEFAULT_FEED_PLACE)}>
            {located ? t('Voltar para perto de você, qualquer distância') : t('Voltar ao padrão')}
          </button>
        ) : null}
      </div>
    </Sheet>
  );
}
