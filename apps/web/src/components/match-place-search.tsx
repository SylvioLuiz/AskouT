import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../client.ts';
import { Button, Notice, EmptyState } from './ui.tsx';
import { formatDistance, placeFit, type Point } from '../lib/flash.ts';
import { t } from '../lib/i18n/index.ts';
import { toApiError } from '../lib/errors.ts';
import type { ExplorePlace, PlaceSearchResult } from '../lib/types.ts';
import { PlaceSearchMore } from './place-search-more.tsx';

const MIN_CHARS = 2;

interface Props {
  /** Ponto de referência da busca (sua posição ou o meio do caminho). */
  center: { lat: number; lng: number } | undefined;
  otherName: string;
  busy: boolean;
  /** Já começa com a busca aberta. */
  startOpen?: boolean;
  /** Textos de outro uso (ex.: escolher o lugar já no convite do NOW). */
  title?: string;
  hint?: string;
  actionLabel?: string;
  /**
   * Sempre aberta, sem título nem "Fechar": só o campo, no topo de "Lugares entre vocês". Sem texto digitado não mostra
   * nada embaixo (quem está em volta mostra os lugares no meio do caminho).
   */
  inline?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Dentro de uma folha que já tem título: sem o título e sem o "Fechar" próprios. */
  headless?: boolean;
  /** Sem texto digitado, mostra lugares perto do centro como sugestão. */
  nearby?: boolean;
  /** As posições dos dois: cada resultado mostra a distância de cada um e se fica no caminho. */
  me?: Point | undefined;
  them?: Point | undefined;
  /** Avisa quando há uma busca de verdade (2 letras ou mais), para quem está em volta esconder o resto. */
  onSearching?: (active: boolean) => void;
  /** Os lugares achados, para mostrar no mapa. */
  onResults?: (places: readonly ExplorePlace[]) => void;
  /** Só na busca aberta: algo entre o campo e os resultados (o mapa com os lugares achados). */
  aboveResults?: ReactNode;
  onSuggest: (place: ExplorePlace) => void;
}

/**
 * Busca de lugar pelo nome (bar, restaurante, parque): no chat, na página do encontro e no convite do NOW. Com as
 * posições dos dois, cada resultado diz a distância de cada um e se fica no caminho.
 */
