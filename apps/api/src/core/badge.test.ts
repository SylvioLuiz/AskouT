import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_CACHE_MS, EXPLORER_MIN_VENUES, GUEST_ACCOUNT_MIN_DAYS, LOCAL_MIN_EVENTS, NIGHT_OWL_MIN_EVENTS, NOW_MIN_PEOPLE, ORGANIZER_MIN_EVENTS, ORGANIZER_MIN_GUESTS, PHOTOGRAPHER_MIN_ALBUMS, REGULAR_MIN_CROWD, REGULAR_MIN_EVENTS, REGULAR_PER_ORGANIZER, isNight } from './badge-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const DAY = 24 * H;
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
type World = ReturnType<typeof makeWorld>;

const badgesOf = async (w: World, viewer: string, username: string) => (await w.core.profiles.getByUsername(viewer, username)).badges.map((b) => `${b.id}:${b.count}${b.hidden ? ':hidden' : ''}`);
const at = (w: World, hours: number) => new Date(w.clock.now().getTime() + hours * H);
const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

/** Evento criado por `owner` daqui a `inHours`, com 2 h de duração. */
async function userEvent(w: World, owner: string, title: string, inHours = 2) {
  return w.core.posts.create(owner, { images: [JPEG], placeName: 'Praça', event: { title, startsAt: at(w, inHours).toISOString(), endsAt: at(w, inHours + 2).toISOString() } });
}

test('Organizador: 3 eventos que já começaram com mais de 2 pessoas (quem organizou + 2 convidados que valem)', async () => {
  assert.equal(ORGANIZER_MIN_GUESTS, 2);
  assert.equal(ORGANIZER_MIN_EVENTS, 3);
  const w = makeWorld();
  const ana = (await w.signUp('ana')).user.id;
  const [g1, g2, g3] = Object.values(await w.signUpMany('guest1', 'guest2', 'guest3')) as string[];
  w.clock.tick((GUEST_ACCOUNT_MIN_DAYS + 1) * DAY);
  const visitor = (await w.signUp('visita')).user.id;
  const festas = [await userEvent(w, ana, 'Festa 1'), await userEvent(w, ana, 'Festa 2'), await userEvent(w, ana, 'Festa 3')];
  for (const f of festas.slice(0, 2)) for (const g of [g1!, g2!]) await w.core.eventPages.go(g, f.id);
  await w.core.eventPages.go(g1!, festas[2]!.id);
  w.clock.tick(3 * H);
  assert.deepEqual(await badgesOf(w, ana, 'ana'), [], 'o terceiro evento só teve 2 pessoas');

  // Quem confirma depois do fim não conta (o app nem deixa, então gravamos direto).
  const terceira = { source: 'USER' as const, id: festas[2]!.id };
  await w.eventRoom.addGoing(terceira, g3!, at(w, 2));
  assert.deepEqual(await badgesOf(w, ana, 'ana'), [], 'confirmou depois do fim');
  await w.eventRoom.removeGoing(terceira, g3!);
  await w.eventRoom.addGoing(terceira, g3!, at(w, -2));
  assert.deepEqual(await badgesOf(w, ana, 'ana'), ['ORGANIZER:3']);
  assert.deepEqual(await badgesOf(w, visitor, 'ana'), ['ORGANIZER:3'], 'os outros veem o selo');

  // Convidado bloqueado deixa de contar (no próprio perfil recalcula na hora).
  await w.core.blocks.block(ana, g2!);
  assert.deepEqual(await badgesOf(w, ana, 'ana'), []);
});

test('Organizador: contas novas demais e eventos que ainda não começaram não contam', async () => {
  const w = makeWorld();
  const ana = (await w.signUp('ana')).user.id;
  const [old, ok1, ok2] = Object.values(await w.signUpMany('velha', 'ok1', 'ok2')) as string[];
  w.clock.tick((GUEST_ACCOUNT_MIN_DAYS + 1) * DAY);
  const fresh = (await w.signUp('nova')).user.id;
  const festas = [await userEvent(w, ana, 'A', 48), await userEvent(w, ana, 'B', 48), await userEvent(w, ana, 'C', 48)];
  for (const f of festas.slice(0, 2)) for (const g of [ok1!, ok2!]) await w.core.eventPages.go(g, f.id);
  for (const g of [old!, fresh]) await w.core.eventPages.go(g, festas[2]!.id);
  assert.deepEqual(await badgesOf(w, ana, 'ana'), [], 'ainda não começou');
  w.clock.tick(49 * H);
  assert.deepEqual(await badgesOf(w, ana, 'ana'), [], 'a conta nova (criada menos de 1 semana antes) não vale');
});

