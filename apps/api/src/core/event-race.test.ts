import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RACE_MAX_MS, RACE_PROPOSAL_TTL_MS, rankRunners, raceDay, raceEndableAt, raceProgress, raceTrophyCounts } from './event-race-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import type { RaceRecord, RaceRunnerRecord } from './types.ts';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]);
/** Lugar do evento e pontos a ~1,1 km, ~2,2 km e ~50 m dele (1 milésimo de grau de latitude ≈ 111 m). */
const VENUE = { lat: -23.55, lng: -46.63 };
const at = (dLat: number) => ({ lat: VENUE.lat + dLat, lng: VENUE.lng });
const FAR = at(0.01);
const FARTHER = at(0.02);
const HERE = at(0.0004);

async function setup(options: { private?: boolean } = {}) {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'zeca');
  const ana = u['ana']!;
  const bia = u['bia']!;
  const caio = u['caio']!;
  const zeca = u['zeca']!;
  for (const id of [bia, caio, zeca]) {
    await w.core.follows.follow(ana, id);
    await w.core.follows.follow(id, ana);
  }
  // O relógio do teste está em 2026-10-13 12:00 UTC: o evento começa em 1 h (a corrida abre 2 h antes).
  const post = await w.core.posts.create(ana, { images: [`data:image/jpeg;base64,${JPEG.toString('base64')}`], caption: 'Bora', event: { title: 'Churras', startsAt: '2026-10-13T13:00:00.000Z', endsAt: '2026-10-13T20:00:00.000Z', private: options.private ?? true } });
  await w.places.createVenue({ id: 'v1', name: 'Casa da Ana', address: null, category: 'bar', lat: VENUE.lat, lng: VENUE.lng, isSample: true });
  w.posts.posts.get(post.id)!.placeVenueId = 'v1';
  for (const id of [bia, caio]) {
    const c = await w.core.conversations.open(ana, id);
    await w.core.conversations.send(ana, c.id, { eventId: post.id });
    await w.core.eventPages.go(id, post.id);
  }
  const group = await w.core.conversations.createEventGroup(ana, post.id);
  return { w, ana, bia, caio, zeca, eventId: post.id, groupId: group.id };
}

