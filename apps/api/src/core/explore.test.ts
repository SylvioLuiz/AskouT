import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventKind } from './types.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const HERE = { lat: -23.5505, lng: -46.6333 };
const H = 3_600_000;

type World = ReturnType<typeof makeWorld>;

async function seed(w: World) {
  const near = { id: 'v-near', name: 'Bar do Zé', address: 'Rua A, 1', category: 'bar', lat: HERE.lat + 0.005, lng: HERE.lng, isSample: true };
  const far = { id: 'v-far', name: 'Casa Distante', address: null, category: 'club', lat: HERE.lat - 0.2, lng: HERE.lng, isSample: false };
  await w.places.createVenue(near);
  await w.places.createVenue(far);
  const ev = (id: string, venueId: string, title: string, inH: number, kind: EventKind, isFree: boolean, tags: string[]) =>
    w.places.createEvent({ id, venueId, title, description: null, kind, isFree, imageUrl: null, tags, startsAt: new Date(w.clock.now().getTime() + inH * H), endsAt: new Date(w.clock.now().getTime() + (inH + 2) * H), isSample: true });
  await ev('e1', 'v-near', 'Samba de Raiz', 2, 'SHOW', true, ['samba']);
  await ev('e2', 'v-near', 'Cinema ao Ar Livre', 30, 'CINEMA', false, ['filme']);
  await ev('e3', 'v-far', 'Rock na Estrada', 3, 'SHOW', false, ['rock']);
}

test('sem texto devolve os eventos perto, mais cedo primeiro, com distância', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const v = await w.core.explore.search(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 10 });
  assert.equal(v.mode, 'NEARBY');
  assert.equal(v.located, true);
  assert.deepEqual(v.events.map((e) => e.id), ['e1', 'e2']);
  assert.ok((v.events[0]!.distanceM ?? 0) > 400);
  assert.equal(v.events[0]!.sample, true);
  const wide = await w.core.explore.search(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 50 });
  assert.deepEqual(wide.events.map((e) => e.id), ['e1', 'e3', 'e2']);
  const noPos = await w.core.explore.search(ana!, {});
  assert.equal(noPos.located, false);
  assert.equal(noPos.events.length, 3);
  assert.equal(noPos.events[0]!.distanceM, null);
});

test('filtros de tipo, grátis e período', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const pos = { lat: HERE.lat, lng: HERE.lng, radiusKm: 50 };
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, kind: 'SHOW' })).events.map((e) => e.id), ['e1', 'e3']);
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, free: 'true' })).events.map((e) => e.id), ['e1']);
  const to = new Date(w.clock.now().getTime() + 12 * H).toISOString();
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, to })).events.map((e) => e.id), ['e1', 'e3']);
});

test('busca por # acha eventos e sugere hashtags; por texto acha eventos, locais e pessoas', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana', 'samuel');
  await seed(w);
  const tag = await w.core.explore.search(ana!, { q: '#Sam', radiusKm: 50, lat: HERE.lat, lng: HERE.lng });
  assert.equal(tag.mode, 'TAG');
  assert.deepEqual(tag.events.map((e) => e.id), ['e1']);
  assert.deepEqual(tag.tags, [{ tag: 'samba', count: 1 }]);
  const text = await w.core.explore.search(ana!, { q: 'sam', lat: HERE.lat, lng: HERE.lng });
  assert.equal(text.mode, 'SEARCH');
  assert.deepEqual(text.events.map((e) => e.id), ['e1']);
  assert.ok(text.people.some((p) => p.username === 'samuel'));
  const bar = await w.core.explore.search(ana!, { q: 'ze', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(bar.places.map((p) => [p.source, p.name]), [['ASKOUT', 'Bar do Zé']]);
});

test('lugares de perto entram só com posição, sem repetir os do AskouT, e respeitam fonte indisponível', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  w.placeSource.places = [
    { externalId: 'g1', source: 'GOOGLE', name: 'Bar do Zé', category: 'bar', lat: HERE.lat + 0.005, lng: HERE.lng },
    { externalId: 'g2', source: 'GOOGLE', name: 'Bar Central', category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, rating: 4.5, ratingCount: 120 },
    { externalId: 'o1', source: 'OSM', name: 'Padaria', category: 'bakery', lat: HERE.lat, lng: HERE.lng },
  ];
  const v = await w.core.explore.search(ana!, { q: 'bar', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(v.places.map((p) => [p.source, p.name]), [['ASKOUT', 'Bar do Zé'], ['GOOGLE', 'Bar Central']]);
  assert.equal(v.places[1]!.rating, 4.5);
  const calls = w.placeSource.calls;
  await w.core.explore.search(ana!, { q: 'bar' });
  assert.equal(w.placeSource.calls, calls, 'sem posição não consulta os lugares de perto');
  await w.core.explore.search(ana!, { q: 'bar', lat: HERE.lat, lng: HERE.lng, kind: 'SHOW' });
  assert.equal(w.placeSource.calls, calls, 'com filtro de tipo não mostra lugares');
  w.placeSource.available = false;
  const off = await w.core.explore.search(ana!, { q: 'bar', lat: HERE.lat, lng: HERE.lng });
  assert.equal(off.placesAvailable, false);
  assert.deepEqual(off.places.map((p) => p.source), ['ASKOUT']);
});

test('mapa: locais perto sem texto, do AskouT e de fora, sem repetir; exige posição', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  w.placeSource.places = [
    { externalId: 'g1', source: 'GOOGLE', name: 'Bar do Zé', category: 'bar', lat: HERE.lat + 0.005, lng: HERE.lng },
    { externalId: 'o1', source: 'OSM', name: 'Padaria', category: 'bakery', lat: HERE.lat, lng: HERE.lng },
  ];
  const v = await w.core.explore.mapPlaces(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 10 });
  assert.deepEqual(v.places.map((p) => [p.source, p.name]), [['ASKOUT', 'Bar do Zé'], ['OSM', 'Padaria']]);
  assert.equal(v.placesAvailable, true);
  w.placeSource.available = false;
  const off = await w.core.explore.mapPlaces(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 10 });
  assert.equal(off.placesAvailable, false);
  assert.deepEqual(off.places.map((p) => p.source), ['ASKOUT']);
  await rejectsWith(w.core.explore.mapPlaces(ana!, {}), 'VALIDATION');
});

