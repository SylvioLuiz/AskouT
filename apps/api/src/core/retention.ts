import type { DwellRecord, DwellSource } from './types.ts';

export const RETENTION_TIME_ZONE = 'America/Sao_Paulo';
/** Abaixo disso a taxa é só um palpite: o painel avisa. */
export const RETENTION_MIN_SAMPLE = 30;

export interface SourceStats {
  /** Conteúdos diferentes mostrados (pessoa, conteúdo e dia contam uma vez). */
  impressions: number;
  clicks: number;
  /** clicks / impressions, ou null sem impressões. */
  ctr: number | null;
  avgDwellMs: number | null;
  users: number;
}

export interface DailyStats {
  day: string;
  activeUsers: number;
  feedImpressions: number;
  recoImpressions: number;
  recoClicks: number;
  feedAvgDwellMs: number | null;
  recoAvgDwellMs: number | null;
}

export interface ReturnRate {
  /** Dias-pessoa que já podem ter voltado (o dia de volta já passou). */
  sample: number;
  returned: number;
  rate: number | null;
}

export interface ReturnGroup {
  all: ReturnRate;
  /** Viu o bloco "Para você" naquele dia. */
  withReco: ReturnRate;
  withoutReco: ReturnRate;
}

export interface RetentionReport {
  days: number;
  from: string;
  to: string;
  /** true quando o limite de linhas cortou os dados mais antigos. */
  truncated: boolean;
  sources: Record<'FEED' | 'RECO', SourceStats>;
  daily: DailyStats[];
  /** Voltou no dia seguinte / 7 dias depois de um dia com atividade. */
  d1: ReturnGroup;
  d7: ReturnGroup;
  minSample: number;
  /** Pessoas diferentes com atividade no período. */
  uniqueUsers: number;
  /** Média de pessoas ativas por dia. */
  avgDailyActive: number;
  /** Média de dias com atividade por pessoa ativa, ou null sem ninguém. */
  activeDaysPerUser: number | null;
  /** Quantas pessoas usaram o app em 1 dia, 2 a 3 dias e 4 ou mais dias do período. */
  frequency: { once: number; few: number; often: number };
  /** Pessoas ativas em cada hora do dia (0 a 23, Brasília), contando pessoa, dia e hora uma vez. */
  byHour: number[];
}

/** Números do período anterior, do mesmo tamanho, para comparar. */
export interface PeriodSummary {
  from: string;
  to: string;
  d1: ReturnRate;
  d7: ReturnRate;
  uniqueUsers: number;
  avgDailyActive: number;
  activeDaysPerUser: number | null;
  recoCtr: number | null;
  feedCtr: number | null;
}

/** Quem continuou, quem sumiu e quem chegou (ou voltou) de um período para o outro. */
export interface PeopleFlow {
  /** Ativas nos dois períodos. */
  stayed: number;
  /** Ativas no anterior e não neste. */
  lost: number;
  /** Ativas neste e não no anterior (novas ou que voltaram depois de sumir). */
  arrived: number;
}

export interface RetentionComparison extends RetentionReport {
  /** null quando o limite de linhas cortou dados do período anterior. */
  previous: PeriodSummary | null;
  flow: PeopleFlow | null;
}

/** Dia (AAAA-MM-DD) no fuso do Brasil. */
export function dayOf(date: Date, timeZone = RETENTION_TIME_ZONE): string {
  return formatter(dayFormatters, timeZone, () => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })).format(date);
}

// Criar um Intl.DateTimeFormat é caro (milissegundos); o painel chama dayOf/hourOf para cada linha (até centenas de milhares),
// e criar um por chamada travava a API inteira por minutos. Um por fuso, reaproveitado.
const dayFormatters = new Map<string, Intl.DateTimeFormat>();
const hourFormatters = new Map<string, Intl.DateTimeFormat>();
function formatter(cache: Map<string, Intl.DateTimeFormat>, timeZone: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = cache.get(timeZone);
  if (!f) {
    f = make();
    cache.set(timeZone, f);
  }
  return f;
}

export function addDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

interface Exposure {
  userId: string;
  day: string;
  source: DwellSource;
  ms: number;
  clicked: boolean;
}

const rate = (returned: number, sample: number): ReturnRate => ({ sample, returned, rate: sample > 0 ? returned / sample : null });
const mean = (xs: number[]): number | null => (xs.length === 0 ? null : Math.round(xs.reduce((a, b) => a + b, 0) / xs.length));

/**
 * Monta o painel a partir das medições de tempo na tela.
 * "Atividade" aqui é ter qualquer medição no dia, então só entra quem mantém as recomendações personalizadas ligadas.
 */
