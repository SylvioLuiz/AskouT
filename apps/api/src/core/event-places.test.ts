import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceMatrix, fairnessCostKm, geometricMedian } from './event-places-service.ts';
import { distanceMeters } from './geo.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;

// Três amigos em São Paulo: dois no centro e um mais ao sul.
const ANA = { lat: -23.55, lng: -46.63 };
const BIA = { lat: -23.56, lng: -46.65 };
const CAIO = { lat: -23.6, lng: -46.64 };

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'duda');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!, duda = u['duda']!;
  for (const [a, b] of [[ana, bia], [bia, ana], [ana, caio], [caio, ana], [duda, ana], [ana, duda]] as const) await w.core.follows.follow(a, b);
  const start = new Date(w.clock.now().getTime() + 24 * H).toISOString();
  const ev = await w.core.posts.create(ana, { images: [JPEG], caption: 'Bora?', placeName: 'A definir', event: { title: 'Aniversário', startsAt: start } });
  await w.core.eventPages.go(bia, ev.id);
  await w.core.eventPages.go(caio, ev.id);
  return { w, ana, bia, caio, duda, ev };
}

test('mediana geométrica: fica no meio de dois e não é puxada por quem mora longe', () => {
  const mid = geometricMedian([{ lat: 0, lng: 0 }, { lat: 0, lng: 0.02 }]);
  assert.ok(Math.abs(mid.lat) < 1e-6);
  const group = [{ lat: -23.55, lng: -46.63 }, { lat: -23.551, lng: -46.631 }, { lat: -23.549, lng: -46.629 }, { lat: -23.9, lng: -46.63 }];
  const median = geometricMedian(group);
  const mean = { lat: group.reduce((s, p) => s + p.lat, 0) / group.length, lng: group.reduce((s, p) => s + p.lng, 0) / group.length };
  assert.ok(distanceMeters(median, group[0]!) < distanceMeters(mean, group[0]!), 'a mediana fica com a maioria');
});

test('matriz de distâncias: média e máximo por lugar; custo pesa quem fica mais longe', () => {
  const [a, b] = distanceMatrix([{ lat: 0, lng: 0.01 }, { lat: 0, lng: 0 }], [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.02 }]);
  assert.ok(Math.abs(a!.avg - a!.max) < 1, 'no meio: todos andam igual');
  assert.ok(b!.max > a!.max);
  assert.ok(fairnessCostKm(a!.avg, a!.max) < fairnessCostKm(b!.avg, b!.max), 'o lugar do meio é melhor que o da casa de um');
});

test('só participantes: quem não vai não vê nem compartilha; evento de local não tem a função', async () => {
  const { w, duda, ev } = await setup();
  await rejectsWith(w.core.eventPlaces.forEvent(duda, ev.id), 'FORBIDDEN');
  await rejectsWith(w.core.eventPlaces.share(duda, ev.id, ANA), 'FORBIDDEN');
  await w.places.createVenue({ id: 'v0', name: 'Bar', address: null, category: 'bar', lat: ANA.lat, lng: ANA.lng, isSample: false });
  await w.places.createEvent({ id: 'e0', venueId: 'v0', title: 'Show', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + H), endsAt: new Date(w.clock.now().getTime() + 3 * H), isSample: false });
  await rejectsWith(w.core.eventPlaces.forEvent(duda, 'e0'), 'NOT_FOUND');
});

test('com menos de duas pessoas pede mais gente; a posição é guardada arredondada e some ao parar', async () => {
  const { w, ana, bia, ev } = await setup();
  let view = await w.core.eventPlaces.forEvent(ana, ev.id);
  assert.deepEqual([view.reason, view.shared, view.sharedCount, view.participantCount], ['NEED_MORE', false, 0, 3]);
  await w.core.eventPlaces.share(ana, ev.id, { lat: -23.55432, lng: -46.63321 });
  const [saved] = await w.eventRoom.listPlacePositions({ source: 'USER', id: ev.id });
  assert.deepEqual([saved!.lat, saved!.lng], [-23.55, -46.63], 'arredondada a ~1 km');
  view = await w.core.eventPlaces.forEvent(ana, ev.id);
  assert.deepEqual([view.reason, view.shared, view.sharers.map((s) => s.username)], ['NEED_MORE', true, ['ana']]);
  await w.core.eventPlaces.share(bia, ev.id, BIA);
  view = await w.core.eventPlaces.forEvent(bia, ev.id);
  assert.equal(view.reason, null);
  assert.ok(view.center);
  await w.core.eventPlaces.stopSharing(ana, ev.id);
  assert.equal((await w.core.eventPlaces.forEvent(bia, ev.id)).reason, 'NEED_MORE');
});