test('Figurinha carimbada: 10 eventos que já acabaram, com gente, de organizadores diferentes', async () => {
  assert.ok(REGULAR_MIN_CROWD >= 3 && REGULAR_PER_ORGANIZER === 2 && REGULAR_MIN_EVENTS === 10);
  const w = makeWorld();
  const bia = (await w.signUp('bia')).user.id;
  const crowd = Object.values(await w.signUpMany('turma1', 'turma2')) as string[];
  const organizers = Object.values(await w.signUpMany(...names('org', 6))) as string[];
  // 6 organizadores com 2 eventos cada = 12 eventos, mas um deles cria 3: o terceiro não conta.
  const events: string[] = [];
  for (const o of organizers) for (const n of [1, 2]) events.push((await userEvent(w, o, `${o}-${n}`)).id);
  const extra = (await userEvent(w, organizers[0]!, 'terceiro')).id;
  const empty = (await userEvent(w, organizers[1]!, 'vazio')).id;
  for (const id of [...events, extra]) for (const p of [bia, ...crowd]) await w.core.eventPages.go(p, id);
  await w.core.eventPages.go(bia, empty);
  assert.deepEqual(await badgesOf(w, bia, 'bia'), [], 'antes de acabar não conta');
  w.clock.tick(5 * H);
  assert.deepEqual(await badgesOf(w, bia, 'bia'), ['REGULAR:12']);

  // Bloquear um organizador tira os eventos dele; 10 ainda bastam, 8 não.
  await w.core.blocks.block(bia, organizers[2]!);
  assert.deepEqual(await badgesOf(w, bia, 'bia'), ['REGULAR:10']);
  await w.core.blocks.block(organizers[3]!, bia);
  assert.deepEqual(await badgesOf(w, bia, 'bia'), []);
});

test('Bora agora: 5 pessoas diferentes encontradas pelo NOW', async () => {
  assert.equal(NOW_MIN_PEOPLE, 5);
  const w = makeWorld();
  const caio = (await w.signUp('caio')).user.id;
  const friends = Object.values(await w.signUpMany(...names('amigo', NOW_MIN_PEOPLE))) as string[];
  const meet = async (other: string, n: number) => {
    const album = await w.albums.ensure({ id: `a${n}`, kind: 'FLASH', refId: `convite${n}`, title: null, placeName: null, startedAt: at(w, -1), createdAt: w.clock.now() });
    await w.albums.addMembers(album.id, [caio, other], w.clock.now());
  };
  // Encontros repetidos com a mesma pessoa não somam.
  for (let n = 0; n < 6; n += 1) await meet(friends[0]!, n);
  for (let i = 1; i < NOW_MIN_PEOPLE - 1; i += 1) await meet(friends[i]!, 10 + i);
  assert.deepEqual(await badgesOf(w, caio, 'caio'), []);
  await meet(friends[NOW_MIN_PEOPLE - 1]!, 99);
  assert.deepEqual(await badgesOf(w, caio, 'caio'), ['NOW:5']);
  w.users.users.get(friends[0]!)!.status = 'SUSPENDED';
  assert.deepEqual(await badgesOf(w, caio, 'caio'), [], 'conta suspensa sai da conta');
});

