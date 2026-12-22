import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readVisitorAge, saveVisitorAge } from './visitor-age.ts';

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

test('guarda e lê a resposta do visitante', () => {
  const s = memory();
  assert.equal(readVisitorAge(s), undefined);
  saveVisitorAge(s, 'MINOR');
  assert.equal(readVisitorAge(s), 'MINOR');
  saveVisitorAge(s, 'ADULT');
  assert.equal(readVisitorAge(s), 'ADULT');
});

test('valor estranho ou sem armazenamento conta como não respondido', () => {
  const s = memory();
  s.setItem('askout.visitor.adult', 'talvez');
  assert.equal(readVisitorAge(s), undefined);
  assert.equal(readVisitorAge(undefined), undefined);
});
