import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { DEFAULT_BLOG_SOURCES } from './blog-service.ts';
import { renderMarkdown, slugify } from './blog-markdown.ts';

const FEED = DEFAULT_BLOG_SOURCES[0]!.feedUrl;
const FEED2 = DEFAULT_BLOG_SOURCES[1]!.feedUrl;
const ANGLE = 'Eu acho que o grupo de mensagens morreu para combinar rolê: ninguém lê, e quem organiza sempre se cansa.';

async function setup(options: { noBlog?: boolean; noBlogWriter?: boolean; noBlogSite?: boolean } = {}) {
  const w = makeWorld(options);
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  w.users.users.set(ana!, { ...w.users.users.get(ana!)!, role: 'ADMIN' });
  const admin = { userId: ana!, role: 'ADMIN' as const };
  const now = w.clock.now().toISOString();
  w.blogFeeds.items.set(FEED, [
    { title: 'WhatsApp lança enquetes com data para grupos', url: 'https://tecnoblog.net/whatsapp-enquetes', source: '', publishedAt: now, summary: 'Nova função ajuda a marcar encontros' },
    { title: 'Inteligência artificial no celular', url: 'https://tecnoblog.net/ia-celular', source: '', publishedAt: now, summary: 'Os novos modelos rodam offline' },
    { title: 'Notícia velha', url: 'https://tecnoblog.net/velha', source: '', publishedAt: new Date(w.clock.now().getTime() - 60 * 86_400_000).toISOString(), summary: 'grupos' },
  ]);
  w.blogFeeds.items.set(FEED2, [{ title: 'Apps para sair com amigos crescem', url: 'https://canaltech.com.br/apps-sair', source: '', publishedAt: now, summary: 'Grupos de amigos usam apps para marcar' }]);
  return { w, admin, bia: { userId: bia!, role: 'USER' as const } };
}

async function draft(s: Awaited<ReturnType<typeof setup>>) {
  return s.w.core.blog.generate(s.admin, { items: [{ title: 'WhatsApp lança enquetes', url: 'https://tecnoblog.net/whatsapp-enquetes', source: 'Tecnoblog', summary: 'resumo do feed' }], angle: ANGLE });
}

test('blog: só a gestão mexe; o público só vê as publicadas', async () => {
  const s = await setup();
  await assert.rejects(s.w.core.blog.overview(s.bia), /administradores/);
  await assert.rejects(s.w.core.blog.search(s.bia, {}), /administradores/);
  await assert.rejects(s.w.core.blog.generate(s.bia, {}), /administradores/);
  await assert.rejects(s.w.core.blog.savePost(s.bia, null, {}), /administradores/);
  const d = await draft(s);
  assert.deepEqual((await s.w.core.blog.publicPosts()).posts, []);
  await s.w.core.blog.publish(s.admin, d.id);
  const pub = (await s.w.core.blog.publicPosts()).posts;
  assert.equal(pub.length, 1);
  assert.equal(pub[0]!.slug, d.slug);
  assert.ok(pub[0]!.html.includes('<h2>'));
  assert.equal('angle' in pub[0]!, false, 'o ponto de vista não sai no público');
});

test('blog: primeira pesquisa coleta e grava; depois pesquisa no que foi gravado, sem acento e só recentes', async () => {
  const s = await setup();
  const r = await s.w.core.blog.search(s.admin, { query: 'grupos' });
  assert.deepEqual(r.items.map((i) => i.url).sort(), ['https://canaltech.com.br/apps-sair', 'https://tecnoblog.net/whatsapp-enquetes']);
  assert.equal(s.w.blogNews.rows.size, 3, 'a notícia de 60 dias atrás não é gravada');
  assert.equal(r.collect!.added, 3);
  assert.equal((await s.w.core.blog.search(s.admin, { query: 'inteligencia' })).items[0]!.source, 'Tecnoblog');
  assert.equal((await s.w.core.blog.search(s.admin, {})).items.length, 3, 'sem termo traz as recentes');
  assert.equal((await s.w.core.blog.search(s.admin, { sources: ['Canaltech'] })).items.length, 1);
  const reads = s.w.blogFeeds.reads;
  await s.w.core.blog.search(s.admin, { query: 'grupos' });
  assert.equal(s.w.blogFeeds.reads, reads, 'pesquisar não lê os feeds de novo');
});

