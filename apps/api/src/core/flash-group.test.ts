import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MEET_MAX_PEOPLE, joinNames } from './flash-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

type World = ReturnType<typeof makeWorld>;

async function befriend(w: World, a: string, b: string) {
  await w.core.follows.follow(a, b);
  await w.core.follows.follow(b, a);
}

const GPS = { lat: -23.5505, lng: -46.6333, accuracyM: 12 };

/** Ana e Bia num encontro; Caio e Duda são amigos da Ana com o NOW ligado. */
async function meetOfTwo() {
  const w = makeWorld();
  const { ana, bia, caio, duda } = await w.signUpMany('ana', 'bia', 'caio', 'duda');
  for (const [a, b] of [[ana, bia], [ana, caio], [ana, duda], [bia, caio]] as const) await befriend(w, a!, b!);
  for (const id of [ana, bia, caio, duda]) await w.core.flash.turnOn(id!, { hours: 2 });
  const invite = await w.core.flash.invite(ana!, bia!);
  await w.core.flash.respond(bia!, invite.id, 'accept');
  return { w, ana: ana!, bia: bia!, caio: caio!, duda: duda!, meetId: invite.id };
}

/** Ana chama o Caio e ele aceita: o encontro passa a ter três pessoas. */
async function meetOfThree() {
  const p = await meetOfTwo();
  await p.w.core.flash.inviteToMeet(p.ana, p.meetId, { userIds: [p.caio] });
  const received = (await p.w.core.flash.listInvites(p.caio)).received[0]!;
  const answer = await p.w.core.flash.respond(p.caio, received.id, 'accept', GPS);
  return { ...p, joinId: received.id, answer };
}

test('joinNames: junta como se fala', () => {
  assert.equal(joinNames(['Bia']), 'Bia');
  assert.equal(joinNames(['Bia', 'Caio']), 'Bia e Caio');
  assert.equal(joinNames(['Bia', 'Caio', 'Ana']), 'Bia, Caio e Ana');
});

test('encontro de dois continua igual: sem ninguém a mais, o encontro não vira grupo', async () => {
  const { w, ana, bia, meetId } = await meetOfTwo();
  const match = await w.core.flash.getMatch(ana, meetId);
  assert.equal(match.other.userId, bia);
  assert.equal(match.members.length, 1);
  assert.deepEqual(match.pending, []);
  assert.equal(match.startedByMe, true);
  assert.equal(match.requireApproval, false);
  assert.equal(match.canInvite, true);
  const { matches } = await w.core.flash.listInvites(bia);
  assert.equal(matches.length, 1);
  assert.equal(matches[0]!.meet, undefined, 'encontro de dois não traz grupo');
  // Encerrar acaba para os dois, como sempre.
  assert.deepEqual(await w.core.flash.end(bia, meetId), { ended: true });
  await rejectsWith(w.core.flash.getMatch(ana, meetId), 'NOT_FOUND');
});

test('chamar mais: o convidado vê quem já está, aceita e entra no mapa e na conversa do grupo', async () => {
  const { w, ana, bia, caio, meetId } = await meetOfTwo();
  const sent = await w.core.flash.inviteToMeet(ana, meetId, { userIds: [caio] });
  assert.deepEqual(sent, { invited: [caio], skipped: [], awaitingApproval: false });
  await w.core.flushNotifications?.();
  assert.ok((await w.core.notifications.list(caio)).items.some((n) => n.title === 'ana chamou você para o encontro com bia'));
  assert.ok((await w.core.notifications.list(bia)).items.some((n) => n.title === 'ana chamou caio para o encontro'));

  const before = await w.core.flash.getMatch(bia, meetId);
  assert.equal(before.pending.length, 1);
  assert.equal(before.pending[0]!.profile.userId, caio);
  assert.equal(before.pending[0]!.invitedByName, 'ana');

  const received = (await w.core.flash.listInvites(caio)).received;
  assert.equal(received.length, 1);
  assert.equal(received[0]!.other.userId, ana);
  assert.deepEqual(received[0]!.meet?.members.map((m) => m.username).sort(), ['ana', 'bia']);
  assert.equal(received[0]!.meet?.id, meetId);

  const answer = await w.core.flash.respond(caio, received[0]!.id, 'accept', GPS);
  assert.equal(answer.status, 'ACCEPTED');
  assert.equal(answer.meetId, meetId, 'quem entra vai para o mesmo encontro');

  for (const who of [ana, bia, caio]) {
    const match = await w.core.flash.getMatch(who, meetId);
    assert.equal(match.inviteId, meetId);
    assert.equal(match.members.length, 2, `${who} vê os outros dois`);
    assert.equal(match.conversationId, answer.conversationId, 'todos na mesma conversa do grupo');
  }
  const forAna = await w.core.flash.getMatch(ana, meetId);
  assert.ok(forAna.members.find((m) => m.profile.userId === caio)?.position, 'a posição de quem entrou já aparece');
  // O convite de entrada também abre o encontro.
  assert.equal((await w.core.flash.getMatch(caio, received[0]!.id)).inviteId, meetId);

  const chat = await w.core.conversations.messages(bia, answer.conversationId!);
  assert.ok(chat.messages.some((m) => m.body === 'caio entrou no encontro'));

  // Todos veem um encontro só, com o grupo.
  for (const who of [ana, bia, caio]) {
    const { matches } = await w.core.flash.listInvites(who);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]!.id, meetId);
    assert.equal(matches[0]!.meet?.members.length, 2);
  }
});

