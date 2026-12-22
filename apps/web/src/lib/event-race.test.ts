import assert from 'node:assert/strict';
import { test } from 'node:test';
import { raceDistance, raceSummary, runnerLine, type RaceView } from './event-race.ts';

const person = (name: string) => ({ userId: name, username: name, displayName: name, avatarUrl: null, isPrivate: false });
const base: RaceView = {
  id: 'r1', status: 'PROPOSED', createdBy: person('Ana'), isCreator: false, joined: false, createdAt: '2026-10-13T12:00:00.000Z', startedAt: null, finishedAt: null,
  expiresAt: '2026-10-13T12:30:00.000Z', endableAt: null, endedBy: null, canJoin: true, canLeave: false, canStart: false, canGiveUp: false, canEnd: false, tracking: false,
  runners: [{ user: person('Ana'), status: 'RUNNING', isMe: false, distanceM: 1234, progress: 0, stale: false, arrivedAt: null, place: null }],
};

test('corrida: distância curta', () => {
  assert.equal(raceDistance(42), '40 m');
  assert.equal(raceDistance(1234), '1,2 km');
  assert.equal(raceDistance(15400), '15 km');
});

test('corrida: resumo do cartão fixado', () => {
  const now = new Date('2026-10-13T12:10:00.000Z');
  assert.deepEqual(raceSummary(base, now), { title: 'Corrida de Ana', status: '1 pessoa · largada em até 20 min', action: 'Entrar' });
  const running: RaceView = { ...base, status: 'RUNNING', canJoin: false, runners: [{ ...base.runners[0]!, isMe: true, distanceM: 800 }] };
  assert.equal(raceSummary(running, now).status, 'Correndo · faltam 800 m');
  const done: RaceView = { ...base, status: 'FINISHED', canJoin: false, runners: [{ ...base.runners[0]!, status: 'ARRIVED', place: 1 }] };
  assert.deepEqual(raceSummary(done, now), { title: 'Corrida de Ana', status: 'Terminou · Ana ganhou', action: 'Ranking' });
});

test('corrida: linha de cada corredor', () => {
  const r = base.runners[0]!;
  assert.equal(runnerLine(r, 'PROPOSED'), 'Pronto · a 1,2 km');
  assert.equal(runnerLine({ ...r, stale: true }, 'RUNNING'), 'Sem sinal · a 1,2 km');
  assert.equal(runnerLine({ ...r, status: 'ARRIVED', place: 2 }, 'RUNNING'), 'Chegou em 2º');
  assert.equal(runnerLine({ ...r, status: 'DISQUALIFIED' }, 'FINISHED'), 'Desclassificado');
});
