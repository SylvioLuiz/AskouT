import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fillSlots, inviteDay, newEventPath, placeFromSearch } from './feed-fill.ts';

const event = (startsAt: string, endsAt: string) => ({ key: 'e', title: 'x', startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), venueName: null, to: '/' });

describe('posts automáticos no feed', () => {
  it('entram espaçados e esperam a lista chegar', () => {
    assert.deepEqual(fillSlots(6, 4, true), []);
    assert.deepEqual(fillSlots(12, 4, true), [8, 12]);
    assert.deepEqual(fillSlots(40, 4, false), [8, 12, 19, 23]);
  });
  it('mais posts automáticos seguem misturados ao feed, um a cada 7 itens', () => {
    assert.deepEqual(fillSlots(60, 6, true), [8, 12, 19, 23, 30, 37]);
    assert.deepEqual(fillSlots(31, 6, true), [8, 12, 19, 23, 30]);
    assert.deepEqual(fillSlots(31, 6, false), [8, 12, 19, 23, 30, 31]);
  });
  it('feed curto ou vazio: no máximo três no fim', () => {
    assert.deepEqual(fillSlots(0, 4, false), [0, 0, 0]);
    assert.deepEqual(fillSlots(3, 1, false), [3]);
    assert.deepEqual(fillSlots(8, 4, false), [8, 8, 8]);
    assert.deepEqual(fillSlots(9, 4, false), [8, 9, 9, 9]);
  });
  it('convida para o próximo dia livre do fim de semana, nunca para hoje', () => {
    assert.deepEqual(inviteDay(new Date('2026-11-10T10:00'), []), { label: 'Sexta', start: '2026-11-13T20:00' });
    assert.equal(inviteDay(new Date('2026-11-13T10:00'), [])?.start, '2026-11-14T20:00');
    assert.equal(inviteDay(new Date('2026-11-14T10:00'), [])?.start, '2026-11-15T16:00');
    assert.equal(inviteDay(new Date('2026-11-10T10:00'), [event('2026-11-13T21:00', '2026-11-13T23:00')])?.start, '2026-11-14T20:00');
    assert.equal(inviteDay(new Date('2026-11-10T10:00'), [event('2026-11-12T10:00', '2026-11-20T23:00')]), null);
  });
  it('pula o Natal', () => {
    assert.equal(inviteDay(new Date('2026-12-22T10:00'), [])?.start, '2026-12-26T20:00');
  });
  it('leva o dia e o lugar para a criação de evento', () => {
    const path = newEventPath({ start: '2026-11-13T20:00', place: { name: 'Bar & Cia', address: 'Rua A, 1', venueId: 'v-1' } });
    const q = new URLSearchParams(path.split('?')[1]);
    assert.equal(q.get('tipo'), 'evento');
    assert.equal(q.get('inicio'), '2026-11-13T20:00');
    assert.deepEqual(placeFromSearch(q), { name: 'Bar & Cia', address: 'Rua A, 1', venueId: 'v-1' });
    assert.equal(placeFromSearch(new URLSearchParams('lugar=')), null);
  });
});
