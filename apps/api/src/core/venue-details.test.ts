import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VENUE_NOTES_MAX, parseVenueDetails, readVenueDetails } from './venue-details.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

test('ficha: só opções da lista, sem repetir, na ordem da lista; vazia vira nula', () => {
  const d = parseVenueDetails({ accessibility: ['LIBRAS', 'WHEELCHAIR_ENTRANCE', 'LIBRAS'], minAge: '18', capacity: '150', ageRanges: ['25-34'], audience: [], structure: ['WIFI'], accessibilityNotes: '  Rampa na lateral  ' });
  assert.deepEqual(d?.accessibility, ['WHEELCHAIR_ENTRANCE', 'LIBRAS']);
  assert.equal(d?.minAge, 18);
  assert.equal(d?.capacity, 150);
  assert.equal(d?.accessibilityNotes, 'Rampa na lateral');
  assert.equal(parseVenueDetails({ accessibility: [], structureNotes: '  ' }), null);
  assert.equal(parseVenueDetails(null), null);
  assert.throws(() => parseVenueDetails({ accessibility: ['VOAR'] }));
  assert.throws(() => parseVenueDetails({ minAge: 17 }));
  assert.throws(() => parseVenueDetails({ capacity: 0 }));
  assert.throws(() => parseVenueDetails({ capacity: 1.5 }));
  assert.throws(() => parseVenueDetails({ structureNotes: 'x'.repeat(VENUE_NOTES_MAX + 1) }));
  assert.throws(() => parseVenueDetails('texto'));
  assert.equal(readVenueDetails('{quebrado'), null);
});

test('ficha: quem administra edita, a página mostra, o pedido de local novo já pode trazer', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('dono', 'ana');
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: 'Rua A, 1', category: 'bar', lat: -23.58, lng: -46.65, isSample: false, ownerId: u['dono']! });
  await rejectsWith(w.core.venues.updateProfile(u['ana']!, 'v1', { details: { capacity: 100 } }), 'NOT_FOUND');
  await rejectsWith(w.core.venues.updateProfile(u['dono']!, 'v1', { details: { capacity: -3 } }), 'VALIDATION');
  const view = await w.core.venues.updateProfile(u['dono']!, 'v1', { details: { capacity: 100, structure: ['STAGE'], audience: ['UNIVERSITY'] } });
  assert.equal(view.details?.capacity, 100);
  // Editar outro campo não apaga a ficha.
  assert.equal((await w.core.venues.updateProfile(u['dono']!, 'v1', { description: 'Samba toda terça' })).details?.capacity, 100);
  assert.deepEqual((await w.core.venues.profile(u['ana']!, 'v1')).details?.structure, ['STAGE']);
  assert.equal((await w.core.venues.updateProfile(u['dono']!, 'v1', { details: null })).details, null);
});
