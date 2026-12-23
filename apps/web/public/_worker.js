// Cloudflare Pages: roda para /assets/* e para os links compartilháveis de evento e local (ver _routes.json).
// Nos links /eventos/<id>, /bares/<id> e /locais/<id> ele só mexe quando quem pede é o robô de prévia do WhatsApp,
// Instagram, Telegram etc.: devolve o index.html com título, descrição e a capa (og:image), para o link aparecer
// com a imagem na conversa. Pessoas recebem a página normal; com o app instalado o link já abre direto nele.
// Para buscadores (Google, Bing) e assistentes de IA vai também: endereço canônico, dados estruturados
// (schema.org Event ou BarOrPub, que dão o card de evento na busca) e o texto da página dentro do #root, que o
// React troca pela tela de verdade quando carrega. Evento criado por pessoa (não por um local) vai com noindex:
// é o rolê de alguém, não deve aparecer na busca do Google mesmo sendo público no app.
// Sem isto, um arquivo de /assets que não existe mais (de um deploy anterior) caía no fallback do SPA e voltava
// como index.html (text/html), e o navegador recusava o módulo. Aqui o arquivo inexistente vira 404 de verdade,
// e os que existem ganham cache longo: o nome tem o hash do conteúdo, então nunca mudam.
const API = 'https://api.askout.com.br';
const BOT = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|skypeuripreview|pinterest|googlebot|google-inspectiontool|bingbot|applebot|iMessage|vkshare|embedly|redditbot|duckduckbot|yandex|gptbot|oai-searchbot|chatgpt-user|perplexitybot|claudebot|claude-user|claude-searchbot/i;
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

