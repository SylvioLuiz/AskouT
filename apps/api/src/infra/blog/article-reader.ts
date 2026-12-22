import type { ArticleReader } from '../../core/blog-ports.ts';
import { attr, fetchText, stripTags } from './html-text.ts';

/**
 * Texto principal de uma página de notícia: o que estiver em <article> (ou no corpo), parágrafo por parágrafo.
 * Serve só para a IA entender o assunto; nada disso é publicado.
 */
export function extractArticle(html: string): { title: string | null; text: string } {
  const og = /<meta\b[^>]*property\s*=\s*["']og:title["'][^>]*>/i.exec(html)?.[0];
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title = (og ? attr(og, 'content') : undefined) ?? (titleTag ? stripTags(titleTag) : null);
  const descTag = /<meta\b[^>]*(?:name|property)\s*=\s*["'](?:og:)?description["'][^>]*>/i.exec(html)?.[0];
  const description = descTag ? attr(descTag, 'content') ?? '' : '';
  const scope = /<article\b[\s\S]*<\/article>/i.exec(html)?.[0] ?? /<main\b[\s\S]*<\/main>/i.exec(html)?.[0] ?? html;
  const paragraphs = [...scope.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => stripTags(m[1]!))
    .filter((p) => p.length > 60 && !/cookies|newsletter|inscreva-se|assine|todos os direitos/i.test(p));
  const text = [description, ...paragraphs].filter(Boolean).join('\n\n');
  return { title: title?.trim() || null, text };
}

export class HttpArticleReader implements ArticleReader {
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(options: { fetchImpl?: typeof fetch } = {}) {
    this.fetchImpl = options.fetchImpl;
  }

  async read(url: string): Promise<{ title: string | null; text: string } | undefined> {
    const { text, contentType } = await fetchText(url, { ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}), timeoutMs: 10_000, accept: 'text/html,application/xhtml+xml' });
    if (contentType && !/html/i.test(contentType)) return undefined;
    const article = extractArticle(text);
    return article.text ? article : undefined;
  }
}