test('entradas inválidas são recusadas', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  for (const bad of [
    { q: 'x'.repeat(81) }, { q: 'a\u0000b' }, { lat: 1 }, { lat: 91, lng: 0 }, { lat: 'abc', lng: 1 },
    { radiusKm: 0 }, { radiusKm: 201 }, { offset: -1 }, { offset: 'x' }, { offset: 2.5 }, { kind: 'FESTA' }, { from: 'ontem' },
    { from: '2026-10-14T00:00:00Z', to: '2026-10-13T00:00:00Z' }, { from: '2026-10-01T00:00:00Z', to: '2027-01-01T00:00:00Z' },
  ]) {
    await rejectsWith(w.core.explore.search(ana!, bad), 'VALIDATION');
  }
});

test('pessoas bloqueadas não aparecem na busca; evento por id com distância', async () => {
  const w = makeWorld();
  const { ana, samuel } = await w.signUpMany('ana', 'samuel');
  await seed(w);
  await w.core.blocks.block(ana!, samuel!);
  assert.equal((await w.core.explore.search(ana!, { q: 'samuel' })).people.length, 0);
  const e = await w.core.explore.event(ana!, 'e1', { lat: HERE.lat, lng: HERE.lng });
  assert.equal(e.venue.name, 'Bar do Zé');
  assert.ok((e.distanceM ?? 0) > 400);
  assert.equal((await w.core.explore.event(ana!, 'e1')).distanceM, null);
  await rejectsWith(w.core.explore.event(ana!, 'nao-existe'), 'NOT_FOUND');
  await rejectsWith(w.core.explore.event(ana!, 'e1', { lat: 1 }), 'VALIDATION');
});

test('bombando: só eventos acontecendo agora com muita gente confirmada, do mais cheio ao menos', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'pessoa1', 'pessoa2', 'pessoa3', 'pessoa4', 'pessoa5', 'pessoa6');
  const ana = u['ana']!;
  await seed(w);
  const now = w.clock.now().getTime();
  const live = (id: string, venueId: string, title: string, startH: number, endH: number) =>
    w.places.createEvent({ id, venueId, title, description: null, kind: 'NIGHT', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + startH * H), endsAt: new Date(now + endH * H), isSample: false });
  await live('agora-cheio', 'v-near', 'Pagode Lotado', -1, 3);
  await live('agora-vazio', 'v-near', 'Sarau Calmo', -1, 3);
  await live('agora-mais', 'v-far', 'Baile Gigante', -2, 2);
  await live('acabou', 'v-near', 'Já Acabou', -5, -1);
  const going = async (id: string, names: string[]) => { for (const n of names) await w.eventRoom.addGoing({ source: 'PLACE', id }, u[n]!, new Date(now)); };
  await going('agora-cheio', ['pessoa1', 'pessoa2', 'pessoa3', 'pessoa4', 'pessoa5']);
  await going('agora-mais', ['pessoa1', 'pessoa2', 'pessoa3', 'pessoa4', 'pessoa5', 'pessoa6']);
  await going('agora-vazio', ['pessoa1', 'pessoa2']);
  await going('acabou', ['pessoa1', 'pessoa2', 'pessoa3', 'pessoa4', 'pessoa5', 'pessoa6']);
  await going('e1', ['pessoa1', 'pessoa2', 'pessoa3', 'pessoa4', 'pessoa5', 'pessoa6']);
  const all = await w.core.explore.search(ana, { hot: 'true' });
  assert.deepEqual(all.events.map((e) => [e.id, e.goingCount]), [['agora-mais', 6], ['agora-cheio', 5]], 'sem os que acabaram, os que ainda vão começar e os com poucos confirmados');
  const near = await w.core.explore.search(ana, { hot: 'true', lat: HERE.lat, lng: HERE.lng, radiusKm: 10 });
  assert.deepEqual(near.events.map((e) => e.id), ['agora-cheio'], 'respeita o raio');
  const plain = await w.core.explore.search(ana, {});
  assert.equal(plain.events.some((e) => e.goingCount !== undefined), false, 'sem o filtro, não mostra contagem');
});

