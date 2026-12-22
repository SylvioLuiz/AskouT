import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstTime } from './celebrate.ts';

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

test('firstTime: comemora uma vez por id e por tipo', () => {
  const s = memory();
  assert.equal(firstTime('match', 'a', s), true);
  assert.equal(firstTime('match', 'a', s), false);
  assert.equal(firstTime('match', 'b', s), true);
  assert.equal(firstTime('badge', 'a', s), true);
});

test('firstTime: sem armazenamento ou com lixo guardado, não quebra', () => {
  assert.equal(firstTime('match', 'a', undefined), false);
  const s = memory();
  s.setItem('askout.celebrated.match', '{x');
  assert.equal(firstTime('match', 'a', s), true);
});

test('firstTime: guarda só os últimos 60', () => {
  const s = memory();
  for (let i = 0; i < 70; i++) firstTime('match', String(i), s);
  assert.equal(JSON.parse(s.getItem('askout.celebrated.match') ?? '[]').length, 60);
  assert.equal(firstTime('match', '0', s), true);
});
