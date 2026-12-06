import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio', 'duda', 'edu');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!, duda = u['duda']!, edu = u['edu']!;
  for (const [a, b] of [[ana, bia], [ana, caio], [ana, edu]] as const) {
    await w.core.follows.follow(a, b);
    await w.core.follows.follow(b, a);
  }
  const start = new Date(w.clock.now().getTime() + 24 * H).toISOString();
  const ev = await w.core.posts.create(ana, { images: [JPEG()], caption: 'Vem!', placeName: 'Praça', event: { title: 'Corrida', startsAt: start } });
  // Bar com dono (edu) e um evento dele; outro bar sem dono.
  await w.places.createVenue({ id: 'v1', name: 'Bar do Edu', address: 'Rua A', category: 'bar', lat: -23.5, lng: -46.6, isSample: false, ownerId: edu });
  await w.places.createVenue({ id: 'v2', name: 'Bar Sem Dono', address: null, category: 'bar', lat: -23.5, lng: -46.6, isSample: false });
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Samba', description: null, kind: 'OTHER', isFree: true, imageUrl: null, tags: [], startsAt: new Date(w.clock.now().getTime() + 2 * H), endsAt: new Date(w.clock.now().getTime() + 5 * H), isSample: false });
  return { w, ana, bia, caio, duda, edu, ev };
}

const news = async (w: Awaited<ReturnType<typeof setup>>['w'], userId: string, type?: string) => (await w.core.notifications.list(userId)).items.filter((n) => !type || n.type === type);

test('regra padrão: só o dono publica; o dono escolhe aberto, com aprovação ou só ele', async () => {
  const { w, ana, bia, ev } = await setup();
  const first = await w.core.feed.list(bia, 'event', ev.id);
  assert.deepEqual([first.policy, first.canPost, first.isModerator, first.hasModerator, first.items], ['OWNER_ONLY', false, false, true, []]);
  await rejectsWith(w.core.feed.create(bia, 'event', ev.id, { body: 'oi' }), 'FORBIDDEN');
  const mine = await w.core.feed.create(ana, 'event', ev.id, { body: ' Ponto de encontro na praça ', images: [JPEG(), JPEG(20)] });
  assert.deepEqual([mine.body, mine.status, mine.imageIds.length, mine.mine, mine.canDelete, mine.venue], ['Ponto de encontro na praça', 'PUBLISHED', 2, true, true, null]);
  await rejectsWith(w.core.feed.setPolicy(bia, 'event', ev.id, 'OPEN'), 'FORBIDDEN');
  await rejectsWith(w.core.feed.setPolicy(ana, 'event', ev.id, 'TODOS'), 'VALIDATION');
  const open = await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  assert.deepEqual([open.policy, open.isModerator], ['OPEN', true]);
  const theirs = await w.core.feed.create(bia, 'event', ev.id, { body: 'Chego às 8' });
  assert.equal(theirs.status, 'PUBLISHED', 'aberto: entra direto');
  const page = await w.core.feed.list(bia, 'event', ev.id);
  assert.deepEqual(page.items.map((p) => p.body), ['Chego às 8', 'Ponto de encontro na praça'], 'mais recente primeiro');
  assert.equal(page.items[1]!.canDelete, false, 'não apaga a do dono');
  assert.equal((await w.core.feed.list(ana, 'event', ev.id)).items[0]!.canDelete, true, 'o dono apaga a de outra pessoa');
  // Só o dono de novo: quem não é dono para de publicar, mas o que já foi publicado fica.
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OWNER_ONLY');
  await rejectsWith(w.core.feed.create(bia, 'event', ev.id, { body: 'de novo' }), 'FORBIDDEN');
  assert.equal((await w.core.feed.list(bia, 'event', ev.id)).items.length, 2);
});