test('eventos públicos criados por pessoas entram na lista, misturados pela hora; privados, de perfil fechado e sem local perto ficam de fora', async () => {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await seed(w);
  const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
  const at = (h: number) => new Date(w.clock.now().getTime() + h * H).toISOString();
  const pub = await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-near', event: { title: 'Aniversário no bar', startsAt: at(5), kind: 'NIGHT' } });
  await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-near', event: { title: 'Surpresa', startsAt: at(6), private: true } });
  await w.core.posts.create(bia!, { images: [JPEG], placeName: 'Casa da Bia', event: { title: 'Sem local', startsAt: at(7) } });
  await w.core.posts.create(caio!, { images: [JPEG], placeVenueId: 'v-near', event: { title: 'Do Caio', startsAt: at(8) } });
  await w.core.profiles.setPrivacy(caio!, true);

  const v = await w.core.explore.search(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 10 });
  const pubId = (pub as { id: string }).id;
  assert.deepEqual(v.events.map((e) => e.id), ['e1', pubId, 'e2']);
  const item = v.events[1]!;
  assert.equal(item.author?.username, 'bia');
  assert.equal(item.venue.id, 'v-near');
  assert.ok((item.distanceM ?? 0) > 400);
  // Sem posição, o evento sem local também entra.
  assert.ok((await w.core.explore.search(ana!, {})).events.some((e) => e.title === 'Sem local'));
  // Filtros: tipo vale; "grátis" tira os das pessoas; busca por texto acha pelo título.
  assert.deepEqual((await w.core.explore.search(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: 10, kind: 'NIGHT' })).events.map((e) => e.id), [pubId]);
  assert.ok(!(await w.core.explore.search(ana!, { lat: HERE.lat, lng: HERE.lng, free: true })).events.some((e) => e.author));
  assert.ok((await w.core.explore.search(ana!, { q: 'aniversario', lat: HERE.lat, lng: HERE.lng })).events.some((e) => e.id === pubId));
});

test('raio de até 200 km; busca por nome ou #tag ignora o raio e vai achar em qualquer distância', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  // Bar longe (~150 km de quem consulta), como o Kill Beer em Mogi visto de outra cidade.
  await w.places.createVenue({ id: 'v-mogi', name: 'Kill Beer Lab', address: null, category: 'bar', lat: HERE.lat - 1.35, lng: HERE.lng, isSample: false });
  await w.places.createEvent({ id: 'e-mogi', venueId: 'v-mogi', title: 'Especial Subverso', description: null, kind: 'NIGHT', isFree: false, imageUrl: null, tags: ['rock'], startsAt: new Date(w.clock.now().getTime() + 5 * H), endsAt: new Date(w.clock.now().getTime() + 9 * H), isSample: false });
  const here = { lat: HERE.lat, lng: HERE.lng };
  const open = await w.core.explore.search(ana!, here);
  assert.ok(!open.events.some((e) => e.id === 'e-mogi'), 'ao abrir vale o raio padrão de 100 km');
  assert.ok(!(await w.core.explore.search(ana!, { ...here, radiusKm: 100 })).events.some((e) => e.id === 'e-mogi'));
  assert.ok((await w.core.explore.search(ana!, { ...here, radiusKm: 200 })).events.some((e) => e.id === 'e-mogi'), '200 km é aceito e alcança');
  const byName = await w.core.explore.search(ana!, { ...here, q: 'kill beer' });
  assert.deepEqual(byName.events.map((e) => e.id), ['e-mogi'], 'por nome acha mesmo longe');
  assert.deepEqual(byName.places.map((p) => p.name), ['Kill Beer Lab'], 'e o lugar também');
  assert.ok(byName.events[0]!.distanceM !== null, 'mantém a distância para mostrar');
  const byTag = await w.core.explore.search(ana!, { ...here, q: '#rock' });
  assert.deepEqual(byTag.events.map((e) => e.id).sort(), ['e-mogi', 'e3']);
});

test('lista de eventos pagina: hasMore e offset trazem o resto sem repetir; da segunda página só vêm eventos', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await w.places.createVenue({ id: 'v1', name: 'Bar Muitos', address: null, category: 'bar', lat: HERE.lat, lng: HERE.lng, isSample: false });
  for (let i = 0; i < 95; i++) {
    await w.places.createEvent({ id: `m${String(i).padStart(3, '0')}`, venueId: 'v1', title: `Festa ${i}`, description: null, kind: 'NIGHT', isFree: false, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + (i + 1) * H), endsAt: new Date(w.clock.now().getTime() + (i + 3) * H), isSample: false });
  }
  const q = { q: 'festa' };
  const p1 = await w.core.explore.search(ana!, q);
  assert.equal(p1.events.length, 40);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.offset, 0);
  assert.deepEqual(p1.places.map((p) => p.name), ['Bar Muitos'].filter(() => false), 'o nome do lugar não casa com "festa"');
  const p2 = await w.core.explore.search(ana!, { ...q, offset: 40 });
  assert.equal(p2.events.length, 40);
  assert.equal(p2.hasMore, true);
  assert.deepEqual([p2.places.length, p2.people.length, p2.tags.length], [0, 0, 0]);
  const p3 = await w.core.explore.search(ana!, { ...q, offset: 80 });
  assert.equal(p3.events.length, 15);
  assert.equal(p3.hasMore, false);
  const ids = [...p1.events, ...p2.events, ...p3.events].map((e) => e.id);
  assert.equal(new Set(ids).size, 95, 'nenhum repetido');
  assert.deepEqual(ids, [...ids].sort(), 'em ordem de hora');
});

