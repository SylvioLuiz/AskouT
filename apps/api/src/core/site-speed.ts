import { forbidden, notFound, validationError } from './errors.ts';
import type { AdminRepository, AppSettingsRepository, Clock, IdGenerator } from './ports.ts';
import type { Actor } from './types.ts';

/**
 * Velocidade dos sites (página "Velocidade dos sites" da gestão), igual ao PageSpeed Insights do Google: as quatro notas
 * (desempenho, acessibilidade, boas práticas e SEO), as métricas do laboratório (FCP, LCP, TBT, CLS e Speed Index), a
 * experiência real das pessoas quando o Google tem dados (Chrome UX Report) e as sugestões do que melhorar. Mede no
 * celular e no computador.
 *
 * A lista de sites fica no AppSetting e a gestão edita (dá para incluir qualquer site, como o da Thunderbold). Cada site
 * e aparelho guarda a última medição completa e um histórico curto de notas, cada um numa chave própria: medir celular e
 * computador ao mesmo tempo não perde nada. Um trabalho mede sozinho uma vez por dia, para o histórico andar.
 */

export const SPEED_STRATEGIES = ['mobile', 'desktop'] as const;
export type SpeedStrategy = (typeof SPEED_STRATEGIES)[number];

export const SITE_SPEED_SITES_KEY = 'site-speed.sites';
export const siteSpeedRunKey = (siteId: string, strategy: SpeedStrategy) => `site-speed.run.${siteId}.${strategy}`;

export const SITE_SPEED_MAX_SITES = 10;
export const SITE_SPEED_HISTORY = 60;

export interface SpeedSite {
  id: string;
  name: string;
  url: string;
}

/** O site institucional do Askout entra sozinho enquanto a gestão não mexe na lista. */
export const DEFAULT_SPEED_SITES: readonly SpeedSite[] = [{ id: 'askout', name: 'Askout (site institucional)', url: 'https://askout-site.onrender.com/' }];

export type SpeedScoreId = 'performance' | 'accessibility' | 'bestPractices' | 'seo';
/** Notas de 0 a 100 (nulo quando o Google não devolve a categoria). */
export type SpeedScores = Record<SpeedScoreId, number | null>;

export type LabMetricId = 'FCP' | 'LCP' | 'TBT' | 'CLS' | 'SI';
export interface LabMetric {
  id: LabMetricId;
  /** Milissegundos (CLS: sem unidade). */
  value: number | null;
  /** Como o Google escreve, ex.: "1,2 s". */
  display: string | null;
  /** 0 a 1, a mesma régua de cor do PageSpeed (verde ≥ 0,9; laranja ≥ 0,5; vermelho abaixo). */
  score: number | null;
}

export type FieldMetricId = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
export type FieldCategory = 'FAST' | 'AVERAGE' | 'SLOW';
export interface FieldMetric {
  id: FieldMetricId;
  /** Percentil 75: milissegundos (CLS: sem unidade). */
  p75: number;
  category: FieldCategory;
}

/** Experiência real das pessoas nos últimos 28 dias (Chrome UX Report). */
export interface FieldData {
  /** Passou ou não na avaliação das Core Web Vitals. */
  category: FieldCategory | null;
  /** `origin` quando a página não tem visitas suficientes e o Google mostra o site inteiro. */
  scope: 'page' | 'origin';
  metrics: FieldMetric[];
}

export interface SpeedOpportunity {
  id: string;
  title: string;
  /** Quanto dá para ganhar, como o Google escreve (ex.: "Economia potencial de 120 KiB"). */
  display: string | null;
  /** Milissegundos estimados de ganho, para ordenar. */
  savingsMs: number;
  score: number | null;
}

export interface SpeedResult {
  /** Endereço que o Google abriu no fim (depois de redirecionar). */
  finalUrl: string;
  fetchedAt: string;
  lighthouseVersion: string | null;
  scores: SpeedScores;
  metrics: LabMetric[];
  field: FieldData | null;
  opportunities: SpeedOpportunity[];
  /** Foto da página no fim do carregamento (data:image/...), como no PageSpeed. */
  screenshot: string | null;
}

export interface SpeedHistoryPoint {
  at: string;
  scores: SpeedScores;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
}

export interface SpeedRunState {
  last: SpeedResult | null;
  /** Última tentativa que deu erro (some quando uma medição dá certo). */
  error: { at: string; message: string } | null;
  history: SpeedHistoryPoint[];
}

