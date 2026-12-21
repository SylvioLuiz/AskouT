import { useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDate, formatDateTime } from '../labels.ts';
import {
  averageRating, countryName, dataOf, formatInt, formatRate, formatRating, mergeReviews, ratingTone, setupItems, starCounts, sumOf, vitalsTone,
} from '../stores.ts';
import type { ReviewFilter, Tone } from '../stores.ts';
import type { StorePiece, StoreReport, StoreReview } from '../types.ts';
import { Loadable, PageHead } from '../ui.tsx';
import '../stores.css';

const PERIODS = [7, 30, 90] as const;
const STORE_LABEL = { APPLE: 'App Store', GOOGLE: 'Google Play' } as const;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const dayLabel = (day: string) => formatDate(`${day}T12:00:00-03:00`);

const TONE_LABEL: Record<Tone, string> = { ok: 'Bom', warn: 'Atenção', bad: 'Ruim', neutral: '' };

function Kpi({ label, value, tone, note, status }: { label: string; value: string; tone: Tone; note?: ReactNode; status?: string }) {
  const s = status ?? TONE_LABEL[tone];
  return (
    <div className={`kpi kpi--${tone}`}>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {s ? <span className={`kpi__status rate--${tone} stores__status`}>{s}</span> : null}
      {note ? <span className="kpi__trend">{note}</span> : null}
    </div>
  );
}

/** Texto do KPI quando o bloco não tem dado. */
function missing(p: StorePiece<unknown>): string {
  return p.state === 'off' ? 'Falta ligar' : p.state === 'error' ? 'Erro ao buscar' : '';
}

interface Series {
  label: string;
  cls: string;
  values: (number | null)[];
}

/** Barras por dia com uma ou duas séries lado a lado (iPhone e Android), com legenda e dica ao passar o mouse. */
function DayBars({ days, series, label, format = formatInt, limit }: { days: string[]; series: Series[]; label: string; format?: (v: number | null) => string; limit?: { value: number; label: string } }) {
  const w = 320;
  const height = 120;
  const top = 14;
  const plot = height - top - 18;
  const all = series.flatMap((s) => s.values.map((v) => v ?? 0));
  const max = Math.max(limit ? limit.value * 1.15 : 0, ...all, 1e-9);
  const slot = w / Math.max(1, days.length);
  const inner = Math.max(2, slot - 2);
  const bw = Math.max(1, inner / series.length);
  const every = Math.max(1, Math.ceil(days.length / 7));
  const y = (v: number) => top + plot - (v / max) * plot;
  return (
    <>
      {series.length > 1 ? (
        <div className="split-legend stores__legend">
          {series.map((s) => (
            <span key={s.label}><i className={s.cls} />{s.label}</span>
          ))}
        </div>
      ) : null}
      <svg viewBox={`0 0 ${w} ${height}`} role="img" aria-label={label}>
        {days.map((day, i) => {
          const tip = `${dayLabel(day)}: ${series.map((s) => `${series.length > 1 ? `${s.label} ` : ''}${format(s.values[i] ?? null)}`).join(' · ')}`;
          return (
            <g key={day}>
              <rect x={i * slot} y={top} width={slot} height={plot} fill="transparent"><title>{tip}</title></rect>
              {series.map((s, k) => {
                const v = s.values[i];
                if (!v) return null;
                const h = Math.max(1.5, (v / max) * plot);
                return <rect key={s.label} className={s.cls} x={i * slot + (slot - inner) / 2 + k * bw} y={top + plot - h} width={Math.max(1, bw - (series.length > 1 ? 0.5 : 0))} height={h} rx={Math.min(3, bw / 2)}><title>{tip}</title></rect>;
              })}
              {(days.length - 1 - i) % every === 0 ? <text className="axis" x={i * slot + slot / 2} y={height - 4} textAnchor="middle">{shortDay(day)}</text> : null}
            </g>
          );
        })}
        {limit ? (
          <>
            <line className="stores__limit" x1={0} x2={w} y1={y(limit.value)} y2={y(limit.value)} />
            <text className="axis" x={w} y={y(limit.value) - 3} textAnchor="end">{limit.label}</text>
          </>
        ) : null}
        <line className="base" x1={0} x2={w} y1={top + plot + 0.5} y2={top + plot + 0.5} />
      </svg>
    </>
  );
}

