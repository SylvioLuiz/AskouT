import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST_IMAGES_MAX } from './post-service.ts';
import { postsOnly, rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  return { w, ana, bia, caio };
}

test('post com uma foto, sem legenda', async () => {
  const { w, ana } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  assert.equal(post.caption, null);
  assert.equal(post.images.length, 1);
  assert.equal(post.images[0]!.kind, 'UPLOAD');
  assert.equal(post.mine, true);
  const bytes = await w.core.posts.image(post.images[0]!.id);
  assert.equal(bytes?.mime, 'image/jpeg');
});

test('carrossel: mantém a ordem e aceita no máximo 5 fotos', async () => {
  const { w, ana } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: '  Noite boa  ', images: [JPEG(1), JPEG(2), JPEG(3)] });
  assert.equal(post.caption, 'Noite boa');
  const sizes = await Promise.all(post.images.map(async (i) => (await w.core.posts.image(i.id))!.data.length));
  assert.deepEqual(sizes, [5, 6, 7]);
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: Array.from({ length: POST_IMAGES_MAX + 1 }, () => JPEG()) }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, {}), 'VALIDATION');
});

test('foto do lugar (Google): vale como foto, com autor; só uma por post; pode misturar com enviadas', async () => {
  const { w, ana } = await setup();
  const post = await w.core.posts.create(ana, {
    caption: 'Bom demais',
    placeName: 'Bar do Zé',
    placeAddress: 'Rua A, 10',
    images: [{ placePhotoRef: 'places/ChIJ/photos/x', placePhotoAuthor: 'Maria' }, JPEG()],
  });
  assert.equal(post.images[0]!.kind, 'PLACE');
  assert.equal(post.images[0]!.photoRef, 'places/ChIJ/photos/x');
  assert.equal(post.images[0]!.photoAuthor, 'Maria');
  assert.equal(post.placeName, 'Bar do Zé');
  assert.equal(await w.core.posts.image(post.images[0]!.id), undefined, 'foto do lugar não tem bytes guardados');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [{ placePhotoRef: 'a' }, { placePhotoRef: 'b' }] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [{ placePhotoRef: '' }] }), 'VALIDATION');
});

test('recusa arquivo que não é imagem, imagem grande demais e legenda longa', async () => {
  const { w, ana } = await setup();
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: ['data:text/html;base64,PGI+'] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [`data:image/jpeg;base64,${Buffer.from([1, 2, 3, 4]).toString('base64')}`] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG(200_000)] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], caption: 'x'.repeat(501) }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], caption: 5 }), 'VALIDATION');
});

test('perfil: lista os posts do mais recente, com paginação; privado só para quem segue', async () => {
  const { w, ana, bia, caio } = await setup();
  for (const c of ['um', 'dois', 'três']) {
    await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: c, images: [JPEG()] });
    w.clock.tick(1000);
  }
  const page = await w.core.posts.listByUsername(bia, 'ana', { limit: 2 });
  assert.deepEqual(page.items.map((p) => p.caption), ['três', 'dois']);
  assert.equal(page.total, 3);
  assert.equal(page.hasMore, true);
  const rest = await w.core.posts.listByUsername(bia, 'ana', { limit: 2, offset: 2 });
  assert.deepEqual(rest.items.map((p) => p.caption), ['um']);
  assert.equal(rest.hasMore, false);
  // perfil público: qualquer um vê; privado: só quem segue (com aprovação)
  assert.equal((await w.core.posts.listByUsername(caio, 'ana')).items.length, 3);
  await w.core.profiles.setPrivacy(ana, true);
  await rejectsWith(w.core.posts.listByUsername(caio, 'ana'), 'FORBIDDEN');
  assert.equal((await w.core.posts.listByUsername(bia, 'ana')).items.length, 3, 'quem já segue continua vendo');
  const only = await w.core.posts.get(bia, (await w.core.posts.listByUsername(ana, 'ana')).items[0]!.id);
  assert.equal(only.mine, false);
  await rejectsWith(w.core.posts.get(caio, only.id), 'NOT_FOUND');
});

test('bloqueio esconde os posts nos dois sentidos', async () => {
  const { w, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  await w.core.blocks.block(ana, bia);
  await rejectsWith(w.core.posts.listByUsername(bia, 'ana'), 'NOT_FOUND');
  await rejectsWith(w.core.posts.get(bia, post.id), 'NOT_FOUND');
  assert.equal((await w.core.posts.feed(bia)).items.length, 0);
});

test('feed: seus posts e os de quem você segue, amigo ou não', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.follows.follow(ana, caio); // só segue: não é amigo, mas o post aparece
  await w.core.posts.create(bia, { placeName: 'Bar do Zé', caption: 'da Bia', images: [JPEG()] });
  w.clock.tick(1000);
  await w.core.posts.create(caio, { placeName: 'Bar do Zé', caption: 'do Caio', images: [JPEG()] });
  w.clock.tick(1000);
  await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: 'da Ana', images: [JPEG()] });
  const feed = await w.core.posts.feed(ana);
  assert.deepEqual(postsOnly(feed.items).map((p) => p.caption), ['da Ana', 'do Caio', 'da Bia']);
  assert.equal(postsOnly(feed.items)[2]!.author.username, 'bia');
  assert.equal(feed.hasMore, false);
  assert.equal(feed.total, null);
});

