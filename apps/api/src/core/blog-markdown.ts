/**
 * Markdown simples das postagens do blog para HTML seguro (o site e a prévia da gestão usam o mesmo resultado).
 * Aceita: parágrafos, ## e ### (o título da página já é o h1), listas com - ou 1., > citação, **negrito**,
 * *itálico* e [texto](https://...). Todo o resto vira texto escapado, então HTML colado não passa.
 */

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function inline(text: string): string {
  // Links primeiro, sobre o texto cru, para o endereço não ser mexido pelo negrito e itálico.
  const parts: string[] = [];
  const re = /\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]{1,1000})\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    parts.push(emphasis(escapeHtml(text.slice(last, m.index))));
    const href = escapeHtml(m[2]!);
    parts.push(`<a href="${href}" rel="noopener" target="_blank">${emphasis(escapeHtml(m[1]!))}</a>`);
    last = m.index + m[0].length;
  }
  parts.push(emphasis(escapeHtml(text.slice(last))));
  return parts.join('');
}

function emphasis(html: string): string {
  return html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, '$1<em>$2</em>');
}

export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  let quote: string[] = [];

  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    list = null;
  };
  const flushQuote = () => {
    if (quote.length) out.push(`<blockquote><p>${inline(quote.join(' '))}</p></blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      flushAll();
      continue;
    }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      flushAll();
      // # e ## viram h2 (só existe um h1 na página, o título); ### e #### viram h3.
      const level = heading[1]!.length <= 2 ? 2 : 3;
      out.push(`<h${level}>${inline(heading[2]!.replace(/#+$/, '').trim())}</h${level}>`);
      continue;
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    const numbered = /^\d{1,3}[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      flushPara();
      flushQuote();
      const tag = bullet ? 'ul' : 'ol';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
      continue;
    }
    const q = /^>\s?(.*)$/.exec(line);
    if (q) {
      flushPara();
      flushList();
      quote.push(q[1]!);
      continue;
    }
    flushList();
    flushQuote();
    para.push(line);
  }
  flushAll();
  return out.join('\n');
}

/** Texto puro (para contar palavras e para resumos). */
export function plainText(source: string): string {
  return source
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Endereço amigável: minúsculas, sem acento, palavras com hífen, até 80 caracteres. */
export function slugify(value: string): string {
  const s = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= 80) return s;
  const cut = s.slice(0, 80);
  const dash = cut.lastIndexOf('-');
  return dash > 40 ? cut.slice(0, dash) : cut;
}