export function buildRetentionReport(rows: readonly DwellRecord[], now: Date, days: number, truncated = false): RetentionReport {
  const today = dayOf(now);
  const from = addDay(today, -(days - 1));

  // Uma exposição = pessoa + conteúdo + origem + dia.
  const byKey = new Map<string, Exposure>();
  for (const r of rows) {
    const day = dayOf(r.createdAt);
    if (day < from || day > today) continue;
    const key = `${r.userId}|${r.targetType}|${r.targetId}|${r.source}|${day}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.ms += r.ms;
      cur.clicked = cur.clicked || r.clicked === true;
    } else byKey.set(key, { userId: r.userId, day, source: r.source, ms: r.ms, clicked: r.clicked === true });
  }
  const exposures = [...byKey.values()];

  const sourceStats = (source: DwellSource): SourceStats => {
    const list = exposures.filter((e) => e.source === source);
    const clicks = list.filter((e) => e.clicked).length;
    // Quem só clicou (tempo 0) não entra na média de tempo.
    return { impressions: list.length, clicks, ctr: list.length > 0 ? clicks / list.length : null, avgDwellMs: mean(list.filter((e) => e.ms > 0).map((e) => e.ms)), users: new Set(list.map((e) => e.userId)).size };
  };

  const daily: DailyStats[] = [];
  for (let d = from; d <= today; d = addDay(d, 1)) {
    const list = exposures.filter((e) => e.day === d);
    const feed = list.filter((e) => e.source === 'FEED');
    const reco = list.filter((e) => e.source === 'RECO');
    daily.push({
      day: d,
      activeUsers: new Set(list.map((e) => e.userId)).size,
      feedImpressions: feed.length,
      recoImpressions: reco.length,
      recoClicks: reco.filter((e) => e.clicked).length,
      feedAvgDwellMs: mean(feed.filter((e) => e.ms > 0).map((e) => e.ms)),
      recoAvgDwellMs: mean(reco.filter((e) => e.ms > 0).map((e) => e.ms)),
    });
  }

  // Retorno: para cada (pessoa, dia ativo), a pessoa voltou N dias depois?
  const activity = new Map<string, Set<string>>();
  const sawReco = new Set<string>();
  for (const e of exposures) {
    if (!activity.has(e.userId)) activity.set(e.userId, new Set());
    activity.get(e.userId)!.add(e.day);
    if (e.source === 'RECO') sawReco.add(`${e.userId}|${e.day}`);
  }
  const returnGroup = (n: number): ReturnGroup => {
    const t = { all: [0, 0], withReco: [0, 0], withoutReco: [0, 0] } as Record<'all' | 'withReco' | 'withoutReco', [number, number]>;
    for (const [userId, set] of activity) {
      for (const d of set) {
        if (addDay(d, n) > today) continue; // o dia de volta ainda não terminou/chegou
        const back = set.has(addDay(d, n)) ? 1 : 0;
        const group = sawReco.has(`${userId}|${d}`) ? 'withReco' : 'withoutReco';
        for (const g of ['all', group] as const) {
          t[g][0] += 1;
          t[g][1] += back;
        }
      }
    }
    return { all: rate(t.all[1], t.all[0]), withReco: rate(t.withReco[1], t.withReco[0]), withoutReco: rate(t.withoutReco[1], t.withoutReco[0]) };
  };

  const frequency = { once: 0, few: 0, often: 0 };
  let activeDays = 0;
  for (const set of activity.values()) {
    activeDays += set.size;
    if (set.size >= 4) frequency.often += 1;
    else if (set.size >= 2) frequency.few += 1;
    else frequency.once += 1;
  }
  const hourKeys = new Set<string>();
  const byHour = Array.from({ length: 24 }, () => 0);
  for (const r of rows) {
    const day = dayOf(r.createdAt);
    if (day < from || day > today) continue;
    const hour = hourOf(r.createdAt);
    const key = `${r.userId}|${day}|${hour}`;
    if (hourKeys.has(key)) continue;
    hourKeys.add(key);
    byHour[hour]! += 1;
  }
  const uniqueUsers = activity.size;

  return {
    days, from, to: today, truncated, sources: { FEED: sourceStats('FEED'), RECO: sourceStats('RECO') }, daily, d1: returnGroup(1), d7: returnGroup(7), minSample: RETENTION_MIN_SAMPLE,
    uniqueUsers,
    avgDailyActive: daily.length === 0 ? 0 : daily.reduce((a, d) => a + d.activeUsers, 0) / daily.length,
    activeDaysPerUser: uniqueUsers === 0 ? null : activeDays / uniqueUsers,
    frequency,
    byHour,
  };
}

/** Hora (0 a 23) no fuso do Brasil. */
export function hourOf(date: Date, timeZone = RETENTION_TIME_ZONE): number {
  return Number(formatter(hourFormatters, timeZone, () => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' })).format(date));
}

const activeUsersIn = (rows: readonly DwellRecord[], from: string, to: string): Set<string> => {
  const out = new Set<string>();
  for (const r of rows) {
    const day = dayOf(r.createdAt);
    if (day >= from && day <= to) out.add(r.userId);
  }
  return out;
};

/**
 * Painel do período mais a comparação com o período anterior do mesmo tamanho.
 * `rows` deve cobrir os dois períodos (2 × days dias). As linhas vêm das mais novas para as mais antigas,
 * então um corte por limite só tira dados do começo: o período atual continua inteiro se o dado mais antigo
 * que sobrou é anterior a ele, e o anterior só vale sem corte nenhum.
 */
export function buildRetentionComparison(rows: readonly DwellRecord[], now: Date, days: number, truncated = false): RetentionComparison {
  const oldest = rows.reduce<Date | undefined>((min, r) => (!min || r.createdAt < min ? r.createdAt : min), undefined);
  const current = buildRetentionReport(rows, now, days, false);
  const currentCut = truncated && (!oldest || dayOf(oldest) >= current.from);
  const report = { ...current, truncated: currentCut };
  if (truncated) return { ...report, previous: null, flow: null };

  const prev = buildRetentionReport(rows, new Date(now.getTime() - days * 86_400_000), days, false);
  const before = activeUsersIn(rows, prev.from, prev.to);
  const after = activeUsersIn(rows, current.from, current.to);
  let stayed = 0;
  for (const u of after) if (before.has(u)) stayed += 1;
  return {
    ...report,
    previous: { from: prev.from, to: prev.to, d1: prev.d1.all, d7: prev.d7.all, uniqueUsers: prev.uniqueUsers, avgDailyActive: prev.avgDailyActive, activeDaysPerUser: prev.activeDaysPerUser, recoCtr: prev.sources.RECO.ctr, feedCtr: prev.sources.FEED.ctr },
    flow: { stayed, lost: before.size - stayed, arrived: after.size - stayed },
  };
}