test('busca por nome no Explorar acha o bar pequeno que a busca por perto não traz (cai no Google)', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  w.placeSource.places = [];
  w.placeSource.premiumSearch = true;
  w.placeSource.premiumOnly = [{ externalId: 'gbux', source: 'GOOGLE', name: 'Buxixo Bar', category: 'bar', lat: HERE.lat + 0.02, lng: HERE.lng }];
  const v = await w.core.explore.search(ana!, { q: 'buxixo', lat: HERE.lat, lng: HERE.lng, radiusKm: 30 });
  assert.deepEqual(v.places.map((p) => [p.source, p.name]), [['GOOGLE', 'Buxixo Bar']]);
});

test('visitante (site público) não gasta o Google sozinho na busca do Explorar', async () => {
  const w = makeWorld();
  await seed(w);
  w.placeSource.places = [];
  w.placeSource.premiumSearch = true;
  w.placeSource.premiumOnly = [{ externalId: 'gbux', source: 'GOOGLE', name: 'Buxixo Bar', category: 'bar', lat: HERE.lat + 0.02, lng: HERE.lng }];
  const v = await w.core.publicReads.search({ q: 'buxixo', lat: HERE.lat, lng: HERE.lng, radiusKm: 30 });
  assert.equal(w.placeSource.premiumCalls, 0);
  assert.deepEqual(v.places, []);
});

test('sem posição, a busca por nome ainda procura no OpenStreetMap', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  w.placeSource.searchable = [{ externalId: 'node/1', source: 'OSM', name: 'Boteco Saideira', category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, address: 'Rua B, 2' }];
  const v = await w.core.explore.search(ana!, { q: 'saideira' });
  assert.deepEqual(v.places.map((p) => [p.source, p.name, p.distanceM]), [['OSM', 'Boteco Saideira', null]]);
  assert.equal(w.placeSource.calls, 0, 'a busca por perto precisa de posição');
});

test('busca de locais aceita erro de digitação no banco do AskouT', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  await w.places.createVenue({ id: 'v-bux', name: 'Buxixo Bar', address: null, category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'v-joao', name: 'Bar do João', address: null, category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, isSample: false });
  const names = async (q: string) => (await w.core.explore.search(ana!, { q, lat: HERE.lat, lng: HERE.lng })).places.filter((p) => p.source === 'ASKOUT').map((p) => p.name);
  assert.deepEqual(await names('buxicho'), ['Buxixo Bar'], 'uma letra trocada');
  assert.deepEqual(await names('buxxixo'), ['Buxixo Bar'], 'uma letra a mais');
  assert.deepEqual(await names('bar do jaoo'), ['Bar do João'], 'duas letras invertidas, sem acento');
  assert.deepEqual(await names('xyzw'), [], 'texto curto não vale como erro');
  // Quem contém o texto vem antes de quem só chegou perto.
  await w.places.createVenue({ id: 'v-bux2', name: 'Buxicho Lounge', address: null, category: 'bar', lat: HERE.lat + 0.05, lng: HERE.lng, isSample: false });
  assert.deepEqual(await names('buxicho'), ['Buxicho Lounge', 'Buxixo Bar']);
});

test('Explorar: lugar de fora com erro de digitação ou cidade junto ainda aparece; "Procurar no Google" força a busca paga', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  w.placeSource.places = [];
  w.placeSource.searchable = [{ externalId: 'node/9', source: 'OSM', name: 'Bar Brahma', category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, address: 'Av. São João, 677 - Centro - São Paulo' }];
  w.placeSource.premiumSearch = true;
  w.placeSource.premiumOnly = [{ externalId: 'gb', source: 'GOOGLE', name: 'Bar Brahma Granja Viana', category: 'bar', lat: HERE.lat + 0.2, lng: HERE.lng }];
  const plain = await w.core.explore.search(ana!, { q: 'bar brahma', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(plain.places.map((p) => p.name), ['Bar Brahma'], 'achou perto no OSM: não gasta o Google');
  assert.equal(w.placeSource.premiumCalls, 0);
  assert.equal(plain.canSearchGoogle, true);
  const forced = await w.core.explore.search(ana!, { q: 'bar brahma', lat: HERE.lat, lng: HERE.lng, google: '1' });
  assert.equal(w.placeSource.premiumCalls, 1);
  assert.deepEqual(forced.places.map((p) => p.name), ['Bar Brahma', 'Bar Brahma Granja Viana']);
  assert.equal(forced.canSearchGoogle, false, 'já procurou no Google');
});

test('"Veja mais": só eventos que não acabaram, sem limite de data, os mais perto primeiro, também dos locais seguidos', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const ev = (id: string, venueId: string, startsInH: number, durH: number) =>
    w.places.createEvent({ id, venueId, title: id, description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + startsInH * H), endsAt: new Date(w.clock.now().getTime() + (startsInH + durH) * H), isSample: false });
  await ev('past', 'v-near', -10, 2); // já acabou
  await ev('now', 'v-far', -1, 3); // acontecendo agora, longe
  await ev('year', 'v-near', 24 * 300, 2); // daqui a quase um ano, perto
  const seen = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.equal(seen.located, true);
  const ids = seen.events.map((e) => e.id);
  assert.ok(!ids.includes('past'));
  // perto (faixa 0) pela nota do evento (data próxima pesa), depois o que está nas faixas mais longe; o que ainda vai começar vem antes do que já começou
  assert.deepEqual(ids, ['e1', 'e2', 'year', 'e3', 'now']);
  // sem posição: pela nota do evento (data próxima, gostos, rotação)
  const nopos = await w.core.explore.discover(ana!, {});
  assert.equal(nopos.located, false);
  assert.deepEqual(nopos.events.map((e) => e.id), ['e3', 'e1', 'e2', 'now', 'year']);
  // a contagem recomeça de hoje: os eventos dos locais seguidos também entram
  await w.core.venues.follow(ana!, 'v-near');
  assert.deepEqual((await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng })).events.map((e) => e.id), ['e1', 'e2', 'year', 'e3', 'now']);
});

