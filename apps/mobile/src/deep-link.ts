/**
 * Links que abrem o app: `br.com.askout://…` (volta do login da Google Agenda / Outlook no navegador; convite pelo
 * `intent://` do Android) e `https://askout.com.br/…` (Universal Link do iPhone / App Link do Android).
 * Só caminhos conhecidos viram rota do app; o resto é ignorado.
 */
const ALLOWED = new Set(['/agenda']);
/** Convite: `/convite/usuario` (o app leva ao cadastro ou ao perfil de quem convidou). */
const INVITE = /^\/convite\/[a-z0-9._]{3,30}$/i;
/** Encontro do NOW: tocar na Live Activity da chegada no iPhone (`br.com.askout://now/encontro/<id>`). */
const MATCH = /^\/now\/encontro\/[A-Za-z0-9-]{1,64}$/;
/** Widgets da tela inicial e da tela bloqueada: o NOW, Conversas (ou uma conversa) e a página do evento. */
const WIDGET = /^\/(now|conversas(?:\/[A-Za-z0-9-]{1,64})?|eventos\/[A-Za-z0-9:_-]{1,128})$/;
/** Widget "Encontro ativo" sem encontro: abrir o NOW no botão de ligar ou no "Perguntar se está livre". */
const NOW_INTENTS = new Set(['ligar', 'convidar']);
const WEB_HOSTS = new Set(['askout.com.br', 'www.askout.com.br']);
/**
 * Links compartilhados do site (evento, local, perfil, publicação, check-in, votação de data, álbum): abrem a
 * mesma tela no app. A lista é a mesma do apple-app-site-association e do AndroidManifest; o site usa a mesma em
 * apps/web/src/lib/open-in-app.ts para oferecer "Abrir no app".
 */
const SHARED = /^\/(eventos|bares|locais|u|posts|checkin|planejar|albuns)(\/[A-Za-z0-9._:~%-]{1,128}){1,4}$/;

export function deepLinkPath(url: string): string | undefined {
  let rawPath: string;
  let query: string;
  const custom = /^br\.com\.askout:\/\/([^?#]*)(\?[^#]*)?/.exec(url);
  if (custom) {
    rawPath = custom[1] ?? '';
    query = custom[2] ?? '';
  } else {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    if (parsed.protocol !== 'https:' || !WEB_HOSTS.has(parsed.hostname)) return undefined;
    rawPath = parsed.pathname;
    query = parsed.search;
  }
  const path = `/${rawPath.replace(/^\/+|\/+$/g, '')}`;
  if (path === '/now') {
    const intent = new URLSearchParams(query).get('abrir');
    return intent && NOW_INTENTS.has(intent) ? `/now?abrir=${intent}` : path;
  }
  if (INVITE.test(path) || MATCH.test(path) || WIDGET.test(path)) return path;
  // As telas leem a query como no site (ex.: `?codigo=` do check-in pelo QR).
  // Sem `.` ou `..` como trecho do caminho: no link br.com.askout:// o navegador não normaliza.
  if (SHARED.test(path) && !path.split('/').some((seg) => /^(\.|%2e)+$/i.test(seg))) return path + (query.length <= 512 ? query : '');
  if (!ALLOWED.has(path)) return undefined;
  return path + query;
}

