import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import type { NowNudgeConfig, NowNudgeRun, NowNudgeSlot, NowNudgeState } from '../types.ts';
import { Badge, Loadable, PageHead } from '../ui.tsx';
import { PushDetail } from './pushes.tsx';

const TITLE_MAX = 80;
const BODY_MAX = 240;
const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

type Layer = 'both' | 'activity' | 'nowOn';

const slotKey = (s: NowNudgeSlot) => s.day * 24 + s.hour;
const sortSlots = (slots: NowNudgeSlot[]) => [...slots].sort((a, b) => slotKey(a) - slotKey(b));
export const slotLabel = (s: NowNudgeSlot) => `${DAYS_SHORT[s.day]} ${String(s.hour).padStart(2, '0')}h`;

function percent(part: number, total: number): string {
  if (total === 0) return '—';
  return `${Math.round((part / total) * 100)}%`;
}

/** Intensidade de 0 a 1 de cada dia e hora, na camada escolhida. */
function heat(peaks: NowNudgeState['peaks'], layer: Layer): number[][] {
  const maxA = Math.max(0, ...peaks.activity.flat());
  const maxN = Math.max(0, ...peaks.nowOn.flat());
  return peaks.activity.map((row, d) =>
    row.map((a, h) => {
      const n = peaks.nowOn[d]![h]!;
      const ra = maxA > 0 ? a / maxA : 0;
      const rn = maxN > 0 ? n / maxN : 0;
      return layer === 'activity' ? ra : layer === 'nowOn' ? rn : maxA > 0 && maxN > 0 ? (ra + rn) / 2 : ra + rn;
    }),
  );
}

