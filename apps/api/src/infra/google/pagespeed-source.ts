import { SpeedSourceError } from '../../core/site-speed.ts';
import type {
  FieldCategory, FieldData, FieldMetric, FieldMetricId, LabMetric, LabMetricId, SiteSpeedSource, SpeedOpportunity, SpeedResult, SpeedScores, SpeedStrategy,
} from '../../core/site-speed.ts';

const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const CATEGORIES = ['PERFORMANCE', 'ACCESSIBILITY', 'BEST_PRACTICES', 'SEO'] as const;

const LAB_AUDITS: Record<LabMetricId, string> = {
  FCP: 'first-contentful-paint',
  LCP: 'largest-contentful-paint',
  TBT: 'total-blocking-time',
  CLS: 'cumulative-layout-shift',
  SI: 'speed-index',
};

const FIELD_KEYS: Record<FieldMetricId, string> = {
  LCP: 'LARGEST_CONTENTFUL_PAINT_MS',
  INP: 'INTERACTION_TO_NEXT_PAINT',
  CLS: 'CUMULATIVE_LAYOUT_SHIFT_SCORE',
  FCP: 'FIRST_CONTENTFUL_PAINT_MS',
  TTFB: 'EXPERIMENTAL_TIME_TO_FIRST_BYTE',
};

/** Modos de nota que não entram nas sugestões (só informam, não se aplicam ou precisam de conferência manual). */
const NOT_ACTIONABLE = new Set(['informative', 'notApplicable', 'manual', 'error']);
const MAX_OPPORTUNITIES = 10;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const category = (v: unknown): FieldCategory | null => (v === 'FAST' || v === 'AVERAGE' || v === 'SLOW' ? v : null);

function score100(v: unknown): number | null {
  const n = num(v);
  return n === null ? null : Math.round(n * 100);
}

function fieldData(raw: unknown, scope: FieldData['scope']): FieldData | null {
  const le = obj(raw);
  const metrics = obj(le['metrics']);
  const list: FieldMetric[] = [];
  for (const [id, key] of Object.entries(FIELD_KEYS) as [FieldMetricId, string][]) {
    const m = obj(metrics[key]);
    const p75 = num(m['percentile']);
    const cat = category(m['category']);
    if (p75 === null || !cat) continue;
    // O CLS vem multiplicado por 100 no CrUX (ex.: 5 = 0,05).
    list.push({ id, p75: id === 'CLS' ? p75 / 100 : p75, category: cat });
  }
  if (list.length === 0) return null;
  return { category: category(le['overall_category']), scope, metrics: list };
}

/** Lê a resposta do PageSpeed Insights (v5) no formato que a gestão mostra. */
export function parsePageSpeed(body: unknown): SpeedResult {
  const root = obj(body);
  const lh = obj(root['lighthouseResult']);
  const cats = obj(lh['categories']);
  const audits = obj(lh['audits']);
  const scores: SpeedScores = {
    performance: score100(obj(cats['performance'])['score']),
    accessibility: score100(obj(cats['accessibility'])['score']),
    bestPractices: score100(obj(cats['best-practices'])['score']),
    seo: score100(obj(cats['seo'])['score']),
  };
  const metrics: LabMetric[] = (Object.entries(LAB_AUDITS) as [LabMetricId, string][]).map(([id, key]) => {
    const a = obj(audits[key]);
    return { id, value: num(a['numericValue']), display: str(a['displayValue']), score: num(a['score']) };
  });

  // Experiência real: a da página; sem visitas suficientes, a do site inteiro (como o PageSpeed mostra).
  const field = fieldData(root['loadingExperience'], obj(root['loadingExperience'])['origin_fallback'] ? 'origin' : 'page') ?? fieldData(root['originLoadingExperience'], 'origin');

  const refs = Array.isArray(obj(cats['performance'])['auditRefs']) ? (obj(cats['performance'])['auditRefs'] as unknown[]) : [];
  const opportunities: SpeedOpportunity[] = [];
  for (const r of refs) {
    const ref = obj(r);
    const id = str(ref['id']);
    if (!id || ref['group'] === 'metrics' || ref['group'] === 'hidden') continue;
    const a = obj(audits[id]);
    const s = num(a['score']);
    const title = str(a['title']);
    if (!title || s === null || s >= 0.9 || NOT_ACTIONABLE.has(String(a['scoreDisplayMode']))) continue;
    const details = obj(a['details']);
    const savings = obj(a['metricSavings']);
    const savingsMs = num(details['overallSavingsMs']) ?? Math.max(num(savings['LCP']) ?? 0, num(savings['FCP']) ?? 0, num(savings['TBT']) ?? 0);
    opportunities.push({ id, title, display: str(a['displayValue']), savingsMs: Math.round(savingsMs), score: s });
  }
  opportunities.sort((a, b) => b.savingsMs - a.savingsMs || (a.score ?? 0) - (b.score ?? 0));

  const shot = str(obj(obj(audits['final-screenshot'])['details'])['data']);
  return {
    finalUrl: str(lh['finalDisplayedUrl']) ?? str(lh['finalUrl']) ?? str(root['id']) ?? '',
    fetchedAt: str(lh['fetchTime']) ?? str(root['analysisUTCTimestamp']) ?? new Date().toISOString(),
    lighthouseVersion: str(lh['lighthouseVersion']),
    scores,
    metrics,
    field,
    opportunities: opportunities.slice(0, MAX_OPPORTUNITIES),
    screenshot: shot && shot.startsWith('data:image/') ? shot : null,
  };
}

