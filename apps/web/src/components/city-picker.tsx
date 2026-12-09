import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { cityLabel, matchCities } from '../lib/discovery.ts';
import type { DiscoverCity } from '../lib/discovery.ts';
import { t } from '../lib/i18n/index.ts';
import { Field, Loading } from './ui.tsx';

/**
 * Campo de cidade com sugestões das cidades que têm locais no AskouT (sem acento, com a contagem de locais).
 * Usado no Descobrir ("Em outra cidade") e na busca do Explorar.
 */
export function CityPicker({
  value,
  onChange,
  onPick,
  emptyHint = t('Ainda não temos locais nessa cidade. Dá para buscar mesmo assim.'),
}: {
  value: string;
  onChange: (text: string) => void;
  /** Tocou numa cidade da lista. */
  onPick?: (city: DiscoverCity) => void;
  emptyHint?: string;
}) {
  const cities = useAsync(() => api.discoverCities(), []);
  const all = cities.data?.items ?? [];
  const chosen = all.find((c) => cityLabel(c) === value);
  const matches = chosen ? [] : matchCities(all, value);
  const typed = value.trim().length >= 2;
  return (
    <div className="dcity">
      <Field label={t('Cidade')} value={value} onChange={onChange} maxLength={80} autoComplete="off" placeholder={t('Comece a digitar, ex.: Santos')} />
      {chosen ? (
        <p className="dcity__chosen">
          {t('{n} locais no AskouT em {city}', { n: chosen.venues, city: chosen.name })}
          <button type="button" className="linkbtn" onClick={() => onChange('')}>
            {t('Trocar')}
          </button>
        </p>
      ) : (
        <>
          <p className="dstep__label">{typed ? t('Cidades com locais no AskouT') : t('Cidades com mais locais no AskouT')}</p>
          {cities.loading && !cities.data ? <Loading shape="lines" rows={2} /> : null}
          {matches.length > 0 ? (
            <ul className="dcity__list" role="listbox" aria-label={t('Cidades')}>
              {matches.map((c) => (
                <li key={cityLabel(c)}>
                  <button type="button" role="option" aria-selected={false} className="dcity__opt" onClick={() => {
                      onChange(cityLabel(c));
                      onPick?.(c);
                    }}>
                    <span className="dcity__name">{c.name}{c.uf ? <span className="dcity__uf"> {c.uf}</span> : null}</span>
                    <span className="dcity__n">{c.venues === 1 ? t('1 local') : t('{n} locais', { n: c.venues })}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : cities.data && typed ? (
            <p className="muted">{emptyHint}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