test('apagar: só o autor; some do perfil e do feed e a foto deixa de existir', async () => {
  const { w, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  await rejectsWith(w.core.posts.delete(bia, post.id), 'NOT_FOUND');
  assert.deepEqual(await w.core.posts.delete(ana, post.id), { deleted: true });
  await rejectsWith(w.core.posts.delete(ana, post.id), 'NOT_FOUND');
  assert.equal((await w.core.posts.feed(bia)).items.length, 0);
  assert.equal(await w.core.posts.image(post.images[0]!.id), undefined);
  await rejectsWith(w.core.posts.get(ana, 'nao-existe'), 'NOT_FOUND');
});

test('marcar amigos: privado só amigos, fica pendente, avisa e só entra no feed e no perfil depois de aceitar', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.profiles.setPrivacy(caio, true);
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [caio] }), 'VALIDATION');
  await w.core.profiles.setPrivacy(caio, false);
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: 'bia' }), 'VALIDATION');
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: 'Com a Bia', images: [JPEG()], tagUserIds: [bia, bia, ana] });
  assert.deepEqual(post.tags.map((t) => [t.user.username, t.status]), [['bia', 'PENDING']], 'duplicado e a própria pessoa são ignorados');
  const news = await w.core.notifications.list(bia);
  assert.ok(news.items.some((n) => n.type === 'POST_TAG' && n.body.includes('Aceite')));
  // pendente: Caio (público) não vê a marcação; Bia vê a sua; o feed e o perfil dela não trazem o post marcado
  const asCaio = await w.core.posts.get(caio, post.id);
  assert.deepEqual(asCaio.tags, []);
  assert.equal((await w.core.posts.get(bia, post.id)).myTag, 'PENDING');
  assert.equal((await w.core.posts.listByUsername(caio, 'bia')).items.length, 0);
  assert.equal((await w.core.posts.pendingTags(bia)).items[0]!.id, post.id);
  // aceitar: aparece na lista de quem vê o perfil da Bia e no feed dela, e a marcação fica pública
  assert.deepEqual(await w.core.posts.respondTag(bia, post.id, 'accept'), { status: 'ACCEPTED' });
  assert.equal((await w.core.posts.pendingTags(bia)).items.length, 0);
  assert.deepEqual((await w.core.posts.listByUsername(caio, 'bia')).items.map((p) => p.id), [post.id]);
  assert.deepEqual((await w.core.posts.get(caio, post.id)).tags.map((t) => t.user.username), ['bia']);
  assert.equal((await w.core.posts.feed(bia)).items.length, 1);
  // recusar depois: some de novo
  await w.core.posts.respondTag(bia, post.id, 'decline');
  assert.equal((await w.core.posts.listByUsername(caio, 'bia')).items.length, 0);
  assert.deepEqual((await w.core.posts.get(ana, post.id)).tags, []);
  await rejectsWith(w.core.posts.respondTag(caio, post.id, 'accept'), 'NOT_FOUND');
  await rejectsWith(w.core.posts.respondTag(bia, post.id, 'talvez'), 'VALIDATION');
});

test('marcação: perfil público pode ser marcado por quem não é amigo (pendente); marcação automática entra aceita', async () => {
  const { w, ana, bia, caio } = await setup();
  // Caio (público, não é amigo da Ana): a marcação vai, mas pede aprovação.
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [caio] });
  assert.equal((await w.core.posts.get(caio, post.id)).myTag, 'PENDING');
  // Bia liga a marcação automática: entra aceita, sem pedir.
  assert.deepEqual(await w.core.posts.setTagSettings(bia, { autoTags: true }), { autoTags: true, isPrivate: false });
  const auto = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [bia] });
  assert.equal((await w.core.posts.get(bia, auto.id)).myTag, 'ACCEPTED');
  assert.equal((await w.core.posts.pendingTags(bia)).items.length, 0);
  await rejectsWith(w.core.posts.setTagSettings(bia, { autoTags: 'sim' }), 'VALIDATION');
  // Marcação automática vale só entre amigos: Caio liga, mas a Ana não é amiga dele, então continua pedindo aprovação.
  await w.core.posts.setTagSettings(caio, { autoTags: true });
  const stranger = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [caio] });
  assert.equal((await w.core.posts.get(caio, stranger.id)).myTag, 'PENDING');
});

test('evento: aceitar a marcação confirma presença, como aceitar o convite', async () => {
  const { w, ana, bia } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const ev = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar do Zé', event: { title: 'Pagode', startsAt: start }, tagUserIds: [bia] });
  assert.equal(await w.eventRoom.isGoing({ source: 'USER', id: ev.id }, bia), false);
  await w.core.posts.respondTag(bia, ev.id, 'accept');
  assert.equal(await w.eventRoom.isGoing({ source: 'USER', id: ev.id }, bia), true);
});

