import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupStreak, weekIndex } from './group-streak.ts';
import type { PostRecord } from './types.ts';
import { makeWorld } from './testing/world.ts';

const DAY = 86_400_000;

function ev(startsAt: string, extra: Partial<PostRecord> = {}): PostRecord {
  return { eventTitle: 'Rolê', eventStartsAt: new Date(startsAt), eventEndsAt: null, archivedAt: null, ...extra } as PostRecord;
}

test('semana vai de segunda a domingo no horário de Brasília', () => {
  // Domingo 23h em Brasília ainda é a mesma semana (já é segunda em UTC).
  assert.equal(weekIndex(new Date('2026-10-19T02:00:00Z')), weekIndex(new Date('2026-10-13T12:00:00Z')));
  assert.equal(weekIndex(new Date('2026-10-19T03:00:00Z')), weekIndex(new Date('2026-10-13T12:00:00Z')) + 1);
});

test('sequência: conta semanas seguidas, a atual só quando já teve rolê, e avisa quando está em risco', () => {
  const now = new Date('2026-10-28T15:00:00Z'); // quarta
  const three = [ev('2026-10-17T22:00:00Z'), ev('2026-10-24T22:00:00Z'), ev('2026-10-28T12:00:00Z')];
  assert.deepEqual(groupStreak(three, now), { weeks: 3, thisWeek: true, atRisk: false });
  // Sem rolê nesta semana ainda: vale a sequência até a semana passada, e está em risco.
  assert.deepEqual(groupStreak(three.slice(0, 2), now), { weeks: 2, thisWeek: false, atRisk: true });
  // Com rolê marcado até domingo, não está em risco.
  assert.deepEqual(groupStreak([...three.slice(0, 2), ev('2026-10-31T22:00:00Z')], now), { weeks: 2, thisWeek: false, atRisk: false });
  // Pulou uma semana: a sequência recomeça.
  assert.deepEqual(groupStreak([ev('2026-10-10T22:00:00Z'), ev('2026-10-24T22:00:00Z')], now), { weeks: 1, thisWeek: false, atRisk: true });
  // Pulou a semana passada: sem sequência.
  assert.deepEqual(groupStreak([ev('2026-10-17T22:00:00Z')], now), { weeks: 0, thisWeek: false, atRisk: false });
  // Arquivado, sem data e adiado sem nova data não contam.
  const ignored = [ev('2026-10-24T22:00:00Z', { archivedAt: now }), ev('2026-10-24T22:00:00Z', { eventPostponedAt: now, eventPostponedFrom: null }), ev('2026-10-24T22:00:00Z', { eventTitle: null })];
  assert.equal(groupStreak(ignored, now).weeks, 0);
  // Dois rolês na mesma semana contam uma vez.
  assert.equal(groupStreak([ev('2026-10-24T22:00:00Z'), ev('2026-10-25T22:00:00Z')], now).weeks, 1);
});

test('grupo de amigos mostra a sequência na página e na lista', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  const [ana, bia] = [u.ana!, u.bia!];
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  const { id } = await w.core.communities.create(ana, { name: 'Turma', memberIds: [bia] });
  await w.core.communities.accept(bia, id);
  for (const days of [1, 8, 15]) {
    const start = new Date(w.clock.now().getTime() + days * DAY);
    await w.core.posts.create(ana, { groupId: id, event: { title: `Rolê ${days}`, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3_600_000).toISOString() } });
  }
  assert.equal((await w.core.communities.get(bia, id)).streak.weeks, 0, 'nada aconteceu ainda');
  w.clock.tick(16 * DAY);
  assert.deepEqual((await w.core.communities.get(bia, id)).streak, { weeks: 3, thisWeek: true, atRisk: false });
  assert.equal((await w.core.communities.list(ana)).items[0]?.streak.weeks, 3);
  w.clock.tick(7 * DAY);
  assert.deepEqual((await w.core.communities.get(bia, id)).streak, { weeks: 3, thisWeek: false, atRisk: true });
});
