import { Button } from './ui.tsx';
import { t } from '../lib/i18n/index.ts';
import type { PlaceSearchResult } from '../lib/types.ts';

/**
 * Rodapé da busca de lugar pelo nome: crédito das fontes e o botão "Buscar mais no Google". A busca normal usa o AskouT
 * e o OpenStreetMap (grátis); o Google cobra por busca, por isso só entra quando a pessoa pede. Com `prompt`, o botão
 * vira a última linha da lista ("Não é nenhum desses?"), como último recurso.
 */
export function PlaceSearchMore({ data, google, busy, onGoogle, prompt = false }: { data: PlaceSearchResult | null | undefined; google: boolean; busy?: boolean; onGoogle: () => void; prompt?: boolean }) {
  if (!data) return null;
  const fromGoogle = data.places.some((p) => p.source === 'GOOGLE');
  const fromOsm = data.places.some((p) => p.source === 'OSM');
  const canGoogle = data.canSearchGoogle && !google;
  return (
    <>
      {canGoogle && prompt ? (
        <p className="placesearch__google">
          <span>{data.places.length > 0 ? t('Não é nenhum desses?') : t('Não achou?')}</span>
          <button type="button" className="linkbtn" disabled={busy} onClick={onGoogle}>
            {t('Procurar no Google')}
          </button>
        </p>
      ) : canGoogle ? (
        <Button variant="secondary" small disabled={busy} onClick={onGoogle}>
          {t('Buscar mais no Google')}
        </Button>
      ) : null}
      {data.googlePaused && !fromGoogle ? <p className="muted">{t('A busca no Google atingiu o limite de hoje. Mostrando só o AskouT e o OpenStreetMap.')}</p> : null}
      {fromGoogle ? <p className="muted">{t('Resultados do Google.')}</p> : null}
      {fromOsm ? <p className="muted">{t('Resultados do OpenStreetMap.')}</p> : null}
    </>
  );
}