test('posição, lugar e hora valem para o grupo', async () => {
  const { w, ana, bia, caio, meetId } = await meetOfThree();
  await w.core.flash.shareLocation(ana, meetId, GPS);
  await w.core.flash.shareLocation(bia, meetId, { lat: -23.56, lng: -46.64 });
  await w.core.flash.setPrecision(caio, meetId, true);
  const forBia = await w.core.flash.getMatch(bia, meetId);
  const caioView = forBia.members.find((m) => m.profile.userId === caio)!;
  assert.equal(caioView.approx, true, 'a escolha de quem entrou vale para todos');
  assert.ok((caioView.position?.accuracyM ?? 0) >= 3000);

  await w.core.flash.chooseDestination(caio, meetId, { name: 'Bar do Zé', lat: -23.555, lng: -46.636 });
  for (const who of [ana, bia]) assert.equal((await w.core.flash.getMatch(who, meetId)).destination?.name, 'Bar do Zé');
  const at = new Date(w.clock.now().getTime() + 4 * 3_600_000).toISOString();
  await w.core.flash.proposeMeetAt(bia, meetId, { at });
  await w.core.flash.confirmMeetAt(caio, meetId);
  assert.equal((await w.core.flash.getMatch(ana, meetId)).meetAt?.confirmed, true);
  // O encontro esticou: quem entrou depois acompanha.
  w.clock.tick(3 * 3_600_000 + 60_000);
  assert.equal((await w.core.flash.getMatch(caio, meetId)).members.length, 2);
});

test('sair do grupo: os outros continuam; com uma pessoa só, o encontro acaba', async () => {
  const { w, ana, bia, caio, meetId } = await meetOfThree();
  assert.deepEqual(await w.core.flash.end(ana, meetId), { ended: true });
  await rejectsWith(w.core.flash.getMatch(ana, meetId), 'NOT_FOUND');
  const forBia = await w.core.flash.getMatch(bia, meetId);
  assert.deepEqual(forBia.members.map((m) => m.profile.userId), [caio]);
  assert.equal(forBia.other.userId, caio);
  assert.equal((await w.core.flash.listInvites(ana)).matches.length, 0, 'quem saiu não vê mais o encontro');
  assert.ok((await w.core.notifications.list(bia)).items.some((n) => n.title === 'ana saiu do encontro'));

  assert.deepEqual(await w.core.flash.end(caio, meetId), { ended: true });
  await rejectsWith(w.core.flash.getMatch(bia, meetId), 'NOT_FOUND');
  assert.ok((await w.core.notifications.list(bia)).items.some((n) => n.title === 'caio saiu e o encontro acabou'));
});

test('quem pode ser chamado: só amigos, com NOW ligado, sem bloqueio com ninguém do encontro', async () => {
  const { w, ana, bia, caio, duda, meetId } = await meetOfTwo();
  const { eva } = await w.signUpMany('eva');
  await rejectsWith(w.core.flash.inviteToMeet(ana, meetId, { userIds: [eva!] }), 'FORBIDDEN');
  await rejectsWith(w.core.flash.inviteToMeet(ana, meetId, { userIds: [] }), 'VALIDATION');
  await w.core.blocks.block(bia, duda);
  await w.core.flash.turnOff(caio);
  const sent = await w.core.flash.inviteToMeet(ana, meetId, { userIds: [caio, duda] });
  assert.deepEqual(sent.invited, []);
  assert.deepEqual(sent.skipped.sort(), [caio, duda].sort());
  // Quem não está no encontro não chama ninguém.
  await rejectsWith(w.core.flash.inviteToMeet(caio, meetId, { userIds: [duda] }), 'NOT_FOUND');
});

