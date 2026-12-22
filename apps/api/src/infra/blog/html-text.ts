/** Utilidades para tirar texto de HTML e XML sem dependência (feeds e páginas de notícia). */

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', copy: '©', reg: '®' };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return NAMED[code.toLowerCase()] ?? all;
  });
}

/** Tira CDATA, tags, scripts e estilos; junta os espaços. */
export function stripTags(value: string): string {
  const noCdata = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const noCode = noCdata.replace(/<(script|style|noscript|svg|iframe|figure|figcaption)\b[\s\S]*?<\/\1>/gi, ' ');
  return decodeEntities(noCode.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Primeiro <tag>…</tag> (aceita prefixo como dc:date) e devolve o conteúdo cru. */
export function firstTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag.replace(':', '\\:')}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag.replace(':', '\\:')}>`, 'i');
  return re.exec(xml)?.[1];
}

export function attr(tagHtml: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tagHtml);
  return m ? decodeEntities(m[2] ?? m[3] ?? '') : undefined;
}

/** Barra endereço que aponte para a rede interna (localhost, IP privado). */
export function isPublicHttpUrl(value: string): boolean {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost') return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (h.includes(':')) return false; // IPv6 literal: não precisa para notícia
  return true;
}

/** Baixa texto com limite de tempo e de tamanho. */
export async function fetchText(url: string, options: { fetchImpl?: typeof fetch; timeoutMs?: number; maxBytes?: number; accept?: string } = {}): Promise<{ text: string; contentType: string; finalUrl: string }> {
  if (!isPublicHttpUrl(url)) throw new Error('Endereço não permitido');
  const res = await (options.fetchImpl ?? fetch)(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AskouTBlogBot/1.0; +https://askout-site.onrender.com/blog/)', Accept: options.accept ?? '*/*', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  });
  if (!res.ok) throw new Error(`O site respondeu ${res.status}`);
  if (res.url && !isPublicHttpUrl(res.url)) throw new Error('Endereço não permitido');
  const max = options.maxBytes ?? 3_000_000;
  const buf = new Uint8Array(await res.arrayBuffer());
  const bytes = buf.length > max ? buf.slice(0, max) : buf;
  const contentType = res.headers.get('content-type') ?? '';
  const charset = /charset=([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase();
  let text: string;
  try {
    text = new TextDecoder(charset && charset !== 'utf8' ? charset : 'utf-8').decode(bytes);
  } catch {
    text = new TextDecoder('utf-8').decode(bytes);
  }
  return { text, contentType, finalUrl: res.url || url };
}