function ChartCard({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="chart">
      <p className="chart__title">{title}</p>
      {sub ? <p className="muted small" style={{ margin: 0 }}>{sub}</p> : null}
      {children}
    </div>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="stores__stars" aria-label={`${n} de 5 estrelas`}>
      {'★'.repeat(n)}
      <span className="stores__stars-off">{'★'.repeat(5 - n)}</span>
    </span>
  );
}

/** Quantas avaliações de cada nota, em barras horizontais. */
function StarBreakdown({ reviews }: { reviews: StoreReview[] }) {
  const counts = starCounts(reviews);
  const max = Math.max(1, ...counts);
  return (
    <div className="stores__hbars">
      {[5, 4, 3, 2, 1].map((s) => (
        <div key={s} className="stores__hbar" title={`${s} estrela${s > 1 ? 's' : ''}: ${counts[s - 1]}`}>
          <span className="stores__hbar-label">{s}★</span>
          <span className="stores__hbar-track"><span className={`stores__hbar-fill${s <= 2 ? ' stores__hbar-fill--low' : ''}`} style={{ width: `${(counts[s - 1]! / max) * 100}%` }} /></span>
          <span className="stores__hbar-n">{counts[s - 1]}</span>
        </div>
      ))}
    </div>
  );
}

function ReviewList({ r }: { r: StoreReport }) {
  const [f, setF] = useState<ReviewFilter>({ store: 'ALL', stars: 'ALL', unanswered: false });
  const [shown, setShown] = useState(12);
  const list = mergeReviews(r, f);
  const anyReviews = dataOf(r.apple.reviews) !== undefined || dataOf(r.google.reviews) !== undefined;
  if (!anyReviews) return <p className="muted small">Nenhuma loja com as avaliações ligadas ainda (veja no fim da página).</p>;
  const btn = <K extends keyof ReviewFilter>(k: K, v: ReviewFilter[K], label: string) => (
    <button type="button" className={f[k] === v ? 'btn btn--primary' : 'btn'} aria-pressed={f[k] === v} onClick={() => setF((x) => ({ ...x, [k]: v }))}>
      {label}
    </button>
  );
  return (
    <>
      <div className="stores__filters">
        <div className="seg" role="group" aria-label="Loja">
          {btn('store', 'ALL', 'As duas')}
          {btn('store', 'APPLE', 'App Store')}
          {btn('store', 'GOOGLE', 'Google Play')}
        </div>
        <div className="seg" role="group" aria-label="Nota">
          {btn('stars', 'ALL', 'Todas as notas')}
          {btn('stars', 'LOW', '1 a 3 estrelas')}
          {btn('stars', 'HIGH', '4 e 5 estrelas')}
        </div>
        <label className="stores__check">
          <input type="checkbox" checked={f.unanswered} onChange={(e) => setF((x) => ({ ...x, unanswered: e.target.checked }))} /> Só sem resposta
        </label>
      </div>
      {list.length === 0 ? (
        <p className="muted small">Nenhuma avaliação com esse filtro.</p>
      ) : (
        <ul className="stores__reviews">
          {list.slice(0, shown).map((x) => (
            <li key={x.id} className={`stores__review${x.rating <= 2 ? ' stores__review--low' : ''}`}>
              <div className="stores__review-head">
                <Stars n={x.rating} />
                <span className="badge">{STORE_LABEL[x.store]}</span>
                {x.replied ? <span className="badge badge--ok">Respondida</span> : null}
                <span className="muted small">{formatDateTime(x.at)}</span>
              </div>
              {x.title ? <p className="stores__review-title">{x.title}</p> : null}
              {x.text ? <p className="stores__review-text">{x.text}</p> : null}
              <p className="muted small stores__review-meta">
                {[x.author, x.store === 'APPLE' ? countryName(x.where) : x.where, x.version ? `versão ${x.version}` : null].filter(Boolean).join(' · ')}
              </p>
            </li>
          ))}
        </ul>
      )}
      {list.length > shown ? (
        <button type="button" className="btn" onClick={() => setShown((n) => n + 24)}>
          Ver mais ({list.length - shown})
        </button>
      ) : null}
    </>
  );
}

