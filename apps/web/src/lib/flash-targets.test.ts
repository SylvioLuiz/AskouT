import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { liveFlashTargets } from './flash-targets.ts';
import type { GoingEvent } from './types.ts';

const ev = (id: string, startsAt: string, endsAt: string): GoingEvent => ({ id, source: 'USER', title: id, startsAt, endsAt, venueName: null });
const now = Date.parse('2026-12-21T22:00:00Z');

describe('liveFlashTargets', () => {
  it('fica só com os eventos acontecendo agora, do que começou primeiro', () => {
    const items = [
      ev('depois', '2026-12-21T23:00:00Z', '2026-12-22T03:00:00Z'),
      ev('b', '2026-12-21T21:30:00Z', '2026-12-22T02:00:00Z'),
      ev('acabou', '2026-12-21T18:00:00Z', '2026-12-21T22:00:00Z'),
      ev('a', '2026-12-21T20:00:00Z', '2026-12-22T01:00:00Z'),
    ];
    assert.deepEqual(liveFlashTargets(items, now).map((e) => e.id), ['a', 'b']);
  });

  it('começando agora já conta; data inválida não', () => {
    const items = [ev('agora', '2026-12-21T22:00:00Z', '2026-12-22T02:00:00Z'), ev('ruim', 'x', '2026-12-22T02:00:00Z')];
    assert.deepEqual(liveFlashTargets(items, now).map((e) => e.id), ['agora']);
  });
});