test('Publicações marcadas: lista o que aparece e o que está oculto; ocultar some do próprio perfil e mostrar traz de volta', async () => {
  const { w, ana, bia } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const ev = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar do Zé', event: { title: 'Pagode', startsAt: start }, tagUserIds: [bia] });
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [bia] });
  assert.equal((await w.core.posts.answeredTags(bia)).items.length, 0, 'pendente fica em Notificações, não aqui');
  await w.core.posts.respondTag(bia, ev.id, 'accept');
  await w.core.posts.respondTag(bia, post.id, 'accept');
  const shown = async () => ({
    events: (await w.core.posts.listByUsername(bia, 'bia', { kind: 'event' })).items.map((p) => p.id),
    going: (await w.core.eventPages.listShownGoing(bia, 'bia')).items.map((e) => e.id),
    attended: (await w.core.eventPages.listAttended(bia, 'bia')).items.map((e) => e.id),
  });
  assert.deepEqual(await shown(), { events: [ev.id], going: [], attended: [] }, 'aceito: vem uma vez só, como post');
  // Ocultar o evento: some do perfil da própria Bia (nem pela presença, nem no Participou).
  await w.core.posts.respondTag(bia, ev.id, 'decline');
  assert.deepEqual(await shown(), { events: [], going: [], attended: [] });
  assert.equal(await w.eventRoom.isGoing({ source: 'USER', id: ev.id }, bia), true, 'a presença continua valendo');
  assert.deepEqual((await w.core.posts.answeredTags(bia)).items.map((p) => [p.id, p.myTag]), [[post.id, 'ACCEPTED'], [ev.id, 'DECLINED']]);
  // Mostrar de volta.
  await w.core.posts.respondTag(bia, ev.id, 'accept');
  assert.deepEqual(await shown(), { events: [ev.id], going: [], attended: [] });
  // Tirar do perfil pela página do evento também oculta a marcação.
  await w.core.eventPages.setGoingOnProfile(bia, ev.id, false);
  assert.equal((await w.core.posts.get(bia, ev.id)).myTag, 'DECLINED');
  assert.deepEqual(await shown(), { events: [], going: [], attended: [] });
});

test('post marcado de autor que o visitante não pode ver não aparece no perfil do marcado', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], tagUserIds: [bia] });
  await w.core.posts.respondTag(bia, post.id, 'accept');
  await w.core.profiles.setPrivacy(ana, true);
  assert.equal((await w.core.posts.listByUsername(bia, 'bia')).items.length, 1, 'a própria Bia vê (segue a Ana)');
  assert.equal((await w.core.posts.listByUsername(caio, 'bia')).items.length, 0, 'Caio não segue a Ana (privada)');
});

test('evento: título, lugar e início (pode ser no passado); fim padrão 3 h depois; post comum vem com event nulo', async () => {
  const { w, ana } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const plain = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  assert.equal(plain.event, null);
  const ev = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar do Zé', event: { title: 'Pagode de sábado', startsAt: start } });
  assert.equal(ev.event?.title, 'Pagode de sábado');
  assert.equal(new Date(ev.event!.endsAt!).getTime() - new Date(ev.event!.startsAt!).getTime(), 3 * 3_600_000);
  assert.equal((await w.core.posts.get(ana, ev.id)).event?.title, 'Pagode de sábado');
  assert.equal((await w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Sem lugar', startsAt: start } })).event?.title, 'Sem lugar', 'o lugar é opcional');
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'X', event: { title: '', startsAt: start } }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'X', event: { title: 'Antigo', startsAt: new Date(w.clock.now().getTime() - 3 * 365 * 24 * 3_600_000).toISOString() } }), 'VALIDATION');
  const past = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'X', event: { title: 'Já rolou', startsAt: new Date(w.clock.now().getTime() - 3_600_000).toISOString() } });
  assert.equal(past.event?.title, 'Já rolou', 'data no passado vale');
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'X', event: { title: 'Fim antes', startsAt: start, endsAt: new Date(new Date(start).getTime() - 1000).toISOString() } }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'X', event: { title: 'Data ruim', startsAt: 'amanhã' } }), 'VALIDATION');
});

test('lista do perfil separa eventos de posts comuns (kind=event|post)', async () => {
  const { w, ana } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const plain = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  w.clock.tick(1000);
  const ev = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar', event: { title: 'Pagode', startsAt: start } });
  const all = await w.core.posts.listByUsername(ana, 'ana');
  assert.equal(all.items.length, 2);
  const onlyEvents = await w.core.posts.listByUsername(ana, 'ana', { kind: 'event' });
  assert.deepEqual(onlyEvents.items.map((p) => p.id), [ev.id]);
  assert.equal(onlyEvents.total, 1);
  const onlyPosts = await w.core.posts.listByUsername(ana, 'ana', { kind: 'post' });
  assert.deepEqual(onlyPosts.items.map((p) => p.id), [plain.id]);
  await rejectsWith(w.core.posts.listByUsername(ana, 'ana', { kind: 'xis' }), 'VALIDATION');
});

