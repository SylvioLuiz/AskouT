/**
 * Blog do site de apresentação (askout-site.onrender.com/blog/): a gestão pesquisa notícias nos sites de tecnologia
 * que escolheu (feeds RSS), escreve com a ajuda da IA a partir do ponto de vista dela, revisa e publica.
 * O site é estático: ao publicar, a API pede ao Render um novo build, que baixa as postagens e gera o HTML.
 */

export type BlogSourceKind = 'SITE' | 'NEWSLETTER';

/** Um site ou newsletter da lista da gestão: nome para mostrar e o endereço do feed RSS ou Atom. */
export interface BlogSource {
  name: string;
  feedUrl: string;
  /** Site de notícias ou newsletter (só muda o rótulo e o filtro na gestão). Sem valor, é site. */
  kind?: BlogSourceKind;
}

/** Uma notícia achada nos feeds. `summary` é o resumo do próprio feed, sem HTML. */
export interface NewsItem {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  summary: string;
}

/**
 * Notícia gravada pela coleta automática (a cada 5 horas). Só o que o feed publica para ser distribuído:
 * título, resumo curto, link e data. Some depois de 30 dias.
 */
export interface StoredNewsItem extends NewsItem {
  kind: BlogSourceKind;
  collectedAt: Date;
}

export interface BlogNewsRepository {
  /** Grava as novas; as que já existem (mesmo link) ficam como estão. Devolve quantas eram novas. */
  save(items: StoredNewsItem[]): Promise<number>;
  /** Coletadas desde `since`, mais recentes primeiro. */
  recent(since: Date, limit: number): Promise<StoredNewsItem[]>;
  /** Apaga as coletadas antes de `before`. Devolve quantas apagou. */
  purge(before: Date): Promise<number>;
  count(): Promise<number>;
}

/** Lê os feeds. Deve aguentar feed fora do ar (devolve o erro dele e segue com os outros). */
export interface NewsFeedReader {
  read(source: BlogSource): Promise<NewsItem[]>;
}

/** Baixa o texto principal de uma matéria (para a IA entender o assunto; o texto nunca é publicado). */
export interface ArticleReader {
  read(url: string): Promise<{ title: string | null; text: string } | undefined>;
}

/** O que vai para a IA: as matérias escolhidas, o ponto de vista de quem escreve e observações. */
export interface BlogDraftRequest {
  articles: { title: string; url: string; source: string; text: string }[];
  /** null nas sugestões automáticas: a IA propõe o ângulo e a gestão põe a opinião dela ao aprovar. */
  angle: string | null;
  notes: string | null;
}

export interface BlogDraft {
  title: string;
  summary: string;
  /** Markdown simples: parágrafos, ## e ###, listas, **negrito**, *itálico* e [links](https://...). */
  body: string;
  /** Por que vale postar agora (uma frase, para a gestão decidir). */
  pitch?: string;
}

/** A IA que escreve o rascunho (Gemini no plano gratuito). Falha e limite do dia são esperados. */
export interface BlogWriter {
  readonly model: string;
  write(request: BlogDraftRequest): Promise<BlogDraft>;
}

export class BlogWriterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlogWriterError';
  }
}

/** Atualiza o site depois de publicar: pede o build ao Render e avisa os buscadores (IndexNow). */
export interface BlogSitePublisher {
  /** true se o pedido de build foi aceito. `urls` são as páginas novas ou mudadas, para o IndexNow. */
  rebuild(urls: string[]): Promise<boolean>;
}

/**
 * SUGGESTED: sugestão gerada sozinha, esperando a gestão aprovar, ignorar ou descartar. DRAFT: aprovada ou escrita
 * na gestão, em revisão. PUBLISHED: no site. DISCARDED: sugestão descartada (fica guardada para não repetir o assunto).
 */
export type BlogPostStatus = 'SUGGESTED' | 'DRAFT' | 'PUBLISHED' | 'DISCARDED';

export interface BlogPostSource {
  title: string;
  url: string;
  source: string;
  /** Data da notícia, quando o feed informa. */
  publishedAt?: string | null;
}

export interface BlogPostRecord {
  id: string;
  /** Endereço da postagem (/blog/<slug>/). Fica fixo depois da primeira publicação. */
  slug: string;
  title: string;
  summary: string;
  body: string;
  sources: BlogPostSource[];
  /** O ponto de vista que a gestão escreveu antes de gerar (fica para lembrar e para gerar de novo). */
  angle: string | null;
  status: BlogPostStatus;
  /** Sugestão: por que vale postar agora. */
  pitch: string | null;
  /** Sugestão ignorada: volta a aparecer depois disto. */
  snoozedUntil: Date | null;
  /** Modelo de IA que escreveu o primeiro rascunho, ou null se foi escrito à mão. */
  aiModel: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
}

export interface BlogPostRepository {
  create(post: BlogPostRecord): Promise<void>;
  update(post: BlogPostRecord): Promise<void>;
  get(id: string): Promise<BlogPostRecord | undefined>;
  slugTaken(slug: string, exceptId: string | null): Promise<boolean>;
  /** Mais recentes primeiro (rascunhos e publicadas). */
  list(limit: number): Promise<BlogPostRecord[]>;
  /** Só as publicadas, mais recentes primeiro. */
  published(limit: number): Promise<BlogPostRecord[]>;
  delete(id: string): Promise<void>;
}
