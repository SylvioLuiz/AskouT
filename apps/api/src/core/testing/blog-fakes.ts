import { BlogWriterError } from '../blog-ports.ts';
import type { ArticleReader, BlogNewsRepository, StoredNewsItem, BlogDraft, BlogDraftRequest, BlogPostRecord, BlogPostRepository, BlogSitePublisher, BlogSource, BlogWriter, NewsFeedReader, NewsItem } from '../blog-ports.ts';

const clone = (p: BlogPostRecord): BlogPostRecord => ({ ...p, sources: p.sources.map((s) => ({ ...s })) });

export class InMemoryBlogPostRepository implements BlogPostRepository {
  readonly rows = new Map<string, BlogPostRecord>();

  async create(post: BlogPostRecord): Promise<void> {
    if ([...this.rows.values()].some((p) => p.slug === post.slug)) throw new Error('slug repetido');
    this.rows.set(post.id, clone(post));
  }

  async update(post: BlogPostRecord): Promise<void> {
    if (this.rows.has(post.id)) this.rows.set(post.id, clone(post));
  }

  async get(id: string) {
    const p = this.rows.get(id);
    return p ? clone(p) : undefined;
  }

  async slugTaken(slug: string, exceptId: string | null) {
    return [...this.rows.values()].some((p) => p.slug === slug && p.id !== exceptId);
  }

  async list(limit: number) {
    return [...this.rows.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit).map(clone);
  }

  async published(limit: number) {
    return [...this.rows.values()]
      .filter((p) => p.status === 'PUBLISHED')
      .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
      .slice(0, limit)
      .map(clone);
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

/** Feeds de mentira: notícias por endereço do feed; `failing` simula feed fora do ar. */
export class FakeFeedReader implements NewsFeedReader {
  readonly items = new Map<string, NewsItem[]>();
  readonly failing = new Set<string>();
  reads = 0;

  async read(source: BlogSource): Promise<NewsItem[]> {
    this.reads += 1;
    if (this.failing.has(source.feedUrl)) throw new Error('O site respondeu 503');
    return (this.items.get(source.feedUrl) ?? []).map((i) => ({ ...i, source: source.name }));
  }
}

export class FakeArticleReader implements ArticleReader {
  readonly texts = new Map<string, string>();

  async read(url: string) {
    const text = this.texts.get(url);
    return text ? { title: null, text } : undefined;
  }
}

export class FakeBlogWriter implements BlogWriter {
  readonly model = 'gemini-teste';
  readonly requests: BlogDraftRequest[] = [];
  failNext: string | undefined;

  async write(request: BlogDraftRequest): Promise<BlogDraft> {
    this.requests.push(request);
    if (this.failNext) {
      const m = this.failNext;
      this.failNext = undefined;
      throw new BlogWriterError(m);
    }
    return {
      title: 'Apps de encontro com amigos estão mudando o rolê',
      summary: 'O que as novidades dos apps sociais dizem sobre como a gente combina de sair, e por que o grupo de 200 mensagens está com os dias contados.',
      pitch: 'O assunto está em vários sites hoje e conversa com quem combina rolê pelo celular.',
      body: `## O grupo de mensagens cansou\n\n${'Texto original escrito pela IA a partir do ponto de vista. '.repeat(20)}\n\nSegundo o [Tecnoblog](${request.articles[0]?.url ?? 'https://exemplo.com'}), algo mudou.`,
    };
  }
}

export class FakeSitePublisher implements BlogSitePublisher {
  readonly calls: string[][] = [];
  fail = false;

  async rebuild(urls: string[]) {
    this.calls.push(urls);
    return !this.fail;
  }
}

export class InMemoryBlogNewsRepository implements BlogNewsRepository {
  readonly rows = new Map<string, StoredNewsItem>();

  async save(items: StoredNewsItem[]) {
    let added = 0;
    for (const it of items) {
      if (this.rows.has(it.url)) continue;
      this.rows.set(it.url, { ...it });
      added += 1;
    }
    return added;
  }

  async recent(since: Date, limit: number) {
    return [...this.rows.values()]
      .filter((r) => r.collectedAt.getTime() >= since.getTime())
      .sort((a, b) => b.collectedAt.getTime() - a.collectedAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async purge(before: Date) {
    let n = 0;
    for (const [k, r] of this.rows) if (r.collectedAt.getTime() < before.getTime()) {
      this.rows.delete(k);
      n += 1;
    }
    return n;
  }

  async count() {
    return this.rows.size;
  }
}
