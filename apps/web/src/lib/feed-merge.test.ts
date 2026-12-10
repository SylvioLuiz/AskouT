import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeByDate, publishedTime } from './feed-merge.ts';

const side = (items: number[], hasMore: boolean) => ({ items, hasMore, at: (n: number) => n });
const flat = (r: ReturnType<typeof mergeByDate<number, number>>) => r.items.map((m) => `${m.kind[0]}${m.item}`);

describe('mergeByDate', () => {
  it('intercala pela data de publicação quando as duas listas acabaram', () => {
    assert.deepEqual(flat(mergeByDate(side([90, 70, 50], false), side([80, 60, 10], false))), ['p90', 'e80', 'p70', 'e60', 'p50', 'e10']);
  });

  it('segura o que é mais antigo que o fim carregado de uma lista que ainda tem mais', () => {
    const r = mergeByDate(side([90, 70, 50], true), side([80, 60, 10], false));
    assert.deepEqual(flat(r), ['p90', 'e80', 'p70', 'e60', 'p50']);
    assert.equal(r.next, 'posts');
  });

  it('pede a página da lista que parou mais no alto', () => {
    const r = mergeByDate(side([90, 40], true), side([80, 60], true));
    assert.deepEqual(flat(r), ['p90', 'e80', 'e60']);
    assert.equal(r.next, 'extras');
  });

  it('o que já estava na tela não muda de lugar quando chega a próxima página', () => {
    const before = flat(mergeByDate(side([90, 70, 50], true), side([80, 60], true)));
    const after = flat(mergeByDate(side([90, 70, 50, 30, 20], true), side([80, 60, 55, 25], true)));
    assert.deepEqual(after.slice(0, before.length), before);
  });

  it('não mostra nada de uma lista que ainda não carregou a primeira página', () => {
    assert.deepEqual(flat(mergeByDate(side([90], false), side([], true))), []);
  });

  it('sem mais nada para carregar, next é null', () => {
    assert.equal(mergeByDate(side([], false), side([], false)).next, null);
  });
});

describe('publishedTime', () => {
  it('lê ISO e, sem data, usa agora', () => {
    assert.equal(publishedTime('2026-01-01T00:00:00.000Z'), Date.UTC(2026, 0, 1));
    assert.equal(publishedTime(undefined, 5), 5);
  });
});
