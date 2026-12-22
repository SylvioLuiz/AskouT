import type { BlogSource, NewsFeedReader, NewsItem } from '../../core/blog-ports.ts';
import { attr, fetchText, firstTag, stripTags } from './html-text.ts';

/** Lê um feed RSS 2.0 ou Atom e devolve as notícias. Sem dependência: o formato dos feeds é simples. */
export function parseFeed(xml: string, sourceName: string): NewsItem[] {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const atom = blocks.length === 0;
  const entries = atom ? [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]) : blocks;
  const items: NewsItem[] = [];
  for (const block of entries) {
    const title = stripTags(firstTag(block, 'title') ?? '');
    let url = '';
    if (atom) {
      const links = [...block.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
      const alt = links.find((l) => !/rel\s*=/.test(l) || /rel\s*=\s*["']alternate["']/i.test(l)) ?? links[0];
      url = alt ? attr(alt, 'href') ?? '' : '';
    } else {
      url = stripTags(firstTag(block, 'link') ?? '');
      if (!url) url = stripTags(firstTag(block, 'guid') ?? '');
    }
    if (!title || !/^https?:\/\//.test(url)) continue;
    const dateRaw = stripTags(firstTag(block, 'pubDate') ?? firstTag(block, 'published') ?? firstTag(block, 'updated') ?? firstTag(block, 'dc:date') ?? '');
    const date = dateRaw ? new Date(dateRaw) : null;
    const summaryRaw = firstTag(block, 'description') ?? firstTag(block, 'summary') ?? firstTag(block, 'content:encoded') ?? firstTag(block, 'content') ?? '';
    // Alguns feeds mandam o HTML escapado (&lt;p&gt;): tira as tags duas vezes.
    const summary = stripTags(stripTags(summaryRaw)).slice(0, 400);
    items.push({ title: title.slice(0, 300), url, source: sourceName, publishedAt: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null, summary });
  }
  return items;
}

export class RssFeedReader implements NewsFeedReader {
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(options: { fetchImpl?: typeof fetch } = {}) {
    this.fetchImpl = options.fetchImpl;
  }

  async read(source: BlogSource): Promise<NewsItem[]> {
    const { text } = await fetchText(source.feedUrl, { ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}), timeoutMs: 8000, maxBytes: 4_000_000, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' });
    if (!/<(rss|feed|rdf:RDF)\b/i.test(text)) throw new Error('O endereço não é um feed RSS');
    return parseFeed(text, source.name);
  }
}
