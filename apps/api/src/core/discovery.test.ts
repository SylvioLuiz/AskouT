import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DiscoveryService, cityOfAddress, TIPS_PER_DAY, TIP_TEXT_MAX, VENUE_TOP_SETTING_KEY, WISH_MAX, localWeekMinute, openUntil, topScore } from './discovery-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import type { CoreDeps } from './ports.ts';
import type { VenueHours } from './types.ts';

const depsOf = (w: ReturnType<typeof makeWorld>) => (w.core.discovery as unknown as { deps: CoreDeps }).deps;

const H = 3_600_000;
// O relógio de teste começa numa terça, 13/10/2026 12:00 UTC = 09:00 em São Paulo.
const ALL_DAY: VenueHours = [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: '00:00', close: '00:00' }));
const NIGHT_ONLY: VenueHours = [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: '18:00', close: '02:00' }));
const here = { lat: -23.58, lng: -46.65 };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'dono');
  const ana = u['ana']!;
  const bia = u['bia']!;
  const caio = u['caio']!;
  const dono = u['dono']!;
  // ana e bia são amigas (seguem uma à outra); caio só segue ana.
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  await w.core.follows.follow(caio, ana);
  await w.places.createVenue({ id: 'cafe', name: 'Café Calmo', address: 'Rua A, 1', category: 'cafeteria', lat: -23.581, lng: -46.651, isSample: false, hours: ALL_DAY });
  await w.places.createVenue({ id: 'balada', name: 'Balada Forte', address: null, category: 'balada', lat: -23.585, lng: -46.655, isSample: false, hours: NIGHT_ONLY, ownerId: dono });
  await w.places.createVenue({ id: 'bar', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.59, lng: -46.66, isSample: false });
  await w.places.createVenue({ id: 'longe', name: 'Bar do Rio', address: null, category: 'bar', lat: -22.9, lng: -43.17, isSample: false, hours: ALL_DAY });
  await w.places.createVenue({ id: 'exemplo', name: 'Exemplo', address: null, category: 'bar', lat: -23.58, lng: -46.65, isSample: true, hours: ALL_DAY });
  return { w, ana, bia, caio, dono };
}

test('horário: aberto agora no fuso de São Paulo, inclusive passando da meia-noite', () => {
  const tuesday9am = new Date('2026-10-13T12:00:00Z');
  assert.equal(localWeekMinute(tuesday9am), 2 * 1440 + 9 * 60);
  assert.equal(openUntil(ALL_DAY, tuesday9am), '00:00');
  assert.equal(openUntil(NIGHT_ONLY, tuesday9am), null);
  // Quarta 01:00 em SP: ainda é o expediente de terça, que fecha às 02:00.
  assert.equal(openUntil(NIGHT_ONLY, new Date('2026-10-14T04:00:00Z')), '02:00');
  // Domingo 01:00: expediente de sábado, que entra pela semana seguinte.
  const satOnly: VenueHours = [null, null, null, null, null, null, { open: '20:00', close: '03:00' }];
  assert.equal(openUntil(satOnly, new Date('2026-10-18T04:00:00Z')), '03:00');
  assert.equal(openUntil(null, tuesday9am), null);
});

test('"Quero ir": entra na lista, avisa os dois amigos uma vez só e mostra quem também quer', async () => {
  const { w, ana, bia, caio } = await setup();
  assert.deepEqual((await w.core.discovery.wish(ana, 'bar')).friends, []);
  await w.core.discovery.wish(caio, 'bar');
  assert.equal(w.notifications.rows.filter((n) => n.type === 'WISH_MATCH').length, 0, 'caio não é amigo de ana (só segue)');

  const status = await w.core.discovery.wish(bia, 'bar');
  assert.deepEqual(status.friends.map((p) => p.userId), [ana]);
  const matches = w.notifications.rows.filter((n) => n.type === 'WISH_MATCH');
  assert.deepEqual(matches.map((n) => n.userId).sort(), [ana, bia].sort());
  assert.ok(matches.every((n) => n.url === '/quero-ir?local=bar'));

  // Tirar e colocar de novo não avisa outra vez.
  await w.core.discovery.unwish(bia, 'bar');
  await w.core.discovery.wish(bia, 'bar');
  assert.equal(w.notifications.rows.filter((n) => n.type === 'WISH_MATCH').length, 2);

  const list = await w.core.discovery.wishes(ana);
  assert.equal(list.max, WISH_MAX);
  assert.deepEqual(list.items.map((i) => [i.venue.id, i.friends.map((f) => f.userId)]), [['bar', [bia]]]);
  assert.equal((await w.core.discovery.wishStatus(caio, 'bar')).wanted, true);
  assert.deepEqual((await w.core.discovery.wishStatus(caio, 'bar')).friends, []);

  await rejectsWith(w.core.discovery.wish(ana, 'exemplo'), 'NOT_FOUND');
  await rejectsWith(w.core.discovery.wish(ana, 'nao-existe'), 'NOT_FOUND');
});

