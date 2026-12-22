import type { FieldCategory, FieldMetricId, LabMetricId, SpeedHistoryPoint, SpeedResult, SpeedScoreId } from './types.ts';

/** Contas da página Velocidade dos sites (sem React, para dar para testar). Mesma régua de cor do PageSpeed Insights. */

export type SpeedTone = 'ok' | 'warn' | 'bad' | 'neutral';

export const SCORE_LABELS: Record<SpeedScoreId, string> = {
  performance: 'Desempenho',
  accessibility: 'Acessibilidade',
  bestPractices: 'Boas práticas',
  seo: 'SEO',
};

export const LAB_LABELS: Record<LabMetricId, string> = {
  FCP: 'First Contentful Paint',
  LCP: 'Largest Contentful Paint',
  TBT: 'Total Blocking Time',
  CLS: 'Cumulative Layout Shift',
  SI: 'Speed Index',
};

export const LAB_HINTS: Record<LabMetricId, string> = {
  FCP: 'Quando aparece o primeiro texto ou imagem.',
  LCP: 'Quando aparece o maior texto ou imagem da tela.',
  TBT: 'Tempo em que a página fica travada, sem responder ao toque.',
  CLS: 'Quanto a página "pula" enquanto carrega.',
  SI: 'Quão rápido o conteúdo vai aparecendo.',
};

export const FIELD_LABELS: Record<FieldMetricId, string> = {
  LCP: 'Largest Contentful Paint (LCP)',
  INP: 'Interaction to Next Paint (INP)',
  CLS: 'Cumulative Layout Shift (CLS)',
  FCP: 'First Contentful Paint (FCP)',
  TTFB: 'Time to First Byte (TTFB)',
};

export const TONE_TEXT: Record<SpeedTone, string> = { ok: 'Bom', warn: 'Precisa melhorar', bad: 'Ruim', neutral: 'Sem dado' };

/** Nota de 0 a 100: verde a partir de 90, laranja de 50 a 89, vermelho abaixo de 50. */
export function scoreTone(score: number | null | undefined): SpeedTone {
  if (score === null || score === undefined) return 'neutral';
  return score >= 90 ? 'ok' : score >= 50 ? 'warn' : 'bad';
}

/** Nota de uma métrica ou sugestão (0 a 1), na mesma régua. */
export function unitTone(score: number | null | undefined): SpeedTone {
  return score === null || score === undefined ? 'neutral' : scoreTone(score * 100);
}

export function fieldTone(category: FieldCategory | null | undefined): SpeedTone {
  return category === 'FAST' ? 'ok' : category === 'AVERAGE' ? 'warn' : category === 'SLOW' ? 'bad' : 'neutral';
}

const comma = (n: number, digits: number) => n.toFixed(digits).replace('.', ',');

/** "850 ms", "2,6 s"; o CLS vai sem unidade ("0,05"). */
export function formatMetric(id: FieldMetricId | LabMetricId, value: number | null): string {
  if (value === null) return '—';
  if (id === 'CLS') return comma(value, 2);
  return value >= 1000 ? `${comma(value / 1000, 1)} s` : `${Math.round(value)} ms`;
}

/**
 * Avaliação das Core Web Vitals, como o PageSpeed: aprovada quando LCP, INP e CLS estão bons (sem INP, bastam LCP e CLS).
 * Sem LCP ou CLS: sem avaliação.
 */
export function coreWebVitals(field: SpeedResult['field']): 'passed' | 'failed' | null {
  if (!field) return null;
  const by = new Map(field.metrics.map((m) => [m.id, m.category]));
  if (!by.has('LCP') || !by.has('CLS')) return null;
  return (['LCP', 'INP', 'CLS'] as const).every((id) => !by.has(id) || by.get(id) === 'FAST') ? 'passed' : 'failed';
}

/** Diferença da nota de desempenho para a medição anterior (nulo sem duas medições). */
export function performanceDelta(history: SpeedHistoryPoint[]): number | null {
  const xs = history.map((h) => h.scores.performance).filter((v): v is number => v !== null);
  return xs.length >= 2 ? xs[xs.length - 1]! - xs[xs.length - 2]! : null;
}

/** Arco do medidor redondo (0 a 100) para `stroke-dasharray`, num círculo de raio `r`. */
export function gaugeDash(score: number | null, r: number): string {
  const c = 2 * Math.PI * r;
  const filled = score === null ? 0 : (Math.max(0, Math.min(100, score)) / 100) * c;
  return `${filled.toFixed(2)} ${c.toFixed(2)}`;
}
