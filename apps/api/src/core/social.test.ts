import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { composeText, jpegFromDataUrl } from './social-service.ts';

const DAY = 86_400_000;
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');
const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');

async function setup(options: { noSocial?: boolean } = {}) {
  const w = makeWorld(options);
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  w.users.users.set(ana!, { ...w.users.users.get(ana!)!, role: 'ADMIN' });
  const admin = { userId: ana!, role: 'ADMIN' as const };
  /** Conecta a rede como o navegador faria: começa, pega o state do endereço e volta com o código. */
  async function connect(network: 'INSTAGRAM' | 'LINKEDIN', code = 'abc') {
    const { url } = await w.core.social.connectStart(admin, network, 'https://gestao.exemplo.com');
    const state = new URL(url).searchParams.get('state');
    return w.core.social.connectFinish(network, { code, state, error: undefined });
  }
  return { w, admin, ana: ana!, bia: bia!, connect };
}

test('redes sociais: só a gestão vê e mexe', async () => {
  const { w, bia } = await setup();
  const user = { userId: bia, role: 'USER' as const };
  await assert.rejects(w.core.social.accounts(user), /administradores/);
  await assert.rejects(w.core.social.connectStart(user, 'INSTAGRAM', 'https://x'), /administradores/);
  await assert.rejects(w.core.social.listPosts(user), /administradores/);
  await assert.rejects(w.core.social.savePost(user, null, {}), /administradores/);
});

test('redes sociais: sem configuração no servidor, mostra "não configurado" e não deixa conectar', async () => {
  const { w, admin } = await setup({ noSocial: true });
  const r = await w.core.social.accounts(admin);
  assert.equal(r.available, false);
  assert.deepEqual(r.accounts.map((a) => a.status), ['NOT_CONFIGURED', 'NOT_CONFIGURED']);
  await assert.rejects(w.core.social.connectStart(admin, 'INSTAGRAM', 'https://x'), /configurado/);
});

test('redes sociais: conectar, ver a conta, desconectar; token fica cifrado', async () => {
  const { w, admin, connect } = await setup();
  assert.deepEqual((await w.core.social.accounts(admin)).accounts.map((a) => a.status), ['DISCONNECTED', 'DISCONNECTED']);
  const done = await connect('INSTAGRAM');
  assert.deepEqual(done, { ok: true, message: null, returnTo: 'https://gestao.exemplo.com' });
  const ig = (await w.core.social.accounts(admin)).accounts[0]!;
  assert.equal(ig.status, 'CONNECTED');
  assert.equal(ig.handle, '@askout');
  assert.equal(ig.warning, null);
  const stored = await w.settings.get('social.INSTAGRAM');
  assert.ok(stored && !stored.value.includes('token-abc'), 'o token não fica em claro');

  const after = await w.core.social.disconnect(admin, 'instagram');
  assert.equal(after.accounts[0]!.status, 'DISCONNECTED');
  const audit = await w.admin.listAudit({ limit: 10, offset: 0 });
  assert.deepEqual(audit.map((a) => a.action).slice(0, 2), ['SOCIAL_DISCONNECTED', 'SOCIAL_CONNECTED']);
});

test('redes sociais: state forjado, vencido, de outra rede ou de quem não é admin é recusado', async () => {
  const { w, admin, bia } = await setup();
  assert.equal((await w.core.social.connectFinish('INSTAGRAM', { code: 'x', state: 'lixo', error: undefined })).ok, false);
  const { url } = await w.core.social.connectStart(admin, 'INSTAGRAM', 'https://gestao.exemplo.com');
  const state = new URL(url).searchParams.get('state');
  assert.equal((await w.core.social.connectFinish('LINKEDIN', { code: 'x', state, error: undefined })).ok, false, 'state de outra rede');
  assert.equal((await w.core.social.connectFinish('INSTAGRAM', { code: '', state, error: 'access_denied' })).message, 'A conexão foi cancelada.');
  assert.equal((await w.core.social.connectFinish('INSTAGRAM', { code: 'ruim', state, error: undefined })).message, 'Código recusado pela rede');
  w.clock.tick(16 * 60_000);
  assert.match((await w.core.social.connectFinish('INSTAGRAM', { code: 'x', state, error: undefined })).message ?? '', /venceu/);
  // Quem pediu deixou de ser admin no meio do caminho.
  const again = new URL((await w.core.social.connectStart(admin, 'INSTAGRAM', 'https://g')).url).searchParams.get('state');
  w.users.users.set(admin.userId, { ...w.users.users.get(admin.userId)!, role: 'USER' });
  assert.equal((await w.core.social.connectFinish('INSTAGRAM', { code: 'x', state: again, error: undefined })).ok, false);
  void bia;
  assert.equal((await w.settings.get('social.INSTAGRAM'))?.value ?? '', '');
});