test('"Já fui": marcar tira do "Quero ir", tirar volta ao normal e check-in vale como "Já fui"', async () => {
  const { w, ana } = await setup();
  await w.core.discovery.wish(ana, 'bar');
  const marked = await w.core.discovery.markBeen(ana, 'bar');
  assert.equal(marked.been, true);
  assert.equal(marked.beenByCheckin, false);
  assert.equal(marked.wanted, false, 'quem já foi sai do Quero ir');
  assert.deepEqual((await w.core.discovery.wishes(ana)).items, []);

  // Dá para querer voltar sem perder o "Já fui".
  const again = await w.core.discovery.wish(ana, 'bar');
  assert.equal(again.wanted, true);
  assert.equal(again.been, true);

  const unmarked = await w.core.discovery.unmarkBeen(ana, 'bar');
  assert.equal(unmarked.been, false);
  assert.equal(unmarked.wanted, true);

  await w.places.addVenueCheckin({ id: 'ck', venueId: 'cafe', userId: ana, createdAt: w.clock.now() });
  const byCheckin = await w.core.discovery.wishStatus(ana, 'cafe');
  assert.equal(byCheckin.been, true);
  assert.equal(byCheckin.beenByCheckin, true);
  assert.equal((await w.core.discovery.unmarkBeen(ana, 'cafe')).been, true, 'check-in continua valendo');

  await rejectsWith(w.core.discovery.markBeen(ana, 'exemplo'), 'NOT_FOUND');
  await rejectsWith(w.core.discovery.markBeen(ana, 'nao-existe'), 'NOT_FOUND');
});

test('"Quero ir": quem bloqueou some da lista de amigos e não recebe aviso', async () => {
  const { w, ana, bia } = await setup();
  await w.core.discovery.wish(ana, 'cafe');
  await w.blocks.add(ana, bia, w.clock.now());
  const status = await w.core.discovery.wish(bia, 'cafe');
  assert.deepEqual(status.friends, []);
  assert.equal(w.notifications.rows.filter((n) => n.type === 'WISH_MATCH').length, 0);
});

test('dicas: texto curto, filtro de palavras, foto opcional, limite por dia, amigos primeiro', async () => {
  const { w, ana, bia, caio } = await setup();
  await rejectsWith(w.core.discovery.createTip(ana, 'bar', { text: '   ' }), 'VALIDATION');
  await rejectsWith(w.core.discovery.createTip(ana, 'bar', { text: 'x'.repeat(TIP_TEXT_MAX + 1) }), 'VALIDATION');
  await rejectsWith(w.core.discovery.createTip(ana, 'bar', { text: 'que lugar da puta que pariu' }), 'VALIDATION');
  await rejectsWith(w.core.discovery.createTip(ana, 'bar', { text: 'Bom', photo: 'data:text/plain;base64,AAAA' }), 'VALIDATION');

  const withPhoto = await w.core.discovery.createTip(bia, 'bar', { text: 'Peça o pastel de queijo', photo: PNG });
  assert.equal(withPhoto.photoUrl, `/venue-tips/${withPhoto.id}/photo`);
  assert.equal((await w.core.discovery.tipPhoto(withPhoto.id))?.mime, 'image/png');
  w.clock.tick(60_000);
  await w.core.discovery.createTip(caio, 'bar', { text: 'Chegue antes das 20h' });

  const seenByAna = await w.core.discovery.tips({ userId: ana, role: 'USER' }, 'bar');
  assert.deepEqual(seenByAna.items.map((t) => [t.author.userId, t.friend, t.canDelete]), [[bia, true, false], [caio, false, false]], 'amiga primeiro, mesmo mais antiga');

  await rejectsWith(w.core.discovery.deleteTip({ userId: ana, role: 'USER' }, withPhoto.id), 'FORBIDDEN');
  await w.core.discovery.deleteTip({ userId: bia, role: 'USER' }, withPhoto.id);
  assert.equal(await w.core.discovery.tipPhoto(withPhoto.id), undefined);

  for (let i = 1; i < TIPS_PER_DAY; i += 1) await w.core.discovery.createTip(caio, 'cafe', { text: `Dica ${i}` });
  await rejectsWith(w.core.discovery.createTip(caio, 'cafe', { text: 'Mais uma' }), 'RATE_LIMITED');
  w.clock.tick(24 * H + 60_000);
  await w.core.discovery.createTip(caio, 'cafe', { text: 'No dia seguinte pode' });
});

