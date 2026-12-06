import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailySession, isDailyEvent } from './daily-session.ts';
import { makeWorld } from './testing/world.ts';

const at = (iso: string) => new Date(iso);
// Exposição do MIS: 18/11 14:00 até 18/12 20:00 (horário de Brasília, UTC-3), todo dia.
const START = at('2026-11-18T17:00:00Z');
const END = at('2026-12-18T23:00:00Z');

test('evento de vários dias com horário de cada dia vira sessão diária', () => {
  assert.equal(isDailyEvent(START, END), true);
  assert.equal(isDailyEvent(at('2026-12-05T01:00:00Z'), at('2026-12-05T09:00:00Z')), false, 'vira a noite, mas não passa de 24 h');
  assert.equal(isDailyEvent(at('2026-12-05T13:00:00Z'), at('2026-12-08T13:00:00Z')), false, 'corrido, sem janela no dia');

  // Durante a sessão de hoje.
  assert.deepEqual(dailySession(START, END, at('2026-12-06T18:00:00Z')), { startsAt: at('2026-12-06T17:00:00Z'), endsAt: at('2026-12-06T23:00:00Z') });
  // De manhã, antes de abrir: a de hoje.
  assert.deepEqual(dailySession(START, END, at('2026-12-06T12:00:00Z')).startsAt, at('2026-12-06T17:00:00Z'));
  // Depois de fechar: a de amanhã.
  assert.deepEqual(dailySession(START, END, at('2026-12-07T00:30:00Z')).startsAt, at('2026-12-07T17:00:00Z'));
  // Antes do primeiro dia e depois do último.
  assert.deepEqual(dailySession(START, END, at('2026-11-01T12:00:00Z')).startsAt, START);
  assert.deepEqual(dailySession(START, END, at('2026-12-20T12:00:00Z')), { startsAt: at('2026-12-18T17:00:00Z'), endsAt: END });
});

test('Explorar: a exposição entra pela sessão de hoje, não como "acontecendo há um mês"', async () => {
  const w = makeWorld();
  const ana = (await w.signUpMany('ana'))['ana']!;
  await w.places.createVenue({ id: 'v1', name: 'MIS', address: null, category: 'museum', lat: -23.95, lng: -46.33, isSample: false });
  const now = w.clock.now();
  const day = 86_400_000;
  // Começou há 10 dias, vai até daqui a 20, das (agora + 2 h) às (agora + 8 h) todo dia.
  const start = new Date(now.getTime() - 10 * day + 2 * 3_600_000);
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Cinema 360', description: null, kind: 'OTHER', isFree: true, imageUrl: null, tags: [], startsAt: start, endsAt: new Date(start.getTime() + 30 * day + 6 * 3_600_000), isSample: false });
  const event = await w.core.explore.event(ana, 'e1');
  assert.equal(event.startsAt, new Date(now.getTime() + 2 * 3_600_000).toISOString(), 'a sessão de hoje');
  assert.equal(event.endsAt, new Date(now.getTime() + 8 * 3_600_000).toISOString());
  assert.equal(event.daily?.from, start.toISOString());
});