test('com aprovação: fica pendente, o dono é avisado, aprova ou recusa', async () => {
  const { w, ana, bia, caio, ev } = await setup();
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'MODERATED');
  const asBia = await w.core.feed.list(bia, 'event', ev.id);
  assert.deepEqual([asBia.canPost, asBia.needsApproval, asBia.pendingCount], [true, true, 0]);
  const p1 = await w.core.feed.create(bia, 'event', ev.id, { body: 'Foto do aquecimento', images: [JPEG()] });
  const p2 = await w.core.feed.create(caio, 'event', ev.id, { body: 'Alguém tem carona?' });
  assert.equal(p1.status, 'PENDING');
  assert.equal((await news(w, ana, 'FEED_PENDING')).length, 1, 'um aviso por evento enquanto não lido');
  assert.deepEqual((await w.core.feed.list(caio, 'event', ev.id)).items, [], 'pendente não aparece para os outros');
  assert.deepEqual((await w.core.feed.list(bia, 'event', ev.id)).myPending.map((p) => p.id), [p1.id], 'quem escreveu vê a sua pendente');
  await rejectsWith(w.core.feed.get(caio, p1.id), 'NOT_FOUND');
  await rejectsWith(w.core.feed.pending(bia, 'event', ev.id), 'FORBIDDEN');
  await rejectsWith(w.core.feed.approve(bia, p1.id), 'FORBIDDEN');
  await rejectsWith(w.core.feed.react(bia, p1.id, '❤️'), 'FORBIDDEN');
  const asOwner = await w.core.feed.list(ana, 'event', ev.id);
  assert.equal(asOwner.pendingCount, 2);
  assert.deepEqual((await w.core.feed.pending(ana, 'event', ev.id)).items.map((p) => [p.id, p.canModerate]), [[p1.id, true], [p2.id, true]], 'da mais antiga para a mais nova');
  const approved = await w.core.feed.approve(ana, p1.id);
  assert.equal(approved.status, 'PUBLISHED');
  await rejectsWith(w.core.feed.approve(ana, p1.id), 'NOT_FOUND');
  assert.equal((await news(w, bia, 'FEED_APPROVED')).length, 1);
  await w.core.feed.reject(ana, p2.id);
  assert.equal((await news(w, caio, 'FEED_REJECTED')).length, 1);
  await rejectsWith(w.core.feed.get(caio, p2.id), 'NOT_FOUND');
  assert.deepEqual((await w.core.feed.list(caio, 'event', ev.id)).items.map((p) => p.id), [p1.id]);
  // O dono publica direto, mesmo com aprovação ligada.
  assert.equal((await w.core.feed.create(ana, 'event', ev.id, { body: 'Largada 8h' })).status, 'PUBLISHED');
});

test('validação: texto ou foto, limite de fotos e tamanho, aviso precisa de texto', async () => {
  const { w, ana, ev } = await setup();
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { body: '   ' }), 'VALIDATION');
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { body: 'x'.repeat(1001) }), 'VALIDATION');
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { images: Array.from({ length: 6 }, () => JPEG()) }), 'VALIDATION');
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { images: ['data:text/plain;base64,AAAA'] }), 'VALIDATION');
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { kind: 'NOTICE', images: [JPEG()] }), 'VALIDATION');
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { kind: 'STORY', body: 'oi' }), 'VALIDATION');
  const onlyPhoto = await w.core.feed.create(ana, 'event', ev.id, { images: [JPEG()] });
  assert.equal(onlyPhoto.body, null);
  assert.deepEqual(Array.from((await w.core.feed.image(onlyPhoto.imageIds[0]))!.data).slice(0, 3), [0xff, 0xd8, 0xff]);
  await rejectsWith(w.core.feed.list(ana, 'event', ev.id, { cursor: 'lixo' }), 'VALIDATION');
  await rejectsWith(w.core.feed.list(ana, 'event', 'nao-existe'), 'NOT_FOUND');
  await rejectsWith(w.core.feed.list(ana, 'planeta', ev.id), 'NOT_FOUND');
});

test('rolagem infinita: páginas pelo cursor, sem repetir nem pular', async () => {
  const { w, ana, ev } = await setup();
  for (let i = 1; i <= 7; i++) {
    w.clock.tick(1000);
    await w.core.feed.create(ana, 'event', ev.id, { body: `post ${i}` });
  }
  const seen: string[] = [];
  let cursor: string | null | undefined;
  let pages = 0;
  do {
    const page = await w.core.feed.list(ana, 'event', ev.id, { limit: 3, ...(cursor ? { cursor } : {}) });
    seen.push(...page.items.map((p) => p.body ?? ''));
    cursor = page.nextCursor;
    pages++;
  } while (cursor && pages < 10);
  assert.equal(pages, 3);
  assert.deepEqual(seen, ['post 7', 'post 6', 'post 5', 'post 4', 'post 3', 'post 2', 'post 1']);
});