test('curtir: conta, desfaz, avisa o autor uma vez e não vale em post que não dá para ver', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  assert.deepEqual([post.likeCount, post.likedByMe, post.commentCount], [0, false, 0]);
  assert.deepEqual(await w.core.posts.like(bia, post.id), { liked: true, likeCount: 1 });
  assert.deepEqual(await w.core.posts.like(bia, post.id), { liked: true, likeCount: 1 }, 'curtir de novo não duplica');
  const seen = await w.core.posts.get(bia, post.id);
  assert.deepEqual([seen.likeCount, seen.likedByMe], [1, true]);
  assert.equal((await w.core.posts.get(ana, post.id)).likedByMe, false);
  const news = await w.core.notifications.list(ana);
  assert.equal(news.items.filter((n) => n.type === 'POST_LIKE').length, 1);
  assert.deepEqual(await w.core.posts.unlike(bia, post.id), { liked: false, likeCount: 0 });
  await w.core.posts.like(ana, post.id);
  assert.equal((await w.core.notifications.list(ana)).items.filter((n) => n.type === 'POST_LIKE').length, 1, 'curtir o próprio post não avisa');
  await w.core.profiles.setPrivacy(ana, true);
  await rejectsWith(w.core.posts.like(caio, post.id), 'NOT_FOUND');
  await rejectsWith(w.core.posts.like(bia, 'nao-existe'), 'NOT_FOUND');
});

test('comentários: escrever, listar do mais antigo, apagar (autor do comentário ou do post) e avisar', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  const c1 = await w.core.posts.addComment(bia, post.id, '  Que legal!  ');
  assert.equal(c1.body, 'Que legal!');
  assert.deepEqual([c1.mine, c1.canDelete], [true, true]);
  w.clock.tick(1000);
  const c2 = await w.core.posts.addComment(ana, post.id, 'Valeu');
  const list = await w.core.posts.comments(ana, post.id);
  assert.deepEqual(list.items.map((c) => c.body), ['Que legal!', 'Valeu']);
  assert.deepEqual(list.items.map((c) => [c.mine, c.canDelete]), [[false, true], [true, true]], 'o dono do post pode apagar qualquer um');
  assert.equal((await w.core.posts.get(ana, post.id)).commentCount, 2);
  assert.equal((await w.core.notifications.list(ana)).items.filter((n) => n.type === 'POST_COMMENT').length, 1, 'só o comentário de outra pessoa avisa');
  await rejectsWith(w.core.posts.addComment(bia, post.id, '   '), 'VALIDATION');
  await rejectsWith(w.core.posts.addComment(bia, post.id, 'x'.repeat(501)), 'VALIDATION');
  await rejectsWith(w.core.posts.deleteComment(bia, post.id, c2.id), 'FORBIDDEN');
  await w.core.posts.deleteComment(bia, post.id, c1.id);
  await w.core.posts.deleteComment(ana, post.id, c2.id);
  assert.equal((await w.core.posts.comments(ana, post.id)).items.length, 0);
  await rejectsWith(w.core.posts.deleteComment(ana, post.id, c2.id), 'NOT_FOUND');
  await w.core.profiles.setPrivacy(ana, true);
  await rejectsWith(w.core.posts.addComment(caio, post.id, 'oi'), 'NOT_FOUND');
});

test('responder comentário: fica debaixo do comentário de cima, avisa quem foi respondido e apagar o de cima solta as respostas', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  const other = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  const top = await w.core.posts.addComment(bia, post.id, 'Que lugar!');
  assert.equal(top.parentId, null);
  w.clock.tick(1000);
  const r1 = await w.core.posts.addComment(caio, post.id, '@bia também achei', undefined, top.id);
  assert.equal(r1.parentId, top.id);
  const replyNews = (await w.core.notifications.list(bia)).items.filter((n) => n.type === 'POST_COMMENT');
  assert.equal(replyNews.length, 1, 'quem foi respondido (e marcado) recebe um aviso só');
  w.clock.tick(1000);
  const r2 = await w.core.posts.addComment(ana, post.id, 'Valeu!', undefined, r1.id);
  assert.equal(r2.parentId, top.id, 'responder uma resposta continua na mesma conversa');
  assert.ok((await w.core.notifications.list(caio)).items.some((n) => n.title.includes('respondeu')));
  await rejectsWith(w.core.posts.addComment(bia, other.id, 'oi', undefined, top.id), 'NOT_FOUND');
  await rejectsWith(w.core.posts.addComment(bia, post.id, 'oi', undefined, 'nao-existe'), 'NOT_FOUND');
  await w.core.posts.deleteComment(bia, post.id, top.id);
  const left = (await w.core.posts.comments(ana, post.id)).items;
  assert.deepEqual(left.map((c) => [c.id, c.parentId]), [[r1.id, null], [r2.id, null]]);
});

