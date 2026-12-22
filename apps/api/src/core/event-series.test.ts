import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupSeries, seriesKey, seriesTitle } from './event-series.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const DAY = 24 * H;
const HERE = { lat: -23.55, lng: -46.63 };
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;

type World = ReturnType<typeof makeWorld>;

async function venue(w: World, id: string) {
  await w.places.createVenue({ id, name: `Bar ${id}`, address: null, category: 'bar', lat: HERE.lat, lng: HERE.lng, isSample: false });
}
async function event(w: World, id: string, venueId: string, title: string, inH: number, extra: Record<string, unknown> = {}) {
  const now = w.clock.now().getTime();
  await w.places.createEvent({ id, venueId, title, description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: new Date(now + inH * H), endsAt: new Date(now + (inH + 3) * H), isSample: false, ...extra });
}

test('título: dia da semana, data e hora que só dizem quando é saem; o resto do nome conta', () => {
  const same = (a: string, b: string) => assert.equal(seriesTitle(a), seriesTitle(b), `${a} = ${b}`);
  const differ = (a: string, b: string) => assert.notEqual(seriesTitle(a), seriesTitle(b), `${a} ≠ ${b}`);
  same('Samba e pagode no Todos os Santos (terça)', 'Samba e pagode no Todos os Santos (sábado)');
  same('Pagode do Zé - Sexta-feira', 'PAGODE DO ZÉ – sábado');
  same('Karaokê 12/12', 'Karaoke 19/12/2026');
  same('Sexta: Roda de Samba', 'Domingo: roda de samba!');
  same('O Auto da Compadecida (sex e sáb, 20h)', 'O Auto da Compadecida (dom, 18h)');
  same('Feira Preta | 5 de dezembro', 'Feira Preta | 6 de dezembro');
  differ('Banda Lap Madre no Buxixo', 'Banda MR Legacy no Buxixo');
  differ('Encore Vol. 3', 'Encore Vol. 4');
  differ('Sexta do Rock', 'Sábado do Rock');
  differ('Samba de Sexta', 'Samba de Sábado');
  differ('Sexta: Banda A', 'Sábado: Banda B');
  differ('Sexta-feira', 'Sábado');
});

test('chave: só com lugar conhecido; outro lugar ou outra pessoa é outro evento', () => {
  assert.equal(seriesKey({ title: 'Samba', venueId: null, placeName: null, authorId: 'a' }), null);
  assert.notEqual(seriesKey({ title: 'Samba', venueId: 'v1' }), seriesKey({ title: 'Samba', venueId: 'v2' }));
  assert.notEqual(seriesKey({ title: 'Samba', venueId: 'v1', authorId: 'a' }), seriesKey({ title: 'Samba', venueId: 'v1', authorId: 'b' }));
});

test('juntar: fica a próxima data que vale; cancelada não aparece e o anúncio pago leva ao evento impulsionado', () => {
  const at = (id: string, day: number, extra: { cancelled?: boolean; sponsored?: boolean } = {}): Parameters<typeof groupSeries>[0][number] => ({ id, title: 'Samba', startsAt: `2026-12-${day}T20:00:00.000Z`, endsAt: `2026-12-${day}T23:00:00.000Z`, venue: { id: 'v', name: 'Bar' }, ...extra });
  const [one, ...rest] = groupSeries([at('c', 24), at('a', 22, { cancelled: true }), at('b', 23)]);
  assert.equal(rest.length, 0);
  assert.equal(one!.id, 'b');
  assert.deepEqual(one!.otherDates?.map((d) => d.id), ['c']);
  assert.equal(groupSeries([at('a', 22), at('b', 23, { sponsored: true })])[0]!.id, 'b');
});

