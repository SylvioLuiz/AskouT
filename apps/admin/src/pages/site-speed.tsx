import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import {
  coreWebVitals, FIELD_LABELS, fieldTone, formatMetric, gaugeDash, LAB_HINTS, LAB_LABELS, performanceDelta, SCORE_LABELS, scoreTone, TONE_TEXT, unitTone,
} from '../site-speed.ts';
import type { SpeedTone } from '../site-speed.ts';
import type { SiteSpeedReport, SpeedHistoryPoint, SpeedResult, SpeedRunState, SpeedScoreId, SpeedSiteView, SpeedStrategy } from '../types.ts';
import { Loadable, Modal, PageHead, Tabs } from '../ui.tsx';
import '../site-speed.css';

const STRATEGIES: { value: SpeedStrategy; label: string }[] = [
  { value: 'mobile', label: 'Celular' },
  { value: 'desktop', label: 'Computador' },
];
const SCORE_IDS: SpeedScoreId[] = ['performance', 'accessibility', 'bestPractices', 'seo'];
const key = (siteId: string, s: SpeedStrategy) => `${siteId}.${s}`;

/** Bolinha, quadrado ou triângulo, como o PageSpeed: a cor nunca aparece sozinha (vem com o texto do lado). */
function Mark({ tone }: { tone: SpeedTone }) {
  return <span className={`speed-mark speed-mark--${tone}`} aria-hidden="true" />;
}

function Gauge({ id, score }: { id: SpeedScoreId; score: number | null }) {
  const tone = scoreTone(score);
  const r = 26;
  return (
    <div className={`speed-gauge speed-gauge--${tone}`}>
      <svg viewBox="0 0 64 64" width="72" height="72" role="img" aria-label={`${SCORE_LABELS[id]}: ${score ?? 'sem nota'}${score === null ? '' : ` de 100, ${TONE_TEXT[tone].toLowerCase()}`}`}>
        <circle className="speed-gauge__track" cx="32" cy="32" r={r} />
        <circle className="speed-gauge__arc" cx="32" cy="32" r={r} strokeDasharray={gaugeDash(score, r)} transform="rotate(-90 32 32)" />
        <text x="32" y="32" dominantBaseline="central" textAnchor="middle" className="speed-gauge__num">
          {score ?? '?'}
        </text>
      </svg>
      <span className="speed-gauge__label">{SCORE_LABELS[id]}</span>
    </div>
  );
}

