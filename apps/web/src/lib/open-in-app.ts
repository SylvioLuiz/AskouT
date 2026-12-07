import { ANDROID_PACKAGE, APP_STORE_DEFAULT, PLAY_STORE_DEFAULT } from './store-links.ts';

/**
 * "Abrir no app" e "Baixe o app" no site aberto pelo navegador do celular.
 *
 * Com o app instalado, um link do AskouT tocado em outro app (WhatsApp, Instagram, e-mail) já abre o app direto
 * (Universal Link no iPhone, App Link no Android). Este arquivo cobre quem caiu no site mesmo assim: digitou o
 * endereço, abriu num navegador embutido, ou navegou dentro do site. O navegador não diz se o app está instalado,
 * exceto o Chrome do Android (getInstalledRelatedApps); no iPhone o Safari mostra a faixa da Apple ("Abrir" ou
 * "Obter") pela meta `apple-itunes-app` do index.html.
 */

export type MobilePlatform = 'ios' | 'android' | 'other';

/** iPad em "modo computador" se diz Macintosh, mas tem toque. */
export function mobilePlatform(userAgent: string, maxTouchPoints = 0): MobilePlatform {
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  return 'other';
}

/**
 * Safari de verdade no iPhone (onde aparece a faixa da Apple). Chrome, Firefox, Edge, o app do Google e os navegadores
 * embutidos (Instagram, Facebook, TikTok, LinkedIn…) não mostram a faixa: neles o site oferece o próprio aviso.
 */
export function isIosSafari(userAgent: string): boolean {
  if (!/safari/i.test(userAgent)) return false;
  return !/crios|fxios|edgios|opios|opt\/|gsa\/|yabrowser|duckduckgo|instagram|fban|fbav|fb_iab|tiktok|musical_ly|bytedance|linkedin|twitter|line\/|snapchat|pinterest|wv\)/i.test(userAgent);
}

/** Mesma lista do apps/mobile/src/deep-link.ts, do apple-app-site-association e do AndroidManifest. */
const SHARED = /^\/(eventos|bares|locais|u|posts|checkin|planejar|albuns)(\/[A-Za-z0-9._:~%-]{1,128}){1,4}$/;
const MATCH = /^\/now\/encontro\/[A-Za-z0-9-]{1,64}$/;

/** Tela que existe no app e vale oferecer "Abrir no app" (evento, local, perfil, publicação…). */
export function isAppLinkPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path.split('/').some((seg) => /^(\.|%2e)+$/i.test(seg))) return false;
  return SHARED.test(path) || MATCH.test(path);
}

/**
 * Evento e local: o link não abre mais o app sozinho (ficaram fora do App Link / Universal Link). O site pergunta antes:
 * "Abrir no app" ou "Continuar no navegador".
 */
const ASK_FIRST = /^\/(eventos|bares|locais)\//;
export function isAskFirstPath(pathname: string): boolean {
  return isAppLinkPath(pathname) && ASK_FIRST.test(pathname);
}

/**
 * Android: o `intent://` abre o app instalado na mesma tela (br.com.askout://caminho) e, sem o app, o Chrome segue
 * para o Google Play.
 */