test('blog: coleta a cada 5 horas, sem repetir link, com newsletters, falhas registradas e limpeza após 30 dias', async () => {
  const s = await setup();
  const first = await s.w.core.blog.collectIfDue();
  assert.equal(first!.added, 3);
  assert.equal(await s.w.core.blog.collectIfDue(), null, 'ainda não deu 5 horas');
  s.w.clock.tick(5 * 3_600_000);
  const nl = DEFAULT_BLOG_SOURCES.find((x) => x.kind === 'NEWSLETTER')!;
  s.w.blogFeeds.items.set(nl.feedUrl, [{ title: 'Edição da semana: apps sociais', url: 'https://news.exemplo/edicao-1', source: '', publishedAt: s.w.clock.now().toISOString(), summary: 'apps' }]);
  s.w.blogFeeds.failing.add(FEED2);
  const second = await s.w.core.blog.collectIfDue();
  assert.equal(second!.added, 1, 'só a edição nova da newsletter');
  assert.equal(second!.total, 4);
  assert.deepEqual(second!.failures.map((f) => f.source), ['Canaltech']);
  assert.equal(s.w.blogNews.rows.get('https://news.exemplo/edicao-1')!.kind, 'NEWSLETTER');
  assert.equal((await s.w.core.blog.search(s.admin, { kind: 'NEWSLETTER' })).items.length, 1);
  assert.deepEqual((await s.w.core.blog.overview(s.admin)).collect!.failures.map((f) => f.source), ['Canaltech']);
  s.w.clock.tick(31 * 86_400_000);
  s.w.blogFeeds.items.clear();
  const later = await s.w.core.blog.collectIfDue();
  assert.equal(later!.removed, 4);
  assert.equal(s.w.blogNews.rows.size, 0);
});

test('blog: "buscar agora" só para a gestão', async () => {
  const s = await setup();
  await assert.rejects(s.w.core.blog.collectNow(s.bia), /administradores/);
  assert.equal((await s.w.core.blog.collectNow(s.admin)).added, 3);
});

test('blog: gerar exige o ponto de vista, usa o texto da matéria e salva como rascunho', async () => {
  const s = await setup();
  await assert.rejects(s.w.core.blog.generate(s.admin, { items: [{ url: 'https://tecnoblog.net/x' }], angle: 'curto' }), /ponto de vista/);
  await assert.rejects(s.w.core.blog.generate(s.admin, { items: [], angle: ANGLE }), /Escolha as notícias/);
  s.w.blogArticles.texts.set('https://tecnoblog.net/whatsapp-enquetes', 'Texto completo da matéria');
  const d = await draft(s);
  assert.equal(d.status, 'DRAFT');
  assert.equal(d.aiModel, 'gemini-teste');
  assert.equal(d.angle, ANGLE);
  assert.equal(d.slug, 'apps-de-encontro-com-amigos-estao-mudando-o-role');
  assert.equal(d.url, 'https://site.exemplo.com/blog/apps-de-encontro-com-amigos-estao-mudando-o-role/');
  assert.deepEqual(d.sources, [{ title: 'WhatsApp lança enquetes', url: 'https://tecnoblog.net/whatsapp-enquetes', source: 'Tecnoblog', publishedAt: null }]);
  const req = s.w.blogWriter.requests[0]!;
  assert.equal(req.articles[0]!.text, 'Texto completo da matéria');
  assert.equal(req.angle, ANGLE);
  // Sem o texto da matéria, vai o resumo do feed. Título repetido ganha -2 no endereço.
  const d2 = await s.w.core.blog.generate(s.admin, { items: [{ title: 'Outra', url: 'https://tecnoblog.net/sem-texto', source: 'Tecnoblog', summary: 'resumo do feed' }], angle: ANGLE });
  assert.equal(s.w.blogWriter.requests[1]!.articles[0]!.text, 'resumo do feed');
  assert.equal(d2.slug, `${d.slug}-2`);
});