test('selos: esconder some para os outros e fica marcado no próprio perfil; visitantes usam a contagem guardada', async () => {
  const w = makeWorld();
  const caio = (await w.signUp('caio')).user.id;
  const visitor = (await w.signUp('visita')).user.id;
  const friends = Object.values(await w.signUpMany(...names('amigo', NOW_MIN_PEOPLE + 1))) as string[];
  for (const [n, f] of friends.slice(0, NOW_MIN_PEOPLE).entries()) {
    const album = await w.albums.ensure({ id: `a${n}`, kind: 'FLASH', refId: `c${n}`, title: null, placeName: null, startedAt: at(w, -1), createdAt: w.clock.now() });
    await w.albums.addMembers(album.id, [caio, f], w.clock.now());
  }
  const session = { userId: caio, role: 'USER' as const };
  assert.deepEqual(await badgesOf(w, visitor, 'caio'), ['NOW:5']);
  assert.deepEqual(await w.core.badges.setHidden(session, 'NOW', true), { id: 'NOW', hidden: true });
  assert.deepEqual(await badgesOf(w, visitor, 'caio'), []);
  assert.deepEqual(await badgesOf(w, caio, 'caio'), ['NOW:5:hidden']);
  await w.core.badges.setHidden(session, 'NOW', false);

  // O visitante vê a contagem guardada até ela vencer.
  const album = await w.albums.ensure({ id: 'a-extra', kind: 'FLASH', refId: 'c-extra', title: null, placeName: null, startedAt: at(w, -1), createdAt: w.clock.now() });
  await w.albums.addMembers(album.id, [caio, friends.at(-1)!], w.clock.now());
  assert.deepEqual(await badgesOf(w, visitor, 'caio'), ['NOW:5']);
  w.clock.tick(BADGE_CACHE_MS + 1000);
  assert.deepEqual(await badgesOf(w, visitor, 'caio'), ['NOW:6']);

  await rejectsWith(w.core.badges.setHidden(session, 'NADA', true), 'NOT_FOUND');
  await rejectsWith(w.core.badges.setHidden(session, 'NOW', 'sim'), 'VALIDATION');
  // O selo de convite usa a mesma chave de sempre.
  await w.core.badges.setHidden(session, 'REFERRAL', true);
  assert.equal((await w.core.referrals.overview(session)).badgeHidden, true);
});

test('Explorador: check-in pelo QR em locais diferentes', async () => {
  assert.equal(EXPLORER_MIN_VENUES, 5);
  const w = makeWorld();
  const ana = (await w.signUp('ana')).user.id;
  const dono = (await w.signUp('dono')).user.id;
  const visitor = (await w.signUp('visita')).user.id;
  const bar = (id: string, extra: Record<string, unknown> = {}) => w.places.createVenue({ id, name: `Bar ${id}`, address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false, ownerId: dono, ...extra });
  const checkIn = async (venueId: string) => {
    const owner = (await w.places.findVenue(venueId))!.ownerId!;
    await w.core.venues.checkIn(ana, venueId, (await w.core.venues.checkinCode(owner, venueId)).code);
  };
  for (const id of ['b1', 'b2', 'b3', 'b4']) {
    await bar(id);
    await checkIn(id);
  }
  // Voltar ao mesmo bar não conta de novo.
  w.clock.tick(7 * H);
  await checkIn('b1');
  assert.deepEqual(await badgesOf(w, ana, 'ana'), [], 'com 4 locais ainda não');

  // Local da própria pessoa, de exemplo ou organização não contam.
  await bar('dela', { ownerId: ana });
  await checkIn('dela');
  await bar('exemplo', { isSample: true });
  await checkIn('exemplo');
  await bar('bateria', { isOrganization: true });
  await checkIn('bateria');
  assert.deepEqual(await badgesOf(w, ana, 'ana'), []);

  await bar('b5');
  await checkIn('b5');
  assert.deepEqual(await badgesOf(w, ana, 'ana'), ['EXPLORER:5']);
  assert.deepEqual(await badgesOf(w, visitor, 'ana'), ['EXPLORER:5'], 'os outros veem o selo');
  await w.core.badges.setHidden({ userId: ana, role: 'USER' as const }, 'EXPLORER', true);
  assert.deepEqual(await badgesOf(w, ana, 'ana'), ['EXPLORER:5:hidden']);
});

test('Corujão: eventos que começam de noite (horário de Brasília), com gente, de organizadores diferentes', async () => {
  assert.equal(NIGHT_OWL_MIN_EVENTS, 5);
  assert.equal(isNight(new Date('2026-10-14T01:30:00Z')), true, '22h30 em Brasília');
  assert.equal(isNight(new Date('2026-10-14T07:30:00Z')), true, '4h30 em Brasília');
  assert.equal(isNight(new Date('2026-10-13T23:30:00Z')), false, '20h30 em Brasília');
  const w = makeWorld();
  const bia = (await w.signUp('bia')).user.id;
  const crowd = Object.values(await w.signUpMany('turma1', 'turma2')) as string[];
  const organizers = Object.values(await w.signUpMany(...names('org', 3))) as string[];
  // O relógio começa às 9 h em Brasília: +13 h = 22 h. Cada organizador cria 2 de noite e 1 de dia.
  for (const o of organizers) {
    for (const [n, inHours] of [13, 14, 2].entries()) {
      const id = (await userEvent(w, o, `${o}-${n}`, inHours)).id;
      for (const p of [bia, ...crowd]) await w.core.eventPages.go(p, id);
    }
  }
  w.clock.tick(17 * H);
  const badges = await badgesOf(w, bia, 'bia');
  assert.ok(badges.includes('NIGHT_OWL:6'), badges.join());
});

