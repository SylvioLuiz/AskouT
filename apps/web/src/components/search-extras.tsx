import { useState } from 'react';
import { api } from '../client.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import { KINDS, kindLabel, rangeLabel } from '../lib/explore.ts';
import type { RangeId } from '../lib/explore.ts';
import { formatDistance } from '../lib/flash.ts';
import { formatWhen } from '../lib/chat.ts';
import { highlight } from '../lib/search-words.ts';
import type { EventKind, ExploreSuggest } from '../lib/types.ts';
import { safeStorage } from '../lib/hints.ts';
import { Link, navigate } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

/** Raio do "Perto de mim": a busca com texto também fica dentro dele. */
export const NEAR_KM = 5;

/** O nome com a parte digitada em negrito. */
function Marked({ text, typed }: { text: string; typed: string }) {
  const parts = highlight(text, typed);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.before}
      <strong>{parts.match}</strong>
      {parts.after}
    </>
  );
}

export type Shortcut = 'tonight' | 'near' | 'free' | 'weekend' | 'hot';

/** Atalhos ao tocar no campo vazio: um toque e a lista já vem filtrada. */
export function SearchShortcuts({ onPick, located }: { onPick: (s: Shortcut) => void; located: boolean }) {
  const items: { id: Shortcut; label: string }[] = [
    { id: 'tonight', label: t('Hoje à noite') },
    ...(located ? [{ id: 'near' as const, label: t('Perto de mim') }] : []),
    { id: 'free', label: t('Grátis') },
    { id: 'weekend', label: t('Fim de semana') },
    { id: 'hot', label: t('Bombando') },
  ];
  return (
    <section aria-label={t('Atalhos')}>
      <h2 className="searchpanel__h">{t('Atalhos')}</h2>
      <ul className="tagchips">
        {items.map((s) => (
          <li key={s.id}>
            <button type="button" className="fchip" onClick={() => onPick(s.id)}>
              {s.label}
            </button>
          </li>
        ))}
        <li>
          <Link to="/explorar/mapa?aberto=1" className="fchip">
            {t('Aberto agora')}
          </Link>
        </li>
        <li>
          <Link to="/descobrir" className="fchip">
            {t('Descobrir um lugar')}
          </Link>
        </li>
      </ul>
    </section>
  );
}

/**
 * Sugestões embaixo do campo enquanto a pessoa digita: locais, eventos, # e pessoas, com a parte digitada em negrito.
 * O toque leva direto. A busca completa continua saindo quando a pessoa para de digitar.
 */