test('blog: erro e limite da IA viram aviso claro; sem chave não gera', async () => {
  const s = await setup();
  s.w.blogWriter.failNext = 'O limite grátis da IA acabou por agora.';
  await assert.rejects(draft(s), /limite grátis/);
  assert.equal(s.w.blogPosts.rows.size, 0);
  const off = await setup({ noBlogWriter: true });
  assert.equal((await off.w.core.blog.overview(off.admin)).writer, null);
  await assert.rejects(draft(off), /GEMINI_API_KEY/);
});

test('blog: editar, publicar atualiza o site, endereço fica fixo depois de publicado', async () => {
  const s = await setup();
  const d = await draft(s);
  const body = 'Texto revisado pela Ariany. '.repeat(30);
  const edited = await s.w.core.blog.savePost(s.admin, d.id, { title: 'Título revisado pela gestão', summary: 'Um resumo bom o bastante para aparecer no Google e dar vontade de clicar.', body, slug: 'meu-endereco' });
  assert.equal(edited.post.slug, 'meu-endereco');
  assert.equal(edited.siteUpdate, 'NONE', 'rascunho não mexe no site');
  assert.equal(s.w.blogSite.calls.length, 0);

  const pub = await s.w.core.blog.publish(s.admin, d.id);
  assert.equal(pub.post.status, 'PUBLISHED');
  assert.equal(pub.siteUpdate, 'REQUESTED');
  assert.deepEqual(s.w.blogSite.calls[0], ['https://site.exemplo.com/blog/meu-endereco/', 'https://site.exemplo.com/blog/']);

  const again = await s.w.core.blog.savePost(s.admin, d.id, { title: 'Título revisado pela gestão', summary: edited.post.summary, body, slug: 'outro-endereco' });
  assert.equal(again.post.slug, 'meu-endereco');
  assert.equal(again.siteUpdate, 'REQUESTED');

  const off = await s.w.core.blog.unpublish(s.admin, d.id);
  assert.equal(off.post.status, 'DRAFT');
  assert.deepEqual((await s.w.core.blog.publicPosts()).posts, []);
  assert.equal((await s.w.core.blog.savePost(s.admin, d.id, { title: 'Título revisado pela gestão', summary: edited.post.summary, body, slug: 'outro' })).post.slug, 'meu-endereco', 'já foi publicada uma vez: endereço reservado');

  const audit = await s.w.admin.listAudit({ limit: 10, offset: 0 });
  assert.deepEqual(audit.map((a) => a.action).slice(0, 2), ['BLOG_POST_UNPUBLISHED', 'BLOG_POST_PUBLISHED']);
});

test('blog: validação do texto e sem gancho do site avisa que não atualizou', async () => {
  const s = await setup({ noBlogSite: true });
  await assert.rejects(s.w.core.blog.savePost(s.admin, null, { title: 'Curto', summary: 'x', body: 'y' }), /Título/);
  await assert.rejects(s.w.core.blog.savePost(s.admin, null, { title: 'Um título que serve', summary: 'curto', body: 'y' }), /Resumo/);
  const made = await s.w.core.blog.savePost(s.admin, null, { title: 'Escrito à mão na gestão', summary: 'Um resumo bom o bastante para aparecer no Google e dar vontade de clicar.', body: 'Parágrafo. '.repeat(80) });
  assert.equal(made.post.aiModel, null);
  assert.equal((await s.w.core.blog.publish(s.admin, made.post.id)).siteUpdate, 'NOT_CONFIGURED');
  assert.equal((await s.w.core.blog.deletePost(s.admin, made.post.id)).siteUpdate, 'NOT_CONFIGURED');
  assert.equal(s.w.blogPosts.rows.size, 0);
});

