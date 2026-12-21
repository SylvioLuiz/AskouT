import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function userEvent(startInHours = 24) {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'duda');
  const [ana, bia, caio, duda] = [u['ana']!, u['bia']!, u['caio']!, u['duda']!];
  for (const f of [bia, caio, duda]) {
    await w.core.follows.follow(ana, f);
    await w.core.follows.follow(f, ana);
  }
  const start = new Date(w.clock.now().getTime() + startInHours * H);
  const post = await w.core.posts.create(ana, { placeName: 'Praça', tagUserIds: [bia], event: { title: 'Churrasco', startsAt: start.toISOString() } });
  return { w, ana, bia, caio, duda, post };
}

test('dono exclui o evento: some todo aviso que levava a ele e quem ia recebe "foi cancelado"', async () => {
  const { w, ana, bia, caio, duda, post } = await userEvent();
  await w.core.posts.respondTag(bia, post.id, 'accept');
  await w.core.eventPages.go(caio, post.id);
  await w.core.posts.like(duda, post.id);
  await w.core.posts.addComment(caio, post.id, 'Bora!');
  // Um aviso de outra coisa, que tem que ficar.
  await w.notifications.create({ id: w.ids.next(), userId: caio, type: 'FOLLOW_NEW', title: 'x', body: 'y', url: '/perfil/duda', dedupeKey: null, readAt: null, createdAt: w.clock.now() });
  await w.core.flushNotifications();
  const toEvent = (url: string) => url.startsWith(`/eventos/${post.id}`) || url.startsWith(`/posts/${post.id}`);
  const all = () => [...w.notifications.rows];
  assert.ok(all().filter((n) => toEvent(n.url)).length >= 2, 'havia avisos do evento (convite, curtida, comentário)');

  await w.core.posts.delete(ana, post.id);

  assert.deepEqual(all().filter((n) => toEvent(n.url)), [], 'nenhum aviso leva mais ao evento');
  assert.ok(all().some((n) => n.userId === caio && n.type === 'FOLLOW_NEW'), 'os outros avisos ficam');
  const cancelled = (userId: string) => all().filter((n) => n.userId === userId && n.dedupeKey === `event-deleted:${post.id}`);
  for (const who of [bia, caio]) {
    const [n] = cancelled(who);
    assert.ok(n, 'quem confirmou presença é avisado');
    assert.equal(n.title, 'Churrasco foi cancelado');
    assert.equal(n.url, '/atividades', 'não aponta para o evento');
    assert.ok(!n.url.includes(post.id));
  }
  assert.equal(cancelled(duda).length, 0, 'quem só curtiu não recebe');
  assert.equal(cancelled(ana).length, 0, 'quem excluiu não recebe');
});

test('excluir evento que já passou só limpa os avisos', async () => {
  const { w, ana, caio, post } = await userEvent(1);
  await w.core.eventPages.go(caio, post.id);
  w.clock.tick(48 * H);
  await w.core.posts.delete(ana, post.id);
  assert.equal(w.notifications.rows.filter((n) => n.dedupeKey === `event-deleted:${post.id}`).length, 0);
});

test('post comum excluído não manda "cancelado"', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  const post = await w.core.posts.create(u['ana']!, { placeName: 'Praça', caption: 'oi', images: [JPEG()] });
  await w.core.posts.delete(u['ana']!, post.id);
  assert.equal(w.notifications.rows.filter((n) => n.dedupeKey?.startsWith('event-deleted:')).length, 0);
});

test('local exclui o evento: limpa os avisos e avisa quem ia', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'adm');
  const [ana, bia, adm] = [u['ana']!, u['bia']!, u['adm']!];
  w.users.users.set(adm, { ...w.users.users.get(adm)!, role: 'ADMIN' });
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: 'Rua A, 1', category: 'bar', lat: -23.58, lng: -46.65, isSample: false });
  const claim = await w.core.venues.requestClaim(ana, 'v1', { document: JPEG() });
  await w.core.venues.reviewClaim(adm, claim.id, 'APPROVED');
  const event = await w.core.venues.createEvent(ana, 'v1', { title: 'Samba', startsAt: new Date(w.clock.now().getTime() + 24 * H).toISOString() });
  await w.core.eventPages.go(bia, event.id);
  await w.notifications.create({ id: w.ids.next(), userId: bia, type: 'EVENT_REMINDER', title: 'É hoje!', body: 'Samba', url: `/eventos/${event.id}?aba=album`, dedupeKey: null, readAt: null, createdAt: w.clock.now() });
  await w.core.venues.deleteEvent(ana, 'v1', event.id);
  const rows = w.notifications.rows.filter((n) => n.userId === bia);
  assert.equal(rows.filter((n) => n.url.startsWith(`/eventos/${event.id}`)).length, 0);
  assert.equal(rows.filter((n) => n.title === 'Samba foi cancelado').length, 1);
});