test('"Veja mais" com sort=recent: do publicado mais recente ao mais antigo, com a data de publicação', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const ev = (id: string, startsInH: number, publishedHAgo: number) =>
    w.places.createEvent({ id, venueId: 'v-near', title: id, description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + startsInH * H), endsAt: new Date(w.clock.now().getTime() + (startsInH + 2) * H), isSample: false, createdAt: new Date(w.clock.now().getTime() - publishedHAgo * H) });
  await ev('velho', 1, 48);
  await ev('novo', 300, 1);
  await ev('meio', 5, 10);
  const r = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, sort: 'recent' });
  const ids = r.events.map((e) => e.id).filter((id) => ['velho', 'novo', 'meio'].includes(id));
  assert.deepEqual(ids, ['novo', 'meio', 'velho']);
  assert.equal(r.events.find((e) => e.id === 'novo')?.publishedAt, new Date(w.clock.now().getTime() - H).toISOString());
});

test('"Veja mais" com raio (ícone de localização da Home): só o que está dentro do raio, em volta do centro escolhido', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const all = (await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng })).events.map((e) => e.id);
  const near = (await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: '10' })).events.map((e) => e.id);
  assert.ok(all.includes('e3'), 'sem raio, o longe (~22 km) aparece');
  assert.ok(!near.includes('e3'), 'com 10 km, o longe sai');
  assert.ok(near.includes('e1'));
  await rejectsWith(w.core.explore.discover(ana!, { radiusKm: '10' }), 'VALIDATION');
  await rejectsWith(w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, radiusKm: '0' }), 'VALIDATION');
});

test('"Para você" de locais: perto primeiro, sem os que a pessoa já segue nem os de teste', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await w.places.createVenue({ id: 'm1', name: 'Bar Mogi 1', address: 'Rua M, 1', category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'm2', name: 'Bar Mogi 2', address: null, category: 'bar', lat: HERE.lat + 0.02, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'sp', name: 'Bar Longe', address: null, category: 'bar', lat: HERE.lat - 5, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'ts', name: 'Bar de Teste', address: null, category: 'bar', lat: HERE.lat, lng: HERE.lng, isSample: true });
  await w.core.venues.follow(ana!, 'm1');
  const r = await w.core.explore.suggestedVenues(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.equal(r.located, true);
  assert.deepEqual(r.venues.map((v) => v.id), ['m2', 'sp']);
  const noPos = await w.core.explore.suggestedVenues(ana!, {});
  assert.equal(noPos.located, false);
  assert.ok(!noPos.venues.some((v) => v.id === 'm1' || v.id === 'ts'));
});

test('"Veja mais" traz todos os eventos (não corta em 15 por página) e evento sem imagem usa a capa do local', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await w.places.createVenue({ id: 'cv', name: 'Bar com Capa', address: null, category: 'bar', lat: HERE.lat, lng: HERE.lng, isSample: false, coverUrl: '/venues/cv/cover?v=1' });
  for (let i = 0; i < 40; i += 1) {
    await w.places.createEvent({ id: `x${i}`, venueId: 'cv', title: `Evento ${i}`, description: null, kind: 'SHOW', isFree: false, imageUrl: i === 1 ? 'https://x.test/a.jpg' : null, tags: [], startsAt: new Date(w.clock.now().getTime() + (i + 1) * H), endsAt: new Date(w.clock.now().getTime() + (i + 3) * H), isSample: false });
  }
  const p1 = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.equal(p1.events.length, 15);
  assert.equal(p1.hasMore, true);
  const p3 = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, offset: 30 });
  assert.equal(p3.events.length, 10);
  assert.equal(p3.hasMore, false);
  const all = [...p1.events, ...(await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, offset: 15 })).events, ...p3.events];
  assert.equal(all.find((e) => e.id === 'x0')!.imageUrl, '/venues/cv/cover?v=1');
  assert.equal(all.find((e) => e.id === 'x1')!.imageUrl, 'https://x.test/a.jpg');
});

test('"Para você" de locais: com capa antes, e perto sem capa antes de longe com capa', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  const v = (id: string, dLat: number, coverUrl: string | null) => w.places.createVenue({ id, name: id, address: null, category: 'bar', lat: HERE.lat + dLat, lng: HERE.lng, isSample: false, coverUrl });
  await v('perto-sem', 0.01, null);
  await v('perto-com', 0.02, '/venues/perto-com/cover?v=1');
  await v('medio-com', 0.2, '/venues/medio-com/cover?v=1');
  const r = await w.core.explore.suggestedVenues(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(r.venues.map((x) => x.id), ['perto-com', 'perto-sem', 'medio-com']);
});

