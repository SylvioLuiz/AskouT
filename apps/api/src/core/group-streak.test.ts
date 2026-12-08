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

const HOUR = 3_600_000;

/** ana cria o grupo com bia e caio. O relógio começa numa terça, 9 h em Brasília. */
async function nudgeSetup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const [ana, bia, caio] = [u.ana!, u.bia!, u.caio!];
  for (const id of [bia, caio]) {
    await w.core.follows.follow(ana, id);
    await w.core.follows.follow(id, ana);
  }
  const { id } = await w.core.communities.create(ana, { name: 'Turma', memberIds: [bia, caio] });
  await w.core.communities.accept(bia, id);
  await w.core.communities.accept(caio, id);
  const start = w.clock.now().getTime();
  const at = (ms: number) => w.clock.tick(start + ms - w.clock.now().getTime());
  const event = async (days: number) => {
    const s = new Date(start + days * DAY);
    await w.core.posts.create(ana, { groupId: id, event: { title: `Rolê ${days}`, startsAt: s.toISOString(), endsAt: new Date(s.getTime() + 3 * HOUR).toISOString() } });
  };
  const nudges = async (userId: string) => (await w.core.notifications.list(userId)).items.filter((n) => n.url === `/conversas/${id}/grupo` && /semanas seguidas/.test(n.title));
  return { w, id, ana, bia, caio, at, event, nudges };
}

test('aviso de sequência em risco: quinta a partir das 18 h, uma vez por semana, sem quem silenciou o grupo', async () => {
  const { w, id, ana, bia, caio, at, event, nudges } = await nudgeSetup();
  await event(1);
  await event(8);
  await w.conversations.setPrefs(id, caio, { muted: true });
  at(16 * DAY + 8 * HOUR); // quinta 17 h
  assert.equal(await w.core.communities.sendStreakNudges(), 0, 'antes das 18 h não avisa');
  at(16 * DAY + 9 * HOUR + 30 * 60_000); // quinta 18h30
  assert.equal(await w.core.communities.sendStreakNudges(), 2);
  assert.match((await nudges(bia))[0]!.title, /2 semanas seguidas no Turma/);
  assert.equal((await nudges(ana)).length, 1);
  assert.equal((await nudges(caio)).length, 0, 'silenciou o grupo');
  at(16 * DAY + 11 * HOUR);
  assert.equal(await w.core.communities.sendStreakNudges(), 0, 'uma vez por semana');
});

test('aviso de sequência: não avisa com rolê marcado até domingo nem com sequência de 1 semana', async () => {
  const planned = await nudgeSetup();
  await planned.event(1);
  await planned.event(8);
  await planned.event(18); // sábado da semana do aviso
  planned.at(16 * DAY + 10 * HOUR);
  assert.equal(await planned.w.core.communities.sendStreakNudges(), 0);

  const single = await nudgeSetup();
  await single.event(8);
  single.at(16 * DAY + 10 * HOUR);
  assert.equal(await single.w.core.communities.sendStreakNudges(), 0);
});
