import { useState } from 'react';
import { api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDate } from '../labels.ts';
import { countTrend } from '../retention.ts';
import type { GrowthReport, VisitTotals } from '../types.ts';
import { Loadable, PageHead } from '../ui.tsx';
import { Bars, COUNT_STATUS, countTone, Kpi, TrendLine } from './retention-summary.tsx';

const PERIODS = [7, 14, 30, 60, 90] as const;
const fmt = new Intl.NumberFormat('pt-BR');
const dayLabel = (day: string) => formatDate(`${day}T12:00:00-03:00`);
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const plural = (n: number, one: string, many: string) => `${fmt.format(n)} ${n === 1 ? one : many}`;

function Daily({ title, sub, values, days, unit }: { title: string; sub: string; values: number[]; days: string[]; unit: [string, string] }) {
  const n = days.length;
  const every = Math.max(1, Math.ceil(n / 7));
  return (
    <div className="chart">
      <p className="chart__title">{title}</p>
      <p className="muted small" style={{ margin: 0 }}>{sub}</p>
      <Bars
        label={title}
        values={values}
        ticks={days.map((d, i) => ((n - 1 - i) % every === 0 ? shortDay(d) : ''))}
        tips={days.map((d, i) => `${dayLabel(d)}: ${plural(values[i] ?? 0, unit[0], unit[1])}`)}
      />
    </div>
  );
}

function TopList({ title, rows, by, empty, label }: { title: string; rows: ({ key: string } & VisitTotals)[]; by: keyof VisitTotals; empty: string; label: (k: string) => string }) {
  const total = rows.reduce((n, r) => n + r[by], 0);
  return (
    <div className="chart">
      <p className="chart__title">{title}</p>
      {rows.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <table className="table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{label(r.key)}</td>
                <td className="num">{fmt.format(r[by])} <span className="muted small">({total ? Math.round((r[by] / total) * 100) : 0}%)</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Report({ r }: { r: GrowthReport }) {
  const v = r.visits;
  const prevLabel = `${r.days} dias antes`;
  const comparable = !v.previousIncomplete;
  const sessionsT = countTrend(v.current.sessions, comparable ? v.previous.sessions : undefined);
  const viewsT = countTrend(v.current.views, comparable ? v.previous.views : undefined);
  const signupsT = countTrend(r.signups.current, r.signups.previous);
  const days = v.daily.map((d) => d.day);
  const perVisit = v.current.sessions ? (v.current.views / v.current.sessions).toFixed(1).replace('.', ',') : '—';

  return (
    <section aria-label="Acessos e cadastros">
      {r.trackingSince === null ? (
        <p className="attention">
          <span className="attention__text">
            <strong>A contagem de acessos ainda não começou</strong>
            <span className="muted small">Ela começa quando a nova versão do site entrar no ar e alguém abrir a página. Os cadastros no app já aparecem abaixo.</span>
          </span>
        </p>
      ) : v.previousIncomplete ? (
        <p className="muted small">A contagem de acessos começou em {dayLabel(r.trackingSince)}. A comparação com o período anterior aparece quando houver {r.days * 2} dias de contagem.</p>
      ) : null}

      <div className="kpis">
        <Kpi label="Visitas ao site" value={fmt.format(v.current.sessions)} tone={countTone(sessionsT)} status={sessionsT.trend === 'none' ? 'Sem comparação' : COUNT_STATUS[countTone(sessionsT)]}>
          <TrendLine t={sessionsT} label={comparable ? `${fmt.format(v.previous.sessions)} antes` : prevLabel} />
        </Kpi>
        <Kpi label="Páginas vistas" value={fmt.format(v.current.views)} tone={countTone(viewsT)} status={viewsT.trend === 'none' ? 'Sem comparação' : COUNT_STATUS[countTone(viewsT)]}>
          <TrendLine t={viewsT} label={comparable ? `${fmt.format(v.previous.views)} antes` : prevLabel} />
        </Kpi>
        <Kpi label="Cadastros no app" value={fmt.format(r.signups.current)} tone={countTone(signupsT)} status={COUNT_STATUS[countTone(signupsT)]}>
          <TrendLine t={signupsT} label={`${fmt.format(r.signups.previous)} antes`} />
        </Kpi>
      </div>

      <div className="charts">
        <Daily title="Visitas por dia" sub={`${perVisit} páginas por visita, em média.`} values={v.daily.map((d) => d.sessions)} days={days} unit={['visita', 'visitas']} />
        <Daily title="Cadastros por dia" sub="Contas novas criadas no app (todas as formas de entrar)." values={r.signups.daily.map((d) => d.count)} days={r.signups.daily.map((d) => d.day)} unit={['cadastro', 'cadastros']} />
        <TopList title="De onde vieram as visitas" rows={r.topSources} by="sessions" empty="Nenhuma visita no período." label={(k) => (k === 'direto' ? 'Direto (link digitado, favorito ou app)' : k === 'outros' ? 'Outros' : k)} />
        <TopList title="Páginas mais vistas" rows={r.topPages} by="views" empty="Nenhuma página vista no período." label={(k) => (k === '/' ? 'Página inicial' : k)} />
      </div>

      <h2 className="section">Como contamos</h2>
      <ul className="muted small">
        <li>Visita é cada vez que alguém abre o site numa aba; páginas vistas somam todas as páginas abertas nessas visitas.</li>
        <li>A contagem é anônima: guardamos só números por dia, página e origem. Nada de IP, cookie ou aparelho, então ninguém é identificado (LGPD) e o site não precisa de aviso de cookies. Navegadores com “não rastrear” ligado não são contados.</li>
        <li>Robôs, prévias de link (WhatsApp, Instagram) e medidores de velocidade ficam de fora.</li>
        <li>Período de {dayLabel(r.from)} a {dayLabel(r.to)}, comparado com os {r.days} dias anteriores. Dias no horário de Brasília.</li>
      </ul>
    </section>
  );
}

export function GrowthPage() {
  const [days, setDays] = useState<number>(30);
  const [site, setSite] = useState<string>();
  const state = useAsync(() => api.growth(days, site), [days, site]);
  const sites = state.data?.sites ?? [];
  return (
    <>
      <PageHead title="Acessos e cadastros" hint="Quantas pessoas visitaram o site, de onde vieram e quantas criaram conta no app, comparado com o período anterior.">
        {sites.length > 1 ? (
          <select className="input" value={state.data?.site} onChange={(e) => setSite(e.target.value)} aria-label="Site">
            {sites.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        ) : null}
        <div className="seg" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === days ? 'btn btn--primary' : 'btn'} aria-pressed={p === days} onClick={() => setDays(p)}>
              {p} dias
            </button>
          ))}
        </div>
      </PageHead>
      <Loadable state={state} empty="Sem dados." isEmpty={() => false}>
        {(r) => <Report r={r} />}
      </Loadable>
    </>
  );
}