test('"Veja mais" põe primeiro os eventos dos tipos escolhidos e os outros depois; others=hide esconde', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const all = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(all.events.map((e) => e.id), ['e1', 'e2', 'e3']);
  // Gosta de baladas: o local "club" (e3) vem antes dos eventos do bar e do cinema, que seguem na ordem de antes.
  await w.core.auth.setTastes({ userId: ana! } as never, ['NIGHT']);
  const night = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(night.events.map((e) => e.id), ['e3', 'e1', 'e2']);
  const hidden = await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, others: 'hide' });
  assert.deepEqual(hidden.events.map((e) => e.id), ['e3']);
  // Quem marcou todos os tipos vê tudo igual a quem não marcou nenhum.
  const every = (await w.core.tastes.list()).map((t) => t.id);
  await w.core.auth.setTastes({ userId: ana! } as never, every);
  assert.deepEqual((await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng, others: 'hide' })).events.map((e) => e.id), ['e1', 'e2', 'e3']);
});

test('buscar uma palavra de tipo ("balada") traz também os locais com esse tipo cadastrado, depois os que têm a palavra no nome', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  const venue = (id: string, name: string, category: string | null) => w.places.createVenue({ id, name, address: null, category, lat: HERE.lat, lng: HERE.lng, isSample: false });
  await venue('v1', 'Sampa Club', 'Balada');
  await venue('v2', 'Balada do Zé', 'Bar');
  await venue('v3', 'Pista Neon', 'night_club');
  await venue('v4', 'Padaria Boa', 'Padaria');
  const v = await w.core.explore.search(ana!, { q: 'balada', lat: HERE.lat, lng: HERE.lng });
  const names = v.places.filter((p) => p.source === 'ASKOUT').map((p) => p.name);
  assert.equal(names[0], 'Balada do Zé');
  assert.deepEqual([...names].sort(), ['Balada do Zé', 'Pista Neon', 'Sampa Club']);
  // Texto curto não puxa tipo.
  const short = await w.core.explore.search(ana!, { q: 'ba', lat: HERE.lat, lng: HERE.lng });
  assert.ok(!short.places.some((p) => p.name === 'Pista Neon'));
});

test('"balada" traz todos os locais do tipo (não só os 15 mais perto), em vez de cortar cedo', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  for (let i = 0; i < 40; i++) await w.places.createVenue({ id: `b${i}`, name: `Casa ${i}`, address: null, category: i % 2 ? 'Balada' : 'night_club', lat: HERE.lat + i * 0.001, lng: HERE.lng, isSample: false });
  const far = { id: 'tokyo', name: 'Tokyo 東京', address: null, category: 'Balada', lat: HERE.lat + 0.3, lng: HERE.lng, isSample: false };
  await w.places.createVenue(far);
  const v = await w.core.explore.search(ana!, { q: 'balada', lat: HERE.lat, lng: HERE.lng });
  const names = v.places.map((p) => p.name);
  assert.equal(names.length, 41);
  assert.ok(names.includes('Tokyo 东京'.replace('东', '東')));
});