export interface SpeedSiteView extends SpeedSite {
  runs: Record<SpeedStrategy, SpeedRunState>;
}

export interface SiteSpeedReport {
  sites: SpeedSiteView[];
  /** Há chave da API do Google configurada (sem ela a cota grátis compartilhada costuma estar esgotada). */
  keyConfigured: boolean;
}

/** Erro do Google, com a mensagem que já vai para a tela. */
export class SpeedSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpeedSourceError';
  }
}

/** Quem mede de fato (a API do PageSpeed Insights). */
export interface SiteSpeedSource {
  readonly keyConfigured: boolean;
  measure(url: string, strategy: SpeedStrategy): Promise<SpeedResult>;
}

export interface SiteSpeedDeps {
  settings: AppSettingsRepository;
  clock: Clock;
  ids: IdGenerator;
  admin: AdminRepository;
  siteSpeed?: SiteSpeedSource;
}

const EMPTY_RUN = (): SpeedRunState => ({ last: null, error: null, history: [] });

/** Só http(s), com domínio de verdade. Sem barra no fim do domínio, põe. */
export function normalizeSiteUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.') || url.username || url.password) return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export function parseStrategy(raw: unknown): SpeedStrategy {
  if (raw === 'mobile' || raw === 'desktop') return raw;
  throw validationError('Escolha celular ou computador', { strategy: 'Use mobile ou desktop' });
}

function parseSites(raw: string): SpeedSite[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.flatMap((s) => {
      const o = s as Record<string, unknown>;
      const url = normalizeSiteUrl(o?.['url']);
      return typeof o?.['id'] === 'string' && typeof o['name'] === 'string' && url ? [{ id: o['id'], name: o['name'], url }] : [];
    });
  } catch {
    return null;
  }
}

function parseRun(raw: string | undefined): SpeedRunState {
  if (!raw) return EMPTY_RUN();
  try {
    const o = JSON.parse(raw) as Partial<SpeedRunState>;
    return { last: o.last ?? null, error: o.error ?? null, history: Array.isArray(o.history) ? o.history : [] };
  } catch {
    return EMPTY_RUN();
  }
}

export class SiteSpeedService {
  private readonly deps: SiteSpeedDeps;

  constructor(deps: SiteSpeedDeps) {
    this.deps = deps;
  }

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  async sites(): Promise<SpeedSite[]> {
    const row = await this.deps.settings.get(SITE_SPEED_SITES_KEY);
    return (row ? parseSites(row.value) : null) ?? DEFAULT_SPEED_SITES.map((s) => ({ ...s }));
  }

  private async run(siteId: string, strategy: SpeedStrategy): Promise<SpeedRunState> {
    return parseRun((await this.deps.settings.get(siteSpeedRunKey(siteId, strategy)))?.value);
  }

  private async view(site: SpeedSite): Promise<SpeedSiteView> {
    const [mobile, desktop] = await Promise.all([this.run(site.id, 'mobile'), this.run(site.id, 'desktop')]);
    return { ...site, runs: { mobile, desktop } };
  }

  async report(actor: Actor): Promise<SiteSpeedReport> {
    this.assertAdmin(actor);
    const sites = await this.sites();
    return { sites: await Promise.all(sites.map((s) => this.view(s))), keyConfigured: this.deps.siteSpeed?.keyConfigured ?? false };
  }

