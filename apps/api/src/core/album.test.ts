import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALBUM_PHOTOS_PER_USER } from './album-service.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
/** Uma imagem diferente a cada chamada (a mesma imagem não entra duas vezes no álbum). */
let jpegs = 0;
const newJpeg = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(String(++jpegs).padStart(10, '0'))]).toString('base64')}`;

/** Evento do local às 14:00 UTC (11:00 em São Paulo); Bia e Caio confirmaram, Dani não. */
async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'dani');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!, dani = u['dani']!;
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: 'Rua A', category: 'bar', lat: -23.58, lng: -46.65, isSample: true });
  const t0 = w.clock.now().getTime();
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Noite de samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(t0 + 2 * HOUR), endsAt: new Date(t0 + 6 * HOUR), isSample: true });
  await w.core.eventPages.go(bia, 'e1');
  await w.core.eventPages.go(caio, 'e1');
  return { w, ana, bia, caio, dani, t0 };
}

async function openedAlbum() {
  const s = await setup();
  s.w.clock.tick(3 * HOUR);
  assert.equal(await s.w.core.albums.syncEvents(), 1);
  const [album] = await s.w.core.albums.list(s.bia);
  assert.ok(album);
  return { ...s, albumId: album.id };
}

test('evento: o álbum só abre depois que o evento começa e só para quem confirmou presença', async () => {
  const { w, bia, caio, dani } = await setup();
  assert.equal(await w.core.albums.syncEvents(), 0, 'o evento ainda não começou');
  assert.deepEqual(await w.core.albums.list(bia), []);
  w.clock.tick(3 * HOUR);
  assert.equal(await w.core.albums.syncEvents(), 1);
  assert.equal(await w.core.albums.syncEvents(), 1, 'rodar de novo não duplica');
  const albums = await w.core.albums.list(bia);
  assert.equal(albums.length, 1);
  assert.deepEqual([albums[0]?.title, albums[0]?.placeName, albums[0]?.friendCount, albums[0]?.kind], ['Noite de samba', 'Bar do Zé', 1, 'EVENT']);
  assert.equal((await w.core.albums.list(caio)).length, 1);
  assert.deepEqual(await w.core.albums.list(dani), [], 'quem não foi não tem o álbum na lista');
  const outside = await w.core.albums.get(dani, albums[0]!.id);
  assert.deepEqual([outside.canAdd, outside.photos.length], [false, 0], 'quem não foi abre pelo evento, mas não põe fotos');
  await rejectsWith(w.core.albums.addPhoto(dani, albums[0]!.id, newJpeg()), 'NOT_FOUND');
});

test('quem confirma presença depois que o evento começou também entra', async () => {
  const { w, dani } = await setup();
  w.clock.tick(3 * HOUR);
  await w.core.albums.syncEvents();
  await w.core.eventPages.go(dani, 'e1');
  await w.core.albums.syncEvents();
  assert.equal((await w.core.albums.list(dani)).length, 1);
});

test('evento de pessoa: o dono também faz parte do álbum', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana!, { images: [JPEG], placeName: 'Praça', event: { title: 'Corrida', startsAt: start, kind: 'SPORT' } });
  await w.core.eventPages.go(bia!, ev.id);
  w.clock.tick(2 * HOUR);
  await w.core.albums.syncEvents();
  assert.equal((await w.core.albums.list(ana!)).length, 1);
  assert.equal((await w.core.albums.list(bia!))[0]?.friendCount, 1);
  assert.equal((await w.core.albums.list(bia!))[0]?.eventId, ev.id, 'o álbum do evento aponta para a página do evento');
});

test('fotos: quem foi envia, vê e apaga a própria; foto inválida e excesso são recusados', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const photo = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  assert.equal(photo.mine, true);
  const seen = await w.core.albums.get(caio, albumId);
  assert.equal(seen.photos.length, 1);
  assert.equal(seen.photos[0]?.mine, false);
  assert.equal(seen.photos[0]?.author.userId, bia);
  assert.equal(seen.coverPhotoId, photo.id);
  assert.equal((await w.core.albums.photoMedia(caio, albumId, photo.id)).mime, 'image/jpeg');
  await rejectsWith(w.core.albums.addPhoto(bia, albumId, 'data:text/plain;base64,AAAA'), 'VALIDATION');
  await rejectsWith(w.core.albums.deletePhoto(caio, albumId, photo.id), 'NOT_FOUND');
  await w.core.albums.deletePhoto(bia, albumId, photo.id);
  assert.equal((await w.core.albums.get(bia, albumId)).photos.length, 0);
  for (let i = 0; i < ALBUM_PHOTOS_PER_USER; i += 1) await w.core.albums.addPhoto(bia, albumId, newJpeg());
  await rejectsWith(w.core.albums.addPhoto(bia, albumId, newJpeg()), 'VALIDATION');
  await w.core.albums.addPhoto(caio, albumId, newJpeg());
});

test('bloqueio: não vê as fotos nem a presença de quem tem bloqueio, em nenhum sentido', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const photo = await w.core.albums.addPhoto(caio, albumId, newJpeg());
  await w.core.blocks.block(bia, caio);
  const view = await w.core.albums.get(bia, albumId);
  assert.equal(view.photos.length, 0);
  assert.deepEqual(view.members.map((m) => m.userId), [bia]);
  assert.equal(view.friendCount, 0);
  await rejectsWith(w.core.albums.photoMedia(bia, albumId, photo.id), 'NOT_FOUND');
  const fromCaio = await w.core.albums.get(caio, albumId);
  assert.deepEqual(fromCaio.members.map((m) => m.userId), [caio], 'quem foi bloqueado também não vê quem bloqueou');
});

test('postar no próprio perfil: só a foto que a pessoa enviou, e o post aparece no perfil', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const mine = await w.core.albums.addPhoto(bia, albumId, newJpeg());
  const theirs = await w.core.albums.addPhoto(caio, albumId, newJpeg());
  await rejectsWith(w.core.albums.postToProfile(bia, albumId, theirs.id, 'foto do Caio'), 'NOT_FOUND');
  const post = await w.core.albums.postToProfile(bia, albumId, mine.id, 'Que noite!');
  assert.equal(post.caption, 'Que noite!');
  assert.equal(post.placeName, 'Bar do Zé');
  assert.equal(post.images.length, 1);
  assert.equal(post.author.userId, bia);
});

test('aviso do dia seguinte: uma vez, a partir das 10 h, só para quem foi, contando só os amigos sem bloqueio', async () => {
  const { w, ana, bia, caio, dani } = await openedAlbum();
  const dayNote = async (id: string) => (await w.core.notifications.list(id)).items.filter((n) => n.type === 'ALBUM_SUMMARY');
  assert.equal(await w.core.albums.sendSummaries(), 0, 'no mesmo dia, nada');
  // 14:00 UTC do dia 13 é a hora do evento (11:00 em SP); aqui são 15:00 UTC (12:00 em SP) do mesmo dia.
  w.clock.tick(18 * HOUR); // 09:00 UTC (06:00 em SP) do dia 14
  assert.equal(await w.core.albums.sendSummaries(), 0, 'antes das 10 h de SP, nada');
  w.clock.tick(4 * HOUR); // 13:00 UTC = 10:00 em SP
  assert.equal(await w.core.albums.sendSummaries(), 2);
  assert.equal(await w.core.albums.sendSummaries(), 0, 'não repete');
  const [n] = await dayNote(bia);
  assert.deepEqual([n?.title, n?.body, n?.url], ['Você foi em Bar do Zé ontem?', 'Se foi, coloque suas fotos para o amigo que também foi ver', '/eventos/e1?aba=album&foi=1']);
  assert.equal((await dayNote(caio)).length, 1);
  assert.equal((await dayNote(dani)).length, 0);
  assert.equal((await dayNote(ana)).length, 0);
});

test('aviso do dia seguinte: bloqueio tira o outro da conta e o texto vai no plural', async () => {
  const s = await setup();
  const { w, ana, bia, caio, dani } = s;
  await w.core.eventPages.go(dani, 'e1');
  await w.core.eventPages.go(ana, 'e1');
  w.clock.tick(3 * HOUR);
  await w.core.albums.syncEvents();
  await w.core.blocks.block(caio, dani);
  w.clock.tick(23 * HOUR); // 14:00 UTC do dia seguinte (11:00 em SP)
  assert.equal(await w.core.albums.sendSummaries(), 4);
  const title = async (id: string) => (await w.core.notifications.list(id)).items.find((n) => n.type === 'ALBUM_SUMMARY')?.title;
  const body = async (id: string) => (await w.core.notifications.list(id)).items.find((n) => n.type === 'ALBUM_SUMMARY')?.body;
  assert.equal(await title(bia), 'Você foi em Bar do Zé ontem?');
  assert.equal(await body(bia), 'Se foi, coloque suas fotos para os 3 amigos que também foram verem');
  assert.equal(await body(caio), 'Se foi, coloque suas fotos para os 2 amigos que também foram verem');
  assert.equal(await body(dani), 'Se foi, coloque suas fotos para os 2 amigos que também foram verem');
});

test('depois de dois dias o aviso não sai mais', async () => {
  const { w } = await openedAlbum();
  w.clock.tick(60 * HOUR);
  assert.equal(await w.core.albums.sendSummaries(), 0);
});

/** Ana e Bia (amigas) com o NOW ligado; Bia aceita o convite de Ana. */
async function nowMatch() {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await w.core.follows.follow(ana!, bia!);
  await w.core.follows.follow(bia!, ana!);
  await w.core.flash.turnOn(ana!, { hours: 3 });
  await w.core.flash.turnOn(bia!, { hours: 3 });
  const invite = await w.core.flash.invite(ana!, bia!);
  await w.core.flash.respond(bia!, invite.id, 'accept');
  return { w, ana: ana!, bia: bia!, caio: caio!, inviteId: invite.id };
}

test('NOW: o encontro só ganha álbum se quem encerra pedir; o álbum é só dos dois e se chama "Encontro com" a outra pessoa', async () => {
  const { w, ana, bia, caio, inviteId } = await nowMatch();
  assert.deepEqual(await w.core.albums.list(ana), [], 'aceitar não cria álbum');
  const ended = await w.core.flash.end(ana, inviteId, { album: true });
  assert.ok(ended.ended && ended.albumId);
  const [album] = await w.core.albums.list(ana);
  assert.deepEqual([album?.kind, album?.friendCount, album?.id], ['FLASH', 1, ended.albumId]);
  assert.equal(album?.otherName, 'bia');
  assert.equal((await w.core.albums.list(bia))[0]?.otherName, 'ana', 'para cada um, o nome do outro');
  assert.equal(album?.canDelete, true);
  assert.deepEqual(await w.core.albums.list(caio), []);
  await w.core.albums.addPhoto(bia, album!.id, newJpeg());
  assert.deepEqual(await w.core.albums.recap(ana), [], 'encontro do NOW não entra nos últimos rolês da Home');
  await rejectsWith(w.core.albums.get(caio, album!.id), 'NOT_FOUND');
  // O convite do NOW some do banco em 24 h; o álbum continua.
  w.clock.tick(27 * HOUR);
  assert.equal((await w.core.albums.get(ana, album!.id)).photos.length, 1);
  assert.equal(await w.core.albums.sendSummaries(), 0, 'encontro do NOW não ganha o aviso do dia seguinte');
  assert.equal((await w.core.notifications.list(ana)).items.some((n) => n.title.startsWith('Ontem')), false);
});

test('NOW: encerrar sem pedir não cria álbum; quem não encerrou ainda pode pedir depois', async () => {
  const { w, ana, bia, inviteId } = await nowMatch();
  assert.deepEqual(await w.core.flash.end(ana, inviteId), { ended: true });
  assert.deepEqual(await w.core.albums.list(ana), []);
  assert.deepEqual(await w.core.albums.list(bia), []);
  const later = await w.core.flash.end(bia, inviteId, { album: true });
  assert.ok(!later.ended && later.albumId, 'o encontro já tinha acabado, mas o álbum nasce');
  assert.equal((await w.core.albums.list(ana)).length, 1);
});

test('excluir álbum do NOW: qualquer um dos dois apaga para os dois, e ele não volta', async () => {
  const { w, ana, bia, caio, inviteId } = await nowMatch();
  const { albumId } = await w.core.flash.end(ana, inviteId, { album: true });
  await w.core.albums.addPhoto(ana, albumId!, newJpeg());
  await rejectsWith(w.core.albums.remove(caio, albumId!), 'NOT_FOUND');
  assert.deepEqual(await w.core.albums.remove(bia, albumId!), { removed: 'ALL' });
  assert.deepEqual(await w.core.albums.list(ana), []);
  await rejectsWith(w.core.albums.get(ana, albumId!), 'NOT_FOUND');
  assert.equal((await w.core.flash.end(ana, inviteId, { album: true })).albumId, undefined, 'pedir de novo não ressuscita');
  assert.deepEqual(await w.core.albums.recap(ana), []);
});

test('excluir álbum de evento: quem organiza apaga para todos; quem foi só tira da própria lista', async () => {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana!, { images: [newJpeg()], placeName: 'Praça', event: { title: 'Corrida', startsAt: start, kind: 'SPORT' } });
  for (const id of [bia!, caio!]) await w.core.eventPages.go(id, ev.id);
  w.clock.tick(2 * HOUR);
  await w.core.albums.syncEvents();
  const [mine] = await w.core.albums.list(bia!);
  assert.ok(mine);
  assert.equal(mine.canDelete, false);
  assert.equal(mine.otherName, null);
  assert.equal((await w.core.albums.list(ana!))[0]?.canDelete, true, 'quem organiza pode apagar');
  await w.core.albums.addPhoto(caio!, mine.id, newJpeg());

  // Bia tira da lista dela: some só para ela, e o job não traz de volta.
  assert.deepEqual(await w.core.albums.remove(bia!, mine.id), { removed: 'MINE' });
  await w.core.albums.syncEvents();
  assert.deepEqual(await w.core.albums.list(bia!), []);
  assert.equal((await w.core.albums.list(caio!)).length, 1);
  const tab = await w.core.albums.forEvent(bia!, ev.id);
  assert.ok(tab.state === 'OPEN' && tab.album.id === mine.id, 'na página do evento o álbum continua');

  // Ana (organiza) também pode tirar só da lista dela: o álbum continua para os outros.
  assert.deepEqual(await w.core.albums.remove(ana!, mine.id, true), { removed: 'MINE' });
  assert.deepEqual(await w.core.albums.list(ana!), []);
  assert.equal((await w.core.albums.list(caio!)).length, 1, 'só saiu da lista da Ana');

  // Ana (organiza) apaga para todos: some da lista, a aba avisa e o job não recria.
  assert.deepEqual(await w.core.albums.remove(ana!, mine.id), { removed: 'ALL' });
  await w.core.albums.syncEvents();
  assert.deepEqual(await w.core.albums.list(caio!), []);
  assert.deepEqual(await w.core.albums.forEvent(caio!, ev.id), { state: 'DELETED' });
  await rejectsWith(w.core.albums.get(caio!, mine.id), 'NOT_FOUND');
});

test('aba Álbum do evento: antes de começar avisa; depois abre só para quem vai, entrando na hora e reaproveitando o mesmo álbum', async () => {
  const { w, bia, caio, dani } = await setup();
  assert.equal((await w.core.albums.forEvent(bia, 'e1')).state, 'SOON');
  w.clock.tick(3 * HOUR);
  const outside = await w.core.albums.forEvent(dani, 'e1');
  assert.ok(outside.state === 'OPEN' && !outside.album.canAdd, 'quem não confirmou vê o álbum sem poder pôr fotos');
  const mine = await w.core.albums.forEvent(bia, 'e1');
  assert.equal(mine.state, 'OPEN');
  if (mine.state !== 'OPEN') return;
  assert.equal(mine.album.title, 'Noite de samba');
  assert.equal(mine.album.canAdd, true);
  await w.core.albums.addPhoto(bia, mine.album.id, newJpeg(), false, undefined, 'PUBLIC');
  assert.equal(await w.core.albums.syncEvents(), 1, 'o job usa o mesmo álbum');
  const other = await w.core.albums.forEvent(caio, 'e1');
  assert.ok(other.state === 'OPEN' && other.album.id === mine.album.id && other.album.photoCount === 1);
  await rejectsWith(w.core.albums.forEvent(bia, 'nao-existe'), 'NOT_FOUND');
});

test('depois do evento: "Não fui" tira a presença e guarda na lista; "Eu fui" volta', async () => {
  const { w, bia } = await setup();
  await w.core.eventPages.go(bia, 'e1', true);
  w.clock.tick(8 * HOUR);
  const missed = await w.core.eventPages.setAttended(bia, 'e1', false);
  assert.deepEqual([missed.going, missed.missed], [false, true]);
  assert.deepEqual((await w.core.eventPages.listMissed(bia)).map((e) => e.id), ['e1']);
  const went = await w.core.eventPages.setAttended(bia, 'e1', true);
  assert.deepEqual([went.going, went.missed], [true, undefined]);
  assert.equal((await w.core.eventPages.listMissed(bia)).length, 0);
});

test('fotos novas: amigos que foram junto recebem um aviso (várias fotos de uma vez, um aviso só)', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  await w.core.follows.follow(bia, caio);
  await w.core.follows.follow(caio, bia);
  await w.core.albums.addPhoto(bia, albumId, newJpeg());
  await w.core.albums.addPhoto(bia, albumId, newJpeg());
  const toCaio = w.notifications.rows.filter((n) => n.userId === caio && n.dedupeKey?.startsWith('album-photos:'));
  assert.equal(toCaio.length, 1);
  assert.match(toCaio[0]!.url, /^\/eventos\/e1\?aba=album$/);
  assert.equal(w.notifications.rows.filter((n) => n.userId === bia && n.dedupeKey?.startsWith('album-photos:')).length, 0, 'quem postou não é avisado');
});

test('fotos novas: quem foi mas não é amigo não recebe aviso', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  await w.core.albums.addPhoto(bia, albumId, newJpeg());
  assert.equal(w.notifications.rows.filter((n) => n.userId === caio && n.dedupeKey?.startsWith('album-photos:')).length, 0);
});

test('marcação: quem postou marca quem foi; a pessoa pede e quem postou aprova; só no álbum', async () => {
  const { w, bia, caio, dani, albumId } = await openedAlbum();
  const photo = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  await rejectsWith(w.core.albums.tagPhoto(bia, albumId, photo.id, dani), 'VALIDATION', 'quem não foi não é marcado');
  await rejectsWith(w.core.albums.tagPhoto(caio, albumId, photo.id, caio), 'FORBIDDEN', 'só quem postou marca');

  await rejectsWith(w.core.albums.tagPhoto(bia, albumId, photo.id, bia), 'VALIDATION', 'na própria foto não se marca');
  await rejectsWith(w.core.albums.requestTag(bia, albumId, photo.id), 'VALIDATION');
  await rejectsWith(w.core.albums.requestTag(caio, albumId, photo.id, 2, 0.5), 'VALIDATION', 'ponto fora da foto');

  const asked = await w.core.albums.requestTag(caio, albumId, photo.id, 0.25, 0.75);
  assert.equal(asked.myTag, 'REQUESTED');
  assert.deepEqual(asked.tagSpots, [], 'pedido ainda não aparece na foto');
  assert.deepEqual(asked.tags, []);
  assert.deepEqual(asked.tagRequests, [], 'só quem postou vê os pedidos');
  const forBia = (await w.core.albums.get(bia, albumId)).photos[0]!;
  assert.deepEqual(forBia.tagRequests.map((p) => p.userId), [caio]);
  assert.ok(w.notifications.rows.some((n) => n.userId === bia && n.dedupeKey?.startsWith('album-tag-request:')));

  const approved = await w.core.albums.tagPhoto(bia, albumId, photo.id, caio);
  assert.deepEqual(approved.tags.map((p) => p.userId), [caio]);
  assert.deepEqual(approved.tagSpots, [{ userId: caio, x: 0.25, y: 0.75 }], 'aprovar mantém o ponto que a pessoa escolheu');
  const moved = await w.core.albums.tagPhoto(bia, albumId, photo.id, caio, 0.5, 0.5);
  assert.deepEqual(moved.tagSpots, [{ userId: caio, x: 0.5, y: 0.5 }]);
  assert.deepEqual(approved.tagRequests, []);
  assert.ok(w.notifications.rows.some((n) => n.userId === caio && n.title.includes('aprovou')));
  assert.equal((await w.core.albums.get(caio, albumId)).photos[0]!.myTag, 'TAGGED');

  await rejectsWith(w.core.albums.untagPhoto(caio, albumId, photo.id, bia), 'FORBIDDEN');
  const removed = await w.core.albums.untagPhoto(caio, albumId, photo.id, caio);
  assert.equal(removed.myTag, null);
});

test('curtidas: quem foi curte, vê quem curtiu e denuncia foto dos outros', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const photo = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  const liked = await w.core.albums.likePhoto(caio, albumId, photo.id, true);
  assert.deepEqual([liked.likeCount, liked.liked], [1, true]);
  await w.core.albums.likePhoto(caio, albumId, photo.id, true);
  assert.equal(w.notifications.rows.filter((n) => n.userId === bia && n.dedupeKey === `album-like:${photo.id}`).length, 1);
  assert.deepEqual((await w.core.albums.photoLikes(bia, albumId, photo.id)).map((p) => p.userId), [caio]);
  const unliked = await w.core.albums.likePhoto(caio, albumId, photo.id, false);
  assert.deepEqual([unliked.likeCount, unliked.liked], [0, false]);

  assert.deepEqual(await w.core.albums.reportPhoto(caio, albumId, photo.id, 'SPAM'), { reported: true });
  await rejectsWith(w.core.albums.reportPhoto(bia, albumId, photo.id, 'SPAM'), 'FORBIDDEN');
});

test('a mesma foto não aparece duas vezes: enviar de novo devolve a que já está, e cópias antigas ficam escondidas', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const image = newJpeg();
  const first = await w.core.albums.addPhoto(bia, albumId, image, false, undefined, 'PUBLIC');
  const again = await w.core.albums.addPhoto(bia, albumId, image, false, undefined, 'PUBLIC');
  assert.equal(again.id, first.id, 'a mesma pessoa envia de novo: não cria outra');
  const fromCaio = await w.core.albums.addPhoto(caio, albumId, image, false, undefined, 'PUBLIC');
  assert.equal(fromCaio.id, first.id, 'outra pessoa envia a mesma imagem: também não repete');
  await w.core.albums.addPhoto(caio, albumId, newJpeg(), false, undefined, 'PUBLIC');
  assert.equal((await w.core.albums.get(caio, albumId)).photos.length, 2);
  // Cópias gravadas antes da regra (mesmos bytes, ids diferentes) aparecem uma vez só.
  const old = await w.albums.findPhoto(albumId, first.id);
  await w.albums.addPhoto({ ...old!, id: w.ids.next(), createdAt: w.clock.now() });
  const view = await w.core.albums.get(caio, albumId);
  assert.equal(view.photos.length, 2);
  assert.equal(view.photoCount, 2);
  assert.equal(view.photos[0]?.id, first.id, 'fica a mais antiga');
});

test('quem vê: pública para todos do evento; só marcados; só amigos que foram; quem postou e marcados sempre veem', async () => {
  const { w, ana, bia, caio, dani, albumId } = await openedAlbum();
  // Bia e Caio foram e são amigos; Dani não foi, mas é amiga da Bia; Ana não foi e não é amiga de ninguém.
  for (const [a, b] of [[bia, caio], [bia, dani]] as const) {
    await w.core.follows.follow(a, b);
    await w.core.follows.follow(b, a);
  }
  const pub = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  const friends = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'FRIENDS');
  const tagged = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'TAGGED');
  assert.deepEqual([pub.visibility, pub.isPublic], ['PUBLIC', true], 'pública em evento de local vai para as fotos do local');
  assert.equal(friends.isPublic, false);
  await rejectsWith(w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'QUALQUER'), 'VALIDATION');
  await rejectsWith(w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'GROUP', 'nao-existe'), 'VALIDATION', 'grupo tem que ser do evento e seu');

  const ids = async (who: string) => (await w.core.albums.get(who, albumId)).photos.map((p) => p.id).sort();
  assert.deepEqual(await ids(bia), [pub.id, friends.id, tagged.id].sort(), 'quem postou vê todas');
  assert.deepEqual(await ids(caio), [pub.id, friends.id].sort(), 'amigo que foi vê pública e de amigos');
  assert.deepEqual(await ids(dani), [pub.id], 'amiga que não foi só vê a pública');
  assert.deepEqual(await ids(ana), [pub.id], 'quem não foi nem é amigo só vê a pública');
  await rejectsWith(w.core.albums.photoMedia(dani, albumId, friends.id), 'NOT_FOUND', 'o servidor não entrega a foto a quem não vê');
  await rejectsWith(w.core.albums.likePhoto(ana, albumId, tagged.id, true), 'NOT_FOUND');
  assert.equal((await w.core.albums.photoMedia(ana, albumId, pub.id)).mime, 'image/jpeg');

  // Marcado sempre vê: Caio passa a ver a "só marcados".
  await w.core.albums.tagPhoto(bia, albumId, tagged.id, caio);
  assert.deepEqual(await ids(caio), [pub.id, friends.id, tagged.id].sort());
  const summary = (await w.core.albums.list(caio))[0]!;
  assert.equal(summary.photoCount, 3);

  // Troca depois: a pública vira só marcados e some para quem não foi (e das fotos do local).
  const changed = await w.core.albums.setPhotoVisibility(bia, albumId, pub.id, 'TAGGED');
  assert.deepEqual([changed.visibility, changed.isPublic], ['TAGGED', false]);
  assert.deepEqual(await ids(ana), []);
  await rejectsWith(w.core.albums.setPhotoVisibility(caio, albumId, pub.id, 'PUBLIC'), 'NOT_FOUND', 'só quem postou troca');
  // Quem não foi não põe foto nem pede marcação.
  await rejectsWith(w.core.albums.addPhoto(dani, albumId, newJpeg(), false, undefined, 'PUBLIC'), 'NOT_FOUND');
  const back = await w.core.albums.setPhotoVisibility(bia, albumId, pub.id, 'PUBLIC');
  await rejectsWith(w.core.albums.requestTag(dani, albumId, back.id), 'FORBIDDEN');
});

test('quem vê: só um grupo do evento (um evento pode ter vários grupos)', async () => {
  const w = makeWorld();
  const { ana, bia, caio, dani } = await w.signUpMany('ana', 'bia', 'caio', 'dani');
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana!, { images: [newJpeg()], placeName: 'Praça', event: { title: 'Corrida', startsAt: start, kind: 'SPORT' } });
  for (const id of [bia!, caio!, dani!]) await w.core.eventPages.go(id, ev.id);
  // Bia cria um grupo só com o Caio, ligado ao evento.
  const group = await w.conversations.createGroup({ id: '00000000-0000-4000-8000-0000000000a1', name: 'Turma da Bia', ownerId: bia!, now: w.clock.now(), eventPostId: ev.id });
  await w.conversations.addParticipant(group.id, caio!, w.clock.now());
  w.clock.tick(2 * HOUR);
  await w.core.albums.syncEvents();
  const opened = await w.core.albums.forEvent(bia!, ev.id);
  assert.ok(opened.state === 'OPEN');
  if (opened.state !== 'OPEN') return;
  assert.deepEqual(opened.album.groups, [{ id: group.id, name: 'Turma da Bia' }]);
  const photo = await w.core.albums.addPhoto(bia!, opened.album.id, newJpeg(), false, undefined, 'GROUP', group.id);
  assert.deepEqual(photo.group, { id: group.id, name: 'Turma da Bia' });
  await rejectsWith(w.core.albums.addPhoto(dani!, opened.album.id, newJpeg(), false, undefined, 'GROUP', group.id), 'VALIDATION', 'só um grupo em que você está');
  const sees = async (who: string) => (await w.core.albums.get(who, opened.album.id)).photos.some((p) => p.id === photo.id);
  assert.equal(await sees(caio!), true, 'quem está no grupo vê');
  assert.equal(await sees(dani!), false, 'quem foi mas não está no grupo não vê');
  assert.equal(await sees(ana!), false, 'nem o dono do evento');
});

test('HD: a versão leve vai no mosaico e a grande só sai com hd; sem HD, devolve a leve', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const small = newJpeg();
  const big = `data:image/webp;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(300 * 1024, 7)]).toString('base64')}`;
  const photo = await w.core.albums.addPhoto(bia, albumId, small, false, big, 'PUBLIC');
  assert.equal(photo.hd, true);
  assert.equal((await w.core.albums.get(caio, albumId)).photos[0]?.hd, true);
  assert.equal((await w.core.albums.photoMedia(caio, albumId, photo.id)).mime, 'image/jpeg');
  const hd = await w.core.albums.photoMedia(caio, albumId, photo.id, true);
  assert.equal(hd.mime, 'image/webp');
  assert.equal(hd.data.length, 12 + 300 * 1024);
  const plain = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  assert.equal(plain.hd, false);
  assert.equal((await w.core.albums.photoMedia(caio, albumId, plain.id, true)).mime, 'image/jpeg');
  const huge = `data:image/webp;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(900 * 1024, 7)]).toString('base64')}`;
  await rejectsWith(w.core.albums.addPhoto(bia, albumId, newJpeg(), false, huge), 'VALIDATION');
});

test('limite do evento: quem organiza aperta quem vê; a escolha de cada foto fica guardada e volta se afrouxar', async () => {
  const w = makeWorld();
  const { ana, bia, caio, dani } = await w.signUpMany('ana', 'bia', 'caio', 'dani');
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana!, { images: [newJpeg()], placeName: 'Praça', event: { title: 'Corrida', startsAt: start, kind: 'SPORT' } });
  for (const id of [bia!, caio!]) await w.core.eventPages.go(id, ev.id);
  // Antes de começar, quem organiza já deixa o limite pronto; convidado não muda.
  const soon = await w.core.albums.forEvent(ana!, ev.id);
  assert.ok(soon.state === 'SOON' && soon.canSetLimit && soon.limit === 'ANY');
  await rejectsWith(w.core.albums.setEventLimit(bia!, ev.id, 'ANY'), 'FORBIDDEN');
  await rejectsWith(w.core.albums.setEventLimit(ana!, ev.id, 'TUDO'), 'VALIDATION');
  assert.deepEqual(await w.core.albums.setEventLimit(ana!, ev.id, 'NO_PUBLIC'), { limit: 'NO_PUBLIC' });
  w.clock.tick(2 * HOUR);
  await w.core.albums.syncEvents();
  const opened = await w.core.albums.forEvent(bia!, ev.id);
  assert.ok(opened.state === 'OPEN');
  if (opened.state !== 'OPEN') return;
  assert.deepEqual([opened.album.limit, opened.album.canSetLimit], ['NO_PUBLIC', false]);
  const albumId = opened.album.id;
  await rejectsWith(w.core.albums.addPhoto(bia!, albumId, newJpeg(), false, undefined, 'PUBLIC'), 'VALIDATION', 'nada público: a pública é recusada');
  const tagged = await w.core.albums.addPhoto(bia!, albumId, newJpeg(), false, undefined, 'TAGGED');

  // Afrouxa: Bia deixa uma pública; quem não foi vê.
  await w.core.albums.setEventLimit(ana!, ev.id, 'ANY');
  const pub = await w.core.albums.addPhoto(bia!, albumId, newJpeg(), false, undefined, 'PUBLIC');
  const ids = async (who: string) => (await w.core.albums.get(who, albumId)).photos.map((p) => p.id);
  assert.deepEqual(await ids(dani!), [pub.id]);

  // Aperta para só marcados: a pública some para quem não está marcado, mas a escolha fica guardada.
  await w.core.albums.setEventLimit(ana!, ev.id, 'TAGGED_ONLY');
  assert.deepEqual(await ids(dani!), []);
  assert.deepEqual(await ids(caio!), []);
  const mine = (await w.core.albums.get(bia!, albumId)).photos.find((p) => p.id === pub.id)!;
  assert.deepEqual([mine.visibility, mine.limitedByEvent, mine.chosenVisibility], ['TAGGED', true, 'PUBLIC'], 'quem postou vê que o limite do evento está valendo');
  assert.equal((await w.core.albums.get(bia!, albumId)).photos.find((p) => p.id === tagged.id)?.limitedByEvent, false);
  assert.equal((await w.core.albums.get(ana!, albumId)).canSetLimit, true);

  // Afrouxa de novo: volta a valer a escolha.
  await w.core.albums.setEventLimit(ana!, ev.id, 'ANY');
  assert.deepEqual(await ids(dani!), [pub.id]);
});

test('a mesma foto em mais qualidade troca a que já está, mantendo curtidas e marcações; em menos qualidade, fica a que já está', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const phash = 'a5'.repeat(32);
  const nearly = `a4${'a5'.repeat(31)}`; // 1 bit diferente
  const first = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC', undefined, { phash, width: 720, height: 960 });
  await w.core.albums.likePhoto(caio, albumId, first.id, true);
  const hdBytes = `data:image/webp;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(2000, 3)]).toString('base64')}`;
  const better = await w.core.albums.addPhoto(caio, albumId, newJpeg(), false, hdBytes, 'PUBLIC', undefined, { phash: nearly, width: 1536, height: 2048 });
  assert.equal(better.id, first.id, 'não cria outra');
  const view = await w.core.albums.get(bia, albumId);
  assert.equal(view.photos.length, 1);
  assert.equal(view.photos[0]?.hd, true, 'ficou a versão em HD');
  assert.equal(view.photos[0]?.likeCount, 1, 'curtidas ficam');
  assert.equal(view.photos[0]?.author.userId, bia, 'autor fica');
  const worse = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC', undefined, { phash, width: 360, height: 480 });
  assert.equal(worse.id, first.id);
  assert.equal((await w.core.albums.photoMedia(bia, albumId, first.id, true)).mime, 'image/webp', 'a menor não troca a HD');
  // Outra foto (impressão bem diferente, ou outra proporção) entra normalmente.
  await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC', undefined, { phash: '5a'.repeat(32), width: 720, height: 960 });
  await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC', undefined, { phash, width: 960, height: 720 });
  assert.equal((await w.core.albums.get(bia, albumId)).photos.length, 3);
});

test('Home: o rolê recente fica enquanto há fotos para pôr ou curtir, respeita quem vê e sai depois de 3 dias', async () => {
  const { w, bia, caio, dani, albumId } = await openedAlbum();
  const [fresh] = await w.core.albums.recap(bia);
  assert.deepEqual([fresh?.id, fresh?.myPhotoCount, fresh?.toLikeCount, fresh?.canAdd], [albumId, 0, 0, true], 'sem fotos: aparece para pôr as suas');
  assert.deepEqual(await w.core.albums.recap(dani), [], 'quem não foi não vê');

  // Bia põe uma foto: para ela já não há o que fazer; para Caio, há uma para curtir.
  const pub = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC');
  assert.deepEqual(await w.core.albums.recap(bia), []);
  const [forCaio] = await w.core.albums.recap(caio);
  assert.deepEqual([forCaio?.toLikeCount, forCaio?.toLikePhotoId, forCaio?.previewPhotoIds], [1, pub.id, [pub.id]]);

  // Foto só para marcados não conta para quem não está marcado.
  await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'TAGGED');
  assert.equal((await w.core.albums.recap(caio))[0]?.othersPhotoCount, 1);

  // Caio curte e põe a dele: some da Home dele.
  await w.core.albums.likePhoto(caio, albumId, pub.id, true);
  assert.equal((await w.core.albums.recap(caio))[0]?.toLikeCount, 0, 'ainda falta pôr as fotos dele');
  await w.core.albums.addPhoto(caio, albumId, newJpeg(), false, undefined, 'PUBLIC');
  assert.deepEqual(await w.core.albums.recap(caio), []);

  // Bia agora tem a foto do Caio para curtir, até passar dos 3 dias.
  assert.equal((await w.core.albums.recap(bia)).length, 1);
  w.clock.tick(3 * 24 * HOUR);
  assert.deepEqual(await w.core.albums.recap(bia), []);
});

test('Home: o rolê aberto pelo cartão fica marcado como visto, por pessoa', async () => {
  const { w, bia, caio, dani, albumId } = await openedAlbum();
  assert.equal((await w.core.albums.recap(bia))[0]?.opened, false);
  await w.core.albums.markRecapOpened(bia, albumId);
  assert.equal((await w.core.albums.recap(bia))[0]?.opened, true, 'abriu: a Home pode recolher a seção');
  assert.equal((await w.core.albums.recap(caio))[0]?.opened, false, 'é por pessoa');
  await assert.rejects(() => w.core.albums.markRecapOpened(dani, albumId), /não encontrado/, 'quem não foi não marca');
});

test('Home: quem disse "Não fui" não vê o rolê', async () => {
  const { w, bia, albumId } = await openedAlbum();
  assert.equal((await w.core.albums.recap(bia))[0]?.id, albumId);
  w.clock.tick(5 * HOUR);
  await w.core.eventPages.setAttended(bia, 'e1', false);
  assert.deepEqual(await w.core.albums.recap(bia), []);
});

test('Home: rolê de evento excluído não aparece em "Seus últimos rolês"', async () => {
  const { w, ana, bia, eventId } = await startedUserEvent();
  await w.core.albums.syncEvents();
  assert.equal((await w.core.albums.recap(bia)).length, 1);
  await w.core.posts.delete(ana, eventId);
  assert.deepEqual(await w.core.albums.recap(bia), [], 'evento de pessoa excluído');
  assert.deepEqual(await w.core.albums.recap(ana), []);
});

test('Home: rolê de evento de local excluído não aparece', async () => {
  const { w, bia, albumId } = await openedAlbum();
  assert.equal((await w.core.albums.recap(bia))[0]?.id, albumId);
  await w.places.deleteEvent('v1', 'e1');
  assert.deepEqual(await w.core.albums.recap(bia), []);
});

/** Evento de pessoa (Ana) que já começou, com o feed aberto para todos; Bia vai. */
async function startedUserEvent() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana, { images: [JPEG], placeName: 'Praça', event: { title: 'Piquenique', startsAt: start, kind: 'OTHER' } });
  await w.core.eventPages.go(bia, ev.id);
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  w.clock.tick(2 * HOUR);
  return { w, ana, bia, caio, eventId: ev.id };
}

async function eventAlbum(w: ReturnType<typeof makeWorld>, viewer: string, eventId: string) {
  const tab = await w.core.albums.forEvent(viewer, eventId);
  assert.equal(tab.state, 'OPEN');
  return (tab as { album: Awaited<ReturnType<typeof w.core.albums.get>> }).album;
}

test('publicação com foto no feed do evento vai para o álbum quando a pessoa pede, com o texto como legenda; apagar a publicação tira a foto', async () => {
  const { w, ana, bia, eventId } = await startedUserEvent();
  const img = newJpeg();
  const post = await w.core.feed.create(bia, 'event', eventId, { body: 'Que dia!', images: [img, newJpeg()], album: true });
  await w.core.feed.create(bia, 'event', eventId, { body: 'Só texto não vai' });
  await w.core.feed.create(bia, 'event', eventId, { body: 'Sem pedir não vai', images: [newJpeg()] });
  const album = await eventAlbum(w, ana, eventId);
  assert.equal(album.photos.length, 2);
  assert.deepEqual(album.photos.map((p) => [p.caption, p.fromFeed, p.visibility]), [['Que dia!', true, 'PUBLIC'], ['Que dia!', true, 'PUBLIC']]);
  // A mesma foto enviada de novo ao álbum não duplica.
  await w.core.albums.addPhoto(bia, album.id, img);
  assert.equal((await w.core.albums.get(ana, album.id)).photos.length, 2);
  await w.core.feed.remove(bia, post.id);
  assert.equal((await w.core.albums.get(ana, album.id)).photos.length, 0);
});

test('publicação com foto antes do evento começar aparece no álbum quando ele abre', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  const start = new Date(w.clock.now().getTime() + 60 * MIN).toISOString();
  const ev = await w.core.posts.create(ana!, { images: [JPEG], placeName: 'Praça', event: { title: 'Festa', startsAt: start, kind: 'OTHER' } });
  await w.core.feed.create(ana!, 'event', ev.id, { body: 'Flyer', images: [newJpeg()], album: true });
  assert.equal((await w.core.albums.forEvent(ana!, ev.id)).state, 'SOON');
  w.clock.tick(2 * HOUR);
  assert.equal((await eventAlbum(w, ana!, ev.id)).photos.length, 1);
});

test('publicação moderada só vai para o álbum quando quem organiza aprova', async () => {
  const { w, ana, bia, eventId } = await startedUserEvent();
  await w.core.feed.setPolicy(ana, 'event', eventId, 'MODERATED');
  const post = await w.core.feed.create(bia, 'event', eventId, { images: [newJpeg()], album: true });
  assert.equal((await eventAlbum(w, ana, eventId)).photos.length, 0);
  await w.core.feed.approve(ana, post.id);
  const album = await eventAlbum(w, ana, eventId);
  assert.equal(album.photos.length, 1);
  assert.equal(album.photos[0]?.caption, null);
});

test('legenda: quem postou escreve, troca e tira; os outros não mexem', async () => {
  const { w, bia, caio, albumId } = await openedAlbum();
  const photo = await w.core.albums.addPhoto(bia, albumId, newJpeg(), false, undefined, 'PUBLIC', undefined, undefined, '  No palco  ');
  assert.equal(photo.caption, 'No palco');
  assert.equal((await w.core.albums.setPhotoCaption(bia, albumId, photo.id, 'Com a galera')).caption, 'Com a galera');
  assert.equal((await w.core.albums.get(caio, albumId)).photos[0]?.caption, 'Com a galera');
  await rejectsWith(w.core.albums.setPhotoCaption(caio, albumId, photo.id, 'minha'), 'NOT_FOUND');
  await rejectsWith(w.core.albums.setPhotoCaption(bia, albumId, photo.id, 'x'.repeat(501)), 'VALIDATION');
  assert.equal((await w.core.albums.setPhotoCaption(bia, albumId, photo.id, '')).caption, null);
});

test('capa: quem organiza escolhe qualquer foto do álbum; quem foi não escolhe; sem escolha, vale a primeira', async () => {
  const { w, ana, bia, eventId } = await startedUserEvent();
  const album = await eventAlbum(w, bia, eventId);
  assert.deepEqual([album.canSetCover, (await eventAlbum(w, ana, eventId)).canSetCover], [false, true]);
  const first = await w.core.albums.addPhoto(bia, album.id, newJpeg(), false, undefined, 'PUBLIC');
  const second = await w.core.albums.addPhoto(bia, album.id, newJpeg(), false, undefined, 'PUBLIC');
  assert.deepEqual([(await w.core.albums.get(bia, album.id)).coverPhotoId, (await w.core.albums.get(bia, album.id)).coverChosen], [first.id, false]);
  await rejectsWith(w.core.albums.setCover(bia, album.id, second.id), 'FORBIDDEN');
  const set = await w.core.albums.setCover(ana, album.id, second.id);
  assert.deepEqual([set.coverPhotoId, set.coverChosen], [second.id, true]);
  assert.equal((await w.core.albums.list(bia))[0]?.coverPhotoId, second.id, 'a lista de álbuns usa a capa escolhida');
  // Foto só para marcados: quem não vê continua com a primeira que vê.
  const hidden = await w.core.albums.addPhoto(ana, album.id, newJpeg(), false, undefined, 'TAGGED');
  await w.core.albums.setCover(ana, album.id, hidden.id);
  assert.equal((await w.core.albums.get(bia, album.id)).coverPhotoId, first.id);
  assert.equal((await w.core.albums.setCover(ana, album.id, null)).coverChosen, false);
});
