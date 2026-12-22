import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countryName, formatRate, formatRating, mergeReviews, ratingTone, setupItems, starCounts, sumOf, vitalsTone } from './stores.ts';
import type { StoreReport, StoreReview } from './types.ts';

const review = (id: string, store: 'APPLE' | 'GOOGLE', rating: number, at: string, replied = false): StoreReview => ({ id, store, rating, title: null, text: '', author: null, at, version: null, where: null, replied });

const report: StoreReport = {
  days: 30, from: '2026-11-21', to: '2026-12-20', generatedAt: '2026-12-21T12:00:00Z',
  apple: { listing: { state: 'off', need: 'x' }, reviews: { state: 'ok', data: [review('a', 'APPLE', 5, '2026-12-01'), review('b', 'APPLE', 2, '2026-12-03', true)] }, downloads: { state: 'error', error: 'falhou' } },
  google: { reviews: { state: 'ok', data: [review('g', 'GOOGLE', 1, '2026-12-02')] }, installs: { state: 'off', need: 'bucket' }, vitals: { state: 'off', need: 'conta' } },
  app: { state: 'ok', data: [] },
};

test('lojas: somas, tons e formatos', () => {
  assert.equal(sumOf([1, null, 2]), 3);
  assert.equal(sumOf([null]), null);
  assert.equal(ratingTone(4.6, 30), 'ok');
  assert.equal(ratingTone(4.0, 30), 'warn');
  assert.equal(ratingTone(3.1, 30), 'bad');
  assert.equal(ratingTone(5, 2), 'neutral');
  assert.equal(vitalsTone(0.02, 0.0109), 'bad');
  assert.equal(vitalsTone(0.009, 0.0109), 'warn');
  assert.equal(vitalsTone(0.001, 0.0109), 'ok');
  assert.equal(formatRating(4.66), '4,7');
  assert.equal(formatRate(0.0123), '1,23%');
  assert.equal(countryName('BRA'), 'Brasil');
});

test('lojas: avaliações juntas e filtradas', () => {
  assert.deepEqual(mergeReviews(report, { store: 'ALL', stars: 'ALL', unanswered: false }).map((r) => r.id), ['b', 'g', 'a']);
  assert.deepEqual(mergeReviews(report, { store: 'ALL', stars: 'LOW', unanswered: true }).map((r) => r.id), ['g']);
  assert.deepEqual(mergeReviews(report, { store: 'APPLE', stars: 'HIGH', unanswered: false }).map((r) => r.id), ['a']);
  assert.deepEqual(starCounts(mergeReviews(report, { store: 'ALL', stars: 'ALL', unanswered: false })), [1, 1, 0, 0, 1]);
});

test('lojas: lista do que falta ligar', () => {
  assert.deepEqual(setupItems(report).map((i) => `${i.label}:${i.tone}`), ['App Store: nota e versão:off', 'App Store: downloads:error', 'Google Play: instalações e nota:off', 'Google Play: falhas e travamentos:off']);
});