test('reações: uma por pessoa, trocar e tirar; quem publicou é avisado', async () => {
  const { w, ana, bia, caio, ev } = await setup();
  const p = await w.core.feed.create(ana, 'event', ev.id, { body: 'Bora!' });
  assert.deepEqual(await w.core.feed.react(bia, p.id, '❤️'), { counts: [{ emoji: '❤️', count: 1 }], mine: '❤️' });
  await w.core.feed.react(caio, p.id, '😂');
  assert.deepEqual(await w.core.feed.react(caio, p.id, '❤️'), { counts: [{ emoji: '❤️', count: 2 }], mine: '❤️' }, 'reagir de novo troca');
  assert.deepEqual(await w.core.feed.react(caio, p.id, null), { counts: [{ emoji: '❤️', count: 1 }], mine: null });
  await rejectsWith(w.core.feed.react(bia, p.id, 'gostei'), 'VALIDATION');
  assert.equal((await news(w, ana, 'FEED_REACTION')).length, 2);
  await w.core.feed.react(ana, p.id, '🔥');
  assert.equal((await news(w, ana, 'FEED_REACTION')).length, 2, 'reagir à própria publicação não avisa');
  const view = (await w.core.feed.list(bia, 'event', ev.id)).items[0]!;
  assert.deepEqual(view.reactions.mine, '❤️');
});

test('comentários: @menção avisa quem pode ver, quem publicou é avisado, reações e quem apaga', async () => {
  const { w, ana, bia, caio, duda, ev } = await setup();
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  const p = await w.core.feed.create(bia, 'event', ev.id, { body: 'Quem vai de bike?' });
  const c1 = await w.core.feed.addComment(caio, p.id, 'Eu! @ana vem também? @ninguem_existe');
  assert.deepEqual(c1.mentions, ['ana'], 'só nomes que existem viram link');
  assert.equal((await news(w, ana, 'FEED_MENTION')).length, 1);
  assert.equal((await news(w, bia, 'FEED_COMMENT')).length, 1, 'quem publicou é avisado');
  await w.core.profiles.setPrivacy(ana, true);
  await w.core.feed.addComment(caio, p.id, 'chama a @duda');
  assert.equal((await news(w, duda, 'FEED_MENTION')).length, 0, 'quem não vê o evento não é avisado');
  await w.core.profiles.setPrivacy(ana, false);
  const c2 = await w.core.feed.addComment(bia, p.id, 'Fechou');
  assert.equal((await news(w, bia, 'FEED_COMMENT')).length, 2, 'o próprio comentário não avisa');
  const page = await w.core.feed.comments(ana, p.id, { limit: 2 });
  assert.equal(page.items[0]!.id, c1.id);
  assert.ok(page.nextCursor);
  const rest = await w.core.feed.comments(ana, p.id, { cursor: page.nextCursor });
  assert.deepEqual(rest.items.map((c) => c.id), [c2.id]);
  assert.equal((await w.core.feed.list(ana, 'event', ev.id)).items[0]!.commentCount, 3);
  assert.deepEqual(await w.core.feed.reactComment(ana, c1.id, '😂'), { counts: [{ emoji: '😂', count: 1 }], mine: '😂' });
  assert.equal((await news(w, caio, 'FEED_REACTION')).length, 1);
  await rejectsWith(w.core.feed.addComment(bia, p.id, '  '), 'VALIDATION');
  await rejectsWith(w.core.feed.addComment(bia, p.id, 'x'.repeat(501)), 'VALIDATION');
  // Quem apaga: quem escreveu, o autor da publicação e o dono do evento.
  await rejectsWith(w.core.feed.deleteComment(duda, c1.id), 'FORBIDDEN');
  const c3 = await w.core.feed.addComment(caio, p.id, 'outro');
  await w.core.feed.deleteComment(bia, c3.id);
  await w.core.feed.deleteComment(ana, c1.id);
  await w.core.feed.deleteComment(bia, c2.id);
  assert.equal((await w.core.feed.comments(ana, p.id)).items.length, 1);
  // Apagar a publicação: só quem escreveu ou o dono do evento.
  await rejectsWith(w.core.feed.remove(caio, p.id), 'FORBIDDEN');
  await w.core.feed.remove(ana, p.id);
  await rejectsWith(w.core.feed.get(bia, p.id), 'NOT_FOUND');
});