const clip = (v, n) => { const t = String(v || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/** Lugar do evento no formato do schema.org (o Google exige nome e endereço para o card de evento). */
function place(v) {
  if (!v || !v.name) return undefined;
  const out = { '@type': 'Place', name: v.name, address: v.address || v.name };
  if (typeof v.lat === 'number' && typeof v.lng === 'number') out.geo = { '@type': 'GeoCoordinates', latitude: v.lat, longitude: v.lng };
  return out;
}

/** Situação do evento no schema.org (cancelado, adiado sem data, remarcado ou confirmado). */
function status(e) {
  if (e.cancelled) return 'https://schema.org/EventCancelled';
  if (e.postponed) return e.postponedFrom ? 'https://schema.org/EventRescheduled' : 'https://schema.org/EventPostponed';
  return 'https://schema.org/EventScheduled';
}

/**
 * Ingresso: com link de venda, a oferta aponta para ele; grátis, preço 0. Evento pago sem link fica sem oferta, porque
 * o AskouT não sabe o preço (o Google só avisa, não é erro). Atração (performer) também não é cadastrada, então não vai.
 */
function offers(e) {
  const url = e.ticketUrl || 'https://askout.com.br/eventos/' + encodeURIComponent(e.id);
  if (!e.ticketUrl && !e.isFree) return undefined;
  return { '@type': 'Offer', url, availability: 'https://schema.org/InStock', ...(e.isFree ? { price: 0, priceCurrency: 'BRL' } : {}) };
}

/** Evento (https://developers.google.com/search/docs/appearance/structured-data/event). Sem data ou sem lugar, não há card. */
function eventLd(d, image) {
  const start = d.session ? d.session.startsAt : d.startsAt;
  const location = place(d.venue);
  if (!start || !location) return undefined;
  const end = d.session ? d.session.endsAt : d.endsAt;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: d.title,
    startDate: start,
    eventStatus: status(d),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location,
    image: [image],
    description: clip(d.description || [d.title, d.venue && d.venue.name].filter(Boolean).join(' · '), 500),
    inLanguage: 'pt-BR',
  };
  if (end) ld.endDate = end;
  if (d.postponedFrom) ld.previousStartDate = d.postponedFrom;
  if (d.venue && d.venue.id) ld.organizer = { '@type': 'Organization', name: d.venue.name, url: 'https://askout.com.br/bares/' + encodeURIComponent(d.venue.id) };
  if (d.isFree) ld.isAccessibleForFree = true;
  const offer = offers(d);
  if (offer) ld.offers = offer;
  return ld;
}

/** Bar ou casa (LocalBusiness). Nota só com avaliações de verdade e em quantidade que faça sentido. */
function venueLd(d, image) {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BarOrPub',
    name: d.name,
    image: [image],
    url: 'https://askout.com.br/bares/' + encodeURIComponent(d.id),
  };
  if (d.address) ld.address = d.address;
  if (typeof d.lat === 'number' && typeof d.lng === 'number') ld.geo = { '@type': 'GeoCoordinates', latitude: d.lat, longitude: d.lng };
  if (d.description) ld.description = clip(d.description, 500);
  // Próximos eventos do local, com os mesmos campos da página do evento (o Search Console cobra endDate,
  // eventStatus, organizer e offers também aqui).
  const venuePlace = place({ name: d.name, address: d.address, lat: d.lat, lng: d.lng });
  const organizer = { '@type': 'Organization', name: d.name, url: 'https://askout.com.br/bares/' + encodeURIComponent(d.id) };
  const events = (d.upcomingEvents || []).slice(0, 10).map((e) => {
    if (!e || !e.id || !e.title || !e.startsAt || e.sample) return undefined;
    const start = e.session ? e.session.startsAt : e.startsAt;
    const end = e.session ? e.session.endsAt : e.endsAt;
    const ev = {
      '@type': 'Event', name: e.title, startDate: start, url: 'https://askout.com.br/eventos/' + encodeURIComponent(e.id),
      eventStatus: status(e), eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: venuePlace, organizer,
      image: [shareImage('eventos', e.id, e.imageUrl)],
      description: clip(e.description || [e.title, d.name].join(' · '), 500),
    };
    if (end) ev.endDate = end;
    if (e.postponedFrom) ev.previousStartDate = e.postponedFrom;
    if (e.isFree) ev.isAccessibleForFree = true;
    const offer = offers(e);
    if (offer) ev.offers = offer;
    return ev;
  }).filter(Boolean);
  if (events.length) ld.event = events;
  return ld;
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
      const image = shareImage(kind, id, d.coverPath);
      return { title: d.title, description: desc || 'Veja esse evento no AskouT', image, about: d.source === 'PLACE' ? d.description : undefined, index: d.source === 'PLACE' && !d.sample, ld: eventLd(d, image) };
    }
    if (!d.name) return undefined;
    const image = shareImage(kind, id, d.coverUrl || d.photoPath);
    return { title: d.name, description: [d.address, 'Veja no AskouT'].filter(Boolean).join(' · '), image, about: d.description, index: !d.sample, ld: venueLd(d, image) };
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
  tags.push('<link rel="canonical" href="' + esc(url) + '" />');
  if (p.index === false) tags.push('<meta name="robots" content="noindex" />');
  if (p.ld && p.index !== false) tags.push('<script type="application/ld+json">' + JSON.stringify(p.ld).replace(/</g, '\\u003c') + '</script>');
  // A prévia padrão do index.html (título, descrição, og:*, twitter:*, robots) sai para não ficar repetida.
  const clean = html
    .replace(/\s*<meta (?:property="og:[^"]*"|name="(?:twitter:[^"]*|description|robots)")[^>]*>/gi, '')
    .replace(/<title>[\s\S]*?<\/title>/i, '<title>' + esc(p.title) + ' · AskouT</title>');
  // Texto da página para quem não roda JavaScript; o React substitui o conteúdo do #root ao montar.
  const body = '<main><h1>' + esc(p.title) + '</h1><p>' + esc(p.description) + '</p>' + (p.about ? '<p>' + esc(clip(p.about, 1500)) + '</p>' : '') +
    '<p><a href="https://askout-site.onrender.com/">Conheça o AskouT</a>: bares, eventos e amigos.</p></main>';
  return clean
    .replace(/<\/head>/i, tags.join('\n    ') + '\n  </head>')
    .replace(/<div id="root"><\/div>/i, '<div id="root">' + body + '</div>');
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
