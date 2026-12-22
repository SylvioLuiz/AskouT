import { fold, isEventNews } from './blog-topic.ts';
import { recordAudit } from './audit.ts';
import { renderMarkdown, plainText, slugify } from './blog-markdown.ts';
import { BlogWriterError } from './blog-ports.ts';
import type { ArticleReader, BlogNewsRepository, BlogPostRecord, BlogPostRepository, BlogPostSource, BlogSitePublisher, BlogSource, BlogSourceKind, BlogWriter, NewsFeedReader, NewsItem, StoredNewsItem } from './blog-ports.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { Actor } from './types.ts';

/**
 * Gestão > Blog do site: pesquisar notícias de eventos nos sites da lista, gerar o rascunho com a IA a partir do
 * ponto de vista de quem escreve, revisar e publicar em askout-site.onrender.com/blog/.
 * A IA só recebe texto público das matérias e o que a gestão escreveu, nunca dado de usuário do app.
 */

const SOURCES_KEY = 'blog.sources.events';
/** Lista guardada quando o blog era de tecnologia: só aproveita os sites que a gestão acrescentou. */
const OLD_SOURCES_KEY = 'blog.sources';
/** Chave nova junto com a lista de eventos: a primeira coleta roda logo depois do deploy. */
const COLLECT_KEY = 'blog.collect.events';
const DAY_MS = 86_400_000;
/** De quanto em quanto tempo a coleta automática roda (o job confere a cada 10 minutos). */
export const BLOG_COLLECT_EVERY_MS = 5 * 3_600_000;
/** Notícias gravadas somem depois disto (o banco é pequeno). */
export const BLOG_NEWS_KEEP_DAYS = 30;
/** Quantas sugestões a página tenta ter prontas; e o máximo guardado contando as ignoradas. */
const SUGGESTION_TARGET = 3;
const SUGGESTION_MAX_STORED = 8;
/** Sugestões só com notícias dos últimos dias. */
const SUGGESTION_NEWS_DAYS = 4;
/** "Ignorar por agora" esconde a sugestão por este tempo. */
const SNOOZE_MS = 2 * DAY_MS;
const MAX_SOURCES = 30;
const MAX_RESULTS = 100;
const MAX_ARTICLES = 5;
const ARTICLE_CHARS = 6000;
const LIST_LIMIT = 100;
export const BLOG_LIMITS = { titleMin: 10, titleMax: 110, summaryMin: 50, summaryMax: 300, bodyMin: 600, bodyMax: 40_000, angleMin: 40, angleMax: 3000, notesMax: 2000 } as const;

/** Sites de shows, festas e festivais para começar. A gestão troca a lista quando quiser (Gestão > Blog do site > Sites). */
export const DEFAULT_BLOG_SOURCES: BlogSource[] = [
  { name: 'Tenho Mais Discos Que Amigos', feedUrl: 'https://www.tenhomaisdiscosqueamigos.com/feed/' },
  { name: 'POPline', feedUrl: 'https://portalpopline.com.br/feed/' },
  { name: 'Wikimetal', feedUrl: 'https://www.wikimetal.com.br/feed/' },
  { name: 'Igor Miranda', feedUrl: 'https://igormiranda.com.br/feed/' },
  { name: 'Rolling Stone Brasil', feedUrl: 'https://rollingstone.com.br/feed/' },
  { name: 'Agência Brasil (Cultura)', feedUrl: 'https://agenciabrasil.ebc.com.br/rss/cultura/feed.xml' },
  { name: 'Sopa Cultural', feedUrl: 'https://sopacultural.com/feed/' },
  { name: 'Promoview', feedUrl: 'https://www.promoview.com.br/feed/' },
];

/** A lista de tecnologia com que o blog começou. Sai da lista guardada antes da mudança para eventos. */
const OLD_TECH_FEEDS = new Set([
  'https://tecnoblog.net/feed/',
  'https://canaltech.com.br/rss/',
  'https://olhardigital.com.br/feed/',
  'https://rss.tecmundo.com.br/feed',
  'https://www.mobiletime.com.br/feed/',
  'https://startups.com.br/feed/',
  'https://www.theverge.com/rss/index.xml',
  'https://techcrunch.com/feed/',
  'https://www.engadget.com/rss.xml',
  'https://manualdousuario.net/feed/',
  'https://www.platformer.news/rss/',
  'https://stratechery.com/feed/',
  'https://www.garbageday.email/feed',
]);
const OLD_TECH_NAMES = new Set(['Tecnoblog', 'Canaltech', 'Olhar Digital', 'TecMundo', 'Mobile Time', 'Startups', 'The Verge', 'TechCrunch', 'Engadget', 'Manual do Usuário', 'Platformer', 'Stratechery', 'Garbage Day']);

