import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function userEvent() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'duda');
  const [ana, bia, caio, duda] = [u['ana']!, u['bia']!, u['caio']!, u['duda']!];
  for (const f of [bia, caio, duda]) {
    await w.core.follows.follow(ana, f);
    await w.core.follows.follow(f, ana);
  }
  const start = new Date(w.clock.now().getTime() + 24 * H);
  const post = await w.core.posts.create(ana, { placeName: 'Praça', tagUserIds: [bia], event: { title: 'Churrasco', startsAt: start.toISOString() } });
  await w.core.posts.respondTag(bia, post.id, 'accept');
  await w.core.eventPages.go(caio, post.id);
  return { w, ana, bia, caio, duda, post, start };
}

const updates = async (w: ReturnType<typeof makeWorld>, userId: string) => (await w.notifications.listForUser(userId, 50)).filter((n) => n.type === 'EVENT_UPDATE');

test('dono cancela o evento: continua no ar marcado como cancelado e avisa quem vai', async () => {
  const { w, ana, bia, caio, duda, post } = await userEvent();
  const view = await w.core.posts.setCancelled(ana, post.id, true);
  assert.equal(view.event?.cancelled, true);
  const page = await w.core.eventPages.get(caio, post.id);
  assert.equal(page.cancelled, true);
  assert.equal((await updates(w, bia)).length, 1);
  assert.match((await updates(w, caio))[0]!.title, /Churrasco foi cancelado/);
  assert.equal((await updates(w, ana)).length, 0, 'quem cancelou não recebe');
  assert.equal((await updates(w, duda)).length, 0, 'quem não vai não recebe');
  // Cancelar de novo não avisa outra vez.
  await w.core.posts.setCancelled(ana, post.id, true);
  assert.equal((await updates(w, caio)).length, 1);
  // Ninguém confirma presença nem é convidado num evento cancelado.
  await rejectsWith(w.core.eventPages.go(duda, post.id), 'CONFLICT');
  await rejectsWith(w.core.posts.inviteToEvent(ana, post.id, [duda]), 'CONFLICT');
});

test('só quem criou cancela; admin do evento não', async () => {
  const { w, ana, bia, caio, post } = await userEvent();
  await w.core.posts.addEventAdmin(ana, post.id, bia);
  await rejectsWith(w.core.posts.setCancelled(bia, post.id, true), 'FORBIDDEN');
  await rejectsWith(w.core.posts.setCancelled(caio, post.id, true), 'FORBIDDEN');
  await rejectsWith(w.core.posts.setCancelled(ana, post.id, 'sim'), 'VALIDATION');
});

test('desfazer o cancelamento volta ao normal, avisa e os lembretes voltam', async () => {
  const { w, ana, caio, duda, post, start } = await userEvent();
  await w.core.posts.setCancelled(ana, post.id, true);
  const near = await w.eventRoom.listGoingStartingBetween(new Date(start.getTime() - H), start, 50);
  assert.ok(!near.some((g) => g.ref.id === post.id), 'cancelado não manda lembrete');
  w.clock.tick(1000);
  const back = await w.core.posts.setCancelled(ana, post.id, false);
  assert.equal(back.event?.cancelled, false);
  const notes = await updates(w, caio);
  assert.equal(notes.length, 2);
  assert.match(notes[0]!.title + notes[1]!.title, /não está mais cancelado/);
  const after = await w.eventRoom.listGoingStartingBetween(new Date(start.getTime() - H), start, 50);
  assert.ok(after.some((g) => g.ref.id === post.id));
  await w.core.eventPages.go(duda, post.id);
});

test('evento do local: quem administra cancela e desfaz, e quem vai é avisado', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('pres', 'ana', 'adm');
  const [pres, ana, adm] = [u['pres']!, u['ana']!, u['adm']!];
  w.users.users.set(adm, { ...w.users.users.get(adm)!, role: 'ADMIN' });
  const claim = await w.core.venues.requestOrganization(pres, { name: 'Bateria Furiosa', type: 'Bateria', campus: 'UFMG', description: 'x', lat: -19.87, lng: -43.96, document: JPEG() });
  await w.core.venues.reviewClaim(adm, claim.id, 'APPROVED');
  const venueId = claim.venue.id;
  const start = new Date(w.clock.now().getTime() + 24 * H);
  const event = await w.core.venues.createEvent(pres, venueId, { title: 'Ensaio aberto', startsAt: start.toISOString() });
  await w.core.eventPages.go(ana, event.id);

  await rejectsWith(w.core.venues.setEventCancelled(ana, venueId, event.id, true), 'NOT_FOUND');
  const cancelled = await w.core.venues.setEventCancelled(pres, venueId, event.id, true);
  assert.equal(cancelled.cancelled, true);
  assert.equal((await w.core.eventPages.get(ana, event.id)).cancelled, true);
  assert.match((await updates(w, ana))[0]!.title, /Ensaio aberto foi cancelado/);

  // Editar o evento não tira o cancelado.
  const edited = await w.core.venues.updateEvent(pres, venueId, event.id, { title: 'Ensaio aberto!', startsAt: start.toISOString() });
  assert.equal(edited.cancelled, true);

  w.clock.tick(1000);
  const back = await w.core.venues.setEventCancelled(pres, venueId, event.id, false);
  assert.equal(back.cancelled, false);
  assert.equal((await updates(w, ana)).length, 2);
});