/** Passo a passo para ligar cada bloco que falta. */
const HOW_TO: { title: string; steps: string[] }[] = [
  {
    title: 'App Store (avaliações e downloads)',
    steps: [
      'No App Store Connect, em Usuários e acesso › Integrações › App Store Connect API, use a chave das Actions do iPhone ou crie uma com acesso "Finanças" (ou Admin).',
      'No Render, no serviço da API, defina ASC_KEY_ID, ASC_ISSUER_ID e ASC_KEY_P8 (conteúdo do arquivo .p8). São os mesmos valores dos segredos do GitHub.',
      'Para os downloads, defina também ASC_VENDOR_NUMBER (número de fornecedor, em Pagamentos e relatórios financeiros, no canto de cima).',
    ],
  },
  {
    title: 'Google Play (avaliações, instalações, nota e falhas)',
    steps: [
      'No Play Console, em Usuários e permissões, convide o e-mail da conta de serviço (o client_email de GOOGLE_SERVICE_ACCOUNT_JSON) com "Ver informações do app e baixar relatórios em massa" e "Responder avaliações".',
      'No Google Cloud do projeto da conta de serviço, ative a "Google Play Android Developer API" e a "Google Play Developer Reporting API".',
      'Para instalações e nota: no Play Console, em Baixar relatórios › Estatísticas, copie o URI do Cloud Storage (gs://pubsite_prod_…) e defina GOOGLE_PLAY_REPORTS_BUCKET no Render.',
      'Permissões novas no Play Console podem levar até 24 horas para valer.',
    ],
  },
];

