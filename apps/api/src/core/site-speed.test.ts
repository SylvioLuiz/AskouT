import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePageSpeed, pageSpeedErrorMessage } from '../infra/google/pagespeed-source.ts';
import { normalizeSiteUrl, SiteSpeedService, SpeedSourceError } from './site-speed.ts';
import type { SiteSpeedSource, SpeedResult, SpeedStrategy } from './site-speed.ts';
import type { AppSettingRecord } from './ports.ts';
import type { AuditRecord } from './types.ts';
import { rejectsWith } from './testing/helpers.ts';

const A = { userId: 'adm', role: 'ADMIN' as const };
const U = { userId: 'ana', role: 'USER' as const };

function result(performance: number, at: string): SpeedResult {
  return {
    finalUrl: 'https://askout-site.onrender.com/', fetchedAt: at, lighthouseVersion: '12.0.0',
    scores: { performance, accessibility: 95, bestPractices: 100, seo: 92 },
    metrics: [{ id: 'LCP', value: 2100, display: '2,1 s', score: 0.8 }, { id: 'CLS', value: 0.01, display: '0,01', score: 1 }, { id: 'TBT', value: 150, display: '150 ms', score: 0.9 }],
    field: null, opportunities: [], screenshot: null,
  };
}

function setup(source?: SiteSpeedSource) {
  const store = new Map<string, AppSettingRecord>();
  const audits: AuditRecord[] = [];
  let now = new Date('2026-12-22T10:00:00Z');
  let n = 0;
  const service = new SiteSpeedService({
    settings: { get: async (k) => store.get(k), set: async (r) => void store.set(r.key, r) },
    clock: { now: () => now },
    ids: { next: () => `id-${(n += 1)}` },
    admin: { addAudit: async (a: AuditRecord) => void audits.push(a) } as never,
    ...(source ? { siteSpeed: source } : {}),
  });
  return { service, audits, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('velocidade dos sites', () => {
  it('aceita endereço sem https e recusa o que não é site', () => {
    assert.equal(normalizeSiteUrl('thunderbold.com.br'), 'https://thunderbold.com.br/');
    assert.equal(normalizeSiteUrl(' https://a.com/x#y '), 'https://a.com/x');
    assert.equal(normalizeSiteUrl('ftp://a.com'), null);
    assert.equal(normalizeSiteUrl('localhost'), null);
    assert.equal(normalizeSiteUrl(''), null);
  });

  it('começa com o site do Askout; a gestão inclui outro e fica na Auditoria', async () => {
    const { service, audits } = setup();
    await rejectsWith(service.report(U), 'FORBIDDEN');
    const first = await service.report(A);
    assert.deepEqual(first.sites.map((s) => s.url), ['https://askout-site.onrender.com/']);
    await rejectsWith(service.saveSites(A, [{ name: '', url: 'nada' }]), 'VALIDATION');
    const saved = await service.saveSites(A, [...first.sites, { name: 'Thunderbold', url: 'thunderbold.com.br' }]);
    assert.deepEqual(saved.sites.map((s) => [s.id, s.name]), [['askout', 'Askout (site institucional)'], ['id-1', 'Thunderbold']]);
    assert.equal(audits.length, 1);
    assert.match(audits[0]!.note!, /Incluiu Thunderbold/);
  });

  it('mede, guarda o histórico e mostra o erro do Google sem perder a última medição', async () => {
    let fail = false;
    const calls: [string, SpeedStrategy][] = [];
    const source: SiteSpeedSource = {
      keyConfigured: true,
      measure: async (url, strategy) => {
        calls.push([url, strategy]);
        if (fail) throw new SpeedSourceError('cota esgotada');
        return result(80 + calls.length, new Date(Date.UTC(2026, 11, 22, 10, calls.length)).toISOString());
      },
    };
    const { service, advance } = setup(source);
    await rejectsWith(service.measure(A, 'askout', 'tablet'), 'VALIDATION');
    await rejectsWith(service.measure(A, 'nao-existe', 'mobile'), 'NOT_FOUND');
    let site = await service.measure(A, 'askout', 'mobile');
    assert.equal(site.runs.mobile.last?.scores.performance, 81);
    assert.equal(site.runs.desktop.last, null);
    fail = true;
    site = await service.measure(A, 'askout', 'mobile');
    assert.equal(site.runs.mobile.error?.message, 'cota esgotada');
    assert.equal(site.runs.mobile.last?.scores.performance, 81);
    assert.equal(site.runs.mobile.history.length, 1);
    // O trabalho diário mede só o que passou de um dia (o computador nunca foi medido).
    fail = false;
    assert.equal(await service.measureStale(24 * 3600_000), 1);
    advance(25 * 3600_000);
    assert.equal(await service.measureStale(24 * 3600_000), 2);
    const report = await service.report(A);
    assert.equal(report.sites[0]!.runs.mobile.history.length, 2);
    assert.equal(report.sites[0]!.runs.mobile.error, null);
  });

  it('lê a resposta do PageSpeed Insights', () => {
    const body = {
      id: 'https://askout-site.onrender.com/',
      loadingExperience: { origin_fallback: true, overall_category: 'AVERAGE', metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2600, category: 'AVERAGE' }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5, category: 'FAST' } } },
      lighthouseResult: {
        finalDisplayedUrl: 'https://askout-site.onrender.com/', fetchTime: '2026-12-22T10:00:00.000Z', lighthouseVersion: '12.6.0',
        categories: {
          performance: { score: 0.73, auditRefs: [{ id: 'largest-contentful-paint', group: 'metrics' }, { id: 'render-blocking-insight', group: 'insights' }, { id: 'unused-javascript', group: 'diagnostics' }, { id: 'ok-audit' }, { id: 'info-audit' }] },
          accessibility: { score: 0.98 }, 'best-practices': { score: 1 }, seo: { score: 0.9 },
        },
        audits: {
          'largest-contentful-paint': { numericValue: 3200.4, displayValue: '3,2 s', score: 0.6 },
          'cumulative-layout-shift': { numericValue: 0.02, displayValue: '0,02', score: 1 },
          'render-blocking-insight': { title: 'Solicitações que bloqueiam a renderização', score: 0, scoreDisplayMode: 'metricSavings', metricSavings: { FCP: 450, LCP: 300 }, displayValue: 'Economia estimada de 450 ms' },
          'unused-javascript': { title: 'Reduza o JavaScript não usado', score: 0.5, scoreDisplayMode: 'metricSavings', details: { overallSavingsMs: 900 } },
          'ok-audit': { title: 'Tudo certo', score: 1, scoreDisplayMode: 'binary' },
          'info-audit': { title: 'Só informa', score: 0, scoreDisplayMode: 'informative' },
          'final-screenshot': { details: { data: 'data:image/jpeg;base64,AAAA' } },
        },
      },
    };
    const r = parsePageSpeed(body);
    assert.deepEqual(r.scores, { performance: 73, accessibility: 98, bestPractices: 100, seo: 90 });
    assert.equal(r.metrics.find((m) => m.id === 'LCP')?.display, '3,2 s');
    assert.equal(r.metrics.find((m) => m.id === 'TBT')?.value, null);
    assert.deepEqual(r.field, { category: 'AVERAGE', scope: 'origin', metrics: [{ id: 'LCP', p75: 2600, category: 'AVERAGE' }, { id: 'CLS', p75: 0.05, category: 'FAST' }] });
    assert.deepEqual(r.opportunities.map((o) => [o.id, o.savingsMs]), [['unused-javascript', 900], ['render-blocking-insight', 450]]);
    assert.equal(r.screenshot, 'data:image/jpeg;base64,AAAA');
  });

  it('explica os erros do Google', () => {
    assert.match(pageSpeedErrorMessage(429, {}, false), /PAGESPEED_API_KEY/);
    assert.match(pageSpeedErrorMessage(403, { error: { message: 'API key not valid' } }, true), /Ative essa API/);
    assert.match(pageSpeedErrorMessage(400, { error: { message: 'Lighthouse returned error: FAILED_DOCUMENT_REQUEST. Lighthouse was unable to reliably load the page.' } }, true), /não conseguiu abrir o site/);
  });
});
