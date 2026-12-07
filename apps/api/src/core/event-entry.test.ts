import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
const HOUR = 3_600_000;

test('entrada até: entre o começo e o fim; editar mantém, troca ou tira; data nova que não cabe derruba', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  const t0 = w.clock.now().getTime() + 24 * HOUR;
  const start = new Date(t0).toISOString();
  const end = new Date(t0 + 6 * HOUR).toISOString();
  const at = (h: number) => new Date(t0 + h * HOUR).toISOString();
  await rejectsWith(w.core.posts.create(ana!, { images: [JPEG()], event: { title: 'Festa', startsAt: start, endsAt: end, entryUntil: at(7) } }), 'VALIDATION', 'depois do fim');
  await rejectsWith(w.core.posts.create(ana!, { images: [JPEG()], event: { title: 'Festa', startsAt: start, endsAt: end, entryUntil: at(-1) } }), 'VALIDATION', 'antes do começo');
  await rejectsWith(w.core.posts.create(ana!, { images: [JPEG()], event: { title: 'Festa', startsAt: start, entryUntil: 'amanhã' } }), 'VALIDATION');

  const ev = await w.core.posts.create(ana!, { images: [JPEG()], event: { title: 'Festa', startsAt: start, endsAt: end, entryUntil: at(2) } });
  assert.equal(ev.event?.entryUntil, at(2));
  assert.equal((await w.core.eventPages.get(bia!, ev.id)).entryUntil, at(2));

  const kept = await w.core.posts.update(ana!, ev.id, { event: { title: 'Festa!', startsAt: start, endsAt: end } });
  assert.equal(kept.event?.entryUntil, at(2), 'sem o campo, mantém');
  const changed = await w.core.posts.update(ana!, ev.id, { event: { title: 'Festa!', startsAt: start, endsAt: end, entryUntil: at(3) } });
  assert.equal(changed.event?.entryUntil, at(3));
  const moved = await w.core.posts.update(ana!, ev.id, { event: { title: 'Festa!', startsAt: at(24), endsAt: at(30) } });
  assert.equal(moved.event?.entryUntil, null, 'a data mudou e o horário não cabe mais');
  const again = await w.core.posts.update(ana!, ev.id, { event: { title: 'Festa!', startsAt: at(24), endsAt: at(30), entryUntil: at(26) } });
  const cleared = await w.core.posts.update(ana!, again.id, { event: { title: 'Festa!', startsAt: at(24), endsAt: at(30), entryUntil: null } });
  assert.equal(cleared.event?.entryUntil, null);
});