test(`o encontro vai até ${MEET_MAX_PEOPLE} pessoas, contando quem foi chamado`, async () => {
  const { w, ana, meetId } = await meetOfTwo();
  const names = Array.from({ length: MEET_MAX_PEOPLE }, (_, i) => `amigo${i}`);
  const people = await w.signUpMany(...names);
  const ids = names.map((n) => people[n]!);
  for (const id of ids) {
    await befriend(w, ana, id);
    await w.core.flash.turnOn(id, { hours: 2 });
  }
  await rejectsWith(w.core.flash.inviteToMeet(ana, meetId, { userIds: ids }), 'CONFLICT');
  const ok = await w.core.flash.inviteToMeet(ana, meetId, { userIds: ids.slice(0, MEET_MAX_PEOPLE - 2) });
  assert.equal(ok.invited.length, MEET_MAX_PEOPLE - 2);
  assert.equal((await w.core.flash.getMatch(ana, meetId)).canInvite, false);
});

test('aprovação ligada: o convite só chega depois que todos aprovarem; uma recusa basta', async () => {
  const { w, ana, bia, caio, duda, meetId } = await meetOfTwo();
  await rejectsWith(w.core.flash.setRequireApproval(bia, meetId, true), 'FORBIDDEN');
  await w.core.flash.setRequireApproval(ana, meetId, true);
  assert.equal((await w.core.flash.getMatch(bia, meetId)).requireApproval, true);

  const sent = await w.core.flash.inviteToMeet(ana, meetId, { userIds: [caio] });
  assert.equal(sent.awaitingApproval, true);
  assert.equal((await w.core.flash.listInvites(caio)).received.length, 0, 'ainda não chegou');
  const pending = (await w.core.flash.getMatch(bia, meetId)).pending[0]!;
  assert.equal(pending.awaitingApproval, true);
  assert.equal(pending.needsMyApproval, true);
  assert.equal((await w.core.flash.getMatch(ana, meetId)).pending[0]!.needsMyApproval, false, 'quem chamou já aprovou');
  await rejectsWith(w.core.flash.respond(caio, pending.inviteId, 'accept'), 'NOT_FOUND');

  assert.deepEqual(await w.core.flash.reviewJoin(bia, pending.inviteId, true), { status: 'SENT' });
  const received = (await w.core.flash.listInvites(caio)).received;
  assert.equal(received.length, 1);
  await w.core.flash.respond(caio, received[0]!.id, 'accept');

  // Agora com três: Bia chama a Duda (amiga da Ana, não da Bia: não pode) e Ana chama a Duda; Caio recusa.
  await rejectsWith(w.core.flash.inviteToMeet(bia, meetId, { userIds: [duda] }), 'FORBIDDEN');
  await w.core.flash.inviteToMeet(ana, meetId, { userIds: [duda] });
  const forDuda = (await w.core.flash.getMatch(caio, meetId)).pending[0]!;
  assert.deepEqual(await w.core.flash.reviewJoin(bia, forDuda.inviteId, true), { status: 'WAITING' });
  assert.deepEqual(await w.core.flash.reviewJoin(caio, forDuda.inviteId, false), { status: 'DECLINED' });
  assert.equal((await w.core.flash.listInvites(duda)).received.length, 0);
  assert.ok((await w.core.notifications.list(ana)).items.some((n) => n.title === 'A entrada de duda não foi aprovada'));
});

test('desligar a aprovação manda na hora os convites que esperavam', async () => {
  const { w, ana, caio, meetId } = await meetOfTwo();
  await w.core.flash.setRequireApproval(ana, meetId, true);
  await w.core.flash.inviteToMeet(ana, meetId, { userIds: [caio] });
  assert.equal((await w.core.flash.listInvites(caio)).received.length, 0);
  await w.core.flash.setRequireApproval(ana, meetId, false);
  assert.equal((await w.core.flash.listInvites(caio)).received.length, 1);
});

test('encontro de dois encerrado cancela os convites para entrar ainda sem resposta', async () => {
  const { w, ana, bia, caio, meetId } = await meetOfTwo();
  await w.core.flash.inviteToMeet(ana, meetId, { userIds: [caio] });
  const id = (await w.core.flash.listInvites(caio)).received[0]!.id;
  await w.core.flash.end(bia, meetId);
  assert.equal((await w.core.flash.listInvites(caio)).received.length, 0);
  await rejectsWith(w.core.flash.respond(caio, id, 'accept'), 'NOT_FOUND');
});

test('álbum ao sair do grupo inclui todo mundo que participou', async () => {
  const { w, ana, meetId } = await meetOfThree();
  const done = await w.core.flash.end(ana, meetId, { album: true });
  assert.ok(done.albumId);
});
