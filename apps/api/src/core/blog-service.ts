import { recordAudit } from './audit.ts';
import { renderMarkdown, plainText, slugify } from './blog-markdown.ts';
import { BlogWriterError } from './blog-ports.ts';
import type { ArticleReader, BlogNewsRepository, BlogPostRecord, BlogPostRepository, BlogPostSource, BlogSitePublisher, BlogSource, BlogSourceKind, BlogWriter, NewsFeedReader, NewsItem, StoredNewsItem } from './blog-ports.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { Actor } from './types.ts';

/**
 * Gestão > Blog do site: pesquisar notícias nos sites de tecnologia da lista, gerar o rascunho com a IA a partir do
 * ponto de vista de quem escreve, revisar e publicar em askout-site.onrender.com/blog/.
 * A IA só recebe texto público das matérias e o que a gestão escreveu, nunca dado de usuário do app.
 */

const SOURCES_KEY = 'blog.sources';
const COLLECT_KEY = 'blog.collect';
const DAY_MS = 86_400_000;
/** De quanto em quanto tempo a coleta automática roda (o job confere a cada 10 minutos). */
export const BLOG_COLLECT_EVERY_MS = 5 * 3_600_000;
/** Notícias gravadas somem depois disto (o banco é pequeno). */
export const BLOG_NEWS_KEEP_DAYS = 30;
const MAX_SOURCES = 30;
const MAX_RESULTS = 100;
const MAX_ARTICLES = 5;
const ARTICLE_CHARS = 6000;
const LIST_LIMIT = 100;
export const BLOG_LIMITS = { titleMin: 10, titleMax: 110, summaryMin: 50, summaryMax: 300, bodyMin: 600, bodyMax: 40_000, angleMin: 40, angleMax: 3000, notesMax: 2000 } as const;

/** Sites de tecnologia para começar. A gestão troca a lista quando quiser (Gestão > Blog do site > Sites). */
export const DEFAULT_BLOG_SOURCES: BlogSource[] = [
  { name: 'Tecnoblog', feedUrl: 'https://tecnoblog.net/feed/' },
  { name: 'Canaltech', feedUrl: 'https://canaltech.com.br/rss/' },
  { name: 'Olhar Digital', feedUrl: 'https://olhardigital.com.br/feed/' },
  { name: 'TecMundo', feedUrl: 'https://rss.tecmundo.com.br/feed' },
  { name: 'Mobile Time', feedUrl: 'https://www.mobiletime.com.br/feed/' },
  { name: 'Startups', feedUrl: 'https://startups.com.br/feed/' },
  { name: 'The Verge', feedUrl: 'https://www.theverge.com/rss/index.xml' },
  { name: 'TechCrunch', feedUrl: 'https://techcrunch.com/feed/' },
  { name: 'Engadget', feedUrl: 'https://www.engadget.com/rss.xml' },
  // Newsletters com feed público (o mesmo texto que vai por e-mail).
  { name: 'Manual do Usuário', feedUrl: 'https://manualdousuario.net/feed/', kind: 'NEWSLETTER' },
  { name: 'Platformer', feedUrl: 'https://www.platformer.news/rss/', kind: 'NEWSLETTER' },
  { name: 'Stratechery', feedUrl: 'https://stratechery.com/feed/', kind: 'NEWSLETTER' },
  { name: 'Garbage Day', feedUrl: 'https://www.garbageday.email/feed', kind: 'NEWSLETTER' },
];

/** Resultado da última coleta (guardado nas configurações, mostrado na gestão). */
export interface BlogCollectState {
  at: string;
  found: number;
  added: number;
  removed: number;
  total: number;
  failures: { source: string; error: string }[];
}

