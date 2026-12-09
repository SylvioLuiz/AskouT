import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FEED_PLACE, feedQuery, FEED_CITY_RADIUS_KM, isDefaultFeedPlace, readFeedPlace, saveFeedPlace, withCity } from './feed-place.ts';

function memory() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), map };
}

test('local do feed: padrão é perto de você, qualquer distância', () => {
  assert.deepEqual(readFeedPlace(memory()), DEFAULT_FEED_PLACE);
  assert.equal(isDefaultFeedPlace(DEFAULT_FEED_PLACE), true);
});

test('local do feed: escolher cidade põe o raio de cidade; guarda e lê de volta', () => {
  const s = memory();
  const rio = withCity(DEFAULT_FEED_PLACE, { label: 'Rio de Janeiro, RJ', lat: -22.9, lng: -43.17 });
  assert.equal(rio.radiusKm, FEED_CITY_RADIUS_KM);
  assert.equal(isDefaultFeedPlace(rio), false);
  saveFeedPlace(s, rio);
  assert.deepEqual(readFeedPlace(s), rio);
  // mantém o raio que a pessoa já tinha escolhido
  assert.equal(withCity({ city: null, radiusKm: 80 }, rio.city!).radiusKm, 80);
  // voltar ao padrão apaga o guardado
  saveFeedPlace(s, DEFAULT_FEED_PLACE);
  assert.equal(s.map.size, 0);
});

test('local do feed: guardado com defeito volta ao padrão', () => {
  const s = memory();
  s.setItem('askout.feed.place', '{"city":{"label":"X","lat":999,"lng":0},"radiusKm":5000}');
  assert.deepEqual(readFeedPlace(s), DEFAULT_FEED_PLACE);
  s.setItem('askout.feed.place', 'nada');
  assert.deepEqual(readFeedPlace(s), DEFAULT_FEED_PLACE);
});

test('local do feed: o que vai para a API', () => {
  const here = { lat: -23.5, lng: -46.6 };
  assert.deepEqual(feedQuery(DEFAULT_FEED_PLACE, here), here);
  assert.deepEqual(feedQuery(DEFAULT_FEED_PLACE, undefined), {});
  assert.deepEqual(feedQuery({ city: null, radiusKm: 20 }, here), { ...here, radiusKm: 20 });
  assert.deepEqual(feedQuery({ city: null, radiusKm: 20 }, undefined), {}, 'sem posição, o raio não vale');
  assert.deepEqual(feedQuery({ city: { label: 'Santos', lat: -23.96, lng: -46.33 }, radiusKm: 30 }, here), { lat: -23.96, lng: -46.33, radiusKm: 30 });
});
