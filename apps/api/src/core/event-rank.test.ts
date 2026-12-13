import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeWorld } from './testing/world.ts';
import { rankEvents } from './event-rank.ts';
import { toEventItem } from './explore-service.ts';

const H = 3_600_000;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana');
  const at = w.clock.now().getTime();
  const items = [];
  for (const [i, venueId] of ['a', 'b', 'c'].entries()) {
    await w.places.createVenue({ id: venueId, name: `Local ${venueId}`, address: null, category: 'bar', lat: 0, lng: i * 0.5, isSample: false });
    await w.places.createEvent({ id: `e-${venueId}`, venueId, title: 'Festa', description: null, kind: 'OTHER', isFree: false, imageUrl: null, tags: [], startsAt: new Date(at + (100 + i) * H), endsAt: new Date(at + (103 + i) * H), isSample: false });
    const found = (await w.places.findEvent(`e-${venueId}`))!;
    items.push(toEventItem(found.event, found.venue, null, w.clock.now()));
  }
  return { w, ana: u['ana']!, items };
}

describe('ranking de eventos das seções', () => {
  it('o local que a pessoa confirmou sobe, mesmo mais longe', async () => {
    const { w, ana, items } = await setup();
    await w.eventRoom.addGoing({ source: 'PLACE', id: 'e-c' }, ana, w.clock.now());
    const out = await rankEvents(w, ana, items, { section: 'followed', personalize: true, now: w.clock.now(), position: { lat: 0, lng: 0 }, seed: 's' });
    assert.equal(out[0]!.id, 'e-c');
  });

  it('rotação justa: o local há mais tempo fora da tela volta primeiro; a ordem é estável com a mesma semente', async () => {
    const { w, ana, items } = await setup();
    const run = (seed: string) => rankEvents(w, ana, items, { section: 'followed', personalize: true, now: w.clock.now(), seed });
    const one = await run('s1');
    assert.deepEqual((await run('s1')).map((e) => e.id), one.map((e) => e.id));
    assert.equal(one.length, 3);
    await w.dwell.addMany([{ id: 'd1', userId: ana, targetType: 'EVENT', targetId: 'e-a', ms: 5000, source: 'FEED', createdAt: w.clock.now() }]);
    const after = await run('s1');
    assert.equal(after[2]!.id, 'e-a', 'o local visto agora vai para o fim');
  });

  it('sem personalizar não há ruído nem histórico: a ordem é a mesma sempre', async () => {
    const { w, ana, items } = await setup();
    const a = await rankEvents(w, ana, items, { section: 'discover', personalize: false, now: w.clock.now(), seed: 'x' });
    const b = await rankEvents(w, ana, items, { section: 'discover', personalize: false, now: w.clock.now(), seed: 'y' });
    assert.deepEqual(a.map((e) => e.id), b.map((e) => e.id));
  });
});
