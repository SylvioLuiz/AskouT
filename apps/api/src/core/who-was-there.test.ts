import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WHO_WAS_THERE_DAYS } from './who-was-there-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'dani', 'edu');
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.58, lng: -46.65, isSample: false });
  const t0 = w.clock.now().getTime();
  // Terça 13/10, 20h a 23h em São Paulo (23h a 02h UTC).
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Samba de terça', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(t0 + 11 * H), endsAt: new Date(t0 + 14 * H), isSample: false });
  return { w, t0, ana: u['ana']!, bia: u['bia']!, caio: u['caio']!, dani: u['dani']!, edu: u['edu']! };
}

test('Quem estava lá: só depois do fim, só para quem esteve, só mostra quem ligou (nos dois lados)', async () => {
  const { w, ana, bia, caio, dani, edu } = await setup();
  await w.core.eventPages.go(ana, 'e1');
  await w.core.eventPages.go(bia, 'e1');
  await w.core.eventPages.go(dani, 'e1');
  w.clock.tick(12 * H);
  await w.places.addVenueCheckin({ id: 'c1', venueId: 'v1', userId: caio, createdAt: w.clock.now() });
  await rejectsWith(w.core.whoWasThere.list(ana, 'nao-existe'), 'NOT_FOUND');

  assert.equal((await w.core.whoWasThere.list(ana, 'e1')).open, false, 'durante o evento ainda não abre');
  w.clock.tick(3 * H);
  for (const id of [ana, bia, caio]) await w.core.whoWasThere.setVisible(id, true);
  await rejectsWith(w.core.whoWasThere.setVisible(ana, 'sim'), 'VALIDATION');

  const seen = await w.core.whoWasThere.list(ana, 'e1');
  assert.equal(seen.wasThere, true);
  assert.deepEqual(seen.people.map((p) => p.userId).sort(), [bia, caio].sort(), 'dani esteve mas não ligou');

  const hidden = await w.core.whoWasThere.list(dani, 'e1');
  assert.equal(hidden.visible, false);
  assert.equal(hidden.count, 3);
  assert.deepEqual(hidden.people, [], 'quem não aparece não vê a lista');

  assert.equal((await w.core.whoWasThere.list(edu, 'e1')).wasThere, false);

  await w.core.follows.follow(ana, caio);
  assert.equal((await w.core.whoWasThere.list(ana, 'e1')).people.at(-1)?.userId, caio, 'quem já segue vai para o fim');

  await w.blocks.add(bia, ana, w.clock.now());
  assert.deepEqual((await w.core.whoWasThere.list(ana, 'e1')).people.map((p) => p.userId), [caio]);

  w.clock.tick((WHO_WAS_THERE_DAYS + 1) * 24 * H);
  assert.equal((await w.core.whoWasThere.list(ana, 'e1')).open, false);
});

test('Quem estava lá: aviso no dia seguinte, a partir das 12h, uma vez, só para quem aparece', async () => {
  const { w, ana, bia, caio, dani } = await setup();
  for (const id of [ana, bia, caio, dani]) await w.core.eventPages.go(id, 'e1');
  for (const id of [ana, bia, caio]) await w.core.whoWasThere.setVisible(id, true);
  w.clock.tick(20 * H); // quarta 05h em SP: cedo demais
  assert.equal(await w.core.whoWasThere.sendNotices(), 0);
  w.clock.tick(7 * H); // quarta 12h
  assert.equal(await w.core.whoWasThere.sendNotices(), 3);
  assert.equal(await w.core.whoWasThere.sendNotices(), 0, 'uma vez por evento');
  const sent = w.notifications.rows.filter((n) => n.type === 'WHO_WAS_THERE');
  assert.deepEqual(sent.map((n) => n.userId).sort(), [ana, bia, caio].sort());
  assert.equal(sent[0]?.title, '2 pessoas que estavam em Samba de terça estão no AskouT');
});

test('Quem estava lá: "vocês já estiveram em N rolês juntos" só com os dois ligados', async () => {
  const { w, ana, bia } = await setup();
  await w.core.eventPages.go(ana, 'e1');
  await w.core.eventPages.go(bia, 'e1');
  w.clock.tick(15 * H);
  await w.places.addVenueCheckin({ id: 'c1', venueId: 'v1', userId: ana, createdAt: w.clock.now() });
  await w.places.addVenueCheckin({ id: 'c2', venueId: 'v1', userId: bia, createdAt: w.clock.now() });
  assert.equal((await w.core.whoWasThere.together(ana, bia)).count, 0);
  await w.core.whoWasThere.setVisible(ana, true);
  await w.core.whoWasThere.setVisible(bia, true);
  // Terça (evento) e quarta (check-in) no mesmo bar: dois rolês.
  assert.equal((await w.core.whoWasThere.together(ana, bia)).count, 2);
  assert.equal((await w.core.whoWasThere.together(ana, ana)).count, 0);
});
