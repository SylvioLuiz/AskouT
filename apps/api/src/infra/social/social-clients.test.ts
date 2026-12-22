import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SocialAuthError, SocialPublishError } from '../../core/social-ports.ts';
import { InstagramClient } from './instagram-client.ts';
import { LinkedInClient, linkedInCommentary } from './linkedin-client.ts';

interface Call { method: string; url: string; headers: Record<string, string>; body: string }

/** fetch de mentira: responde pela ordem das regras (método + trecho do endereço). */
function fakeFetch(routes: [string, string, number, unknown, Record<string, string>?][]) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body instanceof URLSearchParams ? init.body.toString() : typeof init?.body === 'string' ? init.body : init?.body ? '[bytes]' : '';
    calls.push({ method, url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    const r = routes.find(([m, part]) => m === method && url.includes(part));
    if (!r) return new Response('{}', { status: 404 });
    return new Response(r[3] === undefined ? '' : JSON.stringify(r[3]), { status: r[2], headers: r[4] ?? {} });
  }) as typeof fetch;
  return { impl, calls };
}

const creds = (id: string) => ({ accessToken: 'tok', expiresAt: null, refreshToken: null, refreshExpiresAt: null, account: { id, name: 'AskouT', handle: null, profileUrl: null } });
const image = { url: 'https://api.askout.com.br/social/images/p1.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff]), altText: 'Tela' };

test('LinkedIn: texto escapa os caracteres reservados e mantém #hashtag clicável', () => {
  assert.equal(linkedInCommentary('Novo (beta) no AskouT! #rolê_bom @todos'), 'Novo \\(beta\\) no AskouT! {hashtag|\\#|rolê\\_bom} \\@todos');
  assert.equal(linkedInCommentary('sem nada'), 'sem nada');
});

test('Instagram: conecta (troca pelo acesso longo), recusa conta pessoal', async () => {
  const ok = fakeFetch([
    ['POST', 'api.instagram.com/oauth/access_token', 200, { data: [{ access_token: 'curto', user_id: '17841' }] }],
    ['GET', 'graph.instagram.com/access_token', 200, { access_token: 'longo', expires_in: 5_184_000 }],
    ['GET', 'graph.instagram.com/me', 200, { user_id: '17841', username: 'askout.app', name: 'AskouT', account_type: 'BUSINESS' }],
  ]);
  const ig = new InstagramClient({ appId: 'app', appSecret: 'seg', redirectUri: 'https://api/x', fetchImpl: ok.impl });
  const url = new URL(ig.authorizeUrl('st'));
  assert.equal(url.searchParams.get('scope'), 'instagram_business_basic,instagram_business_content_publish');
  const c = await ig.connect('codigo#_');
  assert.equal(c.accessToken, 'longo');
  assert.equal(c.account.handle, '@askout.app');
  assert.equal(c.account.id, '17841');
  assert.match(ok.calls[0]!.body, /code=codigo(&|$)/, 'tira o #_ do fim');

  const personal = fakeFetch([
    ['POST', 'oauth/access_token', 200, { access_token: 'curto' }],
    ['GET', 'graph.instagram.com/access_token', 200, { access_token: 'longo', expires_in: 10 }],
    ['GET', 'graph.instagram.com/me', 200, { user_id: '1', username: 'x', account_type: 'PERSONAL' }],
  ]);
  await assert.rejects(new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', fetchImpl: personal.impl }).connect('c'), /profissional/);
});

test('Instagram (login unificado): abre o diálogo da Meta com a configuração, acha a conta e publica pela graph.facebook.com', async () => {
  const f = fakeFetch([
    ['GET', 'graph.facebook.com/oauth/access_token', 200, { access_token: 'suat', token_type: 'bearer' }],
    ['GET', 'graph.facebook.com/me/assigned_instagram_accounts', 200, { data: [{ id: '17841', username: 'askout.app' }] }],
    ['POST', 'graph.facebook.com/17841/media_publish', 200, { id: 'm1' }],
    ['POST', 'graph.facebook.com/17841/media', 200, { id: 'c1' }],
    ['GET', 'graph.facebook.com/c1', 200, { status_code: 'FINISHED' }],
    ['GET', 'graph.facebook.com/m1', 200, { permalink: 'https://www.instagram.com/p/X/' }],
  ]);
  const ig = new InstagramClient({ appId: 'meta', appSecret: 's', redirectUri: 'https://api/cb', configId: 'cfg', fetchImpl: f.impl, sleep: async () => {} });
  const url = new URL(ig.authorizeUrl('st'));
  assert.equal(url.origin + url.pathname, 'https://www.facebook.com/dialog/oauth');
  assert.equal(url.searchParams.get('config_id'), 'cfg');
  assert.equal(url.searchParams.get('client_id'), 'meta');
  assert.equal(url.searchParams.get('scope'), null);
  const c = await ig.connect('code#_');
  assert.equal(c.accessToken, 'suat');
  assert.equal(c.expiresAt, null);
  assert.deepEqual(c.account, { id: '17841', name: 'askout.app', handle: '@askout.app', profileUrl: 'https://www.instagram.com/askout.app/' });
  assert.match(f.calls[0]!.url, /code=code(&|$)/);
  assert.equal(await ig.refresh(c), undefined);
  const r = await ig.publish(c, { text: 'oi', image });
  assert.deepEqual(r, { externalId: 'm1', url: 'https://www.instagram.com/p/X/' });
  assert.ok(f.calls.every((x) => !x.url.includes('graph.instagram.com')));

  const viaPage = fakeFetch([
    ['GET', 'graph.facebook.com/oauth/access_token', 200, { access_token: 't' }],
    ['GET', 'graph.facebook.com/me/assigned_instagram_accounts', 200, { data: [] }],
    ['GET', 'graph.facebook.com/me/accounts', 200, { data: [{ id: 'pg' }, { id: 'pg2', instagram_business_account: { id: '99', username: 'askout' } }] }],
  ]);
  const c2 = await new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', configId: 'cfg', fetchImpl: viaPage.impl }).connect('c');
  assert.equal(c2.account.id, '99');
  const none = fakeFetch([
    ['GET', 'graph.facebook.com/oauth/access_token', 200, { access_token: 't' }],
    ['GET', 'graph.facebook.com/me/assigned_instagram_accounts', 200, { data: [] }],
    ['GET', 'graph.facebook.com/me/accounts', 200, { data: [] }],
  ]);
  await assert.rejects(new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', configId: 'cfg', fetchImpl: none.impl }).connect('c'), /Nenhuma conta/);
});

test('Instagram: publica (contêiner, espera, publica, link) e trata erros', async () => {
  const f = fakeFetch([
    ['POST', '/17841/media_publish', 200, { id: 'm1' }],
    ['POST', '/17841/media', 200, { id: 'c1' }],
    ['GET', '/c1', 200, { status_code: 'FINISHED' }],
    ['GET', '/m1', 200, { permalink: 'https://www.instagram.com/p/abc/' }],
  ]);
  const ig = new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', fetchImpl: f.impl, sleep: async () => {} });
  const r = await ig.publish(creds('17841'), { text: 'Oi', image });
  assert.deepEqual(r, { externalId: 'm1', url: 'https://www.instagram.com/p/abc/' });
  assert.match(f.calls[0]!.body, /image_url=https%3A%2F%2Fapi.askout.com.br%2Fsocial%2Fimages%2Fp1.jpg/);
  assert.match(f.calls[0]!.body, /alt_text=Tela/);
  await assert.rejects(ig.publish(creds('17841'), { text: 'Oi', image: null }), SocialPublishError);

  const expired = fakeFetch([['POST', '/media', 400, { error: { message: 'Error validating access token', type: 'OAuthException', code: 190 } }]]);
  await assert.rejects(new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', fetchImpl: expired.impl }).publish(creds('1'), { text: 'x', image }), SocialAuthError);
  const badImage = fakeFetch([['POST', '/media', 200, { id: 'c9' }], ['GET', '/c9', 200, { status_code: 'ERROR', status: 'Error: aspect ratio' }]]);
  await assert.rejects(new InstagramClient({ appId: 'a', appSecret: 's', redirectUri: 'r', fetchImpl: badImage.impl, sleep: async () => {} }).publish(creds('1'), { text: 'x', image }), /4:5/);
});

test('LinkedIn: conecta como Página (escolhe a do LINKEDIN_ORGANIZATION_ID) e recusa quem não administra', async () => {
  const f = fakeFetch([
    ['POST', 'oauth/v2/accessToken', 200, { access_token: 'tok', expires_in: 5_184_000, refresh_token: 'ref', refresh_token_expires_in: 31_536_000 }],
    ['GET', 'organizationAcls', 200, { elements: [{ organization: 'urn:li:organization:1' }, { organization: 'urn:li:organization:42' }] }],
    ['GET', 'organizations/42', 200, { localizedName: 'AskouT', vanityName: 'askout' }],
  ]);
  const li = new LinkedInClient({ clientId: 'c', clientSecret: 's', redirectUri: 'r', postAs: 'organization', apiVersion: '202611', organizationId: '42', fetchImpl: f.impl });
  assert.equal(new URL(li.authorizeUrl('st')).searchParams.get('scope'), 'r_organization_admin w_organization_social');
  const c = await li.connect('code');
  assert.equal(c.account.id, 'urn:li:organization:42');
  assert.equal(c.account.profileUrl, 'https://www.linkedin.com/company/askout/');
  assert.equal(c.refreshToken, 'ref');
  assert.equal(f.calls[1]!.headers['LinkedIn-Version'], '202611');

  const none = fakeFetch([['POST', 'accessToken', 200, { access_token: 'tok', expires_in: 10 }], ['GET', 'organizationAcls', 200, { elements: [] }]]);
  await assert.rejects(new LinkedInClient({ clientId: 'c', clientSecret: 's', redirectUri: 'r', postAs: 'organization', apiVersion: '202611', fetchImpl: none.impl }).connect('x'), /administra/);
});

test('LinkedIn: publica com imagem (inicia upload, envia bytes, cria o post) e 401 pede nova conexão', async () => {
  const f = fakeFetch([
    ['POST', 'images?action=initializeUpload', 200, { value: { uploadUrl: 'https://upload.linkedin/abc', image: 'urn:li:image:9' } }],
    ['PUT', 'upload.linkedin', 201, undefined],
    ['POST', '/rest/posts', 201, undefined, { 'x-restli-id': 'urn:li:share:77' }],
  ]);
  const li = new LinkedInClient({ clientId: 'c', clientSecret: 's', redirectUri: 'r', postAs: 'organization', apiVersion: '202611', fetchImpl: f.impl });
  const r = await li.publish(creds('urn:li:organization:42'), { text: 'Oi (novo)', image });
  assert.deepEqual(r, { externalId: 'urn:li:share:77', url: 'https://www.linkedin.com/feed/update/urn:li:share:77/' });
  const post = JSON.parse(f.calls[2]!.body) as Record<string, unknown>;
  assert.equal(post['author'], 'urn:li:organization:42');
  assert.equal(post['commentary'], 'Oi \\(novo\\)');
  assert.deepEqual(post['content'], { media: { id: 'urn:li:image:9', altText: 'Tela' } });
  assert.equal(f.calls[1]!.body, '[bytes]');

  const denied = fakeFetch([['POST', '/rest/posts', 401, { message: 'Expired' }]]);
  await assert.rejects(new LinkedInClient({ clientId: 'c', clientSecret: 's', redirectUri: 'r', postAs: 'organization', apiVersion: '202611', fetchImpl: denied.impl }).publish(creds('urn:li:organization:42'), { text: 'x', image: null }), SocialAuthError);
  assert.equal(await li.refresh(creds('x')), undefined, 'sem refresh token, não renova');
});