test('Home: evento que se repete aparece uma vez nos locais seguidos e no "Veja mais", com as outras datas', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  await venue(w, 'v1');
  await venue(w, 'v2');
  for (let i = 0; i < 20; i++) await event(w, `s${String(i).padStart(2, '0')}`, 'v1', 'Samba da Vila', 24 * (i + 1), { createdAt: new Date(w.clock.now().getTime() - i * H) });
  await event(w, 'outro', 'v2', 'Samba da Vila', 30, { createdAt: new Date(w.clock.now().getTime() - 5 * H) });
  await w.core.venues.follow(ana!, 'v1');
  const followed = (await w.core.explore.followedEvents(ana!)).events;
  assert.deepEqual(followed.map((e) => e.id), ['s00']);
  assert.equal(followed[0]!.otherDates?.length, 19);
  const more = await w.core.explore.discover(ana!, { sort: 'recent' });
  assert.deepEqual(more.events.map((e) => e.id), ['s00', 'outro'], 'outro lugar é outro evento');
  assert.equal(more.hasMore, false);
});

test('Explorar: a busca e as sugestões não repetem, e a página conta eventos, não datas', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await venue(w, 'v1');
  for (let i = 0; i < 60; i++) await event(w, `s${String(i).padStart(2, '0')}`, 'v1', 'Samba da Vila', i * 6 + 1);
  for (let i = 0; i < 45; i++) await event(w, `n${String(i).padStart(2, '0')}`, 'v1', `Noite do samba ${i} anos`, i * 6 + 2);
  for (const d of [1, 8, 15]) await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v1', event: { title: 'Samba da Bia', startsAt: new Date(w.clock.now().getTime() + d * DAY).toISOString() } });
  for (const q of ['', 'samba']) {
    const all = [];
    for (let offset = 0; ; ) {
      const page = await w.core.explore.search(ana!, { q, ...HERE, offset });
      all.push(...page.events);
      offset += page.events.filter((e) => !e.author).length;
      if (!page.hasMore) break;
    }
    const titles = all.map((e) => e.title);
    assert.equal(titles.length, new Set(titles).size, `sem repetir (busca "${q}")`);
    assert.equal(titles.length, 47);
    assert.equal(all.find((e) => e.title === 'Samba da Vila')?.otherDates?.length, 59);
    assert.equal(all.find((e) => e.title === 'Samba da Bia')?.otherDates?.length, 2);
  }
  const typed = (await w.core.explore.suggest(ana!, { q: 'samba' })).events.map((e) => e.title);
  assert.equal(typed.length, 3);
  assert.equal(new Set(typed).size, 3);
});

test('Início: posts do mesmo evento viram um, na posição do mais novo; muitas datas não escondem os posts antigos', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await w.core.follows.follow(ana!, bia!);
  await venue(w, 'v1');
  const post = async (title: string, inDays: number, extra: Record<string, unknown> = {}) => {
    w.clock.tick(H);
    return (await w.core.posts.create(bia!, { images: [JPEG], placeVenueId: 'v1', event: { title, startsAt: new Date(w.clock.now().getTime() + inDays * DAY).toISOString(), ...extra } })) as { id: string };
  };
  const old = await post('Jazz', 40);
  const dates: { id: string }[] = [];
  for (const d of [9, 3, 5, 7, 11, 13, 15, 17]) dates.push(await post('Samba da Bia', d));
  const secret = await post('Samba da Bia', 2, { private: true });
  const page = await w.core.posts.feed(ana!, { limit: 2 });
  const ids = page.items.map((i) => i.id);
  assert.ok(ids.includes(dates[1]!.id), 'fica a próxima data');
  const samba = page.items.find((i) => i.id === dates[1]!.id)!;
  assert.equal(samba.otherDates?.length, 7);
  assert.ok(!samba.otherDates!.some((d) => d.id === secret.id), 'a data privada não vaza');
  const everything = (await w.core.posts.feed(ana!, { limit: 10 })).items.map((i) => i.id);
  assert.ok(everything.includes(old.id));
  assert.equal(everything.filter((id) => dates.some((d) => d.id === id)).length, 1);
});