export interface BlogDeps {
  posts: BlogPostRepository;
  /** Notícias gravadas pela coleta automática (base da pesquisa). */
  news: BlogNewsRepository;
  feeds: NewsFeedReader;
  articles: ArticleReader;
  /** Sem a chave da IA (GEMINI_API_KEY), dá para escrever à mão, mas não gerar. */
  writer?: BlogWriter;
  /** Sem o gancho de deploy do Render, publica no banco e o site só pega no próximo deploy. */
  site?: BlogSitePublisher;
  /** Endereço do site de apresentação, sem barra no fim (https://askout-site.onrender.com). */
  siteUrl: string;
}

export type BlogSiteUpdate = 'REQUESTED' | 'NOT_CONFIGURED' | 'FAILED' | 'NONE';

export interface BlogPostView {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  html: string;
  sources: BlogPostSource[];
  angle: string | null;
  status: BlogPostRecord['status'];
  aiModel: string | null;
  words: number;
  /** Endereço público (só faz sentido depois de publicada). */
  url: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

/** O que o build do site baixa (público: só as publicadas). */
export interface PublicBlogPost {
  slug: string;
  title: string;
  summary: string;
  html: string;
  sources: BlogPostSource[];
  words: number;
  publishedAt: string;
  updatedAt: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Minúsculas e sem acento, para a busca achar "inteligencia" em "Inteligência". */
function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function countWords(body: string): number {
  const t = plainText(body);
  return t ? t.split(' ').length : 0;
}

export class BlogService {
  private readonly deps: CoreDeps;
  private readonly blog: BlogDeps | undefined;
  private collecting: Promise<BlogCollectState> | undefined;

  constructor(deps: CoreDeps) {
    this.deps = deps;
    this.blog = deps.blog;
  }

  private requireAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  private need(): BlogDeps {
    if (!this.blog) throw conflict('O blog ainda não foi configurado no servidor');
    return this.blog;
  }

  private url(slug: string): string {
    return `${this.need().siteUrl}/blog/${slug}/`;
  }

  private view(p: BlogPostRecord): BlogPostView {
    return {
      id: p.id,
      slug: p.slug,
      title: p.title,
      summary: p.summary,
      body: p.body,
      html: renderMarkdown(p.body),
      sources: p.sources,
      angle: p.angle,
      status: p.status,
      aiModel: p.aiModel,
      words: countWords(p.body),
      url: this.url(p.slug),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      publishedAt: p.publishedAt?.toISOString() ?? null,
    };
  }

  private async sources(): Promise<BlogSource[]> {
    const row = await this.deps.settings.get(SOURCES_KEY);
    if (!row || row.value === '') return DEFAULT_BLOG_SOURCES;
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((s): s is BlogSource => typeof s?.name === 'string' && typeof s?.feedUrl === 'string');
    } catch {
      // valor estragado: volta para a lista padrão
    }
    return DEFAULT_BLOG_SOURCES;
  }

  /** Estado da página: IA ligada? site atualiza sozinho? lista de sites. */
  async overview(actor: Actor) {
    this.requireAdmin(actor);
    return {
      available: this.blog !== undefined,
      writer: this.blog?.writer ? { model: this.blog.writer.model } : null,
      siteRebuild: this.blog?.site !== undefined,
      siteUrl: this.blog?.siteUrl ?? null,
      sources: await this.sources(),
      limits: BLOG_LIMITS,
      collect: await this.lastCollect(),
      collectEveryHours: BLOG_COLLECT_EVERY_MS / 3_600_000,
      keepDays: BLOG_NEWS_KEEP_DAYS,
    };
  }