export function androidIntentUrl(pathAndQuery: string, fallback = PLAY_STORE_DEFAULT): string {
  const rest = pathAndQuery.replace(/^\/+/, '');
  return `intent://${rest}#Intent;scheme=br.com.askout;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

/** iPhone fora do Safari: o esquema do app abre a mesma tela (deep-link.ts aceita `br.com.askout://caminho`). */
export function iosSchemeUrl(pathAndQuery: string): string {
  return `br.com.askout://${pathAndQuery.replace(/^\/+/, '')}`;
}

export function storeUrl(platform: MobilePlatform): string {
  return platform === 'ios' ? APP_STORE_DEFAULT : PLAY_STORE_DEFAULT;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const OPEN_DISMISSED = 'askout.openInApp.dismissedAt';
const INSTALL_DISMISSED = 'askout.installApp.dismissedAt';
const BROWSING = 'askout.installApp.browsing';
const STAY_IN_BROWSER = 'askout.openInApp.stayInBrowser';

/** Fechou o "Abrir no app": volta depois de 1 dia. */
export const OPEN_SNOOZE_MS = 24 * 60 * 60 * 1000;
/** Fechou o "Baixe o app": volta depois de 7 dias. */
export const INSTALL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
/** Sugere instalar depois de navegar um pouco: 3 telas e 40 segundos na mesma visita. */
export const INSTALL_AFTER_VIEWS = 3;
export const INSTALL_AFTER_MS = 40 * 1000;

function readNumber(storage: Store | undefined, key: string): number | undefined {
  try {
    const n = Number(storage?.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

function write(storage: Store | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // sem armazenamento: o aviso só volta na próxima tela
  }
}

function snoozed(storage: Store | undefined, key: string, ms: number, now: number): boolean {
  const at = readNumber(storage, key);
  return at !== undefined && now - at < ms;
}

export function openSnoozed(storage: Store | undefined, now: number): boolean {
  return snoozed(storage, OPEN_DISMISSED, OPEN_SNOOZE_MS, now);
}
export function snoozeOpen(storage: Store | undefined, now: number): void {
  write(storage, OPEN_DISMISSED, String(now));
}
/** "Continuar no navegador": não pergunta de novo nesta aba (sessionStorage). Um link novo, em outra aba, pergunta. */
export function stayingInBrowser(storage: Store | undefined): boolean {
  try {
    return storage?.getItem(STAY_IN_BROWSER) === '1';
  } catch {
    return false;
  }
}
export function stayInBrowser(storage: Store | undefined): void {
  write(storage, STAY_IN_BROWSER, '1');
}
export function installSnoozed(storage: Store | undefined, now: number): boolean {
  return snoozed(storage, INSTALL_DISMISSED, INSTALL_SNOOZE_MS, now);
}
export function snoozeInstall(storage: Store | undefined, now: number): void {
  write(storage, INSTALL_DISMISSED, String(now));
}

export interface Browsing {
  startedAt: number;
  views: number;
}

/** Conta uma tela vista nesta visita (sessionStorage: some ao fechar a aba). */
export function countView(storage: Store | undefined, now: number): Browsing {
  let current: Browsing = { startedAt: now, views: 0 };
  try {
    const raw = JSON.parse(storage?.getItem(BROWSING) ?? 'null') as Partial<Browsing> | null;
    if (raw && typeof raw.startedAt === 'number' && typeof raw.views === 'number') current = { startedAt: raw.startedAt, views: raw.views };
  } catch {
    // começa de novo
  }
  const next = { startedAt: current.startedAt, views: current.views + 1 };
  write(storage, BROWSING, JSON.stringify(next));
  return next;
}

/** Quanto falta (ms) para sugerir o app; 0 = já; undefined = ainda faltam telas. */
export function installDueIn(browsing: Browsing, now: number): number | undefined {
  if (browsing.views < INSTALL_AFTER_VIEWS) return undefined;
  return Math.max(0, browsing.startedAt + INSTALL_AFTER_MS - now);
}

/**
 * Chrome do Android: o app está instalado? `undefined` quando o navegador não sabe responder (outros navegadores, ou
 * um build do app sem a ligação com o site).
 */
export async function androidAppInstalled(nav: unknown): Promise<boolean | undefined> {
  const fn = (nav as { getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; id?: string }>> } | undefined)?.getInstalledRelatedApps;
  if (typeof fn !== 'function') return undefined;
  try {
    const apps = await fn.call(nav);
    return apps.some((a) => a.platform === 'play' && a.id === ANDROID_PACKAGE);
  } catch {
    return undefined;
  }
}

/** Faixa da Apple no Safari: o "Abrir" leva ao app na tela que a pessoa está vendo. */
export function syncAppleBanner(doc: Document, url: string): void {
  const meta = doc.querySelector('meta[name="apple-itunes-app"]');
  if (!meta) return;
  const id = /app-id=(\d+)/.exec(meta.getAttribute('content') ?? '')?.[1];
  if (id) meta.setAttribute('content', `app-id=${id}, app-argument=${url}`);
}