test('posts: validação (texto, link, imagem JPEG, Instagram exige imagem, rede conectada para publicar)', async () => {
  const { w, admin, connect } = await setup();
  await assert.rejects(w.core.social.savePost(admin, null, { text: ' ', networks: [] }), (e: { details?: Record<string, string> }) => !!e.details?.['text'] && !!e.details?.['networks']);
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'Oi', networks: ['INSTAGRAM'] }), (e: { details?: Record<string, string> }) => /imagem/.test(e.details?.['image'] ?? ''));
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'Oi', networks: ['LINKEDIN'], image: PNG }), (e: { details?: Record<string, string> }) => /JPEG/.test(e.details?.['image'] ?? ''));
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'Oi', networks: ['LINKEDIN'], link: 'javascript:alert(1)' }), (e: { details?: Record<string, string> }) => !!e.details?.['link']);
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'x'.repeat(2201), networks: ['LINKEDIN'] }), (e: { details?: Record<string, string> }) => !!e.details?.['text']);
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'Oi', networks: ['LINKEDIN'], action: 'PUBLISH' }), (e: { details?: Record<string, string> }) => /Conecte o LinkedIn/.test(e.details?.['networks'] ?? ''));
  // Rascunho não exige rede conectada.
  const draft = await w.core.social.savePost(admin, null, { text: ' Novidade! ', networks: ['LINKEDIN', 'LINKEDIN', 'X'], link: 'https://askout.com.br/novidades' });
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.text, 'Novidade!');
  assert.deepEqual(draft.networks, ['LINKEDIN']);
  await connect('LINKEDIN');
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'Oi', networks: ['LINKEDIN'], action: 'SCHEDULE', scheduledAt: new Date(w.clock.now().getTime() - 1000).toISOString() }), (e: { details?: Record<string, string> }) => !!e.details?.['scheduledAt']);
});