test('responder comentário do feed: fica na conversa de cima, avisa quem foi respondido; não vale de outra publicação', async () => {
  const { w, ana, bia, caio, ev } = await setup();
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  const p = await w.core.feed.create(bia, 'event', ev.id, { body: 'Quem vai?' });
  const q = await w.core.feed.create(bia, 'event', ev.id, { body: 'Outra' });
  const top = await w.core.feed.addComment(caio, p.id, 'Eu vou');
  assert.equal(top.parentId, null);
  const r1 = await w.core.feed.addComment(ana, p.id, 'Boa', undefined, top.id);
  assert.equal(r1.parentId, top.id);
  assert.equal((await news(w, caio, 'FEED_COMMENT')).length, 1, 'quem foi respondido é avisado');
  const r2 = await w.core.feed.addComment(bia, p.id, 'Fechou', undefined, r1.id);
  assert.equal(r2.parentId, top.id, 'responder uma resposta continua na mesma conversa');
  assert.equal((await news(w, ana, 'FEED_COMMENT')).length, 1);
  await rejectsWith(w.core.feed.addComment(ana, q.id, 'oi', undefined, top.id), 'NOT_FOUND');
  await w.core.feed.deleteComment(caio, top.id);
  assert.deepEqual((await w.core.feed.comments(ana, p.id)).items.map((c) => c.parentId), [null, null]);
});

test('quem não vê o evento não vê o feed; bloqueio esconde publicações e comentários', async () => {
  const { w, ana, bia, caio, duda, ev } = await setup();
  await w.core.profiles.setPrivacy(ana, true);
  await rejectsWith(w.core.feed.list(duda, 'event', ev.id), 'NOT_FOUND');
  await w.core.profiles.setPrivacy(ana, false);
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  const p = await w.core.feed.create(bia, 'event', ev.id, { body: 'da bia' });
  await w.core.feed.addComment(bia, (await w.core.feed.create(caio, 'event', ev.id, { body: 'do caio' })).id, 'comentário da bia');
  await w.core.blocks.block(duda, bia);
  const page = await w.core.feed.list(duda, 'event', ev.id);
  assert.deepEqual(page.items.map((x) => x.body), ['do caio']);
  assert.deepEqual((await w.core.feed.comments(duda, page.items[0]!.id)).items, []);
  await rejectsWith(w.core.feed.get(duda, p.id), 'NOT_FOUND');
});

test('rolê: sem dono o feed fica fechado; o dono publica como o rolê e o aviso chega a quem ligou o sininho', async () => {
  const { w, ana, bia, edu } = await setup();
  const closed = await w.core.feed.list(ana, 'venue', 'v2');
  assert.deepEqual([closed.hasModerator, closed.canPost], [false, false]);
  await rejectsWith(w.core.feed.create(ana, 'venue', 'v2', { body: 'oi' }), 'FORBIDDEN');
  await w.places.followVenue(bia, 'v1', w.clock.now());
  await w.places.setVenueNotify(bia, 'v1', true);
  const notice = await w.core.feed.create(edu, 'venue', 'v1', { kind: 'NOTICE', body: 'Hoje abrimos às 20h' });
  assert.deepEqual([notice.kind, notice.venue?.name], ['NOTICE', 'Bar do Edu']);
  const got = await news(w, bia, 'FEED_NOTICE');
  assert.equal(got.length, 1);
  assert.equal(got[0]!.url, `/bares/v1?post=${notice.id}`);
  assert.equal((await news(w, ana, 'FEED_NOTICE')).length, 0, 'sem sininho, sem aviso');
  // Aberto: qualquer pessoa publica; o aviso de quem não é dono não dispara para ninguém.
  await w.core.feed.setPolicy(edu, 'venue', 'v1', 'OPEN');
  const fromAna = await w.core.feed.create(ana, 'venue', 'v1', { kind: 'NOTICE', body: 'Fila grande!' });
  assert.equal(fromAna.venue, null);
  assert.equal((await news(w, bia, 'FEED_NOTICE')).length, 1);
});

