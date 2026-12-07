import assert from 'node:assert/strict';
import { it } from 'node:test';
import { minutesUntil, timeInputToIso } from './meet-at.ts';

it('hora do encontro: campo HH:MM vira hoje, ou amanhã se já passou há mais de 1 h', () => {
  const now = new Date(2026, 11, 7, 18, 0);
  assert.equal(new Date(timeInputToIso('19:30', now)!).getHours(), 19);
  assert.equal(new Date(timeInputToIso('19:30', now)!).getDate(), 7);
  assert.equal(new Date(timeInputToIso('01:00', now)!).getDate(), 8);
  assert.equal(new Date(timeInputToIso('17:30', now)!).getDate(), 7, 'meia hora atrás ainda é hoje');
  assert.equal(timeInputToIso('', now), null);
  assert.equal(minutesUntil(new Date(now.getTime() + 61_000).toISOString(), now.getTime()), 2);
  assert.equal(minutesUntil(new Date(now.getTime() - 60_000).toISOString(), now.getTime()), 0);
});