test('De casa: eventos no mesmo local; local que a pessoa administra não conta', async () => {
  assert.equal(LOCAL_MIN_EVENTS, 5);
  const w = makeWorld();
  const bia = (await w.signUp('bia')).user.id;
  const crowd = Object.values(await w.signUpMany('turma1', 'turma2')) as string[];
  const organizers = Object.values(await w.signUpMany(...names('org', LOCAL_MIN_EVENTS))) as string[];
  await w.places.createVenue({ id: 'bar', name: 'Bar', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false, ownerId: organizers[0]! });
  const atBar = async (owner: string, title: string) => w.core.posts.create(owner, { images: [JPEG], placeVenueId: 'bar', event: { title, startsAt: at(w, 2).toISOString(), endsAt: at(w, 4).toISOString() } });
  for (const [n, o] of organizers.entries()) {
    const post = await atBar(o, `noite ${n}`);
    for (const p of [bia, ...crowd]) await w.core.eventPages.go(p, post.id);
  }
  w.clock.tick(5 * H);
  const badges = await badgesOf(w, bia, 'bia');
  assert.ok(badges.includes(`LOCAL:${LOCAL_MIN_EVENTS}`), badges.join());
  w.places.venues.get('bar')!.ownerId = bia;
  assert.ok(!(await badgesOf(w, bia, 'bia')).some((b) => b.startsWith('LOCAL')), 'dona do local não ganha');
});

test('Fotógrafo do rolê: fotos em álbuns de rolês diferentes, com mais alguém', async () => {
  assert.equal(PHOTOGRAPHER_MIN_ALBUMS, 5);
  const w = makeWorld();
  const caio = (await w.signUp('caio')).user.id;
  const amiga = (await w.signUp('amiga')).user.id;
  const album = async (n: number, members: string[], photo = true) => {
    const a = await w.albums.ensure({ id: `a${n}`, kind: 'FLASH', refId: `r${n}`, title: null, placeName: null, startedAt: at(w, -1), createdAt: w.clock.now() });
    await w.albums.addMembers(a.id, members, w.clock.now());
    if (photo) await w.albums.addPhoto({ id: `p${n}`, albumId: a.id, authorId: caio, mime: 'image/jpeg', data: new Uint8Array([1, 2, 3]), createdAt: w.clock.now() });
  };
  for (let n = 0; n < PHOTOGRAPHER_MIN_ALBUMS - 1; n += 1) await album(n, [caio, amiga]);
  await album(50, [caio]);
  await album(51, [caio, amiga], false);
  assert.ok(!(await badgesOf(w, caio, 'caio')).some((b) => b.startsWith('PHOTOGRAPHER')), 'sozinho ou sem foto não conta');
  await album(99, [caio, amiga]);
  assert.ok((await badgesOf(w, caio, 'caio')).includes(`PHOTOGRAPHER:${PHOTOGRAPHER_MIN_ALBUMS}`));
});

test('Explorador: o check-in devolve quantos lugares já contam', async () => {
  const w = makeWorld();
  const ana = (await w.signUp('ana')).user.id;
  const dono = (await w.signUp('dono')).user.id;
  const progress = () => w.core.badges.explorerProgress(ana);
  assert.deepEqual(await progress(), { venues: 0, goal: EXPLORER_MIN_VENUES });
  for (const id of ['b1', 'b2']) {
    await w.places.createVenue({ id, name: `Bar ${id}`, address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false, ownerId: dono });
    await w.core.venues.checkIn(ana, id, (await w.core.venues.checkinCode(dono, id)).code);
  }
  assert.deepEqual(await progress(), { venues: 2, goal: 5 });
});
