// Build do blog do site (comando de build do serviço askout-site no Render): node site/build-blog.mjs
//
// Baixa as postagens publicadas na Gestão (GET <API>/blog/posts) e gera HTML estático, lido pelo Google sem JavaScript:
//   site/blog/index.html            lista das postagens
//   site/blog/<slug>/index.html     cada postagem (com BlogPosting e BreadcrumbList em JSON-LD)
//   site/blog/feed.xml              RSS do blog
// e acrescenta as postagens ao sitemap.xml e ao llms.txt (entre os marcadores "blog", sem mexer no resto).
//
// A Gestão chama o Deploy Hook do Render a cada publicação, então o site atualiza sozinho em 1 ou 2 minutos.
// Se a API não responder, o build falha de propósito: o Render mantém no ar a versão anterior (com o blog).
// Variáveis: BLOG_API_URL (padrão https://api.askout.com.br). Para testar sem a API: BLOG_POSTS_FILE=arquivo.json.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const SITE = 'https://askout-site.onrender.com';
const API = (process.env.BLOG_API_URL || 'https://api.askout.com.br').replace(/\/+$/, '');

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const json = (v) => JSON.stringify(v, null, 1).replace(/</g, '\\u003c');
const dateBR = (iso) => new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date(iso));
const day = (iso) => iso.slice(0, 10);
const minutes = (words) => Math.max(1, Math.round(words / 200));
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

