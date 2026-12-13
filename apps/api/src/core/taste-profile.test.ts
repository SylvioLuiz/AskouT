import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROFILE_FIT, SEARCH_SIGNAL_RETENTION_DAYS, buildTasteProfile, deriveSearch, profileFit } from './taste-profile.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const DAY = 24 * H;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  await w.places.createVenue({ id: 'balada', name: 'Balada X', address: null, category: 'night club', lat: 0, lng: 0, isSample: false });
  await w.places.createVenue({ id: 'barzinho', name: 'Barzinho', address: null, category: 'bar', lat: 0, lng: 0, isSample: false });
  const at = w.clock.now().getTime();
  const mk = (id: string, venueId: string, title: string, inH: number) => w.places.createEvent({ id, venueId, title, description: null, kind: 'OTHER', isFree: false, imageUrl: null, tags: [], startsAt: new Date(at + inH * H), endsAt: new Date(at + (inH + 3) * H), isSample: false });
  await mk('e1', 'balada', 'Noite de Rock', 30);
  return { w, ana: u['ana']!, bia: u['bia']!, mk };
}

describe('perfil de gosto', () => {
  it('a busca vira sinal: tipo de local, gênero e local pesquisado; texto vazio ou sem significado não guarda nada', async () => {
    const { w, ana } = await setup();
    assert.deepEqual(await deriveSearch(w, 'x'), null);
    assert.deepEqual(await deriveSearch(w, 'qualquer coisa sem sentido'), null);
    const rock = await deriveSearch(w, 'Rock');
    assert.deepEqual(rock?.genres, ['ROCK']);
    const venue = await deriveSearch(w, 'Balada X');
    assert.equal(venue?.venueId, 'balada');
    assert.ok(venue?.tasteIds.includes('NIGHT'), 'a palavra "balada" casa o gosto Baladas');
    await w.core.explore.search(ana, { q: 'rock' });
    await w.core.explore.search(ana, { q: 'rock' });
    assert.equal(w.searchSignals.rows.length, 1, 'a mesma busca em seguida conta uma vez');
    await w.core.explore.search(ana, { q: 'balada', track: 'false' });
    assert.equal(w.searchSignals.rows.length, 1, 'com track=false não guarda');
    assert.equal(w.searchSignals.rows[0]!.query, 'rock');
  });

  it('o perfil junta busca, confirmação, check-in e o que foi declarado; local confirmado pesa mais que o pesquisado', async () => {
    const { w, ana } = await setup();
    await w.core.explore.search(ana, { q: 'Barzinho' });
    await w.eventRoom.addGoing({ source: 'PLACE', id: 'e1' }, ana, w.clock.now());
    const p = await buildTasteProfile(w, ana, w.clock.now());
    assert.equal(p.searches, 1);
    const balada = p.venues.find((v) => v.id === 'balada')!;
    const bar = p.venues.find((v) => v.id === 'barzinho')!;
    assert.equal(balada.confirmed, 1);
    assert.equal(bar.searches, 1);
    assert.ok(balada.score > bar.score, 'confirmar vale mais que pesquisar');
    assert.ok(p.genres.find((g) => g.id === 'ROCK')!.going === 1, 'o gênero do título do evento entra');
    assert.ok(p.venueTypes.some((t) => t.id === 'NIGHT' && t.going === 1));
    assert.ok(p.venues.every((v) => v.score > 0 && v.score < 1));
  });

  it('sem comportamento (personalização desligada) só vale o declarado', async () => {
    const { w, ana } = await setup();
    await w.core.explore.search(ana, { q: 'rock' });
    await w.eventRoom.addGoing({ source: 'PLACE', id: 'e1' }, ana, w.clock.now());
    const p = await buildTasteProfile(w, ana, w.clock.now(), { behavior: false });
    assert.equal(p.searches, 0);
    assert.equal(p.venues.length, 0);
  });

  it('o peso cai com o tempo e as buscas vencem no prazo', async () => {
    const { w, ana } = await setup();
    await w.eventRoom.addGoing({ source: 'PLACE', id: 'e1' }, ana, w.clock.now());
    const fresh = (await buildTasteProfile(w, ana, w.clock.now())).venues[0]!.score;
    const later = (await buildTasteProfile(w, ana, new Date(w.clock.now().getTime() + 30 * DAY))).venues[0]!.score;
    assert.ok(later < fresh);
    await w.core.explore.search(ana, { q: 'rock' });
    w.clock.tick((SEARCH_SIGNAL_RETENTION_DAYS + 1) * DAY);
    await w.core.explore.search(ana, { q: 'balada' });
    assert.equal(w.searchSignals.rows.filter((r) => r.query === 'rock').length, 0, 'a busca antiga é apagada');
  });

  it('o ajuste: o local pesa mais que o tipo e o tipo mais que o gênero; apagar o histórico apaga as buscas', async () => {
    assert.ok(PROFILE_FIT.venue > PROFILE_FIT.type && PROFILE_FIT.type > PROFILE_FIT.genre);
    const { w, ana } = await setup();
    await w.eventRoom.addGoing({ source: 'PLACE', id: 'e1' }, ana, w.clock.now());
    const p = await buildTasteProfile(w, ana, w.clock.now());
    const onlyVenue = profileFit(p, { venueId: 'balada', typeIds: [], genreIds: [] }).score;
    const onlyType = profileFit(p, { venueId: null, typeIds: ['NIGHT'], genreIds: [] }).score;
    assert.ok(onlyVenue > 0 && onlyType > 0);
    await w.core.explore.search(ana, { q: 'rock' });
    assert.equal((await w.core.dwell.erase(ana)).removed >= 1, true);
    assert.equal(w.searchSignals.rows.length, 0);
  });
});