test('corrida: propor, entrar, largada, chegada e ranking', async () => {
  const { w, ana, bia, caio, groupId } = await setup();
  let board = await w.core.eventRaces.board(bia, groupId);
  assert.equal(board.available, true);
  assert.equal(board.canPropose, true);
  assert.equal(board.event?.title, 'Churras');

  // Sem posição não propõe; do lado do evento também não.
  await rejectsWith(w.core.eventRaces.propose(ana, groupId, {}), 'VALIDATION');
  await rejectsWith(w.core.eventRaces.propose(ana, groupId, HERE), 'CONFLICT');

  board = await w.core.eventRaces.propose(ana, groupId, FAR);
  const race = board.races[0]!;
  assert.equal(race.status, 'PROPOSED');
  assert.equal(race.isCreator, true);
  assert.equal(race.canStart, false, 'sozinha não larga');
  assert.equal(board.canPropose, false, 'uma corrida por grupo por dia');
  await rejectsWith(w.core.eventRaces.start(ana, race.id), 'CONFLICT');

  board = await w.core.eventRaces.join(bia, race.id, FARTHER);
  assert.equal(board.races[0]!.joined, true);
  await rejectsWith(w.core.eventRaces.start(bia, race.id), 'FORBIDDEN');
  await w.core.eventRaces.join(caio, race.id, FAR);
  board = await w.core.eventRaces.start(ana, race.id);
  assert.equal(board.races[0]!.status, 'RUNNING');
  // Entrar depois da largada não pode.
  const messages = await w.core.conversations.messages(ana, groupId);
  assert.ok(messages.messages.some((m) => m.kind === 'SYSTEM' && m.body.startsWith('Largada!')));

  w.clock.tick(5 * 60_000);
  // A barra anda conforme a distância diminui; os outros veem só a distância.
  const half = await w.core.eventRaces.position(bia, race.id, at(0.01));
  assert.equal(half.arrived, false);
  board = await w.core.eventRaces.board(ana, groupId);
  const biaView = board.races[0]!.runners.find((r) => r.user.userId === bia)!;
  assert.ok(biaView.progress > 40 && biaView.progress < 60, `progresso ${biaView.progress}`);
  assert.equal('lat' in biaView, false);

  const first = await w.core.eventRaces.position(caio, race.id, HERE);
  assert.deepEqual([first.arrived, first.place], [true, 1]);
  w.clock.tick(60_000);
  const second = await w.core.eventRaces.position(ana, race.id, HERE);
  assert.deepEqual([second.arrived, second.place], [true, 2]);
  // Chegou: o app para de mandar (404).
  await rejectsWith(w.core.eventRaces.position(ana, race.id, HERE), 'NOT_FOUND');

  w.clock.tick(5 * 60_000);
  await w.core.eventRaces.position(bia, race.id, HERE);
  board = await w.core.eventRaces.board(bia, groupId);
  const done = board.races[0]!;
  assert.equal(done.status, 'FINISHED');
  assert.deepEqual(done.runners.map((r) => [r.user.userId, r.place, r.status]), [[caio, 1, 'ARRIVED'], [ana, 2, 'ARRIVED'], [bia, 3, 'ARRIVED']]);
  const after = await w.core.conversations.messages(bia, groupId);
  assert.ok(after.messages.some((m) => m.kind === 'SYSTEM' && m.body.startsWith('Fim da corrida! 1º caio')));

  // Histórico: só a própria pessoa (rota /me/races), com os troféus.
  const history = await w.core.eventRaces.history(caio);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0]!.myPlace, 1);
  assert.deepEqual(history.trophies, { wins: 1, winsGoal: 5, lastEvents: 0, lastGoal: 10 });
  assert.equal((await w.core.eventRaces.history(bia)).trophies.lastEvents, 1);
});

test('corrida: só no grupo de evento particular, só para quem está no grupo', async () => {
  const pub = await setup({ private: false });
  const board = await pub.w.core.eventRaces.board(pub.ana, pub.groupId);
  assert.deepEqual([board.available, board.reason], [false, 'NOT_PRIVATE']);
  await rejectsWith(pub.w.core.eventRaces.propose(pub.ana, pub.groupId, FAR), 'CONFLICT');

  const { w, zeca, groupId } = await setup();
  await rejectsWith(w.core.eventRaces.board(zeca, groupId), 'NOT_FOUND');
});

test('corrida: sair antes da largada libera o dia; quem propôs sai e cancela', async () => {
  const { w, ana, bia, caio, groupId } = await setup();
  const race = (await w.core.eventRaces.propose(ana, groupId, FAR)).races[0]!;
  await w.core.eventRaces.join(bia, race.id, FAR);
  await w.core.eventRaces.leave(bia, race.id);
  // Bia pode propor outra no mesmo dia (o grupo pode ter várias corridas).
  const board = await w.core.eventRaces.propose(bia, groupId, FAR);
  assert.equal(board.races.length, 2);
  await w.core.eventRaces.join(caio, race.id, FAR);
  await w.core.eventRaces.leave(ana, race.id);
  const left = await w.core.eventRaces.board(caio, groupId);
  assert.equal(left.races.length, 1, 'a de Ana foi cancelada');
  assert.equal(left.canPropose, true, 'Caio ficou livre de novo');
});