export function SearchSuggestions({ query, position, onTag }: { query: string; position: { lat: number; lng: number } | undefined; onTag: (tag: string) => void }) {
  const typed = useDebounced(query.trim(), 150);
  const text = typed.replace(/^#+/, '');
  const result = useAsync<ExploreSuggest | null>(() => (text.length >= 2 ? api.exploreSuggest(typed, position).catch(() => null) : Promise.resolve(null)), [typed, position?.lat, position?.lng]);
  const s = result.data;
  if (!s || s.q !== typed) return null;
  const rows = s.venues.length + s.events.length + s.tags.length + s.people.length;
  if (rows === 0) return null;
  const now = new Date();
  return (
    <ul className="searchsug" aria-label={t('Sugestões')}>
      {s.venues.slice(0, 3).map((v) => (
        <li key={`v${v.id}`}>
          <Link to={`/bares/${encodeURIComponent(v.id)}`} className="searchsug__row">
            <span className="searchsug__kind">{t('Local')}</span>
            <span className="searchsug__name">
              <Marked text={v.name} typed={text} />
            </span>
            <span className="searchsug__meta">{[v.category, v.distanceM !== null ? formatDistance(v.distanceM) : null].filter(Boolean).join(' · ')}</span>
          </Link>
        </li>
      ))}
      {s.events.slice(0, 2).map((e) => (
        <li key={`e${e.id}`}>
          <Link to={`/eventos/${encodeURIComponent(e.id)}`} className="searchsug__row">
            <span className="searchsug__kind">{t('Evento')}</span>
            <span className="searchsug__name">
              <Marked text={e.title} typed={text} />
            </span>
            <span className="searchsug__meta">{[formatWhen(e.startsAt, e.endsAt, now), e.venueName].join(' · ')}</span>
          </Link>
        </li>
      ))}
      {s.tags.slice(0, 2).map((tg) => (
        <li key={`t${tg.tag}`}>
          <button type="button" className="searchsug__row" onClick={() => onTag(tg.tag)}>
            <span className="searchsug__kind">#</span>
            <span className="searchsug__name">
              #<Marked text={tg.tag} typed={text} />
            </span>
            <span className="searchsug__meta">{tg.count === 1 ? t('1 evento') : t('{n} eventos', { n: tg.count })}</span>
          </button>
        </li>
      ))}
      {s.people.slice(0, 2).map((p) => (
        <li key={`p${p.userId}`}>
          <Link to={`/u/${encodeURIComponent(p.username)}`} className="searchsug__row">
            <span className="searchsug__kind">{t('Pessoa')}</span>
            <span className="searchsug__name">
              <Marked text={p.displayName} typed={text} />
            </span>
            <span className="searchsug__meta">@{p.username}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Filtros ligados na busca (por palavra, atalho ou toque), cada um com × para tirar. */
export interface ActiveRefine {
  range: RangeId;
  defaultRange: RangeId;
  free: boolean;
  near: boolean;
  kind: EventKind | null;
  hot: boolean;
  located: boolean;
}

/**
 * Refinar com um toque, no lugar da fileira longa de filtros durante a busca: os filtros ligados com ×, e "+ Perto de mim",
 * "+ Grátis", "+ Hoje", "+ Hoje à noite" para os que ainda não estão.
 */
export function RefineChips({ state, onChange, onMore }: { state: ActiveRefine; onChange: (patch: Partial<Pick<ActiveRefine, 'range' | 'free' | 'near' | 'kind' | 'hot'>>) => void; onMore: () => void }) {
  const on: { key: string; label: string; off: () => void }[] = [];
  if (state.hot) on.push({ key: 'hot', label: t('Bombando'), off: () => onChange({ hot: false }) });
  if (state.range !== state.defaultRange && !state.hot) on.push({ key: 'range', label: rangeLabel(state.range), off: () => onChange({ range: state.defaultRange }) });
  if (state.near) on.push({ key: 'near', label: t('Perto de mim'), off: () => onChange({ near: false }) });
  if (state.free) on.push({ key: 'free', label: t('Grátis'), off: () => onChange({ free: false }) });
  if (state.kind) on.push({ key: 'kind', label: kindLabel(state.kind), off: () => onChange({ kind: null }) });
  const add: { key: string; label: string; set: () => void }[] = [];
  if (!state.near && state.located) add.push({ key: 'near', label: t('+ Perto de mim'), set: () => onChange({ near: true }) });
  if (!state.free) add.push({ key: 'free', label: t('+ Grátis'), set: () => onChange({ free: true }) });
  if (state.range === state.defaultRange && !state.hot) {
    add.push({ key: 'today', label: t('+ Hoje'), set: () => onChange({ range: 'today' }) });
    add.push({ key: 'tonight', label: t('+ Hoje à noite'), set: () => onChange({ range: 'tonight' }) });
  }
  return (
    <div className="filters refine" role="group" aria-label={t('Refinar a busca')}>
      {on.map((c) => (
        <button key={c.key} type="button" className="fchip fchip--on refine__on" onClick={c.off} aria-label={t('Tirar o filtro {name}', { name: c.label })}>
          {c.label} <span aria-hidden="true">×</span>
        </button>
      ))}
      {add.map((c) => (
        <button key={c.key} type="button" className="fchip refine__add" onClick={c.set}>
          {c.label}
        </button>
      ))}
      <button type="button" className="fchip" onClick={onMore} aria-haspopup="dialog">
        {t('Tipo')} <span aria-hidden="true">▾</span>
      </button>
    </div>
  );
}

const PLAN_KEY = 'askout.explore.plan.hidden';

/** Esconder vale só para esta visita: fechou o app (ou a aba) e abriu de novo, o card volta. */
function planStorage(): Storage | undefined {
  try {
    // Antes ficava no localStorage e sumia para sempre; limpa para o card voltar a quem já tinha escondido.
    safeStorage()?.removeItem(PLAN_KEY);
  } catch {
    // sem localStorage
  }
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

export interface PlanChoice {
  range: RangeId;
  kind: EventKind | null;
  near: boolean;
}

/**
 * "Pra onde hoje?": sem digitar, três toques (quando, o quê, onde) e a lista vem filtrada. Dá para esconder; o
 * Descobrir, com as perguntas mais completas, fica a um toque. Escondido, volta na próxima vez que o app abrir.
 */
export function PlanCard({ located, onDone }: { located: boolean; onDone: (choice: PlanChoice) => void }) {
  const [hidden, setHidden] = useState(() => planStorage()?.getItem(PLAN_KEY) === '1');
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [range, setRange] = useState<RangeId>('today');
  const [kind, setKind] = useState<EventKind | null>(null);
  if (hidden) return null;

  function hide() {
    try {
      planStorage()?.setItem(PLAN_KEY, '1');
    } catch {
      // sem storage: esconde só até sair da tela
    }
    setHidden(true);
  }

  function finish(near: boolean, chosenKind = kind) {
    onDone({ range, kind: chosenKind, near });
    setStep(0);
  }

  const whenOptions: { id: RangeId; label: string }[] = [
    { id: 'today', label: t('Hoje') },
    { id: 'tonight', label: t('Hoje à noite') },
    { id: 'tomorrow', label: t('Amanhã') },
    { id: 'weekend', label: t('Fim de semana') },
  ];

  return (
    <section className="plancard enter" aria-labelledby="plancard-title">
      <div className="plancard__head">
        <h2 id="plancard-title" className="plancard__title">
          {t('Pra onde hoje?')}
        </h2>
        <button type="button" className="plancard__hide" onClick={hide} aria-label={t('Esconder')}>
          ×
        </button>
      </div>
      <ol className="plancard__steps" aria-label={t('Passos')}>
        {/* A resposta entra no passo com um pequeno salto (a chave muda quando o passo é respondido). */}
        <li key={step > 0 ? `r-${range}` : 'r'} className={step === 0 ? 'is-on' : 'is-done'}>{step > 0 ? rangeLabel(range) : t('Quando')}</li>
        <li key={step > 1 ? `k-${kind ?? 'any'}` : 'k'} className={step === 1 ? 'is-on' : step > 1 ? 'is-done' : ''}>{step > 1 ? (kind ? kindLabel(kind) : t('Qualquer coisa')) : t('O quê')}</li>
        <li className={step === 2 ? 'is-on' : ''}>{t('Onde')}</li>
      </ol>
      {/* Opções do passo novo entram pela direita, uma a uma. */}
      <div key={step} className="chips plancard__chips" role="group">
        {step === 0
          ? whenOptions.map((o) => (
              <button
                key={o.id}
                type="button"
                className="chip"
                onClick={() => {
                  setRange(o.id);
                  setStep(1);
                }}
              >
                {o.label}
              </button>
            ))
          : step === 1
            ? [
                <button
                  key="any"
                  type="button"
                  className="chip"
                  onClick={() => {
                    setKind(null);
                    if (located) setStep(2);
                    else finish(false, null);
                  }}
                >
                  {t('Qualquer coisa')}
                </button>,
                ...KINDS.slice(0, 7).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setKind(k.id);
                      if (located) setStep(2);
                      else finish(false, k.id);
                    }}
                  >
                    {k.label}
                  </button>
                )),
              ]
            : [
                <button key="near" type="button" className="chip" onClick={() => finish(true)}>
                  {t('Perto de mim')}
                </button>,
                <button key="any" type="button" className="chip" onClick={() => finish(false)}>
                  {t('Em qualquer lugar')}
                </button>,
              ]}
      </div>
      <p className="plancard__foot">
        {step > 0 ? (
          <button type="button" className="linkbtn" onClick={() => setStep((s) => (s === 2 ? 1 : 0))}>
            {t('Voltar')}
          </button>
        ) : null}
        <button type="button" className="linkbtn" onClick={() => navigate('/descobrir')}>
          {t('Quer uma sugestão de lugar? Descobrir')}
        </button>
      </p>
    </section>
  );
}