function FieldBlock({ field }: { field: SpeedResult['field'] }) {
  if (!field) {
    return (
      <section className="speed-block">
        <h3>Experiência real das pessoas</h3>
        <p className="muted small">O Google ainda não tem visitas suficientes desse site no Chrome para mostrar dados reais. Vale o diagnóstico abaixo, que é uma simulação.</p>
      </section>
    );
  }
  const cwv = coreWebVitals(field);
  return (
    <section className="speed-block">
      <h3>Experiência real das pessoas</h3>
      <p className="small">
        {cwv ? (
          <>
            <Mark tone={cwv === 'passed' ? 'ok' : 'bad'} /> Avaliação das Core Web Vitals: <strong>{cwv === 'passed' ? 'Aprovada' : 'Reprovada'}</strong>
          </>
        ) : (
          'Sem avaliação das Core Web Vitals (faltam dados).'
        )}
        <span className="muted"> · Últimos 28 dias, visitas no Chrome{field.scope === 'origin' ? ', do site inteiro (a página sozinha não tem visitas suficientes)' : ''}.</span>
      </p>
      <ul className="speed-field">
        {field.metrics.map((m) => {
          const tone = fieldTone(m.category);
          return (
            <li key={m.id}>
              <span className="speed-field__name">{FIELD_LABELS[m.id]}</span>
              <span className={`speed-field__value speed-ink--${tone}`}>
                <Mark tone={tone} /> {formatMetric(m.id, m.p75)}
              </span>
              <span className="muted small">{TONE_TEXT[tone]}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Desempenho a cada medição (uma linha só), com a nota na dica ao passar o mouse e a tabela logo abaixo. */
function History({ history }: { history: SpeedHistoryPoint[] }) {
  const [hover, setHover] = useState<number>();
  const points = history.filter((h) => h.scores.performance !== null);
  if (points.length < 2) return <p className="muted small">O histórico aparece a partir da segunda medição. A gestão mede sozinha uma vez por dia.</p>;
  const w = 560;
  const h = 120;
  const pad = { l: 26, r: 8, t: 8, b: 8 };
  // Eixo de baixo um pouco abaixo da pior nota (sem passar de 0), para a linha não ficar espremida no alto.
  const lo = Math.max(0, Math.floor((Math.min(50, ...points.map((p) => p.scores.performance!)) - 10) / 10) * 10);
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (100 - lo)) * (h - pad.t - pad.b);
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.scores.performance!).toFixed(1)}`).join(' ');
  const sel = hover === undefined ? undefined : points[hover];
  return (
    <div className="speed-history">
      <svg viewBox={`0 0 ${w} ${h}`} className="speed-history__chart" role="img" aria-label="Nota de desempenho a cada medição" onMouseLeave={() => setHover(undefined)}>
        {[lo, 50, 90].filter((v, i, a) => a.indexOf(v) === i).map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={w - pad.r} y1={y(v)} y2={y(v)} className="speed-history__grid" />
            <text x={pad.l - 4} y={y(v)} className="speed-history__axis" textAnchor="end" dominantBaseline="central">
              {v}
            </text>
          </g>
        ))}
        <path d={d} className="speed-history__line" />
        {points.map((p, i) => (
          <g key={p.at} onMouseEnter={() => setHover(i)}>
            <rect x={x(i) - (w / points.length) / 2} y={0} width={w / points.length} height={h} fill="transparent" />
            {hover === i ? <line x1={x(i)} x2={x(i)} y1={pad.t} y2={h - pad.b} className="speed-history__cross" /> : null}
            {hover === i || i === points.length - 1 ? <circle cx={x(i)} cy={y(p.scores.performance!)} r={4} className="speed-history__dot" /> : null}
          </g>
        ))}
      </svg>
      <p className="small speed-history__tip" aria-live="polite">
        {sel ? `${formatDateTime(sel.at)}: desempenho ${sel.scores.performance}` : `${points.length} medições, de ${formatDateTime(points[0]!.at)} a ${formatDateTime(points[points.length - 1]!.at)}`}
      </p>
      <details className="small">
        <summary>Ver em tabela</summary>
        <table className="table speed-history__table">
          <thead>
            <tr>
              <th>Quando</th>
              {SCORE_IDS.map((id) => (
                <th key={id}>{SCORE_LABELS[id]}</th>
              ))}
              <th>LCP</th>
            </tr>
          </thead>
          <tbody>
            {[...history].reverse().map((p) => (
              <tr key={p.at}>
                <td>{formatDateTime(p.at)}</td>
                {SCORE_IDS.map((id) => (
                  <td key={id}>{p.scores[id] ?? '—'}</td>
                ))}
                <td>{formatMetric('LCP', p.lcpMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function RunView({ run }: { run: SpeedRunState }) {
  const r = run.last;
  if (!r) return <p className="muted">Ainda não foi medido. Toque em &quot;Medir agora&quot;.</p>;
  const delta = performanceDelta(run.history);
  return (
    <>
      <FieldBlock field={r.field} />
      <section className="speed-block">
        <h3>Diagnóstico (simulação do Google)</h3>
        <div className="speed-gauges">
          {SCORE_IDS.map((id) => (
            <Gauge key={id} id={id} score={r.scores[id]} />
          ))}
        </div>
        <p className="muted small">
          Medido em {formatDateTime(r.fetchedAt)}
          {r.lighthouseVersion ? ` · Lighthouse ${r.lighthouseVersion}` : ''}
          {delta !== null && delta !== 0 ? ` · Desempenho ${delta > 0 ? `subiu ${delta}` : `caiu ${-delta}`} desde a medição anterior` : ''}
        </p>
        <div className="speed-lab">
          <ul className="speed-metrics">
            {r.metrics.map((m) => {
              const tone = unitTone(m.score);
              return (
                <li key={m.id} title={LAB_HINTS[m.id]}>
                  <span className="speed-metrics__name">
                    <Mark tone={tone} /> {LAB_LABELS[m.id]}
                  </span>
                  <span className={`speed-metrics__value speed-ink--${tone}`}>{m.display ?? formatMetric(m.id, m.value)}</span>
                  <span className="muted small">{LAB_HINTS[m.id]}</span>
                </li>
              );
            })}
          </ul>
          {r.screenshot ? <img className="speed-shot" src={r.screenshot} alt="Como a página ficou no fim do carregamento" /> : null}
        </div>
      </section>
      {r.opportunities.length > 0 ? (
        <section className="speed-block">
          <h3>O que melhorar</h3>
          <ul className="speed-opps">
            {r.opportunities.map((o) => {
              const tone = unitTone(o.score);
              return (
                <li key={o.id}>
                  <Mark tone={tone} />
                  <span>{o.title}</span>
                  {o.display ? <span className="muted small">{o.display}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <section className="speed-block">
        <h3>Histórico do desempenho</h3>
        <History history={run.history} />
      </section>
    </>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <>{Math.round((now - since) / 1000)} s</>;
}

function SiteCard({ site, busy, onMeasure }: { site: SpeedSiteView; busy: Record<string, number>; onMeasure: (site: SpeedSiteView) => void }) {
  const [strategy, setStrategy] = useState<SpeedStrategy>('mobile');
  const run = site.runs[strategy];
  const started = busy[key(site.id, strategy)];
  const anyBusy = STRATEGIES.some((s) => busy[key(site.id, s.value)] !== undefined);
  return (
    <article className="speed-site">
      <header className="speed-site__head">
        <div>
          <h2>{site.name}</h2>
          <a href={site.url} target="_blank" rel="noreferrer" className="small">
            {site.url}
          </a>
        </div>
        <div className="speed-site__scores" aria-label="Desempenho no celular e no computador">
          {STRATEGIES.map((s) => {
            const v = site.runs[s.value].last?.scores.performance ?? null;
            return (
              <span key={s.value} className="small">
                <Mark tone={scoreTone(v)} /> {s.label}: <strong>{v ?? '—'}</strong>
              </span>
            );
          })}
        </div>
        <button type="button" className="btn btn--primary" onClick={() => onMeasure(site)} disabled={anyBusy}>
          {anyBusy ? 'Medindo…' : 'Medir agora'}
        </button>
      </header>
      <Tabs value={strategy} onChange={setStrategy} options={STRATEGIES} />
      {started !== undefined ? (
        <p className="notice" role="status">
          Medindo no {strategy === 'mobile' ? 'celular' : 'computador'}… <Elapsed since={started} /> (o Google leva até 1 minuto).
        </p>
      ) : null}
      {run.error ? (
        <p className="notice notice--bad" role="alert">
          {formatDateTime(run.error.at)}: {run.error.message}
          {run.last ? ' Abaixo, a última medição que deu certo.' : ''}
        </p>
      ) : null}
      <RunView run={run} />
    </article>
  );
}

type Row = { id?: string; name: string; url: string };

function SitesDialog({ report, onClose, onSaved }: { report: SiteSpeedReport; onClose: () => void; onSaved: (r: SiteSpeedReport) => void }) {
  const [rows, setRows] = useState<Row[]>(report.sites.map(({ id, name, url }) => ({ id, name, url })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      onSaved(await api.saveSpeedSites(rows));
      onClose();
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields ?? {});
      } else setError('Algo deu errado. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Sites medidos" onClose={onClose}>
      <p className="muted small">Qualquer site público entra aqui. Tirar um site da lista apaga o histórico dele da tela.</p>
      <div className="speed-rows">
        {rows.map((r, i) => (
          <div key={r.id ?? `novo-${i}`} className="speed-row">
            <label className="visually-hidden" htmlFor={`speed-name-${i}`}>
              Nome
            </label>
            <input id={`speed-name-${i}`} className="pushform__input" placeholder="Nome (ex.: Thunderbold)" value={r.name} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
            <label className="visually-hidden" htmlFor={`speed-url-${i}`}>
              Endereço
            </label>
            <input id={`speed-url-${i}`} className="pushform__input" placeholder="https://…" value={r.url} inputMode="url" onChange={(e) => set(i, { url: e.target.value })} />
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`Tirar ${r.name || 'este site'}`}>
              Tirar
            </button>
            {fields[`${i}.name`] || fields[`${i}.url`] ? <span className="small alert speed-row__err">{fields[`${i}.name`] ?? fields[`${i}.url`]}</span> : null}
          </div>
        ))}
      </div>
      {rows.length < 10 ? (
        <button type="button" className="btn btn--small" onClick={() => setRows((rs) => [...rs, { name: '', url: '' }])}>
          + Incluir site
        </button>
      ) : null}
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="modal__actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </Modal>
  );
}

export function SiteSpeedPage() {
  const state = useAsync(() => api.siteSpeed(), []);
  const [fresh, setFresh] = useState<SiteSpeedReport>();
  const [busy, setBusy] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState(false);
  const report = fresh ?? state.data;

  /** Troca só a medição que voltou (celular e computador voltam em tempos diferentes). */
  function merge(site: SpeedSiteView, strategy: SpeedStrategy) {
    setFresh((cur) => {
      const base = cur ?? state.data;
      if (!base) return cur;
      return { ...base, sites: base.sites.map((s) => (s.id === site.id ? { ...s, runs: { ...s.runs, [strategy]: site.runs[strategy] } } : s)) };
    });
  }

  async function measureOne(site: SpeedSiteView, strategy: SpeedStrategy) {
    const k = key(site.id, strategy);
    setBusy((b) => ({ ...b, [k]: Date.now() }));
    try {
      merge(await api.measureSite(site.id, strategy), strategy);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'Não foi possível medir agora. Tente de novo.';
      merge({ ...site, runs: { ...site.runs, [strategy]: { ...site.runs[strategy], error: { at: new Date().toISOString(), message } } } }, strategy);
    } finally {
      setBusy((b) => {
        const { [k]: _, ...rest } = b;
        return rest;
      });
    }
  }

  const measure = (site: SpeedSiteView) => Promise.all(STRATEGIES.map((s) => measureOne(site, s.value)));

  async function measureAll() {
    // Um site de cada vez (celular e computador juntos), para não estourar a cota por minuto do Google.
    for (const site of report?.sites ?? []) await measure(site);
  }

  const anyBusy = Object.keys(busy).length > 0;
  return (
    <>
      <PageHead title="Velocidade dos sites" hint="Igual ao PageSpeed Insights do Google: notas de desempenho, acessibilidade, boas práticas e SEO, no celular e no computador. Mede sozinho uma vez por dia.">
        {report ? (
          <>
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              Sites medidos
            </button>
            <button type="button" className="btn btn--primary" onClick={() => void measureAll()} disabled={anyBusy || report.sites.length === 0}>
              Medir todos
            </button>
          </>
        ) : null}
      </PageHead>
      <Loadable state={report ? { ...state, data: report } : state} empty="Nenhum site na lista. Use “Sites medidos” para incluir." isEmpty={(r) => r.sites.length === 0}>
        {(r) => (
          <>
            {!r.keyConfigured ? (
              <p className="notice notice--warn">
                Falta a chave do Google: sem ela a cota grátis (compartilhada) costuma estar esgotada e a medição falha. Configure a variável PAGESPEED_API_KEY na API, com uma chave do Google Cloud que tenha a PageSpeed Insights API ativa. A medição diária só roda com a chave.
              </p>
            ) : null}
            <div className="speed-sites">
              {r.sites.map((s) => (
                <SiteCard key={s.id} site={s} busy={busy} onMeasure={(site) => void measure(site)} />
              ))}
            </div>
          </>
        )}
      </Loadable>
      {editing && report ? <SitesDialog report={report} onClose={() => setEditing(false)} onSaved={setFresh} /> : null}
    </>
  );
}