async function loadPosts() {
  if (process.env.BLOG_POSTS_FILE) return JSON.parse(await readFile(process.env.BLOG_POSTS_FILE, 'utf8')).posts;
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(`${API}/blog/posts`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      // 404: a API ainda não tem o blog (publicada antes do site): gera o blog vazio em vez de travar o site.
      if (res.status === 404) return [];
      if (!res.ok) throw new Error(`a API respondeu ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body.posts)) throw new Error('resposta sem a lista de postagens');
      return body.posts;
    } catch (error) {
      lastError = error;
      // A API pode estar acordando: espera um pouco e tenta de novo.
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
  throw lastError;
}

function head({ title, description, url, type, extra = '', jsonLd }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <meta name="theme-color" content="#07051a" />
  <meta name="color-scheme" content="dark" />
  <meta name="apple-itunes-app" content="app-id=6826608065" />
  <meta property="og:type" content="${type}" />
  <meta property="og:site_name" content="AskouT" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:url" content="${url}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${SITE}/assets/og.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${SITE}/assets/og.jpg" />
${extra}  <link rel="icon" href="/favicon.ico" sizes="48x48" />
  <link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96.png" />
  <link rel="apple-touch-icon" href="/assets/icone-180.png" />
  <link rel="alternate" type="application/rss+xml" title="Blog do AskouT" href="/blog/feed.xml" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@500;700;800&amp;family=Inter:wght@400;500;600;700&amp;display=swap" media="print" onload="this.media='all'" />
  <noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@500;700;800&amp;family=Inter:wght@400;500;600;700&amp;display=swap" /></noscript>
  <link rel="stylesheet" href="/blog.css" />
  <script type="application/ld+json">
${json(jsonLd)}
  </script>
</head>
<body>
  <header class="bnav">
    <a href="/" class="bnav__logo"><img src="/assets/icone-96.webp" alt="" width="32" height="32" /><span>AskouT</span></a>
    <nav class="bnav__links" aria-label="Site">
      <a href="/blog/">Blog</a>
      <a href="/#baixar" class="bbtn">Baixar o app</a>
    </nav>
  </header>
`;
}

const FOOT = `  <section class="bcta">
    <p class="bcta__kicker">Menos tempo combinando. Mais tempo juntos.</p>
    <h2>Veja quais amigos estão livres agora e combine o rolê num toque.</h2>
    <div class="bcta__btns">
      <a class="bbtn bbtn--big" href="https://apps.apple.com/br/app/askout/id6826608065" rel="noopener">App Store</a>
      <a class="bbtn bbtn--big" href="https://play.google.com/store/apps/details?id=br.com.askout" rel="noopener">Google Play</a>
      <a class="bbtn bbtn--ghost bbtn--big" href="https://askout.com.br">Usar no navegador</a>
    </div>
  </section>
  <footer class="bfoot">
    <p>© ${new Date().getFullYear()} AskouT</p>
    <nav>
      <a href="/">Sobre o app</a>
      <a href="/blog/">Blog</a>
      <a href="/blog/feed.xml">RSS</a>
      <a href="https://askout.com.br/politica-de-privacidade">Privacidade</a>
    </nav>
  </footer>
</body>
</html>
`;

const ORG = { '@type': 'Organization', '@id': 'https://askout.com.br/#org', name: 'AskouT', url: 'https://askout.com.br/', logo: { '@type': 'ImageObject', url: `${SITE}/assets/icone-512.png`, width: 512, height: 512 } };

function postPage(p) {
  const url = `${SITE}/blog/${p.slug}/`;
  const sources = p.sources.length
    ? `    <aside class="bsources">
      <h2>Fontes</h2>
      <ul>
${p.sources.map((s) => `        <li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.title)}</a>${s.source ? ` <span>${esc(s.source)}</span>` : ''}</li>`).join('\n')}
      </ul>
    </aside>
`
    : '';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      ORG,
      {
        '@type': 'BlogPosting',
        '@id': `${url}#post`,
        mainEntityOfPage: url,
        headline: p.title,
        description: p.summary,
        datePublished: p.publishedAt,
        dateModified: p.updatedAt,
        inLanguage: 'pt-BR',
        wordCount: p.words,
        image: `${SITE}/assets/og.jpg`,
        author: { '@id': 'https://askout.com.br/#org' },
        publisher: { '@id': 'https://askout.com.br/#org' },
        isPartOf: { '@type': 'Blog', '@id': `${SITE}/blog/#blog`, name: 'Blog do AskouT', url: `${SITE}/blog/` },
        citation: p.sources.map((s) => ({ '@type': 'CreativeWork', name: s.title, url: s.url })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'AskouT', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog/` },
          { '@type': 'ListItem', position: 3, name: p.title, item: url },
        ],
      },
    ],
  };
  const extra = `  <meta property="article:published_time" content="${p.publishedAt}" />\n  <meta property="article:modified_time" content="${p.updatedAt}" />\n`;
  return `${head({ title: `${p.title} | Blog do AskouT`, description: p.summary, url, type: 'article', extra, jsonLd })}  <main class="bwrap">
    <nav class="bcrumbs" aria-label="Você está em"><a href="/">AskouT</a> <span aria-hidden="true">/</span> <a href="/blog/">Blog</a></nav>
    <article class="bpost">
      <header>
        <h1>${esc(p.title)}</h1>
        <p class="bpost__lead">${esc(p.summary)}</p>
        <p class="bmeta"><time datetime="${p.publishedAt}">${dateBR(p.publishedAt)}</time> · ${minutes(p.words)} min de leitura</p>
      </header>
      <div class="bbody">
${p.html}
      </div>
    </article>
${sources}    <p class="bback"><a href="/blog/">← Todas as postagens</a></p>
  </main>
${FOOT}`;
}

function indexPage(posts) {
  const url = `${SITE}/blog/`;
  const description = 'Tecnologia, apps e o jeito que a gente combina de sair com os amigos. Textos com opinião, do time do AskouT.';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      ORG,
      {
        '@type': 'Blog',
        '@id': `${url}#blog`,
        name: 'Blog do AskouT',
        url,
        description,
        inLanguage: 'pt-BR',
        publisher: { '@id': 'https://askout.com.br/#org' },
        blogPost: posts.slice(0, 20).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}/blog/${p.slug}/`, datePublished: p.publishedAt })),
      },
    ],
  };
  const list = posts.length
    ? `    <ol class="blist">
${posts
  .map(
    (p) => `      <li>
        <article>
          <p class="bmeta"><time datetime="${p.publishedAt}">${dateBR(p.publishedAt)}</time> · ${minutes(p.words)} min</p>
          <h2><a href="/blog/${p.slug}/">${esc(p.title)}</a></h2>
          <p>${esc(p.summary)}</p>
        </article>
      </li>`,
  )
  .join('\n')}
    </ol>`
    : '    <p class="bempty">As primeiras postagens chegam em breve.</p>';
  let html = head({ title: 'Blog do AskouT: tecnologia, apps e o rolê com os amigos', description, url, type: 'website', jsonLd });
  // Sem postagens, a página existe mas fica fora do Google até ter conteúdo.
  if (!posts.length) html = html.replace('content="index, follow, max-image-preview:large, max-snippet:-1"', 'content="noindex, follow"');
  return `${html}  <main class="bwrap">
    <header class="bhero">
      <p class="bhero__kicker">Blog do AskouT</p>
      <h1>Tecnologia, apps e o rolê com os amigos</h1>
      <p>${esc(description)}</p>
    </header>
${list}
  </main>
${FOOT}`;
}

function rss(posts) {
  const items = posts
    .slice(0, 30)
    .map((p) => `    <item>\n      <title>${esc(p.title)}</title>\n      <link>${SITE}/blog/${p.slug}/</link>\n      <guid isPermaLink="true">${SITE}/blog/${p.slug}/</guid>\n      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>\n      <description>${esc(p.summary)}</description>\n    </item>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Blog do AskouT</title>
    <link>${SITE}/blog/</link>
    <atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml" />
    <description>Tecnologia, apps e o rolê com os amigos.</description>
    <language>pt-BR</language>
${items}
  </channel>
</rss>
`;
}

/** Troca o trecho entre os marcadores (ou acrescenta antes de `before`, na primeira vez). */
function replaceBlock(text, start, end, block, before) {
  const re = new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${end.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`);
  const wrapped = block ? `${start}\n${block}${end}\n` : '';
  if (re.test(text)) return text.replace(re, wrapped);
  if (!wrapped) return text;
  if (before && text.includes(before)) return text.replace(before, `${wrapped}${before}`);
  return `${text.replace(/\n*$/, '\n\n')}${wrapped}`;
}