test('corrida: proposta sem largada vence; corrida longa acaba sozinha', async () => {
  const { w, ana, bia, groupId } = await setup();
  const race = (await w.core.eventRaces.propose(ana, groupId, FAR)).races[0]!;
  w.clock.tick(RACE_PROPOSAL_TTL_MS);
  assert.equal((await w.core.eventRaces.board(ana, groupId)).races.length, 0);
  await rejectsWith(w.core.eventRaces.join(bia, race.id, FAR), 'CONFLICT');

  const again = (await w.core.eventRaces.propose(ana, groupId, FAR)).races[0]!;
  await w.core.eventRaces.join(bia, again.id, FAR);
  await w.core.eventRaces.start(ana, again.id);
  w.clock.tick(RACE_MAX_MS);
  assert.deepEqual(await w.core.eventRaces.sweep(), { cancelled: 0, finished: 1 });
  const done = (await w.core.eventRaces.board(ana, groupId)).races[0]!;
  assert.equal(done.status, 'FINISHED');
  assert.ok(done.runners.every((r) => r.status === 'DISQUALIFIED'));
});

test('corrida: quem propôs e já chegou encerra depois do tempo esperado; quem não chegou é desclassificado', async () => {
  const { w, ana, bia, caio, groupId } = await setup();
  const race = (await w.core.eventRaces.propose(ana, groupId, FAR)).races[0]!;
  await w.core.eventRaces.join(bia, race.id, FARTHER);
  await w.core.eventRaces.join(caio, race.id, FAR);
  await w.core.eventRaces.start(ana, race.id);
  w.clock.tick(10 * 60_000);
  await w.core.eventRaces.position(ana, race.id, HERE);
  w.clock.tick(30_000);
  await w.core.eventRaces.position(caio, race.id, HERE);
  let board = await w.core.eventRaces.board(ana, groupId);
  assert.equal(board.races[0]!.canEnd, false, 'cedo demais');
  await rejectsWith(w.core.eventRaces.end(ana, race.id), 'CONFLICT');
  w.clock.tick(3 * 3_600_000 - 20 * 60_000);
  board = await w.core.eventRaces.board(ana, groupId);
  assert.equal(board.races[0]!.canEnd, true);
  assert.equal((await w.core.eventRaces.board(caio, groupId)).races[0]!.canEnd, false, 'quem propôs chegou: só ela encerra');
  board = await w.core.eventRaces.end(ana, race.id);
  const done = board.races[0]!;
  assert.equal(done.status, 'FINISHED');
  assert.equal(done.endedBy?.userId, ana);
  assert.equal(done.runners.find((r) => r.user.userId === bia)!.status, 'DISQUALIFIED');
  // Desclassificada não conta como último.
  assert.equal((await w.core.eventRaces.history(bia)).trophies.lastEvents, 0);
  assert.equal((await w.core.eventRaces.history(caio)).trophies.lastEvents, 1);
});

test('corrida: quem propôs não chega; quem já chegou encerra com tempo a mais', async () => {
  const { w, ana, bia, groupId } = await setup();
  const race = (await w.core.eventRaces.propose(ana, groupId, FAR)).races[0]!;
  await w.core.eventRaces.join(bia, race.id, FAR);
  await w.core.eventRaces.start(ana, race.id);
  w.clock.tick(10 * 60_000);
  await w.core.eventRaces.position(bia, race.id, HERE);
  const endable = Date.parse((await w.core.eventRaces.board(bia, groupId)).races[0]!.endableAt!);
  w.clock.tick(endable - w.clock.now().getTime() + 60_000);
  assert.equal((await w.core.eventRaces.board(bia, groupId)).races[0]!.canEnd, false);
  w.clock.tick(15 * 60_000);
  assert.equal((await w.core.eventRaces.board(bia, groupId)).races[0]!.canEnd, true);
  await w.core.eventRaces.end(bia, race.id);
});

