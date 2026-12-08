import assert from 'node:assert/strict';
import { test } from 'node:test';
import { minuteOf, shareEqual } from './stable.ts';

test('shareEqual: nada mudou, devolve o anterior', () => {
  const prev = { a: 1, list: [{ id: 'x', n: 1 }], other: { name: 'Bia' } };
  const next = JSON.parse(JSON.stringify(prev)) as typeof prev;
  assert.equal(shareEqual(prev, next), prev);
});

test('shareEqual: só o que mudou troca de identidade', () => {
  const prev = { now: '1', other: { name: 'Bia' }, members: [{ id: 'a' }, { id: 'b' }], typing: [] as string[] };
  const next = { now: '2', other: { name: 'Bia' }, members: [{ id: 'a' }, { id: 'c' }], typing: [] as string[] };
  const out = shareEqual(prev, next);
  assert.notEqual(out, prev);
  assert.equal(out.now, '2');
  assert.equal(out.other, prev.other);
  assert.equal(out.typing, prev.typing);
  assert.notEqual(out.members, prev.members);
  assert.equal(out.members[0], prev.members[0]);
  assert.deepEqual(out.members[1], { id: 'c' });
});

test('shareEqual: campo novo, campo a menos, nulos e listas de tamanho diferente', () => {
  assert.deepEqual(shareEqual({ a: 1 }, { a: 1, b: 2 }), { a: 1, b: 2 });
  assert.deepEqual(shareEqual({ a: 1, b: 2 }, { a: 1 }), { a: 1 });
  assert.equal(shareEqual(null, null), null);
  assert.deepEqual(shareEqual({ a: null }, { a: { x: 1 } }), { a: { x: 1 } });
  const prev = [1, 2];
  assert.deepEqual(shareEqual(prev, [1, 2, 3]), [1, 2, 3]);
  assert.equal(shareEqual(undefined, 5), 5);
});

test('minuteOf: corta os segundos', () => {
  assert.equal(minuteOf('2026-12-08T16:11:54.321Z'), '2026-12-08T16:11:00.000Z');
  assert.equal(minuteOf('2026-12-08T16:11:00.000Z'), '2026-12-08T16:11:00.000Z');
  assert.equal(minuteOf('nada'), 'nada');
});
