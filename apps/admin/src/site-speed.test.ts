import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coreWebVitals, formatMetric, gaugeDash, performanceDelta, scoreTone, unitTone } from './site-speed.ts';

test('velocidade: régua de cor igual à do PageSpeed', () => {
  assert.equal(scoreTone(90), 'ok');
  assert.equal(scoreTone(89), 'warn');
  assert.equal(scoreTone(49), 'bad');
  assert.equal(scoreTone(null), 'neutral');
  assert.equal(unitTone(0.5), 'warn');
});

test('velocidade: formata as métricas', () => {
  assert.equal(formatMetric('LCP', 2650), '2,6 s');
  assert.equal(formatMetric('INP', 180.4), '180 ms');
  assert.equal(formatMetric('CLS', 0.051), '0,05');
  assert.equal(formatMetric('FCP', null), '—');
});

test('velocidade: avaliação das Core Web Vitals', () => {
  const m = (lcp: 'FAST' | 'AVERAGE', inp?: 'FAST' | 'SLOW') => ({ category: null, scope: 'page' as const, metrics: [{ id: 'LCP' as const, p75: 1, category: lcp }, { id: 'CLS' as const, p75: 0, category: 'FAST' as const }, ...(inp ? [{ id: 'INP' as const, p75: 1, category: inp }] : [])] });
  assert.equal(coreWebVitals(m('FAST')), 'passed');
  assert.equal(coreWebVitals(m('FAST', 'SLOW')), 'failed');
  assert.equal(coreWebVitals(m('AVERAGE', 'FAST')), 'failed');
  assert.equal(coreWebVitals(null), null);
});

test('velocidade: variação e medidor', () => {
  const p = (performance: number | null) => ({ at: '', scores: { performance, accessibility: null, bestPractices: null, seo: null }, lcpMs: null, cls: null, tbtMs: null });
  assert.equal(performanceDelta([p(70), p(null), p(78)]), 8);
  assert.equal(performanceDelta([p(70)]), null);
  assert.equal(gaugeDash(50, 10), `${(Math.PI * 10).toFixed(2)} ${(Math.PI * 20).toFixed(2)}`);
});
