import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countTrend, experimentVerdict, isThin, pct, peakHours, pointsDiff, rateTrend, retentionTakeaways, retentionTone, returnVerdict, seconds, trendText, weekdayAverages, worstTone } from './retention.ts';

const r = (sample: number, returned: number) => ({ sample, returned, rate: sample ? returned / sample : null });

test('porcentagem e tempo em português', () => {
  assert.equal(pct(0.1234), '12,3%');
  assert.equal(pct(null), '—');
  assert.equal(seconds(4200), '4,2 s');
  assert.equal(seconds(75_000), '1 min 15 s');
  assert.equal(seconds(null), '—');
});

test('diferença em pontos', () => {
  assert.equal(pointsDiff(0.5, 0.4)?.toFixed(1), '10.0');
  assert.equal(pointsDiff(null, 0.4), null);
});

test('amostra pequena', () => {
  assert.equal(isThin({ sample: 29 }, 30), true);
  assert.equal(isThin({ sample: 30 }, 30), false);
});

test('veredito: avisa quando há poucos dados, nunca afirma causa', () => {
  assert.match(returnVerdict(r(10, 5), r(100, 40), 30), /^Poucos dados/);
  assert.match(returnVerdict(r(100, 50), r(100, 40), 30), /10,0 pontos percentuais mais.*não prova causa/);
  assert.match(returnVerdict(r(100, 30), r(100, 40), 30), /10,0 pontos percentuais menos/);
  assert.match(returnVerdict(r(100, 41), r(100, 40), 30), /quase igual/);
});

test('frase do teste A/B: palpite, sem efeito e com efeito', () => {
  const d = { diff: 0.05, low: 0.01, high: 0.09, significant: true };
  assert.match(experimentVerdict(null, true, 30), /Sem dados/);
  assert.match(experimentVerdict(d, true, 30), /Poucos dados.*\+5,0.*palpite/);
  assert.match(experimentVerdict({ ...d, low: -0.01, significant: false }, false, 30), /inclui zero/);
  assert.match(experimentVerdict(d, false, 30), /aumentou o retorno/);
  assert.match(experimentVerdict({ diff: -0.05, low: -0.09, high: -0.01, significant: true }, false, 30), /diminuiu/);
});

test('cor da retenção segue as faixas de D1 e D7, neutra com poucos dados', () => {
  assert.equal(retentionTone('d1', r(100, 40), 30), 'ok');
  assert.equal(retentionTone('d1', r(100, 39), 30), 'warn');
  assert.equal(retentionTone('d1', r(100, 25), 30), 'warn');
  assert.equal(retentionTone('d1', r(100, 24), 30), 'bad');
  assert.equal(retentionTone('d7', r(100, 20), 30), 'ok');
  assert.equal(retentionTone('d7', r(100, 10), 30), 'warn');
  assert.equal(retentionTone('d7', r(100, 9), 30), 'bad');
  assert.equal(retentionTone('d1', r(10, 9), 30), 'neutral');
  assert.equal(retentionTone('d7', r(0, 0), 30), 'neutral');
});

test('veredito geral é a pior cor com leitura', () => {
  assert.equal(worstTone(['ok', 'neutral']), 'ok');
  assert.equal(worstTone(['ok', 'warn']), 'warn');
  assert.equal(worstTone(['bad', 'warn']), 'bad');
  assert.equal(worstTone(['neutral', 'neutral']), 'neutral');
});

test('tendência entre períodos', () => {
  assert.deepEqual(rateTrend(r(100, 45), r(100, 40), 30).trend, 'up');
  assert.equal(rateTrend(r(100, 41), r(100, 40), 30).trend, 'flat');
  assert.equal(rateTrend(r(100, 30), r(100, 40), 30).trend, 'down');
  assert.equal(rateTrend(r(10, 9), r(100, 40), 30).trend, 'none', 'amostra pequena não compara');
  assert.equal(rateTrend(r(100, 40), undefined, 30).trend, 'none');
  assert.equal(trendText(rateTrend(r(100, 45), r(100, 40), 30)), '▲ 5,0 pp');
  assert.equal(trendText(countTrend(80, 100)), '▼ 20%');
  assert.equal(trendText(countTrend(105, 100)), '= estável');
  assert.equal(countTrend(5, 0).trend, 'up');
  assert.equal(countTrend(5, null).trend, 'none');
});

test('horário de pico e média por dia da semana', () => {
  const byHour = Array.from({ length: 24 }, () => 0);
  byHour[20] = 5; byHour[21] = 8; byHour[22] = 3;
  assert.deepEqual(peakHours(byHour), { start: 20, end: 23 });
  assert.equal(peakHours(Array.from({ length: 24 }, () => 0)), null);
  // 2026-12-06 é domingo.
  const day = (d: string, n: number) => ({ day: d, activeUsers: n, feedImpressions: 0, recoImpressions: 0, recoClicks: 0, feedAvgDwellMs: null, recoAvgDwellMs: null });
  const wd = weekdayAverages([day('2026-12-06', 4), day('2026-12-07', 2), day('2026-12-13', 6)]);
  assert.equal(wd[0], 5);
  assert.equal(wd[1], 2);
  assert.equal(wd[2], null);
});

test('frases do resumo dizem a faixa e a tendência', () => {
  const base = {
    experiment: null, days: 14, from: '2026-11-25', to: '2026-12-08', truncated: false,
    sources: { FEED: { impressions: 500, clicks: 25, ctr: 0.05, avgDwellMs: 3000, users: 40 }, RECO: { impressions: 300, clicks: 30, ctr: 0.1, avgDwellMs: 4000, users: 30 } },
    daily: [], d1: { all: r(200, 50), withReco: r(100, 30), withoutReco: r(100, 20) }, d7: { all: r(150, 33), withReco: r(75, 20), withoutReco: r(75, 13) }, minSample: 30,
    uniqueUsers: 40, avgDailyActive: 12, activeDaysPerUser: 3, frequency: { once: 25, few: 10, often: 5 }, byHour: Array.from({ length: 24 }, () => 0),
    previous: { from: '2026-11-11', to: '2026-11-24', d1: r(200, 70), d7: r(150, 30), uniqueUsers: 50, avgDailyActive: 15, activeDaysPerUser: 3, recoCtr: 0.1, feedCtr: 0.05 },
    flow: { stayed: 20, lost: 30, arrived: 20 },
  };
  const t = retentionTakeaways(base);
  const text = t.map((x) => x.text).join('\n');
  assert.match(text, /25% das vezes as pessoas voltam no dia seguinte: entre 25% e 40%/);
  assert.match(text, /Caiu 10,0 pontos/);
  assert.match(text, /22% das vezes as pessoas voltam uma semana depois: acima da referência de 20%/);
  assert.match(text, /Menos gente usando: 40 pessoas/);
  assert.match(text, /20 continuaram e 30 sumiram \(40% ficaram\)/);
  assert.match(text, /63% das pessoas apareceram só 1 dia/);
  assert.match(text, /aberto 2,0× mais que o feed/);
  assert.equal(t.find((x) => x.text.startsWith('Menos gente'))?.tone, 'bad');
});