test('blog: lista de sites editável e validada', async () => {
  const s = await setup();
  assert.equal((await s.w.core.blog.overview(s.admin)).sources.length, DEFAULT_BLOG_SOURCES.length);
  await assert.rejects(s.w.core.blog.setSources(s.admin, { sources: [{ name: 'X', feedUrl: 'ftp://x' }] }), /feed/);
  const r = await s.w.core.blog.setSources(s.admin, { sources: [{ name: 'Meu site', feedUrl: 'https://meusite.com/feed' }, { name: 'Dup', feedUrl: 'https://meusite.com/feed' }, { name: 'Minha newsletter', feedUrl: 'https://x.substack.com/feed', kind: 'NEWSLETTER' }] });
  assert.deepEqual(r.sources, [{ name: 'Meu site', feedUrl: 'https://meusite.com/feed', kind: 'SITE' }, { name: 'Minha newsletter', feedUrl: 'https://x.substack.com/feed', kind: 'NEWSLETTER' }]);
  assert.deepEqual((await s.w.core.blog.overview(s.admin)).sources, r.sources);
});

test('blog: sem configuração, público vazio e gestão avisa', async () => {
  const s = await setup({ noBlog: true });
  assert.equal((await s.w.core.blog.overview(s.admin)).available, false);
  assert.deepEqual((await s.w.core.blog.publicPosts()).posts, []);
  await assert.rejects(s.w.core.blog.search(s.admin, {}), /configurado/);
});