test('dicas: bloqueio esconde e a gestão pode apagar (fica na auditoria)', async () => {
  const { w, ana, bia } = await setup();
  const tip = await w.core.discovery.createTip(bia, 'bar', { text: 'Ótimo chopp' });
  await w.blocks.add(ana, bia, w.clock.now());
  assert.equal((await w.core.discovery.tips({ userId: ana, role: 'USER' }, 'bar')).items.length, 0);
  const admin = { userId: 'admin-1', role: 'ADMIN' as const };
  assert.equal((await w.core.discovery.tips(admin, 'bar')).items[0]?.canDelete, true);
  await w.core.discovery.deleteTip(admin, tip.id);
  const audit = await w.admin.auditByTargets(['bar'], ['VENUE_TIP_REMOVED']);
  assert.equal(audit.length, 1);
});

test('"Aberto agora": pelo horário, com oferta no ar ou evento acontecendo; sem exemplo e sem longe', async () => {
  const { w, dono } = await setup();
  let items = (await w.core.discovery.openNow(here.lat, here.lng)).items;
  assert.deepEqual(items.map((i) => i.venue.id), ['cafe'], 'a balada só abre de noite; o bar não tem horário');
  assert.equal(items[0]?.openUntil, '00:00');

  await w.core.offers.create(dono, 'balada', { text: 'Entrada grátis até 23h', minutes: 60 });
  const now = w.clock.now().getTime();
  await w.places.createEvent({ id: 'e1', venueId: 'bar', title: 'Samba de terça', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(now - H), endsAt: new Date(now + 2 * H), isSample: false });
  items = (await w.core.discovery.openNow(String(here.lat), String(here.lng), '5')).items;
  assert.deepEqual(items.map((i) => i.venue.id).sort(), ['balada', 'bar', 'cafe']);
  assert.equal(items.find((i) => i.venue.id === 'balada')?.offer?.text, 'Entrada grátis até 23h');
  assert.equal(items.find((i) => i.venue.id === 'bar')?.event?.title, 'Samba de terça');

  await rejectsWith(w.core.discovery.openNow('x', here.lng), 'VALIDATION');
  await rejectsWith(w.core.discovery.openNow(here.lat, here.lng, '-1'), 'VALIDATION');
});

test('roleta: sorteia entre "Quero ir", eventos de hoje e abertos agora, e mostra os amigos', async () => {
  const w0 = await setup();
  const { w, ana, bia } = w0;
  const rolls = [0.99, 0];
  const service = new DiscoveryService(depsOf(w), () => rolls.shift() ?? 0);
  await w.core.discovery.wish(ana, 'bar');
  await w.core.discovery.wish(bia, 'bar');
  await w.core.flash.turnOn(bia, { hours: 2 });
  await w.places.followVenue(bia, 'bar', w.clock.now());

  const first = await service.roulette(ana, here.lat, here.lng);
  assert.equal(first.candidates, 2, 'bar (Quero ir) e café (aberto agora)');
  const second = await service.roulette(ana, here.lat, here.lng, 'cafe');
  assert.equal(second.pick?.venue.id, 'bar');
  assert.equal(second.pick?.reason, 'WISH');
  assert.deepEqual(second.pick?.friends.now.map((p) => p.userId), [bia]);
  assert.deepEqual(second.pick?.friends.following.map((p) => p.userId), [bia]);
  assert.deepEqual(second.pick?.friends.wanting.map((p) => p.userId), [bia]);

  const nothing = await service.roulette(ana, -10, -50);
  assert.equal(nothing.pick, null);
});

