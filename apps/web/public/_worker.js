// Cloudflare Pages: roda para /assets/* e para os links compartilháveis de evento e local (ver _routes.json).
// Nos links /eventos/<id>, /bares/<id> e /locais/<id> ele só mexe quando quem pede é o robô de prévia do WhatsApp,
// Instagram, Telegram etc.: devolve o index.html com título, descrição e a capa (og:image), para o link aparecer
// com a imagem na conversa. Pessoas recebem a página normal; com o app instalado o link já abre direto nele.
// Sem isto, um arquivo de /assets que não existe mais (de um deploy anterior) caía no fallback do SPA e voltava
// como index.html (text/html), e o navegador recusava o módulo. Aqui o arquivo inexistente vira 404 de verdade,
// e os que existem ganham cache longo: o nome tem o hash do conteúdo, então nunca mudam.
const API = 'https://api.askout.com.br';
const BOT = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|skypeuripreview|pinterest|googlebot|bingbot|applebot|iMessage|vkshare|embedly|redditbot/i;
const SHARE_PATH = /^\/(eventos|bares|locais)\/([A-Za-z0-9._:~%-]{1,128})\/?$/;

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Versão curta da capa no endereço da imagem: trocou a capa, muda o endereço e o WhatsApp busca de novo. */
function version(value) {
  let h = 5381;
  for (const ch of String(value || '')) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/**
 * Imagem da prévia: 1200×630 em JPEG montada pela API a partir da capa (ver apps/api/src/infra/share-image).
 * A capa crua não serve: cartaz em pé vira só uma miniatura pequena no WhatsApp, WebP às vezes não aparece
 * e o endereço do Instagram expira. Sem capa a API devolve o cartão da marca.
 */
function shareImage(kind, id, cover) {
  return API + '/public/' + (kind === 'eventos' ? 'events' : 'venues') + '/' + encodeURIComponent(id) + '/share.jpg?v=' + version(cover);
}

function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: 'short' }).format(d);
  const hour = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(d);
  return day + ' às ' + hour;
}

/** Título, descrição e capa do link, ou undefined quando não dá para mostrar (evento privado, apagado, API fora). */
export async function sharePreview(kind, id) {
  try {
    const res = await fetch(API + '/public/' + (kind === 'eventos' ? 'events' : 'venues') + '/' + id, { headers: { accept: 'application/json' } });
    if (!res.ok) return undefined;
    const d = await res.json();
    if (kind === 'eventos') {
      if (!d.title) return undefined;
      const desc = [when(d.session ? d.session.startsAt : d.startsAt), d.venue && d.venue.name, d.isFree ? 'Entrada grátis' : ''].filter(Boolean).join(' · ');
      return { title: d.title, description: desc || 'Veja esse evento no AskouT', image: shareImage(kind, id, d.coverPath) };
    }
    if (!d.name) return undefined;
    return { title: d.name, description: [d.address, 'Veja no AskouT'].filter(Boolean).join(' · '), image: shareImage(kind, id, d.coverUrl || d.photoPath) };
  } catch {
    return undefined;
  }
}

export function withPreview(html, url, p) {
  const tags = [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="AskouT" />',
    '<meta property="og:locale" content="pt_BR" />',
    '<meta property="og:url" content="' + esc(url) + '" />',
    '<meta property="og:title" content="' + esc(p.title) + '" />',
    '<meta property="og:description" content="' + esc(p.description) + '" />',
    '<meta name="description" content="' + esc(p.description) + '" />',
    '<meta name="twitter:card" content="' + (p.image ? 'summary_large_image' : 'summary') + '" />',
    '<meta name="twitter:title" content="' + esc(p.title) + '" />',
    '<meta name="twitter:description" content="' + esc(p.description) + '" />',
  ];
  if (p.image) {
    // Com largura, altura e tipo o WhatsApp mostra a imagem grande já no primeiro compartilhamento.
    tags.push(
      '<meta property="og:image" content="' + esc(p.image) + '" />',
      '<meta property="og:image:secure_url" content="' + esc(p.image) + '" />',
      '<meta property="og:image:type" content="image/jpeg" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta property="og:image:alt" content="' + esc(p.title) + '" />',
      '<meta name="twitter:image" content="' + esc(p.image) + '" />',
    );
  }
  const titled = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + esc(p.title) + ' · AskouT</title>');
  return titled.replace(/<\/head>/i, tags.join('\n    ') + '\n  </head>');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const share = SHARE_PATH.exec(url.pathname);
    if (share) {
      const res = await env.ASSETS.fetch(request);
      if (request.method !== 'GET' || !BOT.test(request.headers.get('user-agent') || '')) return res;
      const preview = await sharePreview(share[1], share[2]);
      if (!preview || !(res.headers.get('content-type') || '').includes('text/html')) return res;
      const headers = new Headers(res.headers);
      headers.set('content-type', 'text/html; charset=utf-8');
      headers.set('cache-control', 'public, max-age=300');
      headers.delete('content-length');
      return new Response(withPreview(await res.text(), url.origin + url.pathname, preview), { status: 200, headers });
    }
    const res = await env.ASSETS.fetch(request);
    if (!url.pathname.startsWith('/assets/')) return res;
    const type = res.headers.get('content-type') || '';
    if (res.status === 404 || type.includes('text/html')) {
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    if (res.status !== 200) return res;
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'public, max-age=31536000, immutable');
    return out;
  },
};
