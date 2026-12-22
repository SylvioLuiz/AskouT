import { forbidden, validationError } from './errors.ts';
import type { CoreDeps, SiteVisitCount } from './ports.ts';
import { addDay, dayOf, RETENTION_TIME_ZONE } from './retention.ts';
import type { Actor } from './types.ts';

/**
 * Sites que mandam acessos para a contagem. Para medir outro site, entra aqui uma chave nova e o site manda
 * `{ site: '<chave>' }` (o mesmo trecho do main.js do site do AskouT).
 */
export const SITES = [{ key: 'askout', label: 'Site do AskouT' }] as const;
export const GROWTH_PERIODS = [7, 14, 30, 60, 90] as const;

/** Robôs, prévias de link e medidores (inclusive o PageSpeed/Lighthouse) não contam como acesso. */
const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|pingdom|uptime|monitor|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|node-fetch|axios|go-http|java\/|okhttp/i;
const PATH_MAX = 60;
const REF_MAX = 60;
const TOP = 8;

export interface VisitTotals {
  views: number;
  sessions: number;
}

export interface GrowthReport {
  sites: { key: string; label: string }[];
  site: string;
  days: number;
  /** Primeiro e último dia do período atual, e o primeiro do anterior (mesmo tamanho, logo antes). */
  from: string;
  to: string;
  previousFrom: string;
  /** Dia em que a contagem de acessos começou; null se ainda não chegou nenhum acesso. */
  trackingSince: string | null;
  visits: {
    current: VisitTotals;
    previous: VisitTotals;
    /** O período anterior começou antes da contagem: a comparação não vale. */
    previousIncomplete: boolean;
    daily: ({ day: string } & VisitTotals)[];
  };
  /** Páginas mais abertas e de onde as visitas vieram, no período atual. */
  topPages: ({ key: string } & VisitTotals)[];
  topSources: ({ key: string } & VisitTotals)[];
  signups: { current: number; previous: number; daily: { day: string; count: number }[] };
}