test('Descobrir: questionário sugere o lugar que combina, perto ou na cidade que a pessoa disser', async () => {
  const { w, ana, dono } = await setup();
  const service = new DiscoveryService(depsOf(w), () => 0);
  const now = w.clock.now().getTime();
  await w.places.createEvent({ id: 'e1', venueId: 'bar', title: 'Roda de samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(now + 9 * H), endsAt: new Date(now + 13 * H), isSample: false });

  const calm = await service.discover(ana, { answers: ['CALM', 'TODAY'], lat: here.lat, lng: here.lng });
  assert.equal(calm.where, 'perto de você');
  assert.equal(calm.items[0]?.venue.id, 'cafe');
  assert.ok(calm.items[0]?.reasons.includes('Clima mais tranquilo'));

  const social = await service.discover(ana, { answers: ['MEET', 'BUDGET', 'TODAY'], lat: here.lat, lng: here.lng });
  assert.equal(social.items[0]?.venue.id, 'bar');
  assert.ok(social.items[0]?.reasons.includes('Entrada gratuita'));
  assert.ok(social.notes.some((n) => n.includes('preço')), 'avisa que não há preço dos locais');

  await w.places.followVenue(ana, 'cafe', w.clock.now());
  const different = await service.discover(ana, { answers: ['DIFFERENT', 'CALM'], lat: here.lat, lng: here.lng });
  assert.notEqual(different.items[0]?.venue.id, 'cafe', 'quem já segue o café recebe outra sugestão');

  w.placeSource.searchable = [{ externalId: 'osm:rio', source: 'OSM', name: 'Rio de Janeiro', category: 'city', lat: -22.9, lng: -43.17 }];
  const rio = await service.discover(ana, { answers: [], city: 'Rio de Janeiro' });
  assert.equal(rio.where, 'Rio de Janeiro');
  assert.deepEqual(rio.items.map((i) => i.venue.id), ['longe']);

  await rejectsWith(service.discover(ana, { answers: [], city: 'Cidade que não existe' }), 'VALIDATION');
  await rejectsWith(service.discover(ana, { answers: ['TODAY'] }), 'VALIDATION');
  void dono;
});

test('Descobrir: entrada grátis, agora e raio escolhido', async () => {
  const { w, ana } = await setup();
  const service = new DiscoveryService(depsOf(w), () => 0);
  const now = w.clock.now().getTime();
  await w.places.createEvent({ id: 'e1', venueId: 'bar', title: 'Roda de samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(now + 9 * H), endsAt: new Date(now + 13 * H), isSample: false });

  const free = await service.discover(ana, { answers: ['FREE'], lat: here.lat, lng: here.lng });
  assert.deepEqual(free.items.map((i) => i.venue.id), ['bar'], 'só o bar tem evento de graça');
  assert.ok(free.items[0]?.reasons.includes('Entrada gratuita'));

  const music = await service.discover(ana, { answers: ['MUSIC'], lat: here.lat, lng: here.lng });
  assert.ok(music.items[0]?.reasons.includes('Tem música e agito'));

  const now0 = await service.discover(ana, { answers: ['NOW'], lat: here.lat, lng: here.lng });
  assert.equal(now0.items.find((i) => i.venue.id === 'bar')?.event ?? null, null, 'o samba só começa daqui a 9 horas');
  assert.ok(!now0.items.some((i) => i.venue.id === 'balada'), 'a balada tem horário e está fechada agora');

  // Sem evento: local sem horário cadastrado entra pelo clima.
  await w.places.createVenue({ id: 'museu', name: 'Museu', address: null, category: 'museum', lat: -23.582, lng: -46.652, isSample: false });
  const culture = await service.discover(ana, { answers: ['TODAY', 'CULTURE'], lat: here.lat, lng: here.lng });
  assert.equal(culture.items[0]?.venue.id, 'museu');
  assert.ok(culture.items[0]?.reasons.includes('Programa cultural'));

  const tiny = await service.discover(ana, { answers: [], lat: -10, lng: -50, radiusKm: 1 });
  assert.equal(tiny.items.length, 0);
});

test('Descobrir: cidades com locais, tiradas do endereço', async () => {
  assert.deepEqual(cityOfAddress('Av. Ana Costa, 120 - Gonzaga, Santos - SP, 11060-000, Brasil'), { name: 'Santos', uf: 'SP' });
  assert.deepEqual(cityOfAddress('R. Júlio Conceição, 40 - Vila Mathias, Santos - SP'), { name: 'Santos', uf: 'SP' });
  assert.deepEqual(cityOfAddress('Rua A, 1 - Centro, Rio de Janeiro - RJ, Brasil'), { name: 'Rio de Janeiro', uf: 'RJ' });
  assert.equal(cityOfAddress('Rua A, 1'), undefined);
  assert.equal(cityOfAddress(null), undefined);

  const { w, ana } = await setup();
  await w.places.createVenue({ id: 's1', name: 'Museu', address: 'Praça X, 1 - Centro, Santos - SP, Brasil', category: 'museum', lat: -23.9, lng: -46.3, isSample: false });
  await w.places.createVenue({ id: 's2', name: 'Bar', address: 'Rua Y, 2 - Gonzaga, Santos - SP', category: 'bar', lat: -23.9, lng: -46.3, isSample: false, hours: ALL_DAY });
  await w.places.createVenue({ id: 'r1', name: 'Bar', address: 'Rua Z, 3 - Lapa, Rio de Janeiro - RJ', category: 'bar', lat: -22.9, lng: -43.1, isSample: false });
  await w.places.createVenue({ id: 'x1', name: 'Exemplo', address: 'Rua W, 4 - Centro, Exemplópolis - SP', category: 'bar', lat: -22.9, lng: -43.1, isSample: true });
  const { items } = await w.core.discovery.cities();
  assert.deepEqual(items, [{ name: 'Santos', uf: 'SP', venues: 2, lat: -23.9, lng: -46.3 }, { name: 'Rio de Janeiro', uf: 'RJ', venues: 1, lat: -22.9, lng: -43.1 }]);

  // Cidade escolhida na lista acha o lugar pelos locais, sem depender da busca externa.
  for (const text of ['Santos - SP', 'Santos, SP', 'santos']) {
    const found = await w.core.discovery.discover(ana, { answers: [], city: text });
    assert.equal(found.where, 'Santos', text);
    assert.ok(found.items.some((i) => i.venue.id === 's2'), text);
  }
});

test('Top 10 por nicho: nota com peso, só na gestão até ligar a chave', async () => {
  const { w, ana, bia, caio } = await setup();
  const admin = { userId: ana, role: 'ADMIN' as const };
  await w.places.rateVenue(ana, 'bar', 5);
  await w.places.rateVenue(bia, 'bar', 5);
  await w.places.rateVenue(caio, 'longe', 5);
  await w.places.rateVenue(ana, 'cafe', 2);
  await w.places.rateVenue(ana, 'exemplo', 5);

  await rejectsWith(w.core.discovery.adminTop({ userId: ana, role: 'USER' }), 'FORBIDDEN');
  const top = await w.core.discovery.adminTop(admin);
  assert.equal(top.public, false);
  assert.deepEqual(top.overall.map((v) => v.venue.id), ['bar', 'longe', 'cafe'], 'o geral junta todos os nichos, sem o exemplo');
  const bars = top.niches.find((n) => n.niche.id === 'BAR')!;
  assert.deepEqual(bars.venues.map((v) => v.venue.id), ['bar', 'longe'], 'duas notas boas ganham de uma só; o exemplo fica fora');
  assert.equal(bars.venues[0]?.rating, 5);
  assert.deepEqual(top.niches.find((n) => n.niche.id === 'CAFE')?.venues.map((v) => v.venue.id), ['cafe']);
  assert.ok(topScore({ ratingCount: 2, ratingSum: 10, checkins: 0, wishes: 0 }) > topScore({ ratingCount: 1, ratingSum: 5, checkins: 0, wishes: 0 }));

  await rejectsWith(w.core.discovery.publicTop(), 'NOT_FOUND');
  assert.equal((await w.core.discovery.topAvailable()).available, false);
  await rejectsWith(w.core.discovery.setTopPublic(admin, 'sim'), 'VALIDATION');
  await w.core.discovery.setTopPublic(admin, true);
  assert.equal((await w.settings.get(VENUE_TOP_SETTING_KEY))?.value, 'on');
  assert.ok((await w.core.discovery.publicTop()).niches.some((n) => n.niche.id === 'BAR'));
  assert.equal((await w.admin.auditByTargets([VENUE_TOP_SETTING_KEY], ['VENUE_TOP_SHOWN'])).length, 1);
});