test('quem sai do evento deixa de contar', async () => {
  const { w, ana, bia, ev } = await setup();
  await w.core.eventPlaces.share(ana, ev.id, ANA);
  await w.core.eventPlaces.share(bia, ev.id, BIA);
  assert.equal((await w.core.eventPlaces.forEvent(ana, ev.id)).sharedCount, 2);
  await w.core.eventPages.cancel(bia, ev.id);
  assert.equal((await w.core.eventPlaces.forEvent(ana, ev.id)).sharedCount, 1);
});

test('ordem: o lugar que fica bem para os três vem antes do que fica na porta de um só', async () => {
  const { w, ana, bia, caio, ev } = await setup();
  await w.core.eventPlaces.share(ana, ev.id, ANA);
  await w.core.eventPlaces.share(bia, ev.id, BIA);
  await w.core.eventPlaces.share(caio, ev.id, CAIO);
  const center = geometricMedian([ANA, BIA, CAIO]);
  w.placeSource.places = [
    { externalId: 'longe', source: 'OSM', name: 'Bar na casa da Ana', category: 'bar', lat: ANA.lat, lng: ANA.lng },
    { externalId: 'meio', source: 'OSM', name: 'Bar do Meio', category: 'bar', lat: center.lat, lng: center.lng },
    { externalId: 'cafe', source: 'OSM', name: 'Café Tranquilo', category: 'cafe', lat: center.lat + 0.002, lng: center.lng },
  ];
  const view = await w.core.eventPlaces.forEvent(ana, ev.id);
  assert.deepEqual(view.items.map((i) => i.title).slice(0, 1), ['Bar do Meio']);
  const meio = view.items.find((i) => i.title === 'Bar do Meio')!;
  const casa = view.items.find((i) => i.title === 'Bar na casa da Ana')!;
  assert.ok(meio.maxDistanceM < casa.maxDistanceM);
  assert.ok(meio.reasons.includes('Fica bem para todos'));
  assert.equal(casa.myDistanceM, 0);
  assert.equal(meio.avgDistanceM % 100, 0, 'distâncias arredondadas a 100 m');
});

test('filtros: tipo de rolê pede ao Google/OSM só esse tipo e o clima tira o que não combina', async () => {
  const { w, ana, bia, ev } = await setup();
  await w.core.eventPlaces.share(ana, ev.id, ANA);
  await w.core.eventPlaces.share(bia, ev.id, BIA);
  const center = geometricMedian([ANA, BIA]);
  w.placeSource.places = [
    { externalId: 'b', source: 'OSM', name: 'Boteco', category: 'bar', lat: center.lat, lng: center.lng },
    { externalId: 'n', source: 'OSM', name: 'Balada', category: 'nightclub', lat: center.lat, lng: center.lng + 0.001 },
    { externalId: 'c', source: 'OSM', name: 'Cafezinho', category: 'cafe', lat: center.lat, lng: center.lng - 0.001 },
  ];
  const cafes = await w.core.eventPlaces.forEvent(ana, ev.id, { tastes: 'CAFE' });
  assert.deepEqual(w.placeSource.lastKinds, ['CAFE']);
  assert.deepEqual(cafes.items.map((i) => i.title), ['Cafezinho']);
  const calm = await w.core.eventPlaces.forEvent(ana, ev.id, { vibes: 'CALM' });
  assert.deepEqual(calm.items.map((i) => i.title), ['Cafezinho']);
  assert.ok(calm.items[0]!.reasons.includes('Clima mais tranquilo'));
  const music = await w.core.eventPlaces.forEvent(ana, ev.id, { vibes: ['MUSIC'] });
  assert.deepEqual(music.items.map((i) => i.title), ['Balada']);
  const ignored = await w.core.eventPlaces.forEvent(ana, ev.id, { vibes: 'NADA', tastes: 'XYZ' });
  assert.equal(ignored.items.length, 3, 'valores desconhecidos são ignorados');
});

test('eventos do AskouT no dia do evento entram com o motivo', async () => {
  const { w, ana, bia, ev } = await setup();
  await w.core.eventPlaces.share(ana, ev.id, ANA);
  await w.core.eventPlaces.share(bia, ev.id, BIA);
  const center = geometricMedian([ANA, BIA]);
  await w.places.createVenue({ id: 'v1', name: 'Casa de Samba', address: null, category: 'bar', lat: center.lat, lng: center.lng, isSample: false });
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Roda de samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + 24 * H), endsAt: new Date(w.clock.now().getTime() + 27 * H), isSample: false });
  const view = await w.core.eventPlaces.forEvent(ana, ev.id);
  const samba = view.items.find((i) => i.source === 'EVENT');
  assert.equal(samba?.title, 'Roda de samba');
  assert.ok(samba!.reasons.includes('Tem evento no dia'));
  assert.equal(view.items.filter((i) => i.venueName === 'Casa de Samba').length, 1, 'o local não repete como lugar');
});
