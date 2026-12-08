import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergePastFlashes, pastFlashFileName, videoExtension } from './past-flashes.ts';
import type { PastFlashGroup } from './past-flashes.ts';

const item = (id: string, createdAt = '2026-03-12T22:00:00.000Z') => ({ id, kind: 'IMAGE' as const, caption: null, createdAt });
const group = (eventId: string, ids: string[]): PastFlashGroup => ({ eventId, event: { id: eventId, title: eventId, startsAt: null, endsAt: null, place: null }, items: ids.map((id) => item(id)) });

test('carregar mais: o mesmo evento continua no mesmo grupo e nada se repete', () => {
  const merged = mergePastFlashes([group('a', ['1', '2']), group('b', ['3'])], [group('b', ['3', '4']), group('c', ['5']), group('a', ['6'])]);
  assert.deepEqual(merged.map((g) => [g.eventId, g.items.map((i) => i.id)]), [['a', ['1', '2', '6']], ['b', ['3', '4']], ['c', ['5']]]);
});

test('carregar mais não mexe na lista de antes', () => {
  const before = [group('a', ['1'])];
  mergePastFlashes(before, [group('a', ['2'])]);
  assert.equal(before[0]!.items.length, 1);
});

test('nome do arquivo: evento, dia e número; sem evento, "flash"', () => {
  assert.equal(pastFlashFileName({ event: { id: 'e', title: 'Piquenique', startsAt: null, endsAt: null, place: null } }, item('1'), 1), 'askout Piquenique 12-03-2026 2');
  assert.equal(pastFlashFileName({ event: null }, item('1'), 0), 'askout flash 12-03-2026 1');
});

test('extensão do vídeo', () => {
  assert.equal(videoExtension('video/mp4'), 'mp4');
  assert.equal(videoExtension('video/quicktime; codecs=x'), 'mov');
  assert.equal(videoExtension('video/webm'), 'webm');
});
