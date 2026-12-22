import type { ReactNode } from 'react';
import { formatDate } from '../labels.ts';
import {
  countTrend, HEALTH_TITLE, pct, peakHours, RETENTION_BANDS, rateTrend, retentionTakeaways, retentionTone, trendText, weekdayAverages, worstTone,
} from '../retention.ts';
import type { RetentionTone, Trend } from '../retention.ts';
import type { RetentionReport } from '../types.ts';

const STATUS: Record<RetentionTone, { icon: string; label: string }> = {
  ok: { icon: '✓', label: 'Bom' },
  warn: { icon: '!', label: 'Atenção' },
  bad: { icon: '✕', label: 'Ruim' },
  neutral: { icon: '·', label: 'Sem leitura' },
};

const num1 = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','));
const dayLabel = (day: string) => formatDate(`${day}T12:00:00-03:00`);
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Cor da seta: subir é bom em tudo que aparece aqui. */
export function TrendLine({ t, label }: { t: { trend: Trend; points?: number | null; ratio?: number | null }; label: string }) {
  const cls = t.trend === 'up' ? 'trend--good' : t.trend === 'down' ? 'trend--bad' : '';
  return (
    <span className="kpi__trend">
      <span className={cls}>{trendText(t)}</span>
      {t.trend !== 'none' ? <> vs {label}</> : null}
    </span>
  );
}

export function Kpi({ label, value, tone, status, children }: { label: string; value: string; tone: RetentionTone; status?: string; children?: ReactNode }) {
  const s = STATUS[tone];
  return (
    <div className={`kpi kpi--${tone}`}>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      <span className={`kpi__status rate--${tone}`} style={{ alignSelf: 'flex-start', borderRadius: 6, padding: '0 6px' }}>
        {s.icon} {status ?? s.label}
      </span>
      {children}
    </div>
  );
}

/** Tom de uma contagem pela tendência: cair muito é ruim, cair pouco é atenção. */
export function countTone(t: { trend: Trend; ratio: number | null }): RetentionTone {
  if (t.trend === 'up') return 'ok';
  if (t.trend === 'down') return t.ratio !== null && t.ratio <= -0.25 ? 'bad' : 'warn';
  return 'neutral';
}

export const COUNT_STATUS: Record<RetentionTone, string> = { ok: 'Crescendo', warn: 'Caindo um pouco', bad: 'Caindo', neutral: 'Estável' };

/** Barras de uma série só, com dica ao passar o mouse. Sem legenda: o título do cartão diz o que é. */
export function Bars({ values, ticks, tips, height = 110, label }: { values: (number | null)[]; ticks: string[]; tips: string[]; height?: number; label: string }) {
  const w = 320;
  const top = 14;
  const plot = height - top - 18;
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const slot = w / values.length;
  const bw = Math.max(2, slot - 2);
  const maxAt = values.findIndex((v) => v === max);
  return (
    <svg viewBox={`0 0 ${w} ${height}`} role="img" aria-label={label}>
      {values.map((v, i) => {
        const h = v ? Math.max(2, (v / max) * plot) : 0;
        const x = i * slot + (slot - bw) / 2;
        return (
          <g key={i}>
            {/* Área de toque maior que a barra. */}
            <rect x={i * slot} y={top} width={slot} height={plot} fill="transparent"><title>{tips[i]}</title></rect>
            {h > 0 ? <rect className="bar" x={x} y={top + plot - h} width={bw} height={h} rx={Math.min(4, bw / 2)}><title>{tips[i]}</title></rect> : null}
            {i === maxAt && v ? <text className="axis" x={x + bw / 2} y={top + plot - h - 3} textAnchor="middle">{num1(v).replace(',0', '')}</text> : null}
            {ticks[i] ? <text className="axis" x={x + bw / 2} y={height - 4} textAnchor="middle">{ticks[i]}</text> : null}
          </g>
        );
      })}
      <line className="base" x1={0} x2={w} y1={top + plot + 0.5} y2={top + plot + 0.5} />
    </svg>
  );
}