test('evento do local: quem modera é o dono do rolê; aviso chega a quem confirmou presença', async () => {
  const { w, bia, caio, edu } = await setup();
  await w.core.eventPages.go(bia, 'e1');
  const settings = await w.core.feed.list(edu, 'event', 'e1');
  assert.deepEqual([settings.isModerator, settings.canPost], [true, true]);
  assert.equal((await w.core.feed.list(caio, 'event', 'e1')).canPost, false);
  const notice = await w.core.feed.create(edu, 'event', 'e1', { kind: 'NOTICE', body: 'Mudamos para o salão de cima' });
  assert.equal(notice.venue?.id, 'v1', 'publica como o rolê');
  const got = await news(w, bia, 'FEED_NOTICE');
  assert.deepEqual([got.length, got[0]?.url], [1, `/eventos/e1?post=${notice.id}`]);
  assert.equal((await news(w, caio, 'FEED_NOTICE')).length, 0);
});

test('denúncias: publicação e comentário vão para a gestão, somem para quem denunciou e a gestão decide ou apaga', async () => {
  const { w, ana, bia, caio, ev } = await setup();
  w.users.users.set(caio, { ...w.users.users.get(caio)!, role: 'ADMIN' });
  const A = { userId: caio, role: 'ADMIN' as const };
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');
  const post = await w.core.feed.create(bia, 'event', ev.id, { body: 'Compre seguidores aqui', images: [JPEG()] });
  const keep = await w.core.feed.create(bia, 'event', ev.id, { body: 'Chego às 8' });
  const comment = await w.core.feed.addComment(bia, keep.id, 'comentário chato');
  assert.equal(post.canReport, false, 'a própria publicação não se denuncia');
  assert.equal((await w.core.feed.get(ana, post.id)).canReport, true);
  await rejectsWith(w.core.feed.reportPost(bia, post.id, 'SPAM'), 'FORBIDDEN');
  await rejectsWith(w.core.feed.reportPost(ana, post.id, 'NADA'), 'VALIDATION');
  await rejectsWith(w.core.feed.reportComment(bia, comment.id, 'SPAM'), 'FORBIDDEN');

  assert.deepEqual(await w.core.feed.reportPost(ana, post.id, 'SPAM', ' propaganda '), { reported: true });
  assert.deepEqual(await w.core.feed.reportPost(ana, post.id, 'SPAM'), { reported: true }, 'repetir não dá erro nem duplica');
  await w.core.feed.reportComment(ana, comment.id, 'OFFENSIVE');
  assert.deepEqual((await w.core.feed.list(ana, 'event', ev.id)).items.map((p) => p.id), [keep.id], 'quem denunciou deixa de ver');
  assert.deepEqual((await w.core.feed.comments(ana, keep.id)).items, []);
  assert.equal((await w.core.feed.list(bia, 'event', ev.id)).items.length, 2, 'os outros continuam vendo até a gestão decidir');

  const stats = await w.core.admin.stats(A);
  assert.equal(stats.openFeedReports, 2);
  const open = await w.core.admin.feedReports(A, {});
  assert.deepEqual(open.items.map((r) => [r.kind, r.reason, r.reporter.username, r.reported.username]), [['POST', 'SPAM', 'ana', 'bia'], ['COMMENT', 'OFFENSIVE', 'ana', 'bia']]);
  assert.equal(open.items[0]!.details, 'propaganda');
  assert.equal(open.items[0]!.evidence, 'Compre seguidores aqui\n[1 foto(s)]');
  assert.deepEqual([open.items[0]!.post?.place.title, open.items[0]!.post?.place.url, open.items[0]!.post?.openReportsCount], ['Corrida', `/eventos/${ev.id}`, 1]);
  assert.deepEqual([open.items[1]!.evidence, open.items[1]!.commentAlive, open.items[1]!.post?.id], ['comentário chato', true, keep.id]);
  await rejectsWith(w.core.admin.feedReports({ userId: ana, role: 'USER' }, {}), 'FORBIDDEN');

  // Comentário: a gestão apaga (motivo obrigatório) e a denúncia sai junto.
  assert.equal((await w.core.admin.feedComments(A, keep.id)).items[0]!.openReportsCount, 1);
  await rejectsWith(w.core.admin.deleteFeedComment(A, comment.id, ''), 'VALIDATION');
  await w.core.admin.deleteFeedComment(A, comment.id, 'ofensivo');
  assert.deepEqual((await w.core.feed.comments(bia, keep.id)).items, []);
  // Publicação: sem problema, depois não dá para decidir de novo.
  await w.core.admin.resolveFeedReport(A, open.items[0]!.id, 'DISMISSED', 'ok');
  await rejectsWith(w.core.admin.resolveFeedReport(A, open.items[0]!.id, 'ACTIONED', 'x'), 'CONFLICT');
  assert.equal((await w.core.admin.feedReports(A, {})).items.length, 0);
  assert.deepEqual((await w.core.admin.feedReports(A, { status: 'resolved' })).items.map((r) => r.resolution), ['DISMISSED']);

  // Página Feed da gestão: busca, pendentes e apagar.
  assert.deepEqual((await w.core.admin.feedPosts(A, { q: 'seguidores' })).items.map((p) => p.id), [post.id]);
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'MODERATED');
  const pending = await w.core.feed.create(bia, 'event', ev.id, { body: 'espera' });
  assert.deepEqual((await w.core.admin.feedPosts(A, { status: 'pending' })).items.map((p) => [p.id, p.status]), [[pending.id, 'PENDING']]);
  assert.equal((await w.core.admin.stats(A)).pendingFeedPosts, 1);
  await w.core.admin.deleteFeedPost(A, post.id, 'spam');
  await rejectsWith(w.core.feed.get(bia, post.id), 'NOT_FOUND');
  await rejectsWith(w.core.admin.deleteFeedPost(A, post.id, 'spam'), 'NOT_FOUND');
  assert.deepEqual((await w.core.admin.audit(A, {})).items.map((a) => a.action).sort(), ['FEED_COMMENT_REMOVED', 'FEED_POST_REMOVED', 'REPORT_DISMISSED']);
});