/** Sugestão feita antes da mudança, só com notícia de site de tecnologia: não aparece nem ocupa vaga. */
function isOldTechSuggestion(p: BlogPostRecord): boolean {
  return p.sources.length > 0 && p.sources.every((s) => OLD_TECH_NAMES.has(s.source)) && !p.sources.some((s) => isEventNews({ title: s.title, summary: '' }));
}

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
  pitch: string | null;
  snoozedUntil: string | null;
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

function countWords(body: string): number {
  const t = plainText(body);
  return t ? t.split(' ').length : 0;
}

const STOP = new Set(['sobre', 'depois', 'antes', 'ainda', 'agora', 'entre', 'contra', 'quando', 'porque', 'pelos', 'pelas', 'desde', 'outro', 'outra', 'novos', 'novas', 'nova', 'novo', 'pode', 'podem', 'mais', 'menos', 'vai', 'vão', 'como', 'para', 'with', 'from', 'about', 'their', 'there', 'after', 'before', 'could', 'would', 'which', 'what', 'will', 'into', 'your', 'have', 'this', 'that', 'says', 'brasil', 'anuncia', 'lança', 'lanca', 'review']);

function keywords(title: string): Set<string> {
  return new Set(fold(title).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)));
}

/**
 * Escolhe o assunto de uma sugestão: a notícia recente que mais aparece em outras fontes (2 ou mais palavras
 * importantes do título em comum) puxa até 2 parecidas de outros veículos. Assunto em vários sites = mais relevante.
 */