test('blog: markdown vira HTML seguro', () => {
  const html = renderMarkdown('# Título\n\nOlá **mundo** e *itálico* com [fonte](https://x.com/a?b=1&c=2).\n\n- um\n- dois\n\n1. primeiro\n\n> citação\n\n<script>alert(1)</script> [ruim](javascript:alert(1))');
  assert.ok(html.includes('<h2>Título</h2>'));
  assert.ok(html.includes('<strong>mundo</strong>'));
  assert.ok(html.includes('<em>itálico</em>'));
  assert.ok(html.includes('<a href="https://x.com/a?b=1&amp;c=2" rel="noopener" target="_blank">fonte</a>'));
  assert.ok(html.includes('<ul><li>um</li><li>dois</li></ul>'));
  assert.ok(html.includes('<ol><li>primeiro</li></ol>'));
  assert.ok(html.includes('<blockquote><p>citação</p></blockquote>'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript'));
  assert.equal(slugify('Inteligência Artificial: o que muda no rolê?'), 'inteligencia-artificial-o-que-muda-no-role');
});

test('blog: escolhe o assunto que aparece em mais de um veículo', async () => {
  const { pickTopic } = await import('./blog-service.ts');
  const n = (title: string, source: string, d = '2026-12-20') => ({ title, url: `https://${source}.com/${encodeURIComponent(title)}`, source, publishedAt: `${d}T10:00:00.000Z` });
  const picked = pickTopic([
    n('Celular dobrável novo da Samsung', 'a', '2026-12-21'),
    n('WhatsApp libera enquetes com datas para grupos', 'a'),
    n('Enquetes com datas chegam aos grupos do WhatsApp', 'b'),
    n('WhatsApp: como usar enquetes com datas nos grupos', 'c'),
  ]);
  assert.equal(picked.length, 3);
  assert.deepEqual(picked.map((p) => p.source).sort(), ['a', 'b', 'c']);
  assert.ok(picked.every((p) => /enquetes/i.test(p.title)));
});

test('blog: sugestões prontas, uma por vez, sem gastar a IA se já houver o bastante', async () => {
  const s = await setup();
  await s.w.core.blog.collectNow(s.admin);
  const first = await s.w.core.blog.suggestMore(s.admin, { want: 1 });
  assert.equal(first.reason, 'CREATED');
  assert.equal(first.suggestion!.status, 'SUGGESTED');
  assert.equal(first.suggestion!.angle, null);
  assert.ok(first.suggestion!.pitch);
  assert.ok(first.suggestion!.sources[0]!.publishedAt, 'a data da notícia vai junto');
  assert.equal(s.w.blogWriter.requests[0]!.angle, null);
  assert.equal((await s.w.core.blog.suggestMore(s.admin, { want: 1 })).reason, 'ENOUGH', 'já tem uma: não chama a IA');
  assert.equal(s.w.blogWriter.requests.length, 1);
  const second = await s.w.core.blog.suggestMore(s.admin, { want: 3 });
  assert.equal(second.reason, 'CREATED');
  const usedFirst = new Set(first.suggestion!.sources.map((x) => x.url));
  assert.ok(second.suggestion!.sources.every((x) => !usedFirst.has(x.url)), 'não repete notícia já usada');
  assert.equal((await s.w.core.blog.suggestions(s.admin)).suggestions.length, 2);
  assert.deepEqual((await s.w.core.blog.listPosts(s.admin)).posts, [], 'sugestão não aparece em Postagens');
  let r = await s.w.core.blog.suggestMore(s.admin, { want: 3 });
  while (r.reason === 'CREATED') r = await s.w.core.blog.suggestMore(s.admin, { want: 9 });
  assert.ok(r.reason === 'NO_NEWS' || r.reason === 'ENOUGH');
});

test('blog: aprovar, ignorar (volta depois) e descartar (não volta); sugestão não publica sem aprovar', async () => {
  const s = await setup();
  await s.w.core.blog.collectNow(s.admin);
  const a = (await s.w.core.blog.suggestMore(s.admin, { want: 3 })).suggestion!;
  const b = (await s.w.core.blog.suggestMore(s.admin, { want: 3 })).suggestion!;
  await assert.rejects(s.w.core.blog.publish(s.admin, a.id), /Aprove/);

  await s.w.core.blog.decide(s.admin, a.id, { action: 'SNOOZE' });
  assert.deepEqual((await s.w.core.blog.suggestions(s.admin)).suggestions.map((x) => x.id), [b.id]);
  s.w.clock.tick(2 * 86_400_000 + 1000);
  assert.equal((await s.w.core.blog.suggestions(s.admin)).suggestions.length, 2, 'a ignorada voltou');

  await s.w.core.blog.decide(s.admin, b.id, { action: 'DISCARD' });
  assert.deepEqual((await s.w.core.blog.suggestions(s.admin)).suggestions.map((x) => x.id), [a.id]);
  await assert.rejects(s.w.core.blog.decide(s.admin, b.id, { action: 'APPROVE' }), /decidida/);

  const approved = await s.w.core.blog.decide(s.admin, a.id, { action: 'APPROVE' });
  assert.equal(approved.status, 'DRAFT');
  assert.equal((await s.w.core.blog.listPosts(s.admin)).posts.length, 1);
  const angle = 'Na minha opinião, enquete não resolve: o problema é saber quem está livre de verdade naquela noite.';
  const rewritten = await s.w.core.blog.rewrite(s.admin, a.id, { angle });
  assert.equal(rewritten.angle, angle);
  assert.equal(s.w.blogWriter.requests.at(-1)!.angle, angle);
  assert.deepEqual(s.w.blogWriter.requests.at(-1)!.articles.map((x) => x.url), a.sources.map((x) => x.url));
  assert.equal((await s.w.core.blog.publish(s.admin, a.id)).post.status, 'PUBLISHED');
});

test('blog: depois da coleta o job deixa uma sugestão pronta, só se não houver nenhuma', async () => {
  const s = await setup();
  await s.w.core.blog.collectIfDue();
  assert.ok(await s.w.core.blog.suggestIfEmpty());
  assert.equal(await s.w.core.blog.suggestIfEmpty(), null);
  const off = await setup({ noBlogWriter: true });
  assert.equal(await off.w.core.blog.suggestIfEmpty(), null);
});