export function MatchPlaceSearch({ center, otherName, busy, startOpen = false, title, hint, actionLabel, inline = false, placeholder, autoFocus, headless = false, nearby = false, me, them, onSearching, onResults, aboveResults, onSuggest }: Props) {
  const heading = title ?? t('Sugerir outro lugar');
  const [open, setOpen] = useState(startOpen || inline);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ExplorePlace[] | undefined>();
  const [data, setData] = useState<PlaceSearchResult | undefined>();
  // "Buscar mais no Google" vale só para o texto em que foi apertado.
  const [googleFor, setGoogleFor] = useState<string | null>(null);
  const google = googleFor !== null && googleFor === q.trim();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const searching = open && q.trim().length >= MIN_CHARS;

  const searchingRef = useRef(onSearching);
  searchingRef.current = onSearching;
  useEffect(() => searchingRef.current?.(searching), [searching]);
  const resultsRef = useRef(onResults);
  resultsRef.current = onResults;
  useEffect(() => resultsRef.current?.(searching ? (results ?? []) : []), [results, searching]);

  useEffect(() => {
    const text = q.trim();
    if (!open || text.length < MIN_CHARS) {
      setResults(undefined);
      setData(undefined);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        // Sem limite de distância: qualquer lugar pelo nome ou endereço (os mais perto de vocês aparecem primeiro).
        .searchPlaces({ q: text, ...(center ? { lat: center.lat, lng: center.lng } : {}), google })
        .then((r) => {
          if (cancelled) return;
          setResults(r.places);
          setData(r);
          setError(undefined);
        })
        .catch((failure: unknown) => {
          if (cancelled) return;
          // A lista anterior era de outro texto: com erro, fica só a mensagem.
          setResults(undefined);
          setData(undefined);
          setError(toApiError(failure).message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, open, center?.lat, center?.lng, google]);

  // Sugestões perto (sem texto): carregadas uma vez por centro.
  const [near, setNear] = useState<ExplorePlace[] | undefined>();
  const [nearLoading, setNearLoading] = useState(false);
  useEffect(() => {
    if (!nearby || !open || !center) return;
    let cancelled = false;
    setNearLoading(true);
    api
      .explorePlaces({ lat: center.lat, lng: center.lng, radiusKm: 3 })
      .then((r) => {
        if (!cancelled) setNear(r.places.slice(0, 12));
      })
      .catch(() => {
        if (!cancelled) setNear([]);
      })
      .finally(() => {
        if (!cancelled) setNearLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nearby, open, center?.lat, center?.lng]);

  if (!open) {
    return (
      <div className="placesearch placesearch--closed">
        <Button variant="secondary" full onClick={() => setOpen(true)}>
          {heading}
        </Button>
      </div>
    );
  }

  const input = (
    <div className={`placesearch__field${inline ? ' placesearch__field--inline' : ''}`}>
      <SearchGlyph />
      <input
        className="field__input"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoFocus={autoFocus ?? !inline}
        placeholder={placeholder ?? t('Nome do bar, restaurante ou lugar')}
        aria-label={t('Nome do lugar')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
    </div>
  );

  const items = (places: readonly ExplorePlace[]) => (
        <ul className="placesearch__list">
          {places.map((p) => {
            const fit = me && them ? placeFit(me, them, p) : undefined;
            return (
              <li key={p.key} className="placesearch__item">
                <span className="placesearch__text">
                  <span className="placesearch__name">
                    <strong>{p.name}</strong>
                    {fit ? (
                      <span className={`placefit placefit--${fit.fit === 'ON_WAY' ? 'ok' : 'far'}`}>
                        {fit.fit === 'ON_WAY' ? t('No caminho') : fit.fit === 'FAR_THEM' ? t('Mais longe para {name}', { name: otherName }) : t('Mais longe para você')}
                      </span>
                    ) : null}
                  </span>
                  {p.address ? <span className="muted">{p.address}</span> : null}
                  {fit ? (
                    <span className="muted">{t('Você a {me} · {name} a {them}', { me: formatDistance(fit.meM), name: otherName, them: formatDistance(fit.themM) })}</span>
                  ) : p.distanceM !== null ? (
                    <span className="muted">{formatDistance(p.distanceM)}</span>
                  ) : null}
                </span>
                <Button small variant={fit && fit.fit !== 'ON_WAY' ? 'secondary' : 'primary'} disabled={busy} onClick={() => onSuggest(p)}>
                  {actionLabel ?? t('Sugerir')}
                </Button>
              </li>
            );
          })}
        </ul>
  );

  const nearList =
    nearby && !searching ? (
      nearLoading ? (
        <p className="muted">{t('Buscando…')}</p>
      ) : near && near.length > 0 ? (
        <>
          <p className="muted">{t('Sugestões por perto')}</p>
          {items(near)}
        </>
      ) : null
    ) : null;

  const list = (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {loading ? <p className="muted">{t('Buscando…')}</p> : null}
      {!loading && !error && results && results.length === 0 ? <EmptyState compact title={t('Nada encontrado com esse nome por aqui.')} /> : null}
      {results && results.length > 0 ? items(results) : null}
      {nearList}
      <PlaceSearchMore data={data} google={google} busy={loading} onGoogle={() => setGoogleFor(q.trim())} prompt={inline || me !== undefined} />
    </>
  );

  if (inline) {
    return (
      <div className="placesearch placesearch--inline">
        {input}
        {searching ? (
          <>
            {aboveResults}
            {list}
          </>
        ) : null}
      </div>
    );
  }

  return (
    <section className="placesearch" aria-label={heading}>
      {headless ? null : (
        <div className="placesearch__head">
          <h2 className="matchplaces__h">{heading}</h2>
          <button type="button" className="linkbtn" onClick={() => setOpen(false)}>
            {t('Fechar')}
          </button>
        </div>
      )}
      <p className="muted">{hint ?? t('Pesquise qualquer lugar, mesmo fora do caminho. {name} recebe um aviso com a sua sugestão.', { name: otherName })}</p>
      {input}
      {list}
    </section>
  );
}

function SearchGlyph() {
  return (
    <svg className="placesearch__glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
