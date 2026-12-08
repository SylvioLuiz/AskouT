import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import { ONLINE_WINDOW_MS } from './presence-service.ts';

type World = ReturnType<typeof makeWorld>;

async function befriend(w: World, a: string, b: string) {
  await w.core.follows.follow(a, b);
  await w.core.follows.follow(b, a);
}

test('online: amigo com o app aberto aparece; some depois do tempo sem sinal ou ao sair', async () => {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await befriend(w, ana!, bia!);

  assert.deepEqual(await w.core.presence.heartbeat(ana!), [], 'ninguém mais online; nunca inclui a própria pessoa');
  await w.core.presence.heartbeat(bia!);
  await w.core.presence.heartbeat(caio!);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), [bia], 'só a amiga; quem não é amigo nem conversa não aparece');

  w.clock.tick(ONLINE_WINDOW_MS + 1000);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), [], 'sem sinal do app, sai do online');

  await w.core.presence.heartbeat(bia!);
  w.core.presence.leave(bia!);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), []);
});

test('online: conversa 1 a 1 liberada mostra; solicitação pendente e bloqueio não', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await w.core.follows.follow(ana!, bia!);
  const opened = await w.core.conversations.open(ana!, bia!);
  await w.core.conversations.send(ana!, opened.id, { body: 'oi' });
  await w.core.presence.heartbeat(ana!);
  await w.core.presence.heartbeat(bia!);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), [], 'solicitação ainda não aceita');

  await w.core.conversations.acceptRequest(bia!, opened.id);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), [bia]);
  assert.deepEqual(await w.core.presence.heartbeat(bia!), [ana]);

  await w.core.blocks.block(bia!, ana!);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), []);
});

test('online: quem esconde a bolinha some para os outros e também não vê a deles', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await befriend(w, ana!, bia!);
  assert.deepEqual(await w.core.presence.settings(bia!), { showOnline: true });
  await rejectsWith(w.core.presence.setSettings(bia!, { showOnline: 'não' }), 'VALIDATION');
  assert.deepEqual(await w.core.presence.setSettings(bia!, { showOnline: false }), { showOnline: false });

  await w.core.presence.heartbeat(bia!);
  assert.deepEqual(await w.core.presence.heartbeat(ana!), []);
  assert.deepEqual(await w.core.presence.heartbeat(bia!), [], 'escondida, não vê a amiga online');

  await w.core.presence.setSettings(bia!, { showOnline: true });
  assert.deepEqual(await w.core.presence.heartbeat(ana!), [bia]);
});

test('abertura do app: grava a hora só quando começa uma nova abertura e aparece em Pessoas na gestão', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  assert.equal((await w.users.findById(ana!))?.lastAppOpenAt ?? null, null, 'nunca abriu');

  const opened = w.clock.now();
  await w.core.presence.heartbeat(ana!);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual((await w.users.findById(ana!))?.lastAppOpenAt, opened, 'abriu o app');

  w.clock.tick(30_000);
  await w.core.presence.heartbeat(ana!);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual((await w.users.findById(ana!))?.lastAppOpenAt, opened, 'sinal seguido com o app aberto não é nova abertura');

  w.core.presence.leave(ana!);
  w.clock.tick(60_000);
  const reopened = w.clock.now();
  await w.core.presence.heartbeat(ana!);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual((await w.users.findById(ana!))?.lastAppOpenAt, reopened, 'voltou do segundo plano: nova abertura');

  w.clock.tick(ONLINE_WINDOW_MS + 1000);
  const later = w.clock.now();
  await w.core.presence.heartbeat(ana!);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual((await w.users.findById(ana!))?.lastAppOpenAt, later, 'sem sinal além da janela: nova abertura');

  const { chefe, bia } = await w.signUpMany('chefe', 'bia');
  w.users.users.set(chefe!, { ...w.users.users.get(chefe!)!, role: 'ADMIN' });
  const A = { userId: chefe!, role: 'ADMIN' as const };
  const list = await w.core.admin.searchUsers(A, { sort: 'lastAppOpen', dir: 'desc' });
  assert.deepEqual(list.items.map((u) => u.id).slice(0, 1), [ana], 'quem abriu vem antes de quem nunca abriu');
  assert.deepEqual(list.items[0]!.lastAppOpenAt, later);
  assert.equal(list.items.find((u) => u.id === bia)!.lastAppOpenAt, null);
  assert.deepEqual((await w.core.admin.userDetail(A, ana)).lastAppOpenAt, later);
});