/** "/Planos?x=1#a" vira "/planos". Fora do formato, conta como a página inicial. */
export function cleanPath(v: unknown): string {
  const raw = typeof v === 'string' ? (v.split(/[?#]/)[0] ?? '').trim().toLowerCase() : '';
  const path = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
  return /^\/[a-z0-9\-_/.]*$/.test(path) && path.length <= PATH_MAX ? path : '/';
}

/** Origem da visita: o utm_source ou o domínio de onde a pessoa veio ("l.instagram.com" vira "instagram.com"). Vazio é "direto". */
export function cleanSource(v: unknown): string {
  let s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (/^https?:\/\//.test(s)) {
    try {
      s = new URL(s).hostname;
    } catch {
      s = '';
    }
  }
  s = s.replace(/^(www|m|l|lm|mobile)\./, '');
  if (!s || s.length > REF_MAX || !/^[a-z0-9][a-z0-9.\-_]*$/.test(s)) return s ? 'outros' : 'direto';
  return s;
}

const totals = (): VisitTotals => ({ views: 0, sessions: 0 });
const add = (t: VisitTotals, r: SiteVisitCount) => {
  t.views += r.views;
  t.sessions += r.sessions;
};

/**
 * Acessos dos sites e cadastros no app, para a gestão ver se estão crescendo.
 * A contagem é anônima: guarda só números por dia, página e origem. Nada de IP, cookie, identificador ou aparelho,
 * então não identifica ninguém (LGPD) e não pede aviso de cookies.
 */
export class SiteStatsService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  /** Acesso mandado pelo site. Robôs e sites desconhecidos são ignorados sem erro (o site não precisa saber). */
  async record(body: Record<string, unknown>, userAgent: string | undefined): Promise<void> {
    const repo = this.deps.siteStats;
    if (!repo) return;
    const site = SITES.find((s) => s.key === body.site)?.key;
    if (!site || !userAgent || BOT_UA.test(userAgent)) return;
    const session = body.first === true;
    const keys: { dim: SiteVisitCount['dim']; key: string }[] = [{ dim: 'total', key: '' }, { dim: 'path', key: cleanPath(body.path) }];
    // A origem só vale na entrada no site; as páginas seguintes da mesma visita vêm do próprio site.
    if (session) keys.push({ dim: 'ref', key: cleanSource(body.ref) });
    await repo.addHit(site, dayOf(this.deps.clock.now()), keys, session);
  }

  async report(actor: Actor, query: { days?: unknown; site?: unknown }): Promise<GrowthReport> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    const days = query.days === undefined ? 30 : Number(query.days);
    if (!(GROWTH_PERIODS as readonly number[]).includes(days)) throw validationError('Período inválido', { days: GROWTH_PERIODS.join(', ') + ' dias' });
    const site = query.site === undefined ? SITES[0].key : SITES.find((s) => s.key === query.site)?.key;
    if (!site) throw validationError('Site desconhecido', { site: SITES.map((s) => s.key).join(', ') });

    const now = this.deps.clock.now();
    const to = dayOf(now);
    const from = addDay(to, -(days - 1));
    const previousFrom = addDay(from, -days);
    const repo = this.deps.siteStats;
    const [rows, first, signupRows] = repo
      ? await Promise.all([
        repo.listSince(site, previousFrom),
        repo.firstDay(site),
        // Margem de um dia por causa do fuso; o corte exato é pelo dia.
        repo.signupsByDay(new Date(Date.parse(`${previousFrom}T00:00:00Z`) - 86_400_000), RETENTION_TIME_ZONE),
      ])
      : [[], undefined, []];

    const current = totals();
    const previous = totals();
    const daily = new Map<string, VisitTotals>();
    for (let d = from; d <= to; d = addDay(d, 1)) daily.set(d, totals());
    const pages = new Map<string, VisitTotals>();
    const sources = new Map<string, VisitTotals>();
    for (const r of rows) {
      if (r.day < previousFrom || r.day > to) continue;
      const inCurrent = r.day >= from;
      if (r.dim === 'total') {
        add(inCurrent ? current : previous, r);
        if (inCurrent) add(daily.get(r.day)!, r);
      } else if (inCurrent) {
        const map = r.dim === 'path' ? pages : sources;
        const t = map.get(r.key) ?? totals();
        add(t, r);
        map.set(r.key, t);
      }
    }
    const top = (m: Map<string, VisitTotals>, by: keyof VisitTotals) =>
      [...m.entries()].map(([key, t]) => ({ key, ...t })).sort((a, b) => b[by] - a[by] || a.key.localeCompare(b.key)).slice(0, TOP);

    const signupDaily = new Map<string, number>();
    for (let d = from; d <= to; d = addDay(d, 1)) signupDaily.set(d, 0);
    let signupsNow = 0;
    let signupsBefore = 0;
    for (const r of signupRows) {
      if (r.day < previousFrom || r.day > to) continue;
      if (r.day >= from) {
        signupsNow += r.count;
        signupDaily.set(r.day, (signupDaily.get(r.day) ?? 0) + r.count);
      } else signupsBefore += r.count;
    }

    const trackingSince = first ?? null;
    return {
      sites: SITES.map((s) => ({ key: s.key, label: s.label })),
      site,
      days,
      from,
      to,
      previousFrom,
      trackingSince,
      visits: {
        current,
        previous,
        previousIncomplete: trackingSince === null || trackingSince > previousFrom,
        daily: [...daily.entries()].map(([day, t]) => ({ day, ...t })),
      },
      topPages: top(pages, 'views'),
      topSources: top(sources, 'sessions'),
      signups: { current: signupsNow, previous: signupsBefore, daily: [...signupDaily.entries()].map(([day, count]) => ({ day, count })) },
    };
  }
}