function Setup({ r }: { r: StoreReport }) {
  const items = setupItems(r);
  if (items.length === 0) return null;
  return (
    <section className="stores__setup" aria-label="O que falta ligar">
      <h2 className="section">O que falta ligar</h2>
      <ul className="stores__setup-list">
        {items.map((i) => (
          <li key={i.label}>
            <span className={`badge ${i.tone === 'error' ? 'badge--bad' : 'badge--warn'}`}>{i.tone === 'error' ? 'Erro' : 'Desligado'}</span> <strong>{i.label}:</strong> {i.text}
          </li>
        ))}
      </ul>
      <div className="stores__howto">
        {HOW_TO.map((h) => (
          <div key={h.title}>
            <p className="chart__title">{h.title}</p>
            <ol className="small">
              {h.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function Report({ r }: { r: StoreReport }) {
  const listing = dataOf(r.apple.listing);
  const downloads = dataOf(r.apple.downloads);
  const installs = dataOf(r.google.installs);
  const vitals = dataOf(r.google.vitals);
  const app = dataOf(r.app);
  const days = app?.map((d) => d.day) ?? downloads?.daily.map((d) => d.day) ?? installs?.daily.map((d) => d.day) ?? [];

  const iosDownloads = downloads ? sumOf(downloads.daily.map((d) => d.downloads)) : null;
  const iosRedownloads = downloads ? sumOf(downloads.daily.map((d) => d.redownloads)) : null;
  const androidInstalls = installs ? sumOf(installs.daily.map((d) => d.installs)) : null;
  const androidUninstalls = installs ? sumOf(installs.daily.map((d) => d.uninstalls)) : null;
  const iosSignups = app ? sumOf(app.map((d) => d.iosSignups)) ?? 0 : null;
  const androidSignups = app ? sumOf(app.map((d) => d.androidSignups)) ?? 0 : null;
  const allReviews = [...(dataOf(r.apple.reviews) ?? []), ...(dataOf(r.google.reviews) ?? [])];
  const reviewAvg = averageRating(allReviews);

  return (
    <>
      <div className="kpis stores__kpis">
        <Kpi
          label="Nota na App Store"
          value={listing ? `${formatRating(listing.rating)} ★` : '—'}
          tone={listing ? ratingTone(listing.rating, listing.ratingCount) : 'neutral'}
          status={listing ? (listing.ratingCount < 5 ? 'Poucas notas ainda' : undefined) : missing(r.apple.listing)}
          note={listing ? `${formatInt(listing.ratingCount)} notas · versão ${listing.version ?? '—'}` : undefined}
        />
        <Kpi
          label="Nota no Google Play"
          value={installs?.rating ? `${formatRating(installs.rating)} ★` : '—'}
          tone={installs ? ratingTone(installs.rating) : 'neutral'}
          status={installs ? undefined : missing(r.google.installs)}
          note={installs?.activeDevices ? `${formatInt(installs.activeDevices)} aparelhos com o app` : undefined}
        />
        <Kpi
          label={`Downloads no iPhone (${r.days} dias)`}
          value={formatInt(iosDownloads)}
          tone="neutral"
          status={downloads ? undefined : missing(r.apple.downloads)}
          note={downloads && iosRedownloads ? `+${formatInt(iosRedownloads)} baixaram de novo` : undefined}
        />
        <Kpi
          label={`Instalações no Android (${r.days} dias)`}
          value={formatInt(androidInstalls)}
          tone="neutral"
          status={installs ? undefined : missing(r.google.installs)}
          note={installs && androidUninstalls !== null ? `${formatInt(androidUninstalls)} desinstalaram` : undefined}
        />
        <Kpi
          label={`Cadastros pelo app (${r.days} dias)`}
          value={app ? formatInt((iosSignups ?? 0) + (androidSignups ?? 0)) : '—'}
          tone="neutral"
          status={app ? undefined : missing(r.app)}
          note={app ? `iPhone ${formatInt(iosSignups)} · Android ${formatInt(androidSignups)}` : undefined}
        />
        <Kpi
          label="Falhas no Android"
          value={vitals ? formatRate(vitals.crashRate) : '—'}
          tone={vitals ? vitalsTone(vitals.crashRate, vitals.crashLimit) : 'neutral'}
          status={vitals ? (vitals.crashRate === null ? 'Sem dados no período' : undefined) : missing(r.google.vitals)}
          note={vitals ? `limite do Google: ${formatRate(vitals.crashLimit)} · ANR ${formatRate(vitals.anrRate)}` : undefined}
        />
      </div>

      <div className="charts stores__charts">
        {downloads || installs ? (
          <ChartCard title="Pessoas novas por dia nas lojas" sub="Primeiro download no iPhone e instalação no Android.">
            <DayBars
              label="Downloads no iPhone e instalações no Android por dia"
              days={days}
              series={[
                ...(downloads ? [{ label: 'iPhone', cls: 'bar', values: downloads.daily.map((d) => d.downloads) }] : []),
                ...(installs ? [{ label: 'Android', cls: 'bar stores__bar--android', values: installs.daily.map((d) => d.installs) }] : []),
              ]}
            />
          </ChartCard>
        ) : null}
        {app ? (
          <ChartCard title="Cadastros pelo app por dia" sub="Contas criadas no app do iPhone e do Android (dados do AskouT).">
            <DayBars
              label="Cadastros pelo app por dia"
              days={days}
              series={[
                { label: 'iPhone', cls: 'bar', values: app.map((d) => d.iosSignups) },
                { label: 'Android', cls: 'bar stores__bar--android', values: app.map((d) => d.androidSignups) },
              ]}
            />
          </ChartCard>
        ) : null}
        {app ? (
          <ChartCard title="Pessoas que entraram no app por dia" sub="Quem fez login no app (sessão nova), por sistema.">
            <DayBars
              label="Pessoas que entraram no app por dia"
              days={days}
              series={[
                { label: 'iPhone', cls: 'bar', values: app.map((d) => d.iosUsers) },
                { label: 'Android', cls: 'bar stores__bar--android', values: app.map((d) => d.androidUsers) },
              ]}
            />
          </ChartCard>
        ) : null}
        {installs ? (
          <ChartCard title="Android: instalaram e desinstalaram" sub={`Saldo no período: ${formatInt((androidInstalls ?? 0) - (androidUninstalls ?? 0))}.`}>
            <DayBars
              label="Instalações e desinstalações no Android por dia"
              days={days}
              series={[
                { label: 'Instalaram', cls: 'bar stores__bar--android', values: installs.daily.map((d) => d.installs) },
                { label: 'Desinstalaram', cls: 'bar stores__bar--bad', values: installs.daily.map((d) => d.uninstalls) },
              ]}
            />
          </ChartCard>
        ) : null}
        {vitals ? (
          <ChartCard title="Android: falhas por dia" sub="Pessoas que viram o app fechar sozinho. Acima da linha, o Google pode esconder o app nas buscas.">
            <DayBars
              label="Taxa de falhas no Android por dia"
              days={days}
              format={formatRate}
              limit={{ value: vitals.crashLimit, label: `limite ${formatRate(vitals.crashLimit)}` }}
              series={[{ label: 'Falhas', cls: 'bar stores__bar--bad', values: vitals.daily.map((d) => d.crashRate) }]}
            />
          </ChartCard>
        ) : null}
        {vitals ? (
          <ChartCard title="Android: travamentos (ANR) por dia" sub="App parado sem responder por 5 segundos ou mais.">
            <DayBars
              label="Taxa de ANR no Android por dia"
              days={days}
              format={formatRate}
              limit={{ value: vitals.anrLimit, label: `limite ${formatRate(vitals.anrLimit)}` }}
              series={[{ label: 'ANR', cls: 'bar stores__bar--warn', values: vitals.daily.map((d) => d.anrRate) }]}
            />
          </ChartCard>
        ) : null}
        {downloads && downloads.byCountry.length ? (
          <ChartCard title="iPhone: downloads por país" sub="Primeiro download no período.">
            <div className="stores__hbars">
              {downloads.byCountry.slice(0, 8).map((c) => (
                <div key={c.country} className="stores__hbar">
                  <span className="stores__hbar-label stores__hbar-label--wide">{countryName(c.country)}</span>
                  <span className="stores__hbar-track"><span className="stores__hbar-fill" style={{ width: `${(c.downloads / downloads.byCountry[0]!.downloads) * 100}%` }} /></span>
                  <span className="stores__hbar-n">{formatInt(c.downloads)}</span>
                </div>
              ))}
            </div>
          </ChartCard>
        ) : null}
        {allReviews.length ? (
          <ChartCard title="Notas das avaliações escritas" sub={`Média ${formatRating(reviewAvg)} em ${allReviews.length} avaliações (App Store: as 100 mais recentes; Google Play: só as dos últimos 7 dias).`}>
            <StarBreakdown reviews={allReviews} />
          </ChartCard>
        ) : null}
      </div>

      <h2 className="section">Avaliações recentes</h2>
      <ReviewList r={r} />

      <Setup r={r} />
      <p className="muted small">
        Período: {dayLabel(r.from)} a {dayLabel(r.to)} (as lojas publicam os números com 1 a 2 dias de atraso). Atualizado {formatDateTime(r.generatedAt)}; as lojas são consultadas de novo a cada 30 minutos.
        {listing?.url ? <> · <a href={listing.url} target="_blank" rel="noreferrer">Ver na App Store</a></> : null}
      </p>
    </>
  );
}

export function StoresPage() {
  const [days, setDays] = useState<number>(30);
  const state = useAsync(() => api.stores(days), [days]);
  return (
    <>
      <PageHead title="Lojas" hint="Como o app vai na App Store e no Google Play: notas, avaliações, downloads, instalações e falhas, mais os cadastros feitos pelo app.">
        <div className="seg" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p} type="button" className={p === days ? 'btn btn--primary' : 'btn'} aria-pressed={p === days} onClick={() => setDays(p)}>
              {p} dias
            </button>
          ))}
        </div>
      </PageHead>
      <Loadable state={state} empty="" isEmpty={() => false}>
        {(r) => <Report r={r} />}
      </Loadable>
    </>
  );
}
