import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from './rss-reader.ts';
import { extractArticle } from './article-reader.ts';
import { isPublicHttpUrl } from './html-text.ts';
import { GeminiBlogWriter } from './gemini-writer.ts';
import { RenderSitePublisher } from './site-publisher.ts';

test('feed RSS 2.0 com CDATA e HTML escapado', () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>Site</title>
    <item><title><![CDATA[Apps & amigos: o que muda]]></title><link>https://site.com/a</link>
      <pubDate>Mon, 21 Dec 2026 10:00:00 -0300</pubDate><description>&lt;p&gt;Resumo &amp;amp; mais&lt;/p&gt;</description></item>
    <item><title>Sem link</title></item></channel></rss>`;
  const items = parseFeed(xml, 'Site');
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], { title: 'Apps & amigos: o que muda', url: 'https://site.com/a', source: 'Site', publishedAt: '2026-12-21T13:00:00.000Z', summary: 'Resumo & mais' });
});

test('feed Atom usa o link alternate', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Título</title>
    <link rel="replies" href="https://x.com/c"/><link rel="alternate" href="https://x.com/post"/>
    <updated>2026-12-20T08:00:00Z</updated><summary>Oi</summary></entry></feed>`;
  assert.deepEqual(parseFeed(xml, 'X')[0], { title: 'Título', url: 'https://x.com/post', source: 'X', publishedAt: '2026-12-20T08:00:00.000Z', summary: 'Oi' });
});

test('texto da matéria vem do <article>, sem scripts nem avisos', () => {
  const html = `<html><head><meta property="og:title" content="Matéria"><meta name="description" content="Descrição curta da matéria."></head><body>
    <p>Menu do site que não deve entrar porque está fora do artigo principal da página.</p>
    <article><script>var x = 1;</script><p>Primeiro parágrafo da matéria com informação suficiente para passar do filtro.</p>
    <p>Assine a nossa newsletter para receber as notícias mais importantes do dia no seu e-mail.</p>
    <p>Segundo parágrafo &mdash; também com bastante texto para passar do filtro de tamanho mínimo.</p></article></body></html>`;
  const a = extractArticle(html);
  assert.equal(a.title, 'Matéria');
  assert.equal(a.text, 'Descrição curta da matéria.\n\nPrimeiro parágrafo da matéria com informação suficiente para passar do filtro.\n\nSegundo parágrafo — também com bastante texto para passar do filtro de tamanho mínimo.');
});

test('não busca endereço da rede interna', () => {
  assert.equal(isPublicHttpUrl('https://tecnoblog.net/feed/'), true);
  for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://10.0.0.2/', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'http://intranet/']) assert.equal(isPublicHttpUrl(u), false, u);
});

function fakeFetch(status: number, body: unknown, calls: { url: string; init: RequestInit | undefined }[] = []): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
}

test('Gemini: manda o ponto de vista e as matérias, lê o JSON e trata o limite', async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const draft = { title: 'T', summary: 'S', body: 'b'.repeat(300) };
  const w = new GeminiBlogWriter({ apiKey: 'k', model: 'gemini-2.5-flash', fetchImpl: fakeFetch(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(draft) }] } }] }, calls) });
  const r = await w.write({ articles: [{ title: 'A', url: 'https://a.com', source: 'A', text: 'conteúdo' }], angle: 'minha opinião', notes: null });
  assert.deepEqual(r, draft);
  assert.match(calls[0]!.url, /models\/gemini-2\.5-flash:generateContent$/);
  assert.equal((calls[0]!.init!.headers as Record<string, string>)['x-goog-api-key'], 'k');
  const sent = JSON.parse(String(calls[0]!.init!.body)) as { contents: { parts: { text: string }[] }[]; tools?: unknown };
  assert.match(sent.contents[0]!.parts[0]!.text, /minha opinião/);
  assert.match(sent.contents[0]!.parts[0]!.text, /https:\/\/a\.com/);
  assert.equal(sent.tools, undefined, 'sem busca do Google (os termos não deixam publicar)');
  const limited = new GeminiBlogWriter({ apiKey: 'k', model: 'm', fetchImpl: fakeFetch(429, {}) });
  await assert.rejects(limited.write({ articles: [], angle: 'x', notes: null }), /limite grátis/);
  const broken = new GeminiBlogWriter({ apiKey: 'k', model: 'm', fetchImpl: fakeFetch(200, { candidates: [{ content: { parts: [{ text: 'não é json' }] } }] }) });
  await assert.rejects(broken.write({ articles: [], angle: 'x', notes: null }), /formato/);
});

test('site: pede o deploy e avisa o IndexNow depois', async () => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const p = new RenderSitePublisher({ deployHookUrl: 'https://api.render.com/deploy/srv-x?key=y', siteUrl: 'https://site.com', indexNowKey: 'abc', indexNowDelayMs: 5, fetchImpl: fakeFetch(200, {}, calls), log: () => {} });
  assert.equal(await p.rebuild(['https://site.com/blog/a/', 'https://site.com/blog/']), true);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls[0]!.url, 'https://api.render.com/deploy/srv-x?key=y');
  assert.equal(calls[1]!.url, 'https://api.indexnow.org/IndexNow');
  const body = JSON.parse(String(calls[1]!.init!.body)) as { host: string; key: string; urlList: string[] };
  assert.equal(body.host, 'site.com');
  assert.deepEqual(body.urlList, ['https://site.com/blog/a/', 'https://site.com/blog/', 'https://site.com/sitemap.xml']);
});