async function main() {
  const raw = await loadPosts();
  const posts = raw
    .filter((p) => p && typeof p.slug === 'string' && SLUG.test(p.slug) && typeof p.title === 'string' && typeof p.html === 'string')
    .map((p) => ({ ...p, sources: Array.isArray(p.sources) ? p.sources.filter((s) => s && /^https?:\/\//.test(s.url)) : [], words: Number(p.words) || 0 }))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  const blogDir = join(root, 'blog');
  await rm(blogDir, { recursive: true, force: true });
  await mkdir(blogDir, { recursive: true });
  await writeFile(join(blogDir, 'index.html'), indexPage(posts));
  await writeFile(join(blogDir, 'feed.xml'), rss(posts));
  for (const p of posts) {
    await mkdir(join(blogDir, p.slug), { recursive: true });
    await writeFile(join(blogDir, p.slug, 'index.html'), postPage(p));
  }

  const sitemapPath = join(root, 'sitemap.xml');
  const latest = posts.reduce((d, p) => (p.updatedAt > d ? p.updatedAt : d), '');
  const urls = posts.length
    ? [`  <url><loc>${SITE}/blog/</loc><lastmod>${day(latest)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`, ...posts.map((p) => `  <url><loc>${SITE}/blog/${p.slug}/</loc><lastmod>${day(p.updatedAt)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`)].join('\n') + '\n'
    : '';
  await writeFile(sitemapPath, replaceBlock(await readFile(sitemapPath, 'utf8'), '  <!-- blog:inicio -->', '  <!-- blog:fim -->', urls, '</urlset>'));

  const llmsPath = join(root, 'llms.txt');
  const llms = posts.length
    ? `## Blog\n\nTextos com opinião sobre tecnologia, apps e o rolê com os amigos, com as fontes citadas. Lista completa: [Blog do AskouT](${SITE}/blog/)\n\n${posts
        .slice(0, 30)
        .map((p) => `- [${p.title.replace(/[[\]]/g, '')}](${SITE}/blog/${p.slug}/): ${p.summary}`)
        .join('\n')}\n\n`
    : '';
  await writeFile(llmsPath, replaceBlock(await readFile(llmsPath, 'utf8'), '<!-- blog:inicio -->', '<!-- blog:fim -->', llms, '## Contato'));

  console.log(`Blog: ${posts.length} postagem(ns) gerada(s) em site/blog/`);
}

main().catch((error) => {
  console.error(`Blog: não deu para gerar (${error instanceof Error ? error.message : error}). O Render mantém a versão anterior no ar.`);
  process.exit(1);
});
