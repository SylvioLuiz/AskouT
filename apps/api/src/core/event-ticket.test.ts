import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;

test('link de ingresso do evento criado pela pessoa: criar, editar, manter, tirar e aparecer na página', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  const ana = u['ana']!, bia = u['bia']!;
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  for (const bad of ['http://sympla.com.br/x', 'javascript:alert(1)', 'https://localhost/x', 'https://10.0.0.1/x', 'nada']) {
    await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Festa', startsAt: start, ticketUrl: bad } }), 'VALIDATION');
  }
  const none = await w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Sem ingresso', startsAt: start } });
  assert.equal(none.event?.ticketUrl, null);
  assert.equal((await w.core.eventPages.get(bia, none.id)).ticketUrl, null);

  const ev = await w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Festa', startsAt: start, ticketUrl: ' https://www.sympla.com.br/evento/festa/123 ' } });
  assert.equal(ev.event?.ticketUrl, 'https://www.sympla.com.br/evento/festa/123');
  assert.equal((await w.core.eventPages.get(bia, ev.id)).ticketUrl, 'https://www.sympla.com.br/evento/festa/123');

  const kept = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start } });
  assert.equal(kept.event?.ticketUrl, 'https://www.sympla.com.br/evento/festa/123', 'sem o campo, mantém');
  await rejectsWith(w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start, ticketUrl: 'ftp://x.com' } }), 'VALIDATION');
  const changed = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start, ticketUrl: 'https://www.eventim.com.br/festa' } });
  assert.equal((await w.core.eventPages.get(bia, changed.id)).ticketUrl, 'https://www.eventim.com.br/festa');
  const cleared = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start, ticketUrl: '' } });
  assert.equal(cleared.event?.ticketUrl, null);
  assert.equal((await w.core.eventPages.get(bia, ev.id)).ticketUrl, null);
});