/** Mensagem para a tela a partir do erro que o Google devolveu. */
export function pageSpeedErrorMessage(status: number, body: unknown, keyConfigured: boolean): string {
  const err = obj(obj(body)['error']);
  const message = str(err['message']) ?? '';
  if (status === 429) {
    return keyConfigured
      ? 'A cota de medições do Google acabou por hoje. Volta amanhã, ou aumente a cota da PageSpeed Insights API no Google Cloud.'
      : 'A cota grátis do Google (compartilhada) acabou. Configure a variável PAGESPEED_API_KEY na API com uma chave do Google Cloud que tenha a PageSpeed Insights API ativa.';
  }
  if (status === 403 || /API key|API_KEY|has not been used|is disabled/i.test(message)) {
    return 'A chave do Google não pode usar a PageSpeed Insights API. Ative essa API no projeto da chave no Google Cloud (ou libere a chave para ela).';
  }
  if (status === 400 || status === 500) {
    const lighthouse = /Lighthouse returned error: (.*)/.exec(message)?.[1];
    if (lighthouse) return `O Google não conseguiu abrir o site (${lighthouse.trim()}). Confira se o endereço está no ar.`;
  }
  return message ? `O Google respondeu ${status}: ${message.slice(0, 200)}` : `O Google respondeu ${status}. Tente de novo em instantes.`;
}

export interface PageSpeedOptions {
  /** Chave do Google Cloud com a PageSpeed Insights API ativa. Sem ela, usa a cota grátis compartilhada (quase sempre esgotada). */
  apiKey?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class PageSpeedInsightsSource implements SiteSpeedSource {
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: PageSpeedOptions = {}) {
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
  }

  get keyConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async measure(url: string, strategy: SpeedStrategy): Promise<SpeedResult> {
    const params = new URLSearchParams({ url, strategy, locale: 'pt_BR' });
    for (const c of CATEGORIES) params.append('category', c);
    if (this.apiKey) params.set('key', this.apiKey);
    let response: Response;
    try {
      response = await this.fetchImpl(`${ENDPOINT}?${params.toString()}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw new SpeedSourceError(timeout ? 'O Google demorou demais para medir. Tente de novo.' : 'Não foi possível falar com o Google agora. Tente de novo em instantes.');
    }
    const body = (await response.json().catch(() => undefined)) as unknown;
    if (!response.ok) throw new SpeedSourceError(pageSpeedErrorMessage(response.status, body, this.keyConfigured));
    const result = parsePageSpeed(body);
    if (result.scores.performance === null && result.metrics.every((m) => m.value === null)) {
      const runtime = str(obj(obj(obj(body)['lighthouseResult'])['runtimeError'])['message']);
      throw new SpeedSourceError(runtime ? `O Google não conseguiu medir o site: ${runtime}` : 'O Google não devolveu a medição. Tente de novo.');
    }
    return result;
  }
}
