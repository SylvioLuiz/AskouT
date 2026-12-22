import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { DEFAULT_BLOG_SOURCES } from './blog-service.ts';
import { isEventNews } from './blog-topic.ts';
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
    { title: 'Lollapalooza abre venda de ingressos para grupos', url: 'https://site-a.exemplo/lolla', source: '', publishedAt: now, summary: 'Lote ajuda a marcar com os amigos' },
    { title: 'Réveillon da Paulista terá shows de graça', url: 'https://site-a.exemplo/reveillon', source: '', publishedAt: now, summary: 'Veja a programação' },
    { title: 'Festival velho', url: 'https://site-a.exemplo/velha', source: '', publishedAt: new Date(w.clock.now().getTime() - 60 * 86_400_000).toISOString(), summary: 'grupos' },
  ]);
  w.blogFeeds.items.set(FEED2, [{ title: 'Blocos de rua do Carnaval saem com amigos', url: 'https://site-b.exemplo/blocos', source: '', publishedAt: now, summary: 'Grupos de amigos já montam a agenda' }]);
  return { w, admin, bia: { userId: bia!, role: 'USER' as const } };
}

async function draft(s: Awaited<ReturnType<typeof setup>>) {
  return s.w.core.blog.generate(s.admin, { items: [{ title: 'Lollapalooza abre venda', url: 'https://site-a.exemplo/lolla', source: 'Site A', summary: 'resumo do feed' }], angle: ANGLE });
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
  assert.deepEqual(r.items.map((i) => i.url).sort(), ['https://site-a.exemplo/lolla', 'https://site-b.exemplo/blocos']);
  assert.equal(s.w.blogNews.rows.size, 3, 'a notícia de 60 dias atrás não é gravada');
  assert.equal(r.collect!.added, 3);
  assert.equal((await s.w.core.blog.search(s.admin, { query: 'reveillon' })).items[0]!.source, DEFAULT_BLOG_SOURCES[0]!.name);
  assert.equal((await s.w.core.blog.search(s.admin, {})).items.length, 3, 'sem termo traz as recentes');
  assert.equal((await s.w.core.blog.search(s.admin, { sources: [DEFAULT_BLOG_SOURCES[1]!.name] })).items.length, 1);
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
  const nl = { name: 'Newsletter', feedUrl: 'https://news.exemplo/feed', kind: 'NEWSLETTER' as const };
  await s.w.core.blog.setSources(s.admin, { sources: [...DEFAULT_BLOG_SOURCES, nl] });
  s.w.blogFeeds.items.set(nl.feedUrl, [{ title: 'Edição da semana: festas e shows', url: 'https://news.exemplo/edicao-1', source: '', publishedAt: s.w.clock.now().toISOString(), summary: 'agenda' }]);
  s.w.blogFeeds.failing.add(FEED2);
  const second = await s.w.core.blog.collectIfDue();
  assert.equal(second!.added, 1, 'só a edição nova da newsletter');
  assert.equal(second!.total, 4);
  assert.deepEqual(second!.failures.map((f) => f.source), [DEFAULT_BLOG_SOURCES[1]!.name]);
  assert.equal(s.w.blogNews.rows.get('https://news.exemplo/edicao-1')!.kind, 'NEWSLETTER');
  assert.equal((await s.w.core.blog.search(s.admin, { kind: 'NEWSLETTER' })).items.length, 1);
  assert.deepEqual((await s.w.core.blog.overview(s.admin)).collect!.failures.map((f) => f.source), [DEFAULT_BLOG_SOURCES[1]!.name]);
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
  await assert.rejects(s.w.core.blog.generate(s.admin, { items: [{ url: 'https://site-a.exemplo/x' }], angle: 'curto' }), /ponto de vista/);
  await assert.rejects(s.w.core.blog.generate(s.admin, { items: [], angle: ANGLE }), /Escolha as notícias/);
  s.w.blogArticles.texts.set('https://site-a.exemplo/lolla', 'Texto completo da matéria');
  const d = await draft(s);
  assert.equal(d.status, 'DRAFT');
  assert.equal(d.aiModel, 'gemini-teste');
  assert.equal(d.angle, ANGLE);
  assert.equal(d.slug, 'apps-de-encontro-com-amigos-estao-mudando-o-role');
  assert.equal(d.url, 'https://site.exemplo.com/blog/apps-de-encontro-com-amigos-estao-mudando-o-role/');
  assert.deepEqual(d.sources, [{ title: 'Lollapalooza abre venda', url: 'https://site-a.exemplo/lolla', source: 'Site A', publishedAt: null }]);
  const req = s.w.blogWriter.requests[0]!;
  assert.equal(req.articles[0]!.text, 'Texto completo da matéria');
  assert.equal(req.angle, ANGLE);
  // Sem o texto da matéria, vai o resumo do feed. Título repetido ganha -2 no endereço.
  const d2 = await s.w.core.blog.generate(s.admin, { items: [{ title: 'Outra', url: 'https://site-a.exemplo/sem-texto', source: 'Site A', summary: 'resumo do feed' }], angle: ANGLE });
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

test('blog: só notícia de evento; tecnologia fica de fora', () => {
  const ok = (title: string, summary = '') => isEventNews({ title, summary });
  for (const t of ['Réveillon da Paulista terá shows de Joelma e Alcione', 'C6 FEST 2027 anuncia lineup da quinta edição', 'Carlos Santana no Brasil: Ingressos à venda', 'Tuiuti já começa a planejar o Carnaval de 2028', 'Feira de vinil toma o centro no domingo']) assert.ok(ok(t), t);
  for (const t of ['Apple anuncia evento do novo iPhone', 'Inteligência artificial domina feira de Las Vegas', 'Mais um BBB vem aí: as marcas do reality show', 'Banco abre na segunda-feira', 'Concurso da Receita Federal abre inscrições', 'Os 15 melhores discos de rock']) assert.ok(!ok(t), t);
  assert.ok(ok('Joelma confirma data em Belém', 'O show terá ingressos a partir de R$ 40'));
  assert.ok(!ok('Cantora lança disco novo', 'Ela fala do último show'), 'uma palavra solta no resumo não basta');
});

test('blog: coleta descarta o que não é evento e o que sobrou de tecnologia no banco não aparece', async () => {
  const s = await setup();
  const at = s.w.clock.now();
  s.w.blogFeeds.items.get(FEED)!.push({ title: 'Novo celular dobrável chega ao Brasil', url: 'https://site-a.exemplo/celular', source: '', publishedAt: at.toISOString(), summary: 'Preço e ficha técnica' });
  await s.w.blogNews.save([{ title: 'Chip novo da Nvidia', url: 'https://tecnoblog.net/chip', source: 'Tecnoblog', publishedAt: at.toISOString(), summary: '', kind: 'SITE', collectedAt: at }]);
  assert.equal((await s.w.core.blog.collectNow(s.admin)).added, 3);
  assert.equal(s.w.blogNews.rows.has('https://site-a.exemplo/celular'), false);
  assert.ok((await s.w.core.blog.search(s.admin, {})).items.every((i) => i.source !== 'Tecnoblog'));
});

test('blog: lista guardada na época de tecnologia vira a de eventos e mantém o que a gestão acrescentou', async () => {
  const s = await setup();
  const old = [{ name: 'Tecnoblog', feedUrl: 'https://tecnoblog.net/feed/' }, { name: 'Meu site', feedUrl: 'https://meusite.com/feed' }];
  await s.w.core.blog.overview(s.admin);
  await s.w.settings.set({ key: 'blog.sources', value: JSON.stringify(old), updatedAt: s.w.clock.now(), updatedBy: null });
  assert.deepEqual((await s.w.core.blog.overview(s.admin)).sources, [...DEFAULT_BLOG_SOURCES, old[1]]);
});

test('blog: sugestão antiga só de tecnologia some e abre vaga para uma de evento', async () => {
  const s = await setup();
  await s.w.core.blog.collectNow(s.admin);
  const first = (await s.w.core.blog.suggestMore(s.admin, { want: 1 })).suggestion!;
  const row = s.w.blogPosts.rows.get(first.id)!;
  s.w.blogPosts.rows.set(row.id, { ...row, sources: [{ title: 'Chip novo da Nvidia', url: 'https://tecnoblog.net/chip', source: 'Tecnoblog', publishedAt: null }] });
  assert.deepEqual((await s.w.core.blog.suggestions(s.admin)).suggestions, []);
  assert.equal((await s.w.core.blog.suggestMore(s.admin, { want: 1 })).reason, 'CREATED');
});
