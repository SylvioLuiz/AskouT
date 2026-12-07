import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('adm', 'ana', 'bia', 'caio');
  const adm = u['adm']!, ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  w.users.users.set(adm, { ...w.users.users.get(adm)!, role: 'ADMIN' });
  const A = { userId: adm, role: 'ADMIN' as const };
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  return { w, A, adm, ana, bia, caio };
}

test('suas denúncias: aparecem abertas, sem as notas internas, e ganham a resposta da gestão', async () => {
  const { w, A, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], caption: 'Post ofensivo' });
  await w.core.posts.report(bia, post.id, 'OFFENSIVE', 'Ofende');

  const before = (await w.core.reportInbox.mine(bia)).items;
  assert.equal(before.length, 1);
  assert.deepEqual([before[0]!.type, before[0]!.status, before[0]!.subject.kind, before[0]!.subject.name, before[0]!.reply], ['POST', 'OPEN', 'POST', 'ana', null]);
  assert.deepEqual((await w.core.reportInbox.mine(ana)).items, [], 'quem foi denunciado não vê nada');

  const r = (await w.core.admin.postReports(A, {})).items[0]!;
  await w.core.admin.resolvePostReport(A, r.id, 'ACTIONED', 'Conversei com a autora (nota interna)', '  Obrigado por avisar! Falamos com a pessoa.  ');

  const after = (await w.core.reportInbox.mine(bia)).items[0]!;
  assert.equal(after.status, 'ACTIONED');
  assert.equal(after.reply?.message, 'Obrigado por avisar! Falamos com a pessoa.');
  assert.equal(after.reply?.seen, false);
  assert.ok(!JSON.stringify(after).includes('nota interna'), 'a nota interna não vai para quem denunciou');

  // Aviso no sino, levando à lista.
  const n = (await w.core.notifications.list(bia)).items.find((x) => x.type === 'REPORT_REPLY')!;
  assert.equal(n.url, '/configuracao/denuncias');
  assert.ok(n.body.includes('Obrigado por avisar'));

  // Modal ao abrir: aparece até ser visto.
  assert.equal((await w.core.reportInbox.unseen(bia)).items.length, 1);
  await w.core.reportInbox.markSeen(bia, [after.reply!.id]);
  assert.equal((await w.core.reportInbox.unseen(bia)).items.length, 0);
  assert.equal((await w.core.reportInbox.mine(bia)).items[0]!.reply?.seen, true);

  assert.equal((await w.core.admin.audit(A, {})).items[0]!.action, 'REPORT_REPLIED');
});

test('sem resposta, a decisão não avisa ninguém; resposta grande demais é recusada', async () => {
  const { w, A, ana, bia } = await setup();
  const conv = await w.core.conversations.open(bia, ana);
  await w.core.conversations.send(ana, conv.id, { body: 'mensagem ruim' });
  await w.core.conversations.report(bia, conv.id, 'OFFENSIVE', 'Me xingou');
  const r = (await w.core.admin.conversationReports(A, {})).items[0]!;
  await rejectsWith(w.core.admin.resolveConversationReport(A, r.id, 'DISMISSED', null, 'x'.repeat(1001)), 'VALIDATION');
  await w.core.admin.resolveConversationReport(A, r.id, 'DISMISSED', null);
  assert.equal((await w.core.notifications.list(bia)).items.filter((x) => x.type === 'REPORT_REPLY').length, 0);
  const mine = (await w.core.reportInbox.mine(bia)).items[0]!;
  assert.deepEqual([mine.status, mine.subject.kind, mine.subject.name, mine.reply], ['DISMISSED', 'CONVERSATION', 'ana', null]);
});

test('a resposta continua na lista depois que o conteúdo (e a denúncia) são apagados', async () => {
  const { w, A, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], caption: 'Post ofensivo' });
  await w.core.posts.report(bia, post.id, 'NUDITY', null);
  const r = (await w.core.admin.postReports(A, {})).items[0]!;
  await w.core.admin.resolvePostReport(A, r.id, 'ACTIONED', 'Apagado', 'Removemos o post. Obrigado!');
  await w.core.admin.deletePost(A, post.id, 'Nudez');
  const mine = (await w.core.reportInbox.mine(bia)).items;
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0]!.status, mine[0]!.reason, mine[0]!.subject.name, mine[0]!.reply?.message], ['ACTIONED', 'NUDITY', 'ana', 'Removemos o post. Obrigado!']);
});

test('denúncia de perfil entra na lista; o aviso automático do bloqueio não', async () => {
  const { w, A, bia, caio } = await setup();
  await w.core.profiles.report(bia, 'caio', 'SPAM');
  await w.core.blocks.block(bia, caio);
  const mine = (await w.core.reportInbox.mine(bia)).items;
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0]!.type, mine[0]!.subject.kind, mine[0]!.subject.name], ['USER', 'PROFILE', 'caio']);
  const r = (await w.core.admin.userReports(A, {})).items.find((x) => x.reporter.username === 'bia' && x.reason === 'SPAM')!;
  await w.core.admin.resolveUserReport(A, r.id, 'DISMISSED', null, 'Analisamos e não encontramos problema no perfil.');
  assert.equal((await w.core.reportInbox.unseen(bia)).items[0]!.reply?.message, 'Analisamos e não encontramos problema no perfil.');
  await w.core.reportInbox.markSeen(bia, undefined);
  assert.equal((await w.core.reportInbox.unseen(bia)).items.length, 0);
  await rejectsWith(w.core.reportInbox.markSeen(bia, 'tudo'), 'VALIDATION');
});

test('gestão: decididas mostram quem decidiu e a resposta enviada', async () => {
  const { w, A, adm, ana, bia } = await setup();
  const post = await w.core.posts.create(ana, { placeName: 'Bar do Zé', images: [JPEG()], caption: 'x' });
  await w.core.posts.report(bia, post.id, 'SPAM', null);
  const r = (await w.core.admin.postReports(A, {})).items[0]!;
  await w.core.admin.resolvePostReport(A, r.id, 'DISMISSED', 'interna', 'Não houve quebra de regras.');
  const d = (await w.core.admin.reportDecisions(A, `${r.id},outro`)).items;
  assert.equal(d.length, 1);
  assert.deepEqual([d[0]!.reportId, d[0]!.decidedBy?.id, d[0]!.decidedBy?.username, d[0]!.reply?.message], [r.id, adm, 'adm', 'Não houve quebra de regras.']);
  await rejectsWith(w.core.admin.reportDecisions({ userId: bia, role: 'USER' }, r.id), 'FORBIDDEN');
});