export function pickTopic<T extends { title: string; url: string; source: string; publishedAt: string | null }>(news: T[]): T[] {
  if (!news.length) return [];
  const sorted = [...news].sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')).slice(0, 300);
  const keys = sorted.map((n) => keywords(n.title));
  let best = 0;
  let bestRelated: number[] = [];
  sorted.forEach((_, i) => {
    const related = sorted
      .map((n, j) => ({ j, common: j === i ? 0 : [...keys[i]!].filter((w) => keys[j]!.has(w)).length, source: n.source }))
      .filter((r) => r.common >= 2 && r.source !== sorted[i]!.source)
      .sort((a, b) => b.common - a.common)
      .map((r) => r.j);
    if (related.length > bestRelated.length) {
      best = i;
      bestRelated = related;
    }
  });
  const chosen = [sorted[best]!];
  for (const j of bestRelated) {
    if (chosen.length >= 3) break;
    if (!chosen.some((c) => c.source === sorted[j]!.source)) chosen.push(sorted[j]!);
  }
  return chosen;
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
      pitch: p.pitch,
      snoozedUntil: p.snoozedUntil?.toISOString() ?? null,
      aiModel: p.aiModel,
      words: countWords(p.body),
      url: this.url(p.slug),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      publishedAt: p.publishedAt?.toISOString() ?? null,
    };
  }

  private async storedSources(key: string): Promise<BlogSource[] | null> {
    const row = await this.deps.settings.get(key);
    if (!row || row.value === '') return null;
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((s): s is BlogSource => typeof s?.name === 'string' && typeof s?.feedUrl === 'string');
    } catch {
      // valor estragado: volta para a lista padrão
    }
    return null;
  }

  private async sources(): Promise<BlogSource[]> {
    const saved = await this.storedSources(SOURCES_KEY);
    if (saved) return saved;
    const known = new Set([...OLD_TECH_FEEDS, ...DEFAULT_BLOG_SOURCES.map((s) => s.feedUrl)]);
    const added = ((await this.storedSources(OLD_SOURCES_KEY)) ?? []).filter((s) => !known.has(s.feedUrl));
    return [...DEFAULT_BLOG_SOURCES, ...added].slice(0, MAX_SOURCES);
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
   * Coleta: lê todos os feeds da lista e grava as notícias novas de eventos (só título, resumo, link e data), sem
   * repetir link. Apaga as gravadas há mais de 30 dias. Roda a cada 5 horas pelo job e quando a gestão pede.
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
              if (!isEventNews(it)) continue;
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
  async search(actor: Actor, body: Record<string, unknown>): Promise<{ items: (NewsItem & { kind: BlogSourceKind; collectedAt: string })[]; failures: { source: string; error: string }[]; collect: BlogCollectState | null }> {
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
        // As gravadas antes da mudança para eventos ficam no banco até vencer, mas não aparecem.
        if (!isEventNews(it)) return false;
        if (sourceFilter.length && !sourceFilter.includes(it.source)) return false;
        if (kind && it.kind !== kind) return false;
        if (new Date(it.publishedAt ?? it.collectedAt).getTime() < since) return false;
        if (!words.length) return true;
        const hay = fold(`${it.title} ${it.summary}`);
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => (b.publishedAt ?? b.collectedAt.toISOString()).localeCompare(a.publishedAt ?? a.collectedAt.toISOString()))
      .slice(0, MAX_RESULTS)
      .map(({ title, url, source, publishedAt, summary, kind, collectedAt }) => ({ title, url, source, publishedAt, summary, kind, collectedAt: collectedAt.toISOString() }));
    return { items, failures: collect.failures, collect };
  }

  /** Baixa o texto das matérias e pede o texto à IA. Erro da IA vira aviso claro para a gestão. */
  private async write(picked: BlogPostSource[], summaries: Map<string, string>, angle: string | null, notes: string | null) {
    const blog = this.need();
    if (!blog.writer) throw conflict('A IA ainda não foi configurada no servidor (GEMINI_API_KEY)');
    const writer = blog.writer;
    const articles = await Promise.all(
      picked.map(async (p) => {
        let text = '';
        try {
          text = (await blog.articles.read(p.url))?.text ?? '';
        } catch {
          text = '';
        }
        // Sem o texto da matéria (site bloqueou, fora do ar), a IA fica com o título e o resumo do feed.
        return { title: p.title, url: p.url, source: p.source, text: (text || summaries.get(p.url) || '').slice(0, ARTICLE_CHARS) };
      }),
    );
    try {
      const d = await writer.write({ articles, angle, notes });
      return { title: d.title.trim().slice(0, BLOG_LIMITS.titleMax), summary: d.summary.trim().slice(0, BLOG_LIMITS.summaryMax), body: d.body.trim().slice(0, BLOG_LIMITS.bodyMax), pitch: d.pitch?.trim().slice(0, 300) || null, model: writer.model };
    } catch (error) {
      if (error instanceof BlogWriterError) throw conflict(error.message);
      throw conflict('A IA não respondeu agora. Tente de novo em alguns minutos.');
    }
  }

  private checkAngle(angle: string, notes: string | null): void {
    if (angle.length < BLOG_LIMITS.angleMin) throw validationError('Conte o seu ponto de vista', { angle: `Escreva pelo menos ${BLOG_LIMITS.angleMin} caracteres: o que você pensa ou viveu sobre o assunto. É isso que deixa o texto genuíno.` });
    if (angle.length > BLOG_LIMITS.angleMax) throw validationError('Ponto de vista longo demais', { angle: `Até ${BLOG_LIMITS.angleMax} caracteres` });
    if (notes && notes.length > BLOG_LIMITS.notesMax) throw validationError('Observações longas demais', { notes: `Até ${BLOG_LIMITS.notesMax} caracteres` });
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
    this.checkAngle(angle, notes);
    const raw = Array.isArray(body.items) ? body.items : [];
    if (raw.length < 1 || raw.length > MAX_ARTICLES) throw validationError('Escolha as notícias', { items: `Escolha de 1 a ${MAX_ARTICLES} notícias` });
    const summaries = new Map<string, string>();
    const picked: BlogPostSource[] = raw.map((item, i) => {
      const o = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      const url = str(o.url);
      if (!isHttpUrl(url)) throw validationError('Notícia inválida', { [`items.${i}.url`]: 'Endereço inválido' });
      summaries.set(url, str(o.summary).slice(0, 1000));
      return { url, title: str(o.title).slice(0, 300) || url, source: str(o.source).slice(0, 80) || new URL(url).hostname, publishedAt: typeof o.publishedAt === 'string' ? o.publishedAt : null };
    });
    const d = await this.write(picked, summaries, angle, notes);
    const now = this.deps.clock.now();
    const post: BlogPostRecord = {
      id: this.deps.ids.next(),
      slug: await this.uniqueSlug(slugify(d.title) || 'postagem', null),
      title: d.title,
      summary: d.summary,
      body: d.body,
      sources: picked,
      angle,
      status: 'DRAFT',
      pitch: d.pitch,
      snoozedUntil: null,
      aiModel: d.model,
      createdById: actor.userId,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
    };
    await blog.posts.create(post);
    return this.view(post);
  }

  /** Reescreve o texto de uma sugestão aprovada ou rascunho com a opinião de quem escreve (mesmas fontes). */
  async rewrite(actor: Actor, id: string, body: Record<string, unknown>): Promise<BlogPostView> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = await this.load(id);
    if (current.status === 'PUBLISHED' || current.status === 'DISCARDED') throw conflict('Só dá para reescrever rascunhos e sugestões');
    const angle = str(body.angle);
    const notes = str(body.notes) || null;
    this.checkAngle(angle, notes);
    if (!current.sources.length) throw conflict('Esta postagem não tem fontes para reescrever');
    const d = await this.write(current.sources, new Map(), angle, notes);
    const post: BlogPostRecord = { ...current, title: d.title, summary: d.summary, body: d.body, angle, status: 'DRAFT', snoozedUntil: null, aiModel: d.model, updatedAt: this.deps.clock.now() };
    await blog.posts.update(post);
    return this.view(post);
  }

  // ---------- Sugestões automáticas ----------

  private async allPosts(): Promise<BlogPostRecord[]> {
    return this.need().posts.list(2000);
  }

  private pendingOf(all: BlogPostRecord[], now: Date): { visible: BlogPostRecord[]; snoozed: BlogPostRecord[] } {
    const suggested = all.filter((p) => p.status === 'SUGGESTED' && !isOldTechSuggestion(p)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return {
      visible: suggested.filter((p) => !p.snoozedUntil || p.snoozedUntil.getTime() <= now.getTime()),
      snoozed: suggested.filter((p) => p.snoozedUntil && p.snoozedUntil.getTime() > now.getTime()),
    };
  }

  /** Sugestões esperando decisão (as ignoradas voltam quando passa o prazo). */
  async suggestions(actor: Actor): Promise<{ suggestions: BlogPostView[]; snoozed: number; target: number; canGenerate: boolean }> {
    this.requireAdmin(actor);
    const blog = this.need();
    const { visible, snoozed } = this.pendingOf(await this.allPosts(), this.deps.clock.now());
    return { suggestions: visible.map((p) => this.view(p)), snoozed: snoozed.length, target: SUGGESTION_TARGET, canGenerate: blog.writer !== undefined };
  }

  /**
   * Gera mais uma sugestão se houver menos que `want` (até 3) esperando. Uma chamada à IA por vez, para poupar
   * a cota grátis (dividida com o Hunter). Devolve a sugestão nova, ou null se já havia o bastante ou não há assunto.
   */
  async suggestMore(actor: Actor, body: Record<string, unknown>): Promise<{ suggestion: BlogPostView | null; reason: 'CREATED' | 'ENOUGH' | 'NO_NEWS' | 'NO_AI' | 'LIMIT' }> {
    this.requireAdmin(actor);
    const want = Math.min(SUGGESTION_TARGET, Math.max(1, typeof body.want === 'number' ? Math.round(body.want) : 1));
    return this.ensureSuggestion(want, actor.userId);
  }

  /** O job chama depois de cada coleta: deixa ao menos uma sugestão pronta para quando a gestão abrir. */
  async suggestIfEmpty(): Promise<BlogPostView | null> {
    if (!this.blog?.writer) return null;
    try {
      return (await this.ensureSuggestion(1, null)).suggestion;
    } catch {
      return null;
    }
  }

  private suggesting: Promise<{ suggestion: BlogPostView | null; reason: 'CREATED' | 'ENOUGH' | 'NO_NEWS' | 'NO_AI' | 'LIMIT' }> | undefined;

  private async ensureSuggestion(want: number, by: string | null) {
    // Pedidos ao mesmo tempo (dois cliques, job) esperam a mesma geração em vez de gastar cota em dobro.
    if (this.suggesting) {
      await this.suggesting.catch(() => undefined);
    }
    this.suggesting = this.createSuggestion(want, by).finally(() => (this.suggesting = undefined));
    return this.suggesting;
  }

  private async createSuggestion(want: number, by: string | null): Promise<{ suggestion: BlogPostView | null; reason: 'CREATED' | 'ENOUGH' | 'NO_NEWS' | 'NO_AI' | 'LIMIT' }> {
    const blog = this.need();
    if (!blog.writer) return { suggestion: null, reason: 'NO_AI' };
    const now = this.deps.clock.now();
    const all = await this.allPosts();
    const { visible, snoozed } = this.pendingOf(all, now);
    if (visible.length >= want || visible.length + snoozed.length >= SUGGESTION_MAX_STORED) return { suggestion: null, reason: 'ENOUGH' };
    const used = new Set(all.flatMap((p) => p.sources.map((s) => s.url)));
    const news = (await blog.news.recent(new Date(now.getTime() - SUGGESTION_NEWS_DAYS * DAY_MS), 3000)).filter((n) => !used.has(n.url) && isEventNews(n));
    const picked = pickTopic(news);
    if (!picked.length) return { suggestion: null, reason: 'NO_NEWS' };
    const summaries = new Map(picked.map((n) => [n.url, n.summary]));
    let d;
    try {
      d = await this.write(picked.map((n) => ({ title: n.title, url: n.url, source: n.source, publishedAt: n.publishedAt })), summaries, null, null);
    } catch (error) {
      if (/limite/i.test(error instanceof Error ? error.message : '')) return { suggestion: null, reason: 'LIMIT' };
      throw error;
    }
    const post: BlogPostRecord = {
      id: this.deps.ids.next(),
      slug: await this.uniqueSlug(slugify(d.title) || 'postagem', null),
      title: d.title,
      summary: d.summary,
      body: d.body,
      sources: picked.map((n) => ({ title: n.title, url: n.url, source: n.source, publishedAt: n.publishedAt })),
      angle: null,
      status: 'SUGGESTED',
      pitch: d.pitch,
      snoozedUntil: null,
      aiModel: d.model,
      createdById: by,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
    };
    await blog.posts.create(post);
    return { suggestion: this.view(post), reason: 'CREATED' };
  }

  /** Aprovar: vira rascunho para revisar (e pôr a opinião). Ignorar: some por 2 dias e volta. Descartar: não volta. */
  async decide(actor: Actor, id: string, body: Record<string, unknown>): Promise<BlogPostView> {
    this.requireAdmin(actor);
    const blog = this.need();
    const current = await this.load(id);
    if (current.status !== 'SUGGESTED') throw conflict('Esta sugestão já foi decidida');
    const now = this.deps.clock.now();
    const action = body.action;
    let post: BlogPostRecord;
    if (action === 'APPROVE') post = { ...current, status: 'DRAFT', snoozedUntil: null, createdById: current.createdById ?? actor.userId, updatedAt: now };
    else if (action === 'SNOOZE') post = { ...current, snoozedUntil: new Date(now.getTime() + SNOOZE_MS), updatedAt: now };
    else if (action === 'DISCARD') post = { ...current, status: 'DISCARDED', snoozedUntil: null, updatedAt: now };
    else throw validationError('Ação inválida', { action: 'Use APPROVE, SNOOZE ou DISCARD' });
    await blog.posts.update(post);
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
    const rows = await this.need().posts.list(LIST_LIMIT * 3);
    return { posts: rows.filter((p) => p.status === 'DRAFT' || p.status === 'PUBLISHED').slice(0, LIST_LIMIT).map((p) => this.view(p)) };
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
    if (current?.status === 'DISCARDED') throw conflict('Esta sugestão foi descartada');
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
        const old = current?.sources.find((x) => x.url === url);
        return { url, title: str(o.title).slice(0, 300) || url, source: str(o.source).slice(0, 80) || new URL(url).hostname, publishedAt: typeof o.publishedAt === 'string' ? o.publishedAt : old?.publishedAt ?? null };
      });
    }

    // O endereço só muda enquanto é rascunho: depois de publicado, mudar quebraria links e o Google.
    let slug = current?.slug ?? '';
    const wanted = slugify(str(body.slug));
    if (!current?.publishedAt) slug = await this.uniqueSlug(wanted || current?.slug || slugify(title) || 'postagem', current?.id ?? null);

    const now = this.deps.clock.now();
    const post: BlogPostRecord = current
      ? { ...current, slug, title, summary, body: text, sources, status: current.status === 'SUGGESTED' ? 'DRAFT' : current.status, snoozedUntil: null, updatedAt: now }
      : { id: this.deps.ids.next(), slug, title, summary, body: text, sources, angle: null, status: 'DRAFT', pitch: null, snoozedUntil: null, aiModel: null, createdById: actor.userId, createdAt: now, updatedAt: now, publishedAt: null };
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
    if (current.status === 'SUGGESTED' || current.status === 'DISCARDED') throw conflict('Aprove a sugestão e revise antes de publicar');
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