  async setSources(actor: Actor, body: Record<string, unknown>): Promise<{ sources: BlogSource[] }> {
    this.requireAdmin(actor);
    const raw = Array.isArray(body.sources) ? body.sources : null;
    if (!raw) throw validationError('Lista inválida', { sources: 'Mande a lista de sites' });
    if (raw.length > MAX_SOURCES) throw validationError('Sites demais', { sources: `Até ${MAX_SOURCES} sites` });
    const list: BlogSource[] = [];
    const seen = new Set<string>();
    raw.forEach((item, i) => {
      const o = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const name = str(o.name).slice(0, 60);
      const kind: BlogSourceKind = o.kind === 'NEWSLETTER' ? 'NEWSLETTER' : 'SITE';
      const feedUrl = str(o.feedUrl);
      if (!name) throw validationError('Site sem nome', { [`sources.${i}.name`]: 'Dê um nome ao site' });
      if (!isHttpUrl(feedUrl)) throw validationError('Endereço do feed inválido', { [`sources.${i}.feedUrl`]: 'Use o endereço completo do feed RSS (https://...)' });
      if (seen.has(feedUrl)) return;
      seen.add(feedUrl);
      list.push({ name, feedUrl, kind });
    });
    await this.deps.settings.set({ key: SOURCES_KEY, value: JSON.stringify(list), updatedAt: this.deps.clock.now(), updatedBy: actor.userId });
    await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'BLOG_SOURCES_CHANGED', targetType: 'SETTING', targetId: SOURCES_KEY, targetLabel: `${list.length} site(s) de notícias do blog` });
    return { sources: list };
  }

  private async lastCollect(): Promise<BlogCollectState | null> {
    const row = await this.deps.settings.get(COLLECT_KEY);
    if (!row || row.value === '') return null;
    try {
      return JSON.parse(row.value) as BlogCollectState;
    } catch {
      return null;
    }
  }

  /**
   * Coleta: lê todos os feeds da lista e grava as notícias novas (só título, resumo, link e data), sem repetir
   * link. Apaga as gravadas há mais de 30 dias. Roda a cada 5 horas pelo job e quando a gestão pede.
   */
  async collect(): Promise<BlogCollectState> {
    // Duas chamadas ao mesmo tempo (job e botão) usam a mesma coleta.
    if (!this.collecting) this.collecting = this.runCollect().finally(() => (this.collecting = undefined));
    return this.collecting;
  }

  private async runCollect(): Promise<BlogCollectState> {
    const blog = this.need();
    const now = this.deps.clock.now();
    const oldest = now.getTime() - BLOG_NEWS_KEEP_DAYS * DAY_MS;
    const failures: { source: string; error: string }[] = [];
    const found: StoredNewsItem[] = [];
    const sources = await this.sources();
    // Poucos feeds por vez, para não sobrecarregar a API nem os sites.
    for (let i = 0; i < sources.length; i += 5) {
      await Promise.all(
        sources.slice(i, i + 5).map(async (s) => {
          try {
            for (const it of await blog.feeds.read(s)) {
              if (it.publishedAt && new Date(it.publishedAt).getTime() < oldest) continue;
              found.push({ ...it, source: s.name, kind: s.kind ?? 'SITE', collectedAt: now });
            }
          } catch (error) {
            failures.push({ source: s.name, error: error instanceof Error ? error.message.slice(0, 200) : 'Não deu para ler o feed' });
          }
        }),
      );
    }
    const added = await blog.news.save(found);
    const removed = await blog.news.purge(new Date(oldest));
    const state: BlogCollectState = { at: now.toISOString(), found: found.length, added, removed, total: await blog.news.count(), failures };
    await this.deps.settings.set({ key: COLLECT_KEY, value: JSON.stringify(state), updatedAt: now, updatedBy: null });
    return state;
  }

  /** O job chama a cada 10 minutos: coleta só se a última tiver mais de 5 horas (vale também depois de reiniciar a API). */
  async collectIfDue(): Promise<BlogCollectState | null> {
    if (!this.blog) return null;
    const last = await this.lastCollect();
    if (last && this.deps.clock.now().getTime() - new Date(last.at).getTime() < BLOG_COLLECT_EVERY_MS) return null;
    return this.collect();
  }

  /** "Buscar agora" na gestão. */
  async collectNow(actor: Actor): Promise<BlogCollectState> {
    this.requireAdmin(actor);
    this.need();
    return this.collect();
  }

  /**
   * Pesquisa nas notícias gravadas. Sem termo, traz as mais recentes. Todas as palavras do termo precisam aparecer
   * no título ou no resumo. `days` limita a idade (padrão 14); `sources` (nomes) e `kind` filtram a origem.
   */
  async search(actor: Actor, body: Record<string, unknown>): Promise<{ items: NewsItem[]; failures: { source: string; error: string }[]; collect: BlogCollectState | null }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const query = str(body.query).slice(0, 200);
    const sourceFilter = Array.isArray(body.sources) ? body.sources.filter((s): s is string => typeof s === 'string' && s !== '') : [];
    const kind = body.kind === 'NEWSLETTER' || body.kind === 'SITE' ? body.kind : null;
    const daysRaw = typeof body.days === 'number' ? body.days : 14;
    const days = Math.min(BLOG_NEWS_KEEP_DAYS, Math.max(1, Math.round(daysRaw)));
    // Primeira vez (nada gravado ainda): coleta na hora.
    let collect = await this.lastCollect();
    if (!collect) collect = await this.collect();
    const since = this.deps.clock.now().getTime() - days * DAY_MS;
    const words = fold(query).split(/\s+/).filter((w) => w.length > 1);
    const stored = await blog.news.recent(new Date(since), 5000);
    const items = stored
      .filter((it) => {
        if (sourceFilter.length && !sourceFilter.includes(it.source)) return false;
        if (kind && it.kind !== kind) return false;
        if (new Date(it.publishedAt ?? it.collectedAt).getTime() < since) return false;
        if (!words.length) return true;
        const hay = fold(`${it.title} ${it.summary}`);
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => (b.publishedAt ?? b.collectedAt.toISOString()).localeCompare(a.publishedAt ?? a.collectedAt.toISOString()))
      .slice(0, MAX_RESULTS)
      .map(({ title, url, source, publishedAt, summary }) => ({ title, url, source, publishedAt, summary }));
    return { items, failures: collect.failures, collect };
  }

  /**
   * Gera o rascunho com a IA a partir das matérias escolhidas e do ponto de vista de quem escreve.
   * Fica salvo como rascunho: nada vai para o site sem revisão e "Publicar".
   */
  async generate(actor: Actor, body: Record<string, unknown>): Promise<BlogPostView> {
    this.requireAdmin(actor);
    const blog = this.need();
    if (!blog.writer) throw conflict('A IA ainda não foi configurada no servidor (GEMINI_API_KEY)');
    const angle = str(body.angle);
    const notes = str(body.notes) || null;
    if (angle.length < BLOG_LIMITS.angleMin) throw validationError('Conte o seu ponto de vista', { angle: `Escreva pelo menos ${BLOG_LIMITS.angleMin} caracteres: o que você pensa ou viveu sobre o assunto. É isso que deixa o texto genuíno.` });
    if (angle.length > BLOG_LIMITS.angleMax) throw validationError('Ponto de vista longo demais', { angle: `Até ${BLOG_LIMITS.angleMax} caracteres` });
    if (notes && notes.length > BLOG_LIMITS.notesMax) throw validationError('Observações longas demais', { notes: `Até ${BLOG_LIMITS.notesMax} caracteres` });
    const raw = Array.isArray(body.items) ? body.items : [];
    if (raw.length < 1 || raw.length > MAX_ARTICLES) throw validationError('Escolha as notícias', { items: `Escolha de 1 a ${MAX_ARTICLES} notícias` });
    const picked = raw.map((item, i) => {
      const o = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const url = str(o.url);
      if (!isHttpUrl(url)) throw validationError('Notícia inválida', { [`items.${i}.url`]: 'Endereço inválido' });
      return { url, title: str(o.title).slice(0, 300) || url, source: str(o.source).slice(0, 80) || new URL(url).hostname, summary: str(o.summary).slice(0, 1000) };
    });

    const articles = await Promise.all(
      picked.map(async (p) => {
        let text = '';
        try {
          text = (await blog.articles.read(p.url))?.text ?? '';
        } catch {
          text = '';
        }
        // Sem o texto da matéria (site bloqueou, fora do ar), a IA fica com o título e o resumo do feed.
        return { title: p.title, url: p.url, source: p.source, text: (text || p.summary).slice(0, ARTICLE_CHARS) };
      }),
    );

    let draft;
    try {
      draft = await blog.writer.write({ articles, angle, notes });
    } catch (error) {
      if (error instanceof BlogWriterError) throw conflict(error.message);
      throw conflict('A IA não respondeu agora. Tente de novo em alguns minutos.');
    }
    const now = this.deps.clock.now();
    const title = draft.title.trim().slice(0, BLOG_LIMITS.titleMax);
    const post: BlogPostRecord = {
      id: this.deps.ids.next(),
      slug: await this.uniqueSlug(slugify(title) || 'postagem', null),
      title,
      summary: draft.summary.trim().slice(0, BLOG_LIMITS.summaryMax),
      body: draft.body.trim().slice(0, BLOG_LIMITS.bodyMax),
      sources: picked.map((p) => ({ title: p.title, url: p.url, source: p.source })),
      angle,
      status: 'DRAFT',
      aiModel: blog.writer.model,
      createdById: actor.userId,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
    };
    await blog.posts.create(post);
    return this.view(post);
  }

  private async uniqueSlug(base: string, exceptId: string | null): Promise<string> {
    const posts = this.need().posts;
    let slug = base;
    for (let n = 2; await posts.slugTaken(slug, exceptId); n++) slug = `${base}-${n}`;
    return slug;
  }

  async listPosts(actor: Actor): Promise<{ posts: BlogPostView[] }> {
    this.requireAdmin(actor);
    const rows = await this.need().posts.list(LIST_LIMIT);
    return { posts: rows.map((p) => this.view(p)) };
  }

  private async load(id: string): Promise<BlogPostRecord> {
    const post = await this.need().posts.get(id);
    if (!post) throw notFound('Postagem não encontrada');
    return post;
  }

  /** Cria (à mão) ou edita. `{title, summary, body, slug?, sources?}`. Publicada continua publicada e o site é atualizado. */
  async savePost(actor: Actor, id: string | null, body: Record<string, unknown>): Promise<{ post: BlogPostView; siteUpdate: BlogSiteUpdate }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = id ? await this.load(id) : undefined;
    const title = str(body.title);
    const summary = str(body.summary).replace(/\s+/g, ' ');
    const text = typeof body.body === 'string' ? body.body.replace(/\r\n?/g, '\n').trim() : '';
    if (title.length < BLOG_LIMITS.titleMin || title.length > BLOG_LIMITS.titleMax) throw validationError('Título inválido', { title: `De ${BLOG_LIMITS.titleMin} a ${BLOG_LIMITS.titleMax} caracteres` });
    if (summary.length < BLOG_LIMITS.summaryMin || summary.length > BLOG_LIMITS.summaryMax) throw validationError('Resumo inválido', { summary: `De ${BLOG_LIMITS.summaryMin} a ${BLOG_LIMITS.summaryMax} caracteres (aparece no Google)` });
    if (text.length < BLOG_LIMITS.bodyMin || text.length > BLOG_LIMITS.bodyMax) throw validationError('Texto inválido', { body: `De ${BLOG_LIMITS.bodyMin} a ${BLOG_LIMITS.bodyMax} caracteres` });

    let sources = current?.sources ?? [];
    if (Array.isArray(body.sources)) {
      sources = body.sources.slice(0, 20).map((s, i) => {
        const o = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>;
        const url = str(o.url);
        if (!isHttpUrl(url)) throw validationError('Fonte inválida', { [`sources.${i}.url`]: 'Endereço inválido' });
        return { url, title: str(o.title).slice(0, 300) || url, source: str(o.source).slice(0, 80) || new URL(url).hostname };
      });
    }

    // O endereço só muda enquanto é rascunho: depois de publicado, mudar quebraria links e o Google.
    let slug = current?.slug ?? '';
    const wanted = slugify(str(body.slug));
    if (!current?.publishedAt) slug = await this.uniqueSlug(wanted || current?.slug || slugify(title) || 'postagem', current?.id ?? null);

    const now = this.deps.clock.now();
    const post: BlogPostRecord = current
      ? { ...current, slug, title, summary, body: text, sources, updatedAt: now }
      : { id: this.deps.ids.next(), slug, title, summary, body: text, sources, angle: null, status: 'DRAFT', aiModel: null, createdById: actor.userId, createdAt: now, updatedAt: now, publishedAt: null };
    if (current) await blog.posts.update(post);
    else await blog.posts.create(post);
    const siteUpdate = post.status === 'PUBLISHED' ? await this.rebuild([this.url(post.slug)]) : 'NONE';
    return { post: this.view(post), siteUpdate };
  }

  private async rebuild(urls: string[]): Promise<BlogSiteUpdate> {
    const site = this.need().site;
    if (!site) return 'NOT_CONFIGURED';
    try {
      return (await site.rebuild([...urls, `${this.need().siteUrl}/blog/`])) ? 'REQUESTED' : 'FAILED';
    } catch {
      return 'FAILED';
    }
  }

  async publish(actor: Actor, id: string): Promise<{ post: BlogPostView; siteUpdate: BlogSiteUpdate }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = await this.load(id);
    if (current.body.length < BLOG_LIMITS.bodyMin) throw validationError('Texto curto demais', { body: `Pelo menos ${BLOG_LIMITS.bodyMin} caracteres` });
    const now = this.deps.clock.now();
    const post: BlogPostRecord = { ...current, status: 'PUBLISHED', publishedAt: current.publishedAt ?? now, updatedAt: now };
    await blog.posts.update(post);
    await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'BLOG_POST_PUBLISHED', targetType: 'BLOG_POST', targetId: post.id, targetLabel: post.title });
    return { post: this.view(post), siteUpdate: await this.rebuild([this.url(post.slug)]) };
  }

  /** Tira do site e volta para rascunho (o endereço fica reservado para quando publicar de novo). */
  async unpublish(actor: Actor, id: string): Promise<{ post: BlogPostView; siteUpdate: BlogSiteUpdate }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = await this.load(id);
    if (current.status !== 'PUBLISHED') return { post: this.view(current), siteUpdate: 'NONE' };
    const post: BlogPostRecord = { ...current, status: 'DRAFT', updatedAt: this.deps.clock.now() };
    await blog.posts.update(post);
    await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'BLOG_POST_UNPUBLISHED', targetType: 'BLOG_POST', targetId: post.id, targetLabel: post.title });
    return { post: this.view(post), siteUpdate: await this.rebuild([this.url(post.slug)]) };
  }

  async deletePost(actor: Actor, id: string): Promise<{ siteUpdate: BlogSiteUpdate }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = await this.load(id);
    await blog.posts.delete(id);
    if (current.status !== 'PUBLISHED') return { siteUpdate: 'NONE' };
    await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'BLOG_POST_UNPUBLISHED', targetType: 'BLOG_POST', targetId: current.id, targetLabel: current.title });
    return { siteUpdate: await this.rebuild([this.url(current.slug)]) };
  }

  /** Para o build do site (público): só as publicadas, com o HTML pronto. */
  async publicPosts(): Promise<{ posts: PublicBlogPost[] }> {
    if (!this.blog) return { posts: [] };
    const rows = await this.blog.posts.published(500);
    return {
      posts: rows.map((p) => ({
        slug: p.slug,
        title: p.title,
        summary: p.summary,
        html: renderMarkdown(p.body),
        sources: p.sources,
        words: countWords(p.body),
        publishedAt: (p.publishedAt ?? p.createdAt).toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    };
  }
}