  /** `[{id?, name, url}]`: troca a lista inteira. Sem id é site novo. Quem sai da lista perde o histórico na tela. */
  async saveSites(actor: Actor, input: unknown): Promise<SiteSpeedReport> {
    this.assertAdmin(actor);
    if (!Array.isArray(input)) throw validationError('Mande a lista de sites');
    if (input.length > SITE_SPEED_MAX_SITES) throw validationError(`No máximo ${SITE_SPEED_MAX_SITES} sites`);
    const before = await this.sites();
    const known = new Set(before.map((s) => s.id));
    const seen = new Set<string>();
    const usedIds = new Set<string>();
    const fields: Record<string, string> = {};
    const draft = input.map((raw, i) => {
      const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
      const name = typeof o['name'] === 'string' ? o['name'].trim().replace(/\s+/g, ' ') : '';
      const url = normalizeSiteUrl(o['url']);
      if (!name) fields[`${i}.name`] = 'Dê um nome ao site';
      else if (name.length > 60) fields[`${i}.name`] = 'Nome com até 60 letras';
      if (!url) fields[`${i}.url`] = 'Endereço inválido (ex.: https://meusite.com.br)';
      else if (seen.has(url)) fields[`${i}.url`] = 'Esse endereço já está na lista';
      if (url) seen.add(url);
      const id = typeof o['id'] === 'string' && known.has(o['id']) && !usedIds.has(o['id']) ? o['id'] : null;
      if (id) usedIds.add(id);
      return { id, name, url: url ?? '' };
    });
    if (Object.keys(fields).length > 0) throw validationError('Confira os sites', fields);
    const sites: SpeedSite[] = draft.map((s) => ({ ...s, id: s.id ?? this.deps.ids.next() }));
    const now = this.deps.clock.now();
    await this.deps.settings.set({ key: SITE_SPEED_SITES_KEY, value: JSON.stringify(sites), updatedAt: now, updatedBy: actor.userId });
    const label = (s: SpeedSite) => `${s.name} (${s.url})`;
    const added = sites.filter((s) => !known.has(s.id)).map(label);
    const removed = before.filter((b) => !sites.some((s) => s.id === b.id)).map(label);
    const edited = sites.filter((s) => before.some((b) => b.id === s.id && (b.name !== s.name || b.url !== s.url))).map(label);
    const parts = [added.length ? `Incluiu ${added.join(', ')}` : '', removed.length ? `Tirou ${removed.join(', ')}` : '', edited.length ? `Mudou ${edited.join(', ')}` : ''].filter(Boolean);
    if (parts.length > 0) {
      await this.deps.admin.addAudit({
        id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action: 'SITE_SPEED_SITES_UPDATED', targetType: 'SETTING', targetId: SITE_SPEED_SITES_KEY,
        note: parts.join('; ').slice(0, 300), createdAt: now, targetLabel: 'Velocidade dos sites', changes: null,
      });
    }
    return this.report(actor);
  }

  /** Mede agora (leva de 10 a 60 segundos) e devolve o site com a medição nova ou o erro do Google. */
  async measure(actor: Actor, siteId: unknown, strategy: unknown): Promise<SpeedSiteView> {
    this.assertAdmin(actor);
    const s = parseStrategy(strategy);
    const site = (await this.sites()).find((x) => x.id === siteId);
    if (!site) throw notFound('Site não encontrado');
    await this.measureSite(site, s);
    return this.view(site);
  }

  private async measureSite(site: SpeedSite, strategy: SpeedStrategy): Promise<void> {
    const source = this.deps.siteSpeed;
    const state = await this.run(site.id, strategy);
    const now = this.deps.clock.now();
    try {
      if (!source) throw new SpeedSourceError('A medição não está ligada nesta API.');
      const result = await source.measure(site.url, strategy);
      const metric = (id: LabMetricId) => result.metrics.find((m) => m.id === id)?.value ?? null;
      const point: SpeedHistoryPoint = { at: result.fetchedAt, scores: result.scores, lcpMs: metric('LCP'), cls: metric('CLS'), tbtMs: metric('TBT') };
      state.last = result;
      state.error = null;
      state.history = [...state.history, point].slice(-SITE_SPEED_HISTORY);
    } catch (e) {
      state.error = { at: now.toISOString(), message: e instanceof SpeedSourceError ? e.message : 'Não foi possível medir agora. Tente de novo em instantes.' };
    }
    await this.deps.settings.set({ key: siteSpeedRunKey(site.id, strategy), value: JSON.stringify(state), updatedAt: now, updatedBy: null });
  }

  /** Para o trabalho diário: mede, um de cada vez, o que não tem medição (nem tentativa) há mais de `maxAgeMs`. */
  async measureStale(maxAgeMs: number): Promise<number> {
    if (!this.deps.siteSpeed?.keyConfigured) return 0;
    const now = this.deps.clock.now().getTime();
    let count = 0;
    for (const site of await this.sites()) {
      for (const strategy of SPEED_STRATEGIES) {
        const state = await this.run(site.id, strategy);
        const lastAt = Math.max(state.last ? Date.parse(state.last.fetchedAt) : 0, state.error ? Date.parse(state.error.at) : 0);
        if (now - lastAt < maxAgeMs) continue;
        await this.measureSite(site, strategy);
        count += 1;
      }
    }
    return count;
  }
}