test('denunciar e "não tenho interesse": somem do feed de quem pediu; o próprio post não', async () => {
  const { w, ana, bia } = await setup();
  const p1 = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  w.clock.tick(1000);
  const p2 = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  assert.equal((await w.core.posts.feed(bia)).items.length, 2);
  await w.core.posts.notInterested(bia, p1.id);
  assert.deepEqual((await w.core.posts.feed(bia)).items.map((p) => p.id), [p2.id]);
  assert.equal((await w.core.posts.feed(ana)).items.length, 2, 'não afeta quem publicou');
  assert.equal((await w.core.posts.listByUsername(bia, 'ana')).items.length, 2, 'o perfil continua mostrando');
  await rejectsWith(w.core.posts.report(bia, p2.id, 'NADA'), 'VALIDATION');
  await rejectsWith(w.core.posts.report(ana, p2.id, 'SPAM'), 'FORBIDDEN');
  await rejectsWith(w.core.posts.notInterested(ana, p2.id), 'FORBIDDEN');
  assert.deepEqual(await w.core.posts.report(bia, p2.id, 'SPAM', 'propaganda'), { reported: true });
  assert.deepEqual(await w.core.posts.report(bia, p2.id, 'OFFENSIVE'), { reported: true }, 'denunciar de novo troca o motivo');
  assert.equal((await w.core.posts.feed(bia)).items.length, 0, 'denunciado também some');
});

test('editar: legenda, lugar e evento; só o autor; evento mantém o início se não mudou', async () => {
  const { w, ana, bia } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const post = await w.core.posts.create(ana, { caption: 'antes', images: [JPEG()], placeName: 'Bar', event: { title: 'Show', startsAt: start } });
  const edited = await w.core.posts.update(ana, post.id, { caption: 'depois' });
  assert.deepEqual([edited.caption, edited.edited, edited.event?.title, edited.placeName], ['depois', true, 'Show', 'Bar']);
  assert.equal((await w.core.posts.update(ana, post.id, { caption: '' })).caption, null, 'vazio limpa');
  assert.equal((await w.core.posts.update(ana, post.id, { event: { title: 'Show 2', startsAt: start } })).event?.title, 'Show 2');
  w.clock.tick(48 * 3_600_000);
  assert.equal((await w.core.posts.update(ana, post.id, { caption: 'já passou' })).event?.title, 'Show 2', 'editar a legenda de um evento que já passou funciona');
  assert.equal((await w.core.posts.update(ana, post.id, { event: { title: 'Show 3', startsAt: start } })).event?.title, 'Show 3', 'mesmo início, mesmo no passado');
  await rejectsWith(w.core.posts.update(ana, post.id, { event: { title: 'Outro', startsAt: new Date(w.clock.now().getTime() - 3 * 365 * 86_400_000).toISOString() } }), 'VALIDATION');
  assert.equal((await w.core.posts.update(ana, post.id, { event: null })).event, null, 'tirar o evento vira post comum');
  assert.equal((await w.core.posts.update(ana, post.id, { placeName: '', event: { title: 'X', startsAt: new Date(w.clock.now().getTime() + 3_600_000).toISOString() } })).event?.title, 'X', 'tirar o lugar do evento é permitido');
  await rejectsWith(w.core.posts.update(bia, post.id, { caption: 'invadi' }), 'FORBIDDEN');
  await rejectsWith(w.core.posts.update(ana, post.id, { caption: 'x'.repeat(501) }), 'VALIDATION');
});

test('ajustar foto: troca os bytes de uma foto enviada, só do autor; foto de lugar não', async () => {
  const { w, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG(3), { placePhotoRef: 'places/x/photos/y' }] });
  const [up, place] = post.images;
  const after = await w.core.posts.replaceImage(ana, post.id, up!.id, JPEG(9));
  assert.equal(after.images.length, 2);
  assert.notEqual(after.images[0]!.id, up!.id, 'a foto ganha endereço novo (sem cache velho)');
  assert.equal(await w.core.posts.image(up!.id), undefined);
  assert.equal((await w.core.posts.image(after.images[0]!.id))!.data.length, 13);
  assert.equal(after.images[1]!.kind, 'PLACE', 'a ordem se mantém');
  await rejectsWith(w.core.posts.replaceImage(ana, post.id, place!.id, JPEG()), 'NOT_FOUND');
  await rejectsWith(w.core.posts.replaceImage(bia, post.id, after.images[0]!.id, JPEG()), 'FORBIDDEN');
  await rejectsWith(w.core.posts.replaceImage(ana, post.id, after.images[0]!.id, 'data:text/html;base64,PGI+'), 'VALIDATION');
});