test('posts: publicar agora nas duas redes, com imagem pública e link no texto', async () => {
  const { w, admin, connect } = await setup();
  await connect('INSTAGRAM');
  await connect('LINKEDIN');
  const out = await w.core.social.savePost(admin, null, { text: 'Chegou o álbum compartilhado!', link: 'https://askout.com.br/novidades', image: JPEG, altText: 'Tela do álbum', networks: ['INSTAGRAM', 'LINKEDIN'], action: 'PUBLISH' });
  assert.equal(out.status, 'PUBLISHED');
  assert.equal(out.results.INSTAGRAM?.status, 'PUBLISHED');
  assert.equal(out.results.LINKEDIN?.url, 'https://linkedin.example/p/1');
  assert.ok(out.publishedAt);
  const ig = w.instagram.published[0]!;
  assert.equal(ig.input.text, 'Chegou o álbum compartilhado!\n\nhttps://askout.com.br/novidades');
  assert.equal(ig.input.image?.url, `https://api.exemplo.com/social/images/${out.id}.jpg`);
  assert.equal(ig.input.image?.altText, 'Tela do álbum');
  assert.equal(ig.credentials.accessToken, 'token-abc');
  assert.deepEqual([...(await w.core.social.image(out.id))!], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  await assert.rejects(w.core.social.publish(admin, out.id), /já foi publicado/);
  await assert.rejects(w.core.social.savePost(admin, out.id, { text: 'outro', networks: ['LINKEDIN'] }), /já foi publicado/);
  const audit = await w.admin.listAudit({ limit: 5, offset: 0 });
  assert.equal(audit[0]!.action, 'SOCIAL_POST_PUBLISHED');
});

test('posts: falha em uma rede vira PARTIAL; publicar de novo só tenta a que falhou', async () => {
  const { w, admin, connect } = await setup();
  await connect('INSTAGRAM');
  await connect('LINKEDIN');
  w.instagram.failNext = 'reject';
  const out = await w.core.social.savePost(admin, null, { text: 'Oi', image: JPEG, networks: ['INSTAGRAM', 'LINKEDIN'], action: 'PUBLISH' });
  assert.equal(out.status, 'PARTIAL');
  assert.equal(out.results.INSTAGRAM?.error, 'Imagem fora da proporção aceita');
  const retry = await w.core.social.publish(admin, out.id);
  assert.equal(retry.status, 'PUBLISHED');
  assert.equal(w.linkedin.published.length, 1, 'o LinkedIn não sai duas vezes');
  assert.equal(w.instagram.published.length, 1);
});

test('posts: acesso revogado pela rede marca a conta para conectar de novo', async () => {
  const { w, admin, connect } = await setup();
  await connect('LINKEDIN');
  w.linkedin.failNext = 'auth';
  const out = await w.core.social.savePost(admin, null, { text: 'Oi', networks: ['LINKEDIN'], action: 'PUBLISH' });
  assert.equal(out.status, 'FAILED');
  assert.match(out.results.LINKEDIN?.error ?? '', /conectar a conta de novo/);
  const li = (await w.core.social.accounts(admin)).accounts[1]!;
  assert.equal(li.status, 'EXPIRED');
  assert.ok(li.warning);
  // Erro desconhecido (rede fora do ar) vira mensagem genérica, sem vazar detalhe.
  await connect('LINKEDIN');
  w.linkedin.failNext = 'crash';
  const again = await w.core.social.publish(admin, out.id);
  assert.match(again.results.LINKEDIN?.error ?? '', /Tente de novo/);
});

test('posts: agendado sai na hora (uma vez só), rascunho editado e apagado', async () => {
  const { w, admin, connect } = await setup();
  await connect('LINKEDIN');
  const when = new Date(w.clock.now().getTime() + 2 * 3_600_000);
  const post = await w.core.social.savePost(admin, null, { text: 'Amanhã tem novidade', networks: ['LINKEDIN'], action: 'SCHEDULE', scheduledAt: when.toISOString() });
  assert.equal(post.status, 'SCHEDULED');
  assert.equal(await w.core.social.publishDue(), 0);
  w.clock.tick(2 * 3_600_000 + 1000);
  assert.equal(await w.core.social.publishDue(), 1);
  assert.equal(await w.core.social.publishDue(), 0);
  assert.equal(w.linkedin.published.length, 1);
  assert.equal((await w.core.social.listPosts(admin)).posts[0]!.status, 'PUBLISHED');

  const draft = await w.core.social.savePost(admin, null, { text: 'Rascunho', networks: ['LINKEDIN'], image: JPEG });
  const edited = await w.core.social.savePost(admin, draft.id, { text: 'Rascunho 2', networks: ['LINKEDIN'] });
  assert.equal(edited.text, 'Rascunho 2');
  assert.equal(edited.hasImage, true, 'sem mandar imagem, mantém a que tinha');
  const noImage = await w.core.social.savePost(admin, draft.id, { text: 'Rascunho 3', networks: ['LINKEDIN'], image: null });
  assert.equal(noImage.hasImage, false);
  await w.core.social.deletePost(admin, draft.id);
  assert.equal((await w.core.social.listPosts(admin)).posts.length, 1);
});

test('agenda: rascunho com data planejada não sai sozinho; período traz marcados e publicados', async () => {
  const { w, admin, connect } = await setup();
  await connect('LINKEDIN');
  const t0 = w.clock.now().getTime();
  const planned = await w.core.social.savePost(admin, null, { text: 'Ideia para sexta', networks: ['LINKEDIN'], action: 'DRAFT', scheduledAt: new Date(t0 + 2 * DAY).toISOString() });
  assert.equal(planned.status, 'DRAFT');
  assert.equal(planned.scheduledAt, new Date(t0 + 2 * DAY).toISOString());
  const scheduled = await w.core.social.savePost(admin, null, { text: 'Sai amanhã', networks: ['LINKEDIN'], action: 'SCHEDULE', scheduledAt: new Date(t0 + DAY).toISOString() });
  const now = await w.core.social.savePost(admin, null, { text: 'Saiu hoje', networks: ['LINKEDIN'], action: 'PUBLISH' });
  await w.core.social.savePost(admin, null, { text: 'Sem data', networks: ['LINKEDIN'], action: 'DRAFT' });
  await w.core.social.savePost(admin, null, { text: 'Mês que vem', networks: ['LINKEDIN'], action: 'SCHEDULE', scheduledAt: new Date(t0 + 40 * DAY).toISOString() });
  await assert.rejects(w.core.social.savePost(admin, null, { text: 'x', networks: ['LINKEDIN'], action: 'DRAFT', scheduledAt: 'ontem' }), (e: { details?: Record<string, string> }) => !!e.details?.['scheduledAt']);

  const week = await w.core.social.listPosts(admin, { from: new Date(t0 - DAY).toISOString(), to: new Date(t0 + 7 * DAY).toISOString() });
  assert.deepEqual(week.posts.map((p) => p.id).sort(), [planned.id, scheduled.id, now.id].sort());
  assert.equal((await w.core.social.listPosts(admin)).posts.length, 5, 'sem período, a lista de sempre');
  await assert.rejects(w.core.social.listPosts(admin, { from: 'x', to: undefined }), /Período inválido/);
  await assert.rejects(w.core.social.listPosts(admin, { from: new Date(t0).toISOString(), to: new Date(t0 + 70 * DAY).toISOString() }), /longo/);

  // Passou a data planejada: o rascunho continua rascunho.
  w.clock.tick(3 * DAY);
  await w.core.social.publishDue();
  const after = (await w.core.social.listPosts(admin)).posts;
  assert.equal(after.find((p) => p.id === planned.id)?.status, 'DRAFT');
  assert.equal(after.find((p) => p.id === scheduled.id)?.status, 'PUBLISHED');
});

test('acesso: renova perto de vencer; sem renovação, avisa na gestão', async () => {
  const { w, admin, connect } = await setup();
  await connect('INSTAGRAM');
  await connect('LINKEDIN');
  assert.equal(await w.core.social.refreshTokens(), 0, 'longe de vencer');
  w.linkedin.refreshable = false;
  w.clock.tick(55 * DAY);
  assert.equal(await w.core.social.refreshTokens(), 1, 'só o Instagram renovou');
  const [ig, li] = (await w.core.social.accounts(admin)).accounts;
  assert.equal(ig!.warning, null);
  assert.equal(new Date(ig!.expiresAt!).getTime(), w.clock.now().getTime() + 60 * DAY);
  assert.match(li!.warning ?? '', /vence em 5 dia/);
  w.clock.tick(6 * DAY);
  assert.equal((await w.core.social.accounts(admin)).accounts[1]!.status, 'EXPIRED');
});

test('auxiliares: texto com link e imagem JPEG', () => {
  assert.equal(composeText('Oi', null), 'Oi');
  assert.equal(composeText('Veja https://a.com', 'https://a.com'), 'Veja https://a.com', 'não repete o link');
  assert.throws(() => jpegFromDataUrl(PNG), /Imagem inválida/);
  assert.throws(() => jpegFromDataUrl('data:image/jpeg;base64,' + Buffer.from('GIF89a').toString('base64')), /Imagem inválida/);
  assert.equal(jpegFromDataUrl(JPEG).length, 8);
});
