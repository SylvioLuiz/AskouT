import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PexelsImageSource } from '../infra/pexels/pexels-image-source.ts';
import { FakeWebImageSource } from './testing/in-memory.ts';
import { makeWorld } from './testing/world.ts';

test('busca de fotos na web: desligada sem a chave; com ela, busca, idioma, páginas e download', async () => {
  const off = makeWorld();
  assert.equal(off.core.webImages.enabled, false);
  assert.deepEqual(await off.core.webImages.search({ q: 'festa' }), { enabled: false, items: [], nextPage: null });
  await assert.rejects(off.core.webImages.file('101'), (e: unknown) => (e as { code?: string }).code === 'NOT_FOUND');

  const source = new FakeWebImageSource();
  const w = makeWorld({ webImages: source });
  assert.equal(w.core.webImages.enabled, true);
  // Sem termo: lista vazia e nem pergunta ao Pexels.
  assert.deepEqual(await w.core.webImages.search({ q: '   ' }), { enabled: true, items: [], nextPage: null });
  assert.equal(source.calls.length, 0);

  const found = await w.core.webImages.search({ q: ' praia ', lang: 'en' });
  assert.deepEqual(found.items.map((i) => i.id), ['101']);
  assert.equal(found.nextPage, 2);
  assert.deepEqual(source.calls[0], { q: 'praia', page: 1, perPage: 24, locale: 'en-US' });

  await w.core.webImages.search({ q: 'x'.repeat(200), page: '999', lang: 'fr' });
  assert.equal(source.calls[1]!.q.length, 60);
  assert.equal(source.calls[1]!.page, 20);
  assert.equal(source.calls[1]!.locale, 'pt-BR');

  const file = await w.core.webImages.file('101');
  assert.equal(file.mime, 'image/jpeg');
  for (const bad of ['202', 'abc', '../etc', '', undefined, '1'.repeat(20)]) {
    await assert.rejects(w.core.webImages.file(bad), (e: unknown) => (e as { code?: string }).code === 'NOT_FOUND', String(bad));
  }
});

test('PexelsImageSource: chave no cabeçalho, só fotos de images.pexels.com, guarda a busca e nunca lança', async () => {
  const calls: { url: string; auth: string | undefined }[] = [];
  const photo = (id: unknown, medium: string) => ({ id, width: 1920, height: 1080, url: `https://www.pexels.com/photo/x-${String(id)}/`, alt: 'Festa', photographer: 'Ana', src: { medium, large2x: `https://images.pexels.com/photos/${String(id)}/big.jpeg` } });
  const fetchFn = (async (u: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url: u, auth: init?.headers?.['Authorization'] });
    return { ok: true, json: async () => ({ photos: [photo(7, 'https://images.pexels.com/photos/7/m.jpeg'), photo(8, 'https://evil.com/m.jpeg'), photo('nope', 'https://images.pexels.com/x.jpeg'), null], next_page: 'https://api.pexels.com/v1/search?page=2' }) };
  }) as unknown as typeof fetch;
  const source = new PexelsImageSource({ apiKey: 'k3y', fetchFn });
  const page = await source.search('festa', { page: 1, perPage: 24, locale: 'pt-BR' });
  assert.deepEqual(page, { items: [{ id: '7', thumb: 'https://images.pexels.com/photos/7/m.jpeg', width: 1920, height: 1080, alt: 'Festa', author: 'Ana', pageUrl: 'https://www.pexels.com/photo/x-7/' }], nextPage: 2 });
  const u = new URL(calls[0]!.url);
  assert.deepEqual([u.pathname, u.searchParams.get('query'), u.searchParams.get('locale'), calls[0]!.auth], ['/v1/search', 'festa', 'pt-BR', 'k3y']);
  assert.equal(u.searchParams.get('api_key'), null);
  // Mesma busca de novo: vem do cache.
  await source.search('festa', { page: 1, perPage: 24, locale: 'pt-BR' });
  assert.equal(calls.length, 1);

  const broken = new PexelsImageSource({ apiKey: 'k', fetchFn: (async () => { throw new Error('rede'); }) as unknown as typeof fetch });
  assert.deepEqual(await broken.search('x', { page: 1, perPage: 24, locale: 'pt-BR' }), { items: [], nextPage: null });
  assert.equal(await broken.download('7'), undefined);
});

test('PexelsImageSource: download pelo id, só de images.pexels.com e só imagem', async () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1]);
  const make = (src: string, type = 'image/jpeg') => {
    const seen: string[] = [];
    const fetchFn = (async (u: string) => {
      seen.push(u);
      if (u.includes('/v1/photos/')) return { ok: true, json: async () => ({ id: 7, src: { large2x: src } }) };
      return { ok: true, headers: new Headers({ 'content-type': type, 'content-length': String(bytes.length) }), arrayBuffer: async () => bytes.buffer };
    }) as unknown as typeof fetch;
    return { source: new PexelsImageSource({ apiKey: 'k', fetchFn }), seen };
  };
  const good = make('https://images.pexels.com/photos/7/big.jpeg?w=1880');
  const got = await good.source.download('7');
  assert.equal(got?.mime, 'image/jpeg');
  assert.deepEqual(Array.from(got!.data), Array.from(bytes));
  assert.deepEqual(good.seen, ['https://api.pexels.com/v1/photos/7', 'https://images.pexels.com/photos/7/big.jpeg?w=1880']);

  const evil = make('https://evil.com/big.jpeg');
  assert.equal(await evil.source.download('7'), undefined);
  assert.equal(evil.seen.length, 1);
  assert.equal(await make('https://images.pexels.com/photos/7/big.jpeg', 'text/html').source.download('7'), undefined);
  const injected = make('https://images.pexels.com/x.jpeg');
  assert.equal(await injected.source.download('7/../../x'), undefined);
  assert.equal(injected.seen.length, 0);
});
