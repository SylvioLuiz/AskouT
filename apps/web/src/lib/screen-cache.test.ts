import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { clearScreenCache, readCache, refreshFirstPage, setCacheOwner, setCacheStorageForTests, writeCache } from './screen-cache.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('screen-cache', () => {
  let store = memoryStorage();
  beforeEach(() => {
    store = memoryStorage();
    setCacheStorageForTests(store);
  });

  it('devolve o que foi guardado para a mesma conta', () => {
    setCacheOwner('ana');
    writeCache('home.feed', { items: [1, 2] });
    assert.deepEqual(readCache('home.feed'), { items: [1, 2] });
  });

  it('não mostra o cache de outra conta', () => {
    setCacheOwner('ana');
    writeCache('home.feed', [1]);
    setCacheOwner('bia');
    assert.equal(readCache('home.feed'), undefined);
  });

  it('sem dono (fora da conta), nada é lido nem guardado', () => {
    writeCache('home.feed', [1]);
    assert.equal(readCache('home.feed'), undefined);
  });

  it('sair da conta apaga tudo', () => {
    setCacheOwner('ana');
    writeCache('home.feed', [1]);
    clearScreenCache();
    setCacheOwner('ana');
    assert.equal(readCache('home.feed'), undefined);
  });

  it('com o app reaberto, lê do aparelho a versão menor', async () => {
    setCacheOwner('ana');
    writeCache('home.feed', [1, 2, 3], [1]);
    await new Promise((r) => setTimeout(r, 350));
    const saved = [...store.data.values()][0];
    setCacheStorageForTests(store);
    setCacheOwner('ana');
    assert.ok(saved);
    assert.deepEqual(readCache('home.feed'), [1]);
  });
});

describe('refreshFirstPage', () => {
  const same = (a: number, b: number) => a === b;
  it('troca pela página nova quando a pessoa está no topo', () => {
    assert.deepEqual(refreshFirstPage([1, 2, 3, 4], [9, 1], false, same), [9, 1]);
  });
  it('mantém o que já estava embaixo, sem repetir, quando a pessoa já desceu', () => {
    assert.deepEqual(refreshFirstPage([1, 2, 3, 4], [9, 1], true, same), [9, 1, 2, 3, 4]);
  });
});
