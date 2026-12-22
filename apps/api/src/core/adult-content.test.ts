import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSeeAdultContent, isAdultEvent, isAdultResponse, stripAdultItems } from './adult-content.ts';
import type { VenueDetails } from './venue-details.ts';

const details = (minAge: number | null): VenueDetails => ({ accessibility: [], accessibilityNotes: null, minAge, ageRanges: [], audience: [], capacity: null, structure: [], structureNotes: null });

test('evento +18: marcado por quem organiza ou local com idade mínima 18 ou 21', () => {
  assert.equal(isAdultEvent({ adultOnly: true }, { details: null }), true);
  assert.equal(isAdultEvent({ adultOnly: false }, { details: details(18) }), true);
  assert.equal(isAdultEvent({}, { details: details(21) }), true);
  assert.equal(isAdultEvent({}, { details: details(16) }), false);
  assert.equal(isAdultEvent({}, { details: details(null) }), false);
  assert.equal(isAdultEvent({}, undefined), false);
});

test('conta vê +18 só com data de nascimento de maior', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  assert.equal(canSeeAdultContent('2008-12-22', now), true);
  assert.equal(canSeeAdultContent('2008-12-23', now), false);
  assert.equal(canSeeAdultContent(null, now), false);
  assert.equal(canSeeAdultContent(undefined, now), false);
});

test('tira itens +18 das listas, em qualquer profundidade, sem mexer no resto', () => {
  const ok = { id: 'a' };
  const body = { events: [ok, { id: 'b', adultOnly: true }], page: { upcomingEvents: [{ id: 'c', adultOnly: true }, { id: 'd' }] }, n: 2 };
  assert.deepEqual(stripAdultItems(body), { events: [ok], page: { upcomingEvents: [{ id: 'd' }] }, n: 2 });
  assert.deepEqual(body.events.length, 2, 'não altera o original');
  const clean = { events: [ok] };
  assert.equal(stripAdultItems(clean), clean, 'sem +18, devolve o mesmo objeto');
  const buf = Buffer.from('x');
  assert.equal(stripAdultItems(buf), buf);
});

test('a resposta inteira +18 (página do evento) é reconhecida', () => {
  assert.equal(isAdultResponse({ id: 'x', adultOnly: true }), true);
  assert.equal(isAdultResponse({ id: 'x' }), false);
  assert.equal(isAdultResponse([{ adultOnly: true }]), false);
});