const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function Charts({ r }: { r: RetentionReport }) {
  const n = r.daily.length;
  const every = Math.max(1, Math.ceil(n / 7));
  const wd = weekdayAverages(r.daily);
  const peak = peakHours(r.byHour);
  const f = r.frequency;
  const total = f.once + f.few + f.often;
  const seg = (v: number) => (total ? `${(v / total) * 100}%` : '0');
  return (
    <div className="charts">
      <div className="chart">
        <p className="chart__title">Pessoas ativas por dia</p>
        <p className="muted small" style={{ margin: 0 }}>Média de {num1(r.avgDailyActive)} por dia{r.previous ? `, contra ${num1(r.previous.avgDailyActive)} antes` : ''}.</p>
        <Bars
          label="Pessoas ativas por dia"
          values={r.daily.map((d) => d.activeUsers)}
          ticks={r.daily.map((d, i) => ((n - 1 - i) % every === 0 ? shortDay(d.day) : ''))}
          tips={r.daily.map((d) => `${dayLabel(d.day)}: ${d.activeUsers} pessoas`)}
        />
      </div>
      <div className="chart">
        <p className="chart__title">Dia da semana</p>
        <p className="muted small" style={{ margin: 0 }}>Média de pessoas ativas em cada dia.</p>
        <Bars label="Média de pessoas ativas por dia da semana" values={wd} ticks={WD} tips={wd.map((v, i) => `${WD[i]}: ${v === null ? 'sem dia no período' : `${num1(v)} pessoas em média`}`)} />
      </div>
      <div className="chart">
        <p className="chart__title">Horário de uso</p>
        <p className="muted small" style={{ margin: 0 }}>{peak ? `Pico entre ${peak.start}h e ${peak.end}h (Brasília).` : 'Sem uso no período.'}</p>
        <Bars label="Pessoas ativas por hora do dia" values={r.byHour} ticks={r.byHour.map((_, h) => (h % 3 === 0 ? `${h}h` : ''))} tips={r.byHour.map((v, h) => `${h}h às ${h + 1}h: ${v} ${v === 1 ? 'pessoa' : 'pessoas'} (somando os dias)`)} />
      </div>
      <div className="chart">
        <p className="chart__title">Com que frequência as pessoas usam</p>
        <p className="muted small" style={{ margin: 0 }}>Dias com atividade de cada pessoa no período. Média: {num1(r.activeDaysPerUser)} dias.</p>
        {total ? (
          <>
            <div className="split" role="img" aria-label={`1 dia: ${f.once}; 2 a 3 dias: ${f.few}; 4 ou mais: ${f.often}`}>
              {f.once ? <span className="split__seg split__seg--1" style={{ width: seg(f.once) }} title={`1 dia: ${f.once} pessoas`} /> : null}
              {f.few ? <span className="split__seg split__seg--2" style={{ width: seg(f.few) }} title={`2 a 3 dias: ${f.few} pessoas`} /> : null}
              {f.often ? <span className="split__seg split__seg--3" style={{ width: seg(f.often) }} title={`4 dias ou mais: ${f.often} pessoas`} /> : null}
            </div>
            <div className="split-legend">
              <span><i className="split__seg--1" />1 dia: <strong>{f.once}</strong> ({pct(f.once / total, 0)})</span>
              <span><i className="split__seg--2" />2 a 3 dias: <strong>{f.few}</strong> ({pct(f.few / total, 0)})</span>
              <span><i className="split__seg--3" />4 ou mais: <strong>{f.often}</strong> ({pct(f.often / total, 0)})</span>
            </div>
          </>
        ) : <p className="muted small">Ninguém ativo no período.</p>}
        {r.flow ? (
          <>
            <p className="chart__title" style={{ marginTop: 14 }}>Em relação aos {r.days} dias anteriores</p>
            <div className="flow">
              <div><div className="flow__n">{r.flow.stayed}</div><div className="muted small">continuaram</div></div>
              <div><div className={`flow__n${r.flow.lost > r.flow.stayed ? ' trend--bad' : ''}`}>{r.flow.lost}</div><div className="muted small">sumiram</div></div>
              <div><div className="flow__n">{r.flow.arrived}</div><div className="muted small">chegaram ou voltaram</div></div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Topo do painel: veredito em uma linha, números principais com tendência, frases e gráficos. */
export function RetentionSummary({ r }: { r: RetentionReport }) {
  const min = r.minSample;
  const p = r.previous;
  const prevLabel = `${r.days} dias antes`;
  const d1Tone = retentionTone('d1', r.d1.all, min);
  const d7Tone = retentionTone('d7', r.d7.all, min);
  const health = worstTone([d1Tone, d7Tone]);
  const usersT = countTrend(r.uniqueUsers, p?.uniqueUsers);
  const dailyT = countTrend(r.avgDailyActive, p?.avgDailyActive);
  const daysT = countTrend(r.activeDaysPerUser ?? 0, p ? p.activeDaysPerUser ?? 0 : undefined);
  const reco = r.sources.RECO;
  const feed = r.sources.FEED;
  const recoTone: RetentionTone = reco.ctr === null || feed.ctr === null || reco.impressions < 100 ? 'neutral' : reco.ctr >= feed.ctr * 1.2 ? 'ok' : reco.ctr <= feed.ctr * 0.8 ? 'warn' : 'neutral';
  const takeaways = retentionTakeaways(r);
  const sub = health === 'neutral'
    ? `Menos de ${min} dias-pessoa com retorno medido. Espere juntar mais uso para ler as cores.`
    : `Voltar no dia seguinte: ${pct(r.d1.all.rate, 0)} (bom a partir de ${pct(RETENTION_BANDS.d1.good, 0)}). Voltar em 7 dias: ${pct(r.d7.all.rate, 0)} (bom a partir de ${pct(RETENTION_BANDS.d7.good, 0)}).`;

  return (
    <section aria-label="Resumo da retenção">
      <div className={`health health--${health}`} role="status">
        <span className="health__icon" aria-hidden="true">{STATUS[health].icon}</span>
        <div>
          <p className="health__title">{HEALTH_TITLE[health]}</p>
          <p className="health__sub small">{sub}</p>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Voltam no dia seguinte (D1)" value={pct(r.d1.all.rate)} tone={d1Tone}>
          <TrendLine t={rateTrend(r.d1.all, p?.d1, min)} label={prevLabel} />
        </Kpi>
        <Kpi label="Voltam 7 dias depois (D7)" value={pct(r.d7.all.rate)} tone={d7Tone}>
          <TrendLine t={rateTrend(r.d7.all, p?.d7, min)} label={prevLabel} />
        </Kpi>
        <Kpi label="Pessoas ativas no período" value={String(r.uniqueUsers)} tone={countTone(usersT)} status={COUNT_STATUS[countTone(usersT)]}>
          <TrendLine t={usersT} label={p ? `${p.uniqueUsers} antes` : prevLabel} />
        </Kpi>
        <Kpi label="Média de pessoas por dia" value={num1(r.avgDailyActive)} tone={countTone(dailyT)} status={COUNT_STATUS[countTone(dailyT)]}>
          <TrendLine t={dailyT} label={p ? `${num1(p.avgDailyActive)} antes` : prevLabel} />
        </Kpi>
        <Kpi label="Dias de uso por pessoa" value={num1(r.activeDaysPerUser)} tone={countTone(daysT)} status={COUNT_STATUS[countTone(daysT)]}>
          <TrendLine t={daysT} label={p ? `${num1(p.activeDaysPerUser)} antes` : prevLabel} />
        </Kpi>
        <Kpi label="Abertura do “Para você”" value={pct(reco.ctr)} tone={recoTone} status={recoTone === 'ok' ? 'Acima do feed' : recoTone === 'warn' ? 'Abaixo do feed' : 'Parecido com o feed'}>
          <span className="kpi__trend">feed: {pct(feed.ctr)}</span>
        </Kpi>
      </div>

      {takeaways.length ? (
        <>
          <h2 className="section" style={{ marginTop: 8 }}>O que isso quer dizer</h2>
          <ul className="takeaways">
            {takeaways.map((t, i) => (
              <li key={i}>
                <span className={`takeaways__mark rate--${t.tone}`} aria-label={STATUS[t.tone].label}>{STATUS[t.tone].icon}</span>
                <span>{t.text}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {!p ? <p className="muted small">Sem comparação com o período anterior: havia dados demais para buscar os dois períodos. Escolha um período menor.</p> : null}

      <Charts r={r} />
    </section>
  );
}
