import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, dayLabel, monthGrid, monthLabel, moveToDay, postDate, shiftMonth, suggestedTime } from './social-calendar.ts';

test('agenda: grade do mês vai de domingo a sábado e cobre o mês', () => {
  const g = monthGrid(new Date(2026, 11, 22));
  assert.equal(dayKey(g.days[0]!), '2026-11-29');
  assert.equal(dayKey(g.days.at(-1)!), '2027-01-02');
  assert.equal(g.days.length, 35);
  assert.equal(g.to.getTime(), new Date(2027, 0, 3).getTime());
  // Fevereiro de 2026 começa num domingo e termina num sábado: 4 semanas.
  assert.equal(monthGrid(new Date(2026, 1, 10)).days.length, 28);
  // Mês com 6 semanas.
  assert.equal(monthGrid(new Date(2026, 7, 1)).days.length, 42);
});

test('agenda: rótulos e navegação', () => {
  assert.equal(monthLabel(new Date(2026, 11, 1)), 'dezembro de 2026');
  assert.equal(monthLabel(shiftMonth(new Date(2026, 11, 1), 1)), 'janeiro de 2027');
  assert.equal(dayLabel(new Date(2026, 11, 22)), 'terça, 22 de dezembro');
});

test('agenda: dia do post, mover e horário sugerido', () => {
  assert.equal(postDate({ publishedAt: null, scheduledAt: null }), null);
  assert.equal(postDate({ publishedAt: '2026-12-20T15:00:00.000Z', scheduledAt: '2026-12-19T15:00:00.000Z' })?.toISOString(), '2026-12-20T15:00:00.000Z');
  const moved = moveToDay(new Date(2026, 11, 22, 19, 30), new Date(2026, 11, 25));
  assert.deepEqual([moved.getDate(), moved.getHours(), moved.getMinutes()], [25, 19, 30]);

  const now = new Date(2026, 11, 22, 9, 0);
  assert.equal(suggestedTime(new Date(2026, 11, 21), now), null, 'dia que passou');
  assert.equal(suggestedTime(new Date(2026, 11, 22), now)?.getHours(), 12);
  assert.equal(suggestedTime(new Date(2026, 11, 30), now)?.getHours(), 12);
  assert.equal(suggestedTime(new Date(2026, 11, 22), new Date(2026, 11, 22, 15, 50))?.getHours(), 17, 'pula a hora cheia que está perto demais');
  assert.equal(suggestedTime(new Date(2026, 11, 22), new Date(2026, 11, 22, 23, 10)), null, 'não sobra hora hoje');
});