test('arquivar: some do feed, do perfil e para os outros; volta ao desarquivar', async () => {
  const { w, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  await rejectsWith(w.core.posts.archive(bia, post.id), 'FORBIDDEN');
  assert.deepEqual(await w.core.posts.archive(ana, post.id), { archived: true });
  assert.equal((await w.core.posts.feed(ana)).items.length, 0);
  assert.equal((await w.core.posts.feed(bia)).items.length, 0);
  assert.equal((await w.core.posts.listByUsername(bia, 'ana')).items.length, 0);
  assert.equal((await w.core.posts.listByUsername(ana, 'ana')).total, 0);
  await rejectsWith(w.core.posts.get(bia, post.id), 'NOT_FOUND');
  await rejectsWith(w.core.posts.like(bia, post.id), 'NOT_FOUND');
  assert.equal((await w.core.posts.get(ana, post.id)).archived, true);
  assert.deepEqual((await w.core.posts.listArchived(ana)).items.map((p) => p.id), [post.id]);
  await w.core.posts.unarchive(ana, post.id);
  assert.equal((await w.core.posts.feed(bia)).items.length, 1);
  assert.equal((await w.core.posts.listArchived(ana)).items.length, 0);
});

test('evento: pode durar mais de 24 h, até 30 dias', async () => {
  const { w, ana } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000);
  const at = (days: number) => new Date(start.getTime() + days * 24 * 3_600_000).toISOString();
  const festival = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Parque', event: { title: 'Festival de 3 dias', startsAt: start.toISOString(), endsAt: at(3) } });
  assert.equal(new Date(festival.event!.endsAt!).getTime() - start.getTime(), 3 * 24 * 3_600_000);
  await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Parque', event: { title: 'Mês inteiro', startsAt: start.toISOString(), endsAt: at(30) } });
  const err = await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'Parque', event: { title: 'Longo demais', startsAt: start.toISOString(), endsAt: at(31) } }), 'VALIDATION');
  assert.match(JSON.stringify(err.details), /30 dias/);
});

const MP4 = (n = 64) => new Uint8Array(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(n, 1)]));

test('vídeo no post: entra no item da capa, um por post, só do autor, com o tamanho e o tipo conferidos', async () => {
  const w = makeWorld();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG(), JPEG(2)] });
  assert.equal(post.images.some((i) => i.video), false);
  const [cover, other] = post.images;

  await rejectsWith(w.core.posts.attachVideo(bia, post.id, cover!.id, 'video/mp4', MP4()), 'FORBIDDEN');
  await rejectsWith(w.core.posts.attachVideo(ana, post.id, 'nao-existe', 'video/mp4', MP4()), 'NOT_FOUND');
  await rejectsWith(w.core.posts.attachVideo(ana, post.id, cover!.id, 'image/jpeg', MP4()), 'VALIDATION');
  await rejectsWith(w.core.posts.attachVideo(ana, post.id, cover!.id, 'video/mp4', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), 'VALIDATION');
  await rejectsWith(w.core.posts.attachVideo(ana, post.id, cover!.id, 'video/mp4', new Uint8Array(61 * 1024 * 1024)), 'VALIDATION');

  // Vídeo grande (30 MB) vale em post (o teto é 60 MB).
  const big = new Uint8Array(30 * 1024 * 1024);
  big.set(MP4(), 0);
  const withVideo = await w.core.posts.attachVideo(ana, post.id, cover!.id, 'video/mp4', big);
  assert.deepEqual(withVideo.images.map((i) => i.video), [true, false]);
  await rejectsWith(w.core.posts.attachVideo(ana, post.id, other!.id, 'video/mp4', MP4()), 'CONFLICT');

  const file = await w.core.posts.video(cover!.id);
  assert.equal(file?.mime, 'video/mp4');
  assert.equal(file?.data.byteLength, big.byteLength);
  assert.equal(await w.core.posts.video(other!.id), undefined, 'foto comum não tem vídeo');
  assert.ok(await w.core.posts.image(cover!.id), 'a capa continua sendo uma imagem');
  // Quem vê o feed enxerga que é vídeo.
  const feed = await w.core.posts.feed(bia, {});
  assert.equal(postsOnly(feed.items)[0]!.images[0]!.video, true);
});

test('comentário: curtir e descurtir (sem duplicar), contagem, aviso ao autor e some junto com o comentário', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  const c = await w.core.posts.addComment(bia, post.id, 'Boa!');
  assert.deepEqual([c.likeCount, c.likedByMe], [0, false]);
  assert.deepEqual(await w.core.posts.likeComment(ana, post.id, c.id), { liked: true, likeCount: 1 });
  assert.deepEqual(await w.core.posts.likeComment(ana, post.id, c.id), { liked: true, likeCount: 1 }, 'curtir de novo não duplica');
  const asAna = (await w.core.posts.comments(ana, post.id)).items[0]!;
  assert.deepEqual([asAna.likeCount, asAna.likedByMe], [1, true]);
  const asBia = (await w.core.posts.comments(bia, post.id)).items[0]!;
  assert.deepEqual([asBia.likeCount, asBia.likedByMe], [1, false]);
  assert.equal((await w.core.notifications.list(bia)).items.filter((n) => n.type === 'POST_LIKE').length, 1);
  await w.core.posts.likeComment(bia, post.id, c.id);
  assert.equal((await w.core.notifications.list(bia)).items.filter((n) => n.type === 'POST_LIKE').length, 1, 'curtir o próprio comentário não avisa');
  assert.deepEqual(await w.core.posts.likeComment(ana, post.id, c.id, false), { liked: false, likeCount: 1 });
  await rejectsWith(w.core.posts.likeComment(ana, post.id, 'nao-existe'), 'NOT_FOUND');
  const other = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  await rejectsWith(w.core.posts.likeComment(ana, other.id, c.id), 'NOT_FOUND');
  await w.core.profiles.setPrivacy(ana, true);
  await rejectsWith(w.core.posts.likeComment(caio, post.id, c.id), 'NOT_FOUND');
});