test('sininho do evento: liga e desliga; avisa cada publicação nova de outra pessoa, uma vez só', async () => {
  const { w, ana, bia, caio, duda, ev } = await setup();
  assert.equal((await w.core.feed.list(bia, 'event', ev.id)).bell, false, 'nasce desligado');
  assert.equal((await w.core.feed.list(bia, 'venue', 'v1')).bell, null, 'rolê não tem sininho de feed');
  await rejectsWith(w.core.feed.setBell(bia, 'event', ev.id, 'sim'), 'VALIDATION');
  await rejectsWith(w.core.feed.setBell(bia, 'venue', 'v1', true), 'NOT_FOUND');
  await rejectsWith(w.core.feed.setBell(bia, 'event', 'nao-existe', true), 'NOT_FOUND');
  assert.equal((await w.core.feed.setBell(bia, 'event', ev.id, true)).bell, true);
  assert.equal((await w.core.feed.setBell(bia, 'event', ev.id, true)).bell, true, 'ligar de novo não duplica');
  assert.equal((await w.core.feed.list(bia, 'event', ev.id)).bell, true);
  await w.core.feed.setBell(caio, 'event', ev.id, true);
  await w.core.feed.setBell(ana, 'event', ev.id, true);
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'OPEN');

  // Publicação da ana: bia e caio são avisados; ela mesma não.
  const p1 = await w.core.feed.create(ana, 'event', ev.id, { body: 'Larguem às 7h' });
  const got = await news(w, bia, 'FEED_NEW_POST');
  assert.equal(got.length, 1);
  assert.match(got[0]!.title, /ana postou uma publicação em Corrida/);
  assert.equal(got[0]!.url, `/eventos/${ev.id}?post=${p1.id}`);
  assert.equal((await news(w, caio, 'FEED_NEW_POST')).length, 1);
  assert.equal((await news(w, ana, 'FEED_NEW_POST')).length, 0, 'a própria publicação não avisa');
  // Só foto: o título fala de fotos. Cada publicação é um aviso.
  await w.core.feed.create(caio, 'event', ev.id, { images: [JPEG()] });
  const fromCaio = await news(w, bia, 'FEED_NEW_POST');
  assert.equal(fromCaio.length, 2);
  assert.match(fromCaio[0]!.title, /caio postou fotos em Corrida/);
  assert.equal((await news(w, ana, 'FEED_NEW_POST')).length, 1);
  // Marcado com @ recebe só a menção, não os dois avisos.
  await w.core.feed.create(ana, 'event', ev.id, { body: 'Valeu @bia' });
  assert.equal((await news(w, bia, 'FEED_NEW_POST')).length, 2);
  assert.equal((await news(w, bia, 'FEED_MENTION')).length, 1);
  // Desligado: volta ao normal.
  assert.equal((await w.core.feed.setBell(bia, 'event', ev.id, false)).bell, false);
  await w.core.feed.create(caio, 'event', ev.id, { body: 'Mais uma' });
  assert.equal((await news(w, bia, 'FEED_NEW_POST')).length, 2);
  // Quem não liga não recebe nada.
  assert.equal((await news(w, duda, 'FEED_NEW_POST')).length, 0);
});