test('buscar uma palavra de tipo ("balada") traz também os eventos dos locais com esse tipo, mesmo sem a palavra no título', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await w.places.createVenue({ id: 'v1', name: 'Sampa Club', address: null, category: 'Balada', lat: HERE.lat, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'v2', name: 'Padaria Boa', address: null, category: 'Padaria', lat: HERE.lat, lng: HERE.lng, isSample: false });
  const at = (h: number) => new Date(w.clock.now().getTime() + h * H);
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Sexta Eletrônica', description: null, kind: 'NIGHT', isFree: false, imageUrl: null, tags: [], startsAt: at(5), endsAt: at(9), isSample: false });
  await w.places.createEvent({ id: 'e2', venueId: 'v2', title: 'Café da manhã', description: null, kind: 'OTHER', isFree: false, imageUrl: null, tags: [], startsAt: at(5), endsAt: at(9), isSample: false });
  const v = await w.core.explore.search(ana!, { q: 'balada', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(v.events.map((e) => e.id), ['e1']);
});

test('Início: eventos criados por amigos vêm no topo, antes dos de locais; quem não é amigo, privado e o que acabou ficam de fora', async () => {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await seed(w);
  const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
  const at = (h: number) => new Date(w.clock.now().getTime() + h * H).toISOString();
  // Bia é amiga (seguem uma à outra); Caio só é seguido pela Ana.
  await w.core.follows.follow(ana!, bia!);
  await w.core.follows.follow(bia!, ana!);
  await w.core.follows.follow(ana!, caio!);
  const later = (await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-far', event: { title: 'Aniversário da Bia', startsAt: at(50) } })) as { id: string };
  const soon = (await w.core.posts.create(bia!, { images: [JPEG], placeName: 'Casa da Bia', event: { title: 'Churrasco', startsAt: at(10) } })) as { id: string };
  await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-near', event: { title: 'Surpresa', startsAt: at(6), private: true } });
  const fromCaio = (await w.core.posts.create(caio!, { images: [JPEG], placeVenueId: 'v-near', event: { title: 'Do Caio', startsAt: at(4) } })) as { id: string };

  const top = await w.core.explore.friendsEvents(ana!);
  assert.deepEqual(top.events.map((e) => e.id), [soon.id, later.id], 'só da amiga, públicos, os que começam antes primeiro');
  assert.equal(top.events[0]!.author?.username, 'bia');
  assert.equal(top.events[1]!.venue.id, 'v-far');
  assert.deepEqual((await w.core.explore.friendsEvents(caio!)).events, [], 'sem amigos, lista vazia');

  // "Veja mais": os dos amigos vêm antes dos de locais, mesmo mais longe e mais tarde (com posição, o sem local fica de fora).
  const seen = (await w.core.explore.discover(ana!, { lat: HERE.lat, lng: HERE.lng })).events.map((e) => e.id);
  assert.equal(seen[0], later.id);
  assert.deepEqual((await w.core.explore.discover(ana!, {})).events.slice(0, 2).map((e) => e.id), [soon.id, later.id]);
  assert.ok(seen.indexOf(fromCaio.id) > 1, 'quem não é amigo não sobe para o topo');

  // Depois que acaba, sai do topo.
  w.clock.tick(30 * H);
  assert.deepEqual((await w.core.explore.friendsEvents(ana!)).events.map((e) => e.id), [later.id]);
});

test('eventos de pessoas aparecem em todas as páginas, cada um uma vez, na página do seu horário', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await w.places.createVenue({ id: 'v-pag', name: 'Bar da Página', address: null, category: 'bar', lat: HERE.lat, lng: HERE.lng, isSample: false });
  const start = (h: number) => new Date(w.clock.now().getTime() + h * H);
  // 50 eventos do local, um por hora: a primeira página leva 40 e a segunda, 10.
  for (let i = 0; i < 50; i++) {
    await w.places.createEvent({ id: `pag-${String(i).padStart(2, '0')}`, venueId: 'v-pag', title: `Noite ${i}`, description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: start(i + 1), endsAt: start(i + 1.5), isSample: false });
  }
  const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
  const early = (await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-pag', event: { title: 'Cedo', startsAt: start(2.2).toISOString() } })) as { id: string };
  const late = (await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-pag', event: { title: 'Tarde', startsAt: start(45.2).toISOString() } })) as { id: string };
  const here = { lat: HERE.lat, lng: HERE.lng };
  const p1 = await w.core.explore.search(ana!, here);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.events.filter((e) => !e.author).length, 40);
  assert.ok(p1.events.some((e) => e.id === early.id), 'o cedo fica na primeira página');
  assert.ok(!p1.events.some((e) => e.id === late.id), 'o tarde fica para a página dele');
  const p2 = await w.core.explore.search(ana!, { ...here, offset: 40 });
  assert.ok(p2.events.some((e) => e.id === late.id), 'o tarde aparece na segunda página');
  assert.ok(!p2.events.some((e) => e.id === early.id), 'sem repetir o da primeira');
});

test('busca por palavras soltas: cada palavra no título, no local ou no endereço; o que combina no nome vem primeiro', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await w.places.createVenue({ id: 'v-pin', name: 'Bar Cantareira', address: 'Rua dos Pinheiros, 200', category: 'bar', lat: HERE.lat + 0.01, lng: HERE.lng, isSample: false });
  await w.places.createVenue({ id: 'v-vm', name: 'Casa da Vila', address: 'Vila Mariana', category: 'bar', lat: HERE.lat, lng: HERE.lng + 0.01, isSample: false });
  const ev = (id: string, venueId: string, title: string, inH: number, tags: string[] = []) =>
    w.places.createEvent({ id, venueId, title, description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags, startsAt: new Date(w.clock.now().getTime() + inH * H), endsAt: new Date(w.clock.now().getTime() + (inH + 2) * H), isSample: false });
  await ev('s-pin', 'v-pin', 'Roda de Samba', 50);
  await ev('s-vm', 'v-vm', 'Samba da Vila', 60);
  await ev('j-pin', 'v-pin', 'Jazz no Bar', 5);
  await ev('t-pin', 'v-pin', 'Noite de Choro', 3, ['samba']);
  const pos = { lat: HERE.lat, lng: HERE.lng };
  // "samba pinheiros": antes era a frase inteira no nome e não achava nada.
  const both = await w.core.explore.search(ana!, { ...pos, q: 'samba em pinheiros' });
  assert.deepEqual(both.events.map((e) => e.id).sort(), ['s-pin', 't-pin']);
  // Relevância: "samba" no título antes da # e do bar que só entra pelo tipo (mesmo começando antes).
  const samba = await w.core.explore.search(ana!, { ...pos, q: 'samba' });
  assert.deepEqual(samba.events.map((e) => e.id), ['s-pin', 's-vm', 't-pin', 'j-pin']);
});

test('"Buscar nesta área": texto com area respeita o raio; sem area procura em qualquer distância', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const anywhere = await w.core.explore.search(ana!, { q: 'show', lat: HERE.lat, lng: HERE.lng, radiusKm: 5 });
  assert.deepEqual(anywhere.events.map((e) => e.id).sort(), ['e1', 'e3']);
  const inArea = await w.core.explore.search(ana!, { q: 'show', lat: HERE.lat, lng: HERE.lng, radiusKm: 5, area: 'true' });
  assert.deepEqual(inArea.events.map((e) => e.id), ['e1']);
});