function PeakGrid({ state, slots, onToggle }: { state: NowNudgeState; slots: NowNudgeSlot[]; onToggle: (s: NowNudgeSlot) => void }) {
  const [layer, setLayer] = useState<Layer>('both');
  const values = heat(state.peaks, layer);
  const picked = new Set(slots.map(slotKey));
  const suggested = new Set(state.peaks.suggested.map(slotKey));
  return (
    <>
      <div className="nudge__legend">
        <span className="seg" role="radiogroup" aria-label="O que mostrar">
          {(
            [
              ['both', 'Uso do app + NOW'],
              ['activity', 'Uso do app'],
              ['nowOn', 'NOW ligado'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={layer === v} className={layer === v ? 'btn btn--small btn--primary' : 'btn btn--small'} onClick={() => setLayer(v)}>
              {label}
            </button>
          ))}
        </span>
        <span className="muted small">
          Últimas {state.peaks.weeks} semanas, horário de Brasília. Mais escuro = mais gente. <span className="nudge__mark nudge__mark--sug">★</span> sugestão · <span className="nudge__mark nudge__mark--on">✓</span> marcado
        </span>
      </div>
      <div className="nudge__gridwrap">
        <table className="nudge__grid">
          <thead>
            <tr>
              <th scope="col" />
              {HOURS.map((h) => (
                <th key={h} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day, d) => (
              <tr key={day}>
                <th scope="row">{DAYS_SHORT[d]}</th>
                {HOURS.map((h) => {
                  const v = values[d]![h]!;
                  const on = picked.has(d * 24 + h);
                  const sug = suggested.has(d * 24 + h);
                  const a = state.peaks.activity[d]![h]!;
                  const n = state.peaks.nowOn[d]![h]!;
                  return (
                    <td key={h}>
                      <button
                        type="button"
                        className={`nudge__cell${on ? ' nudge__cell--on' : ''}`}
                        style={{ background: `color-mix(in srgb, var(--brand) ${Math.round(v * 85)}%, var(--surface))`, color: v > 0.55 ? 'var(--brand-ink)' : 'inherit' }}
                        aria-pressed={on}
                        aria-label={`${day} ${h}h: ${a} pessoas usando o app, ${n} vezes NOW ligado${on ? ', marcado' : ''}${sug ? ', sugerido' : ''}`}
                        title={`${day} ${h}h · ${a} pessoas no app · NOW ligado ${n}x`}
                        onClick={() => onToggle({ day: d, hour: h })}
                      >
                        {on ? '✓' : sug ? '★' : ''}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {state.peaks.truncated ? <p className="muted small">Muitos dados no período: os mais antigos ficaram de fora da conta.</p> : null}
    </>
  );
}

function RunStatus({ run }: { run: NowNudgeRun }) {
  if (run.status === 'SENT') return <Badge tone="ok">Enviada</Badge>;
  if (run.status === 'SCHEDULED' || run.status === 'SENDING') return <Badge tone="info">Enviando</Badge>;
  if (run.status === 'CANCELED') return <Badge tone="warn">Cancelada</Badge>;
  return <Badge>Apagada</Badge>;
}

function Form({ state, onSaved }: { state: NowNudgeState; onSaved: (s: NowNudgeState) => void }) {
  const [draft, setDraft] = useState<NowNudgeConfig>(state.config);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(state.config), [state.config]);
  const changed = JSON.stringify(draft) !== JSON.stringify(state.config);
  const set = <K extends keyof NowNudgeConfig>(k: K, v: NowNudgeConfig[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [k]: v }));
  };

  function toggleSlot(s: NowNudgeSlot) {
    const has = draft.slots.some((x) => slotKey(x) === slotKey(s));
    set('slots', sortSlots(has ? draft.slots.filter((x) => slotKey(x) !== slotKey(s)) : [...draft.slots, s]));
  }

  function togglePlatform(p: 'IOS' | 'ANDROID') {
    set('platforms', draft.platforms.includes(p) ? draft.platforms.filter((x) => x !== p) : (['IOS', 'ANDROID'] as const).filter((x) => x === p || draft.platforms.includes(x)));
  }

  async function save() {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      onSaved(await api.saveNowNudge({ ...draft, title: draft.title.trim(), body: draft.body.trim() }));
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields ?? {});
      } else setError('Algo deu errado. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  const suggestion = state.peaks.suggested;
  return (
    <div className="pushform">
      <div className="pushform__main">
        <section className="pushform__step">
          <h3>1. Ligar</h3>
          <label className="check">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Mandar sozinho nos dias e horários marcados
          </label>
          <p className="muted small">Sai no começo da hora marcada (horário de Brasília), nos aparelhos escolhidos. Para não virar spam, cada pessoa recebe no máximo 2 por semana, com pelo menos 44 h entre um e outro, e só se abriu o app nos últimos 30 dias, tem amigos e ainda não ligou o NOW no dia. Quem desligou o “Quem topa hoje?” em Notificações não recebe. Cada envio aparece também em Notificações, com o relatório de entrega.</p>
        </section>
        <section className="pushform__step">
          <h3>2. Mensagem</h3>
          <label className="pushform__label" htmlFor="nudge-title">Título</label>
          <input id="nudge-title" className="pushform__input" value={draft.title} maxLength={TITLE_MAX} onChange={(e) => set('title', e.target.value)} />
          {fields.title ? <span className="small alert">{fields.title}</span> : null}
          <label className="pushform__label" htmlFor="nudge-body">Texto</label>
          <textarea id="nudge-body" className="pushform__input" rows={2} value={draft.body} maxLength={BODY_MAX} onChange={(e) => set('body', e.target.value)} />
          {fields.body ? <span className="small alert">{fields.body}</span> : null}
          <p className="muted small">Ao tocar, abre a tela do NOW.</p>
        </section>
        <section className="pushform__step">
          <h3>3. Aparelhos</h3>
          <span className="record__checks">
            <label className="check">
              <input type="checkbox" checked={draft.platforms.includes('IOS')} onChange={() => togglePlatform('IOS')} /> iPhone
            </label>
            <label className="check">
              <input type="checkbox" checked={draft.platforms.includes('ANDROID')} onChange={() => togglePlatform('ANDROID')} /> Android
            </label>
          </span>
          {fields.platforms ? <span className="small alert">{fields.platforms}</span> : null}
        </section>
        <section className="pushform__step">
          <h3>4. Dias e horários</h3>
          <p className="muted small">
            Clique nas horas para marcar ou desmarcar.{' '}
            {state.peaks.fromData ? 'Sugestão pelos picos: ' : 'Ainda sem dados suficientes; um palpite: '}
            <strong>{suggestion.map(slotLabel).join(', ') || '—'}</strong>.{' '}
            <button type="button" className="btn btn--small" onClick={() => set('slots', sortSlots(suggestion))} disabled={suggestion.length === 0}>
              Usar sugestão
            </button>{' '}
            <button type="button" className="btn btn--small" onClick={() => set('slots', [])} disabled={draft.slots.length === 0}>
              Limpar
            </button>
          </p>
          <PeakGrid state={state} slots={draft.slots} onToggle={toggleSlot} />
          {fields.slots ? <span className="small alert">{fields.slots}</span> : null}
        </section>
      </div>
      <aside className="pushform__side">
        <div className="pushpreview">
          <span className="pushpreview__app">AskouT · agora</span>
          <strong>{draft.title.trim() || 'Título da notificação'}</strong>
          <span>{draft.body.trim() || 'Texto da notificação'}</span>
        </div>
        <ul className="pushform__summary">
          <li>{draft.enabled ? <Badge tone="ok">Ligado</Badge> : <Badge>Desligado</Badge>}</li>
          <li>Horários: {draft.slots.length > 0 ? draft.slots.map(slotLabel).join(', ') : 'nenhum'}</li>
          <li>Aparelhos: {draft.platforms.map((p) => (p === 'IOS' ? 'iPhone' : 'Android')).join(' e ') || '—'}</li>
          {!changed && state.next ? <li>Próximo envio: {formatDateTime(state.next)}</li> : null}
        </ul>
        {error ? (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        ) : null}
        {saved && !changed ? <p className="notice">Salvo.</p> : null}
        <button type="button" className="btn btn--primary pushform__send" onClick={() => void save()} disabled={busy || !changed}>
          {busy ? 'Salvando…' : 'Salvar'}
        </button>
      </aside>
    </div>
  );
}

export function NowNudgePage() {
  const state = useAsync(() => api.nowNudge(), []);
  const [fresh, setFresh] = useState<NowNudgeState>();
  const [open, setOpen] = useState<string>();
  const data = fresh ?? state.data;
  return (
    <>
      <PageHead title="Quem topa hoje?" hint="Chamada para ligar o NOW, mandada sozinha nos dias e horários de pico. Abaixo, quantas pessoas que receberam ligaram o NOW nas 3 horas seguintes." />
      <Loadable state={data ? { ...state, data } : state} empty="" isEmpty={() => false}>
        {(d) => (
          <>
            <Form state={d} onSaved={setFresh} />
            <h2 className="section">Últimos envios</h2>
            {d.runs.length === 0 ? (
              <p className="muted">Nenhum envio ainda.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Receberam</th>
                    <th scope="col">Tocaram</th>
                    <th scope="col">Ligaram o NOW em 3 h</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {d.runs.map((r) => (
                    <tr key={r.pushId}>
                      <td>{formatDateTime(r.at)}</td>
                      <td>
                        <RunStatus run={r} />
                      </td>
                      <td>{r.reached}</td>
                      <td>
                        {r.opened} <span className="muted small">({percent(r.opened, r.reached)})</span>
                      </td>
                      <td>
                        {r.turnedOn} <span className="muted small">({percent(r.turnedOn, r.reached)})</span>
                        {r.counting ? <span className="muted small"> · ainda contando</span> : null}
                      </td>
                      <td>
                        {r.status !== 'MISSING' ? (
                          <button type="button" className="btn btn--small" onClick={() => setOpen(r.pushId)}>
                            Relatório
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Loadable>
      {open ? <PushDetail id={open} onClose={() => setOpen(undefined)} onChanged={state.reload} /> : null}
    </>
  );
}