test('sininho do evento: pendente só avisa depois de aprovada; bloqueio e perder acesso cortam o aviso', async () => {
  const { w, ana, bia, caio, duda, ev } = await setup();
  await w.core.feed.setBell(bia, 'event', ev.id, true);
  await w.core.feed.setBell(duda, 'event', ev.id, true);
  await w.core.feed.setPolicy(ana, 'event', ev.id, 'MODERATED');
  const pending = await w.core.feed.create(caio, 'event', ev.id, { body: 'Carona?' });
  assert.equal((await news(w, bia, 'FEED_NEW_POST')).length, 0, 'pendente não avisa');
  await w.core.feed.approve(ana, pending.id);
  assert.equal((await news(w, bia, 'FEED_NEW_POST')).length, 1, 'aprovada avisa');
  await w.core.blocks.block(bia, ana);
  await w.core.profiles.setPrivacy(ana, true);
  await w.core.feed.create(ana, 'event', ev.id, { body: 'Aviso geral' });
  assert.equal((await news(w, bia, 'FEED_NEW_POST')).length, 1, 'bloqueio corta');
  assert.equal((await news(w, duda, 'FEED_NEW_POST')).length, 1, 'quem não vê mais o evento não recebe');
});

test('sininho do evento do local: aviso de quem organiza chega uma vez só para quem vai e ligou o sininho', async () => {
  const { w, bia, caio, edu } = await setup();
  await w.core.eventPages.go(bia, 'e1');
  await w.core.feed.setBell(bia, 'event', 'e1', true);
  await w.core.feed.setBell(caio, 'event', 'e1', true);
  await w.core.feed.create(edu, 'event', 'e1', { kind: 'NOTICE', body: 'Portas às 20h' });
  assert.deepEqual([(await news(w, bia, 'FEED_NOTICE')).length, (await news(w, bia, 'FEED_NEW_POST')).length], [1, 0]);
  const toCaio = await news(w, caio, 'FEED_NEW_POST');
  assert.equal(toCaio.length, 1);
  assert.match(toCaio[0]!.title, /Bar do Edu postou um aviso em Samba/);
});

test('evento de local: fotos privadas por padrão; quem publicou pode deixar públicas (vão para as fotos do local)', async () => {
  const { w, ana, bia, edu, ev } = await setup();
  const settings = await w.core.feed.list(edu, 'event', 'e1');
  assert.equal(settings.photosCanBePublic, true);
  assert.equal((await w.core.feed.list(ana, 'event', ev.id)).photosCanBePublic, false, 'evento de pessoa não tem fotos do local');

  const privada = await w.core.feed.create(edu, 'event', 'e1', { images: [JPEG()] });
  assert.equal(privada.isPublic, false);
  const publica = await w.core.feed.create(edu, 'event', 'e1', { images: [JPEG()], public: true });
  assert.equal(publica.isPublic, true);
  const semFoto = await w.core.feed.create(edu, 'event', 'e1', { body: 'Começa 22h', public: true });
  assert.equal(semFoto.isPublic, false, 'só foto fica pública');
  assert.deepEqual((await w.core.venueEventPhotos.list(bia, 'v1')).items.map((i) => i.id), [`feed:${publica.imageIds[0]}`]);

  await rejectsWith(w.core.feed.setPublic(bia, privada.id, true), 'FORBIDDEN');
  assert.equal((await w.core.feed.setPublic(edu, privada.id, true)).isPublic, true);
  assert.equal((await w.core.venueEventPhotos.list(bia, 'v1')).items.length, 2);
  const daPessoa = await w.core.feed.create(ana, 'event', ev.id, { images: [JPEG()], public: true });
  assert.equal(daPessoa.isPublic, false, 'evento de pessoa: fica no evento');
  await rejectsWith(w.core.feed.setPublic(ana, daPessoa.id, true), 'VALIDATION');
});