test('busca pelo nome acha o evento fora do raio ("Perto de mim", outra cidade); o resto do texto continua no raio', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await seed(w);
  const pos = { lat: HERE.lat, lng: HERE.lng, radiusKm: 5, area: 'true' };
  // "Rock na Estrada" fica a ~22 km: pelo nome aparece mesmo com raio de 5 km; pelo tipo ("show") não.
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, q: 'estrada' })).events.map((e) => e.id), ['e3']);
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, q: 'show' })).events.map((e) => e.id), ['e1']);
  // Evento de pessoa longe ou sem local também aparece pelo nome; privado continua de fora.
  const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
  const at = (h: number) => new Date(w.clock.now().getTime() + h * H).toISOString();
  await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-far', event: { title: 'Show da Fresno', startsAt: at(5) } });
  await w.core.posts.create(bia!, { images: [JPEG], placeName: 'Casa da Bia', event: { title: 'Fresno acústico', startsAt: at(6) } });
  await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v-far', event: { title: 'Fresno secreto', startsAt: at(7), private: true } });
  const fresno = await w.core.explore.search(ana!, { ...pos, q: 'fresno' });
  assert.deepEqual(fresno.events.map((e) => e.title).sort(), ['Fresno acústico', 'Show da Fresno']);
  // Sem o nome no título (só no local), o raio vale.
  assert.equal((await w.core.explore.search(ana!, { ...pos, q: 'casa da bia' })).events.length, 0);
});

test('busca pelo nome sem período escolhido acha o evento depois dos 30 dias; com data escolhida, não', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const D = 24 * H;
  const now = w.clock.now().getTime();
  await w.places.createEvent({ id: 'fresno', venueId: 'v-far', title: 'Fresno – Carta de Adeus', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + 35 * D), endsAt: new Date(now + 35 * D + 3 * H), isSample: false });
  await w.places.createEvent({ id: 'longe-tipo', venueId: 'v-near', title: 'Noite qualquer', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + 40 * D), endsAt: new Date(now + 40 * D + 3 * H), isSample: false });
  const pos = { lat: HERE.lat, lng: HERE.lng, radiusKm: 5, area: 'true' };
  const any = { from: new Date(now).toISOString(), to: new Date(now + 30 * D).toISOString() };
  // App novo manda anyDate; o antigo manda só "agora até daqui a 30 dias", que vale igual.
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, ...any, anyDate: 'true', q: 'fresno' })).events.map((e) => e.id), ['fresno']);
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, ...any, q: 'fresno' })).events.map((e) => e.id), ['fresno']);
  assert.deepEqual((await w.core.explore.search(ana!, { q: 'carta de adeus' })).events.map((e) => e.id), ['fresno']);
  // Só pelo tipo ("show"), o período continua valendo.
  assert.ok(!(await w.core.explore.search(ana!, { ...pos, ...any, anyDate: 'true', q: 'show' })).events.some((e) => e.id === 'longe-tipo'));
  // Data escolhida ("Esta semana"): o nome não passa por cima.
  assert.equal((await w.core.explore.search(ana!, { ...pos, from: new Date(now).toISOString(), to: new Date(now + 7 * D).toISOString(), q: 'fresno' })).events.length, 0);
});

test('busca sem acento e sem maiúscula acha com acento (e o contrário), também com o acento separado', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await seed(w);
  const now = w.clock.now().getTime();
  // "Mística" com o acento como caractere à parte (texto colado do Instagram/iPhone).
  await w.places.createEvent({ id: 'feira', venueId: 'v-near', title: 'Feira Mi\u0301stica', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + 4 * H), endsAt: new Date(now + 8 * H), isSample: false });
  await w.places.createEvent({ id: 'feira2', venueId: 'v-near', title: 'FEIRA MÍSTICA DE VERÃO', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + 5 * H), endsAt: new Date(now + 8 * H), isSample: false });
  const pos = { lat: HERE.lat, lng: HERE.lng };
  for (const q of ['feira mistica', 'Feira Mística', 'FEIRA MISTICA', 'mística']) {
    assert.deepEqual((await w.core.explore.search(ana!, { ...pos, q })).events.map((e) => e.id).sort(), ['feira', 'feira2'], q);
  }
  assert.deepEqual((await w.core.explore.search(ana!, { ...pos, q: 'verao' })).events.map((e) => e.id), ['feira2']);
});

test('sugestões enquanto digita: locais, eventos, # e pessoas, poucas de cada', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana', 'samuel');
  await seed(w);
  const s = await w.core.explore.suggest(ana!, { q: 'sam', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(s.events.map((e) => e.id), ['e1']);
  assert.equal(s.events[0]!.venueName, 'Bar do Zé');
  assert.deepEqual(s.tags, [{ tag: 'samba', count: 1 }]);
  assert.deepEqual(s.people.map((p) => p.username), ['samuel']);
  const bar = await w.core.explore.suggest(ana!, { q: 'bar do', lat: HERE.lat, lng: HERE.lng });
  assert.deepEqual(bar.venues.map((v) => v.id), ['v-near']);
  assert.deepEqual((await w.core.explore.suggest(ana!, { q: 's' })).events, []);
});