test('comentário: @usuario avisa quem foi marcado, ignora a si mesmo, bloqueio e quem não existe', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.follows.follow(caio, ana);
  await w.core.follows.follow(ana, caio);
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  const count = async (id: string) => (await w.core.notifications.list(id)).items.filter((n) => n.type === 'POST_COMMENT').length;
  const c = await w.core.posts.addComment(bia, post.id, 'Vem @caio e @bia, falou @fantasma_x');
  assert.deepEqual(c.mentions, ['caio', 'bia'], 'só nomes que existem');
  assert.equal(await count(caio), 1);
  assert.equal(await count(bia), 0, 'marcar a si mesmo não avisa');
  assert.equal(await count(ana), 1, 'o dono do post é avisado do comentário');
  const d = await w.core.posts.addComment(bia, post.id, '@ana olha isso');
  assert.equal(await count(ana), 2, 'marcado e dono: um aviso só, não dois');
  assert.deepEqual(d.mentions, ['ana']);
  await w.core.blocks.block(caio, bia);
  await w.core.posts.addComment(bia, post.id, 'Oi de novo @caio');
  assert.equal(await count(caio), 1, 'não avisa quem bloqueou ou foi bloqueado por quem comenta');
});

test('Início: régua de datas pula para antes de uma data e informa o post mais antigo', async () => {
  const { w, ana, bia } = await setup();
  const first = w.clock.now();
  await w.core.posts.create(bia, { placeName: 'Bar do Zé', caption: 'velho', images: [JPEG()] });
  w.clock.tick(10 * 86_400_000);
  const middle = w.clock.now();
  await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: 'meio', images: [JPEG()] });
  w.clock.tick(10 * 86_400_000);
  await w.core.posts.create(bia, { placeName: 'Bar do Zé', caption: 'novo', images: [JPEG()] });
  const top = await w.core.posts.feed(ana);
  assert.equal(top.oldestAt, first.toISOString());
  const jumped = await w.core.posts.feed(ana, { before: new Date(middle.getTime() + 1).toISOString() });
  assert.deepEqual(jumped.items.map((p) => ('caption' in p ? p.caption : '')), ['meio', 'velho']);
  assert.equal(jumped.oldestAt, undefined, 'só a primeira página traz o limite');
  const next = await w.core.posts.feed(ana, { before: new Date(middle.getTime() + 1).toISOString(), offset: '1', limit: '1' });
  assert.deepEqual(next.items.map((p) => ('caption' in p ? p.caption : '')), ['velho']);
  await rejectsWith(w.core.posts.feed(ana, { before: 'ontem' }), 'VALIDATION');
});

test('post comum precisa de um evento ou de um rolê; pode ser só texto', async () => {
  const { w, ana, bia } = await setup();
  await rejectsWith(w.core.posts.create(ana, { caption: 'Que noite', images: [JPEG()] }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé' }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: '   ' }), 'VALIDATION');

  const text = await w.core.posts.create(ana, { placeName: 'Bar do Zé', caption: 'Melhor samba da cidade' });
  assert.equal(text.images.length, 0);
  assert.equal(text.caption, 'Melhor samba da cidade');
  assert.equal(text.linkedEvent, null);
  assert.ok((await w.core.posts.feed(bia)).items.some((i) => i.id === text.id), 'post só de texto entra no feed');

  // Evento pode ser criado sem foto (a página usa a capa padrão do tipo), até sem texto.
  const startsAt = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  const semFoto = await w.core.posts.create(ana, { event: { title: 'Festa sem foto', startsAt } });
  assert.equal(semFoto.images.length, 0);
  assert.equal((await w.core.eventPages.get(bia, semFoto.id)).cover, null);
  const ev = await w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Festa', startsAt } });
  assert.ok(ev.event);
});

test('post vinculado a um evento: de local ou de pessoa; privado de outra pessoa não', async () => {
  const { w, ana, bia, caio } = await setup();
  const H = 3_600_000;
  const now = w.clock.now().getTime();
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false });
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(now + 24 * H), endsAt: new Date(now + 28 * H), isSample: false });

  const onPlace = await w.core.posts.create(ana, { caption: 'Bora!', linkedEventId: 'e1' });
  assert.equal(onPlace.placeName, null);
  assert.deepEqual(onPlace.linkedEvent && { id: onPlace.linkedEvent.id, source: onPlace.linkedEvent.source, title: onPlace.linkedEvent.title }, { id: 'e1', source: 'PLACE', title: 'Samba' });

  const startsAt = new Date(now + 48 * H).toISOString();
  const party = await w.core.posts.create(bia, { images: [JPEG()], event: { title: 'Aniversário', startsAt } });
  const onParty = await w.core.posts.create(ana, { images: [JPEG()], linkedEventId: party.id });
  assert.equal(onParty.linkedEvent?.source, 'USER');
  assert.equal(onParty.linkedEvent?.title, 'Aniversário');

  const secret = await w.core.posts.create(bia, { images: [JPEG()], event: { title: 'Surpresa', startsAt, private: true } });
  await rejectsWith(w.core.posts.create(ana, { caption: 'oi', linkedEventId: secret.id }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { caption: 'oi', linkedEventId: 'nao-existe' }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(caio, { caption: 'oi', linkedEventId: onParty.id }), 'VALIDATION'); // post comum não é evento

  // Edição: troca o vínculo, mas não deixa ficar sem evento nem rolê.
  await rejectsWith(w.core.posts.update(ana, onPlace.id, { linkedEventId: null }), 'VALIDATION');
  const moved = await w.core.posts.update(ana, onPlace.id, { linkedEventId: null, placeName: 'Bar do Zé' });
  assert.equal(moved.linkedEvent, null);
  assert.equal(moved.placeName, 'Bar do Zé');
  await rejectsWith(w.core.posts.update(ana, onPlace.id, { caption: null }), 'VALIDATION'); // sem foto, precisa de texto
});