test('corrida: GPS que pula para o evento é ignorado; desistir conta como último', async () => {
  const { w, ana, bia, groupId } = await setup();
  const race = (await w.core.eventRaces.propose(ana, groupId, FARTHER)).races[0]!;
  await w.core.eventRaces.join(bia, race.id, FAR);
  await w.core.eventRaces.start(ana, race.id);
  w.clock.tick(5_000);
  const jump = await w.core.eventRaces.position(ana, race.id, HERE);
  assert.deepEqual([jump.ignored, jump.arrived], [true, false]);
  const vague = await w.core.eventRaces.position(ana, race.id, { ...HERE, accuracyM: 500 });
  assert.equal(vague.ignored, true);
  w.clock.tick(10 * 60_000);
  await w.core.eventRaces.position(bia, race.id, HERE);
  await w.core.eventRaces.giveUp(ana, race.id);
  const done = (await w.core.eventRaces.board(ana, groupId)).races[0]!;
  assert.equal(done.status, 'FINISHED');
  assert.deepEqual(done.runners.map((r) => [r.place, r.status]), [[1, 'ARRIVED'], [2, 'GAVE_UP']]);
});

test('corrida: contas puras', () => {
  assert.equal(raceDay(new Date('2026-10-14T02:30:00Z')), '2026-10-13', 'horário de Brasília');
  assert.equal(raceProgress(1080, 580), 50);
  assert.equal(raceProgress(1080, 50), 100);
  const t0 = new Date('2026-10-13T12:00:00Z');
  const runners = [
    { userId: 'a', status: 'ARRIVED' as const, arrivedAt: new Date(t0.getTime() + 500) },
    { userId: 'b', status: 'ARRIVED' as const, arrivedAt: new Date(t0.getTime() + 900) },
    { userId: 'c', status: 'ARRIVED' as const, arrivedAt: new Date(t0.getTime() + 5000) },
    { userId: 'd', status: 'GAVE_UP' as const, arrivedAt: null },
    { userId: 'e', status: 'DISQUALIFIED' as const, arrivedAt: null },
  ];
  assert.deepEqual([...rankRunners(runners)], [['a', 1], ['b', 1], ['c', 3], ['d', 4]]);
  assert.equal(raceEndableAt({ startedAt: t0 }, [{ status: 'ARRIVED', startDistanceM: 5000 }]), null);
  // 1 km: 17 min de trajeto × 1,5 = 26 min, mais 15 min de tolerância.
  assert.equal(raceEndableAt({ startedAt: t0 }, [{ status: 'RUNNING', startDistanceM: 1000 }])?.toISOString(), '2026-10-13T12:41:00.000Z');

  const race = (id: string, event: string): RaceRecord => ({ id, conversationId: 'g', eventPostId: event, createdById: 'a', day: '2026-10-13', status: 'FINISHED', endedById: null, createdAt: t0, startedAt: t0, finishedAt: t0 });
  const runner = (raceId: string, userId: string, status: RaceRunnerRecord['status'], place: number | null): RaceRunnerRecord => ({ raceId, userId, conversationId: 'g', day: '2026-10-13', status, joinedAt: t0, startDistanceM: 1000, lastDistanceM: 0, lastFixAt: t0, arrivedAt: t0, place });
  const items = [
    { race: race('r1', 'e1'), runners: [runner('r1', 'a', 'ARRIVED', 1), runner('r1', 'b', 'ARRIVED', 2)] },
    { race: race('r2', 'e1'), runners: [runner('r2', 'a', 'ARRIVED', 1), runner('r2', 'b', 'GAVE_UP', 2)] },
    // Só uma pessoa no resultado: não conta.
    { race: race('r3', 'e2'), runners: [runner('r3', 'a', 'ARRIVED', 1), runner('r3', 'b', 'DISQUALIFIED', null)] },
  ];
  assert.deepEqual(raceTrophyCounts('a', items), { wins: 2, lastEvents: 0 });
  assert.deepEqual(raceTrophyCounts('b', items), { wins: 0, lastEvents: 1 }, 'último em 2 corridas do mesmo evento conta 1');
});