test('quem curtiu: mais recente primeiro, com o estado de seguir e sem quem tem bloqueio', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()] });
  await w.core.posts.like(bia, post.id);
  w.clock.tick(1000);
  await w.core.posts.like(caio, post.id);
  w.clock.tick(1000);
  await w.core.posts.like(ana, post.id);

  const page = await w.core.posts.likers(ana, post.id);
  assert.deepEqual(page.items.map((p) => [p.username, p.following, p.isSelf]), [
    ['ana', 'NONE', true],
    ['caio', 'NONE', false],
    ['bia', 'ACCEPTED', false],
  ]);
  assert.equal(page.hasMore, false);

  const first = await w.core.posts.likers(ana, post.id, { limit: 1 });
  assert.equal(first.items.length, 1);
  assert.equal(first.hasMore, true);

  await w.core.blocks.block(ana, caio);
  assert.deepEqual((await w.core.posts.likers(ana, post.id)).items.map((p) => p.username), ['ana', 'bia']);
  await rejectsWith(w.core.posts.likers(caio, post.id), 'NOT_FOUND');
});

test('marcar num ponto da foto (como no álbum): quem publicou marca, muda o lugar e desfaz', async () => {
  const { w, ana, bia, caio } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG(1), JPEG(2)] });
  const second = post.images[1]!.id;
  const tagged = await w.core.posts.tagInPhoto(ana, post.id, { userId: bia, imageId: second, x: 0.3, y: 0.6 });
  assert.deepEqual(tagged.tags.map((t) => [t.user.userId, t.status, t.spot]), [[bia, 'PENDING', { imageId: second, x: 0.3, y: 0.6 }]]);
  assert.equal((await w.core.posts.get(bia, post.id)).myTag, 'PENDING', 'a marcação nova pede aprovação, igual à da criação');
  const moved = await w.core.posts.tagInPhoto(ana, post.id, { userId: bia, imageId: post.images[0]!.id, x: 0.1, y: 0.2 });
  assert.equal(moved.tags.length, 1, 'já marcada: só muda o lugar');
  assert.deepEqual(moved.tags[0]!.spot, { imageId: post.images[0]!.id, x: 0.1, y: 0.2 });
  // Só quem publicou; ponto e foto válidos; sem se marcar.
  await rejectsWith(w.core.posts.tagInPhoto(bia, post.id, { userId: ana, imageId: second, x: 0.5, y: 0.5 }), 'FORBIDDEN');
  await rejectsWith(w.core.posts.tagInPhoto(ana, post.id, { userId: bia, imageId: second, x: 2, y: 0.5 }), 'VALIDATION');
  await rejectsWith(w.core.posts.tagInPhoto(ana, post.id, { userId: bia, imageId: 'outra', x: 0.5, y: 0.5 }), 'NOT_FOUND');
  await rejectsWith(w.core.posts.tagInPhoto(ana, post.id, { userId: ana, imageId: second, x: 0.5, y: 0.5 }), 'VALIDATION');
  // Perfil privado que não é amigo não pode ser marcado (mesma regra da criação).
  await w.core.profiles.setPrivacy(caio, true);
  await rejectsWith(w.core.posts.tagInPhoto(ana, post.id, { userId: caio, imageId: second, x: 0.5, y: 0.5 }), 'VALIDATION');
  const untagged = await w.core.posts.untag(ana, post.id, bia);
  assert.deepEqual(untagged.tags, []);
  await rejectsWith(w.core.posts.untag(ana, post.id, bia), 'NOT_FOUND');
});
