/**
 * Abrir um post "como no Instagram": a foto tocada sai do lugar dela no feed e cresce até encaixar onde ela fica
 * na tela que abriu (a foto em tela cheia, a página do post ou a capa do evento), enquanto o resto da tela aparece.
 *
 * Funciona com uma cópia da foto (o "fantasma") presa por cima de tudo: ela parte do retângulo da foto tocada e voa
 * até o elemento marcado com `data-hero` igual à chave. Se a tela nova ainda está carregando, o fantasma já vai
 * andando para onde a foto deve ficar (no topo, na largura do conteúdo) e corrige o fim quando a foto aparece.
 * A foto de destino fica invisível durante o voo e aparece no lugar do fantasma quando ele pousa.
 */

const FLY_MS = 360;
const FIX_MS = 180;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** Quanto tempo espera a foto de destino aparecer (a página pode estar buscando o post). */
const WAIT_MS = 1000;
/** Antes de sair andando "às cegas", dá uns quadros para a tela nova desenhar (com cache ela já vem pronta). */
const GRACE_MS = 70;

type Box = { left: number; top: number; width: number; height: number };

interface Flight {
  key: string;
  source: Element;
  ghost: HTMLImageElement;
  page: boolean;
  start: number;
  anim?: Animation;
  target?: HTMLElement;
  landed: boolean;
  raf: number;
}

let flight: Flight | undefined;

/** Chave da foto de um post: a mesma no feed, na foto em tela cheia e na página do post. */
export const heroImageKey = (imageId: string) => `img-${imageId}`;
/** Chave da capa de um evento (o post de evento abre a página do evento). */
export const heroEventKey = (eventId: string) => `ev-${eventId}`;

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function sourceUrl(el: Element): string | undefined {
  if (el instanceof HTMLImageElement) return el.currentSrc || el.src || undefined;
  if (el instanceof HTMLVideoElement) return el.poster || undefined;
  return undefined;
}

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });

/** Onde a foto deve ficar enquanto a tela nova não chega: no topo do conteúdo, na largura dele, na proporção da foto. */
function guess(from: Box): Box {
  const main = document.getElementById('conteudo');
  const area = main?.getBoundingClientRect();
  const width = area && area.width > 0 ? area.width : window.innerWidth;
  const left = area && area.width > 0 ? area.left : 0;
  const height = Math.min(width * (from.height / Math.max(1, from.width)), window.innerHeight * 0.6);
  const top = Math.max(0, area ? area.top : 0);
  return { left, top, width, height };
}

function findTarget(f: Flight): HTMLElement | undefined {
  const all = document.querySelectorAll<HTMLElement>(`[data-hero="${CSS.escape(f.key)}"]`);
  // A última na ordem do documento é a da tela que acabou de abrir (a foto em tela cheia vem no fim do <body>).
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i]!;
    if (el === f.source || !el.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) return el;
  }
  return undefined;
}

function moveTo(f: Flight, to: Box, ms: number, done?: () => void, radius?: string) {
  const now = boxOf(f.ghost);
  const fromRadius = getComputedStyle(f.ghost).borderRadius;
  const toRadius = radius ?? fromRadius;
  f.anim?.cancel();
  Object.assign(f.ghost.style, px(to), { borderRadius: toRadius });
  f.anim = f.ghost.animate([{ ...px(now), borderRadius: fromRadius }, { ...px(to), borderRadius: toRadius }], { duration: ms, easing: EASE });
  f.anim.onfinish = () => done?.();
}

function finish(f: Flight) {
  if (flight !== f) return;
  flight = undefined;
  cancelAnimationFrame(f.raf);
  document.documentElement.classList.remove('hero-flying', 'hero-page');
  if (f.target) f.target.style.removeProperty('opacity');
  const ghost = f.ghost;
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: f.target ? 90 : 160, easing: 'ease-out' });
  fade.onfinish = () => ghost.remove();
}

function land(f: Flight) {
  if (!f.target || flight !== f) return finish(f);
  // A tela pode ter se acomodado durante o voo (a foto carregou, o cabeçalho apareceu): acerta o último pedaço.
  const want = boxOf(f.target);
  const at = boxOf(f.ghost);
  const off = Math.abs(want.left - at.left) + Math.abs(want.top - at.top) + Math.abs(want.width - at.width) + Math.abs(want.height - at.height);
  if (off > 2 && !f.landed) {
    f.landed = true;
    moveTo(f, want, FIX_MS, () => finish(f));
    return;
  }
  finish(f);
}

function watch(f: Flight) {
  if (flight !== f) return;
  const waited = performance.now() - f.start;
  const target = findTarget(f);
  if (target) {
    f.target = target;
    target.style.opacity = '0';
    // O que falta do voo, a partir de onde o fantasma está agora.
    const rest = f.anim ? Math.max(FIX_MS + 60, FLY_MS - waited + GRACE_MS) : FLY_MS;
    moveTo(f, boxOf(target), rest, () => land(f), getComputedStyle(target).borderRadius);
    return;
  }
  if (waited > WAIT_MS) return finish(f);
  if (!f.anim && waited > GRACE_MS) moveTo(f, guess(boxOf(f.ghost)), FLY_MS, undefined, '0px');
  f.raf = requestAnimationFrame(() => watch(f));
}

/**
 * Começa a abertura a partir da foto tocada. Chame logo antes de abrir a tela (navegar ou mostrar a foto em tela cheia).
 * `page`: abre outra página (o resto dela entra com um fade enquanto a foto voa); sem ele, abre por cima (a foto em tela cheia).
 */
export function launchHero(source: Element | null | undefined, key: string, { page = false }: { page?: boolean } = {}): void {
  if (!source || reducedMotion() || typeof Element.prototype.animate !== 'function' || typeof CSS === 'undefined' || !CSS.escape) return;
  const url = sourceUrl(source);
  if (!url) return;
  const from = boxOf(source);
  if (from.width < 2 || from.height < 2 || from.top + from.height < 0 || from.top > window.innerHeight) return;
  if (flight) finish(flight);
  const ghost = document.createElement('img');
  ghost.src = url;
  ghost.alt = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.referrerPolicy = 'no-referrer';
  ghost.className = 'heroghost';
  ghost.style.borderRadius = getComputedStyle(source).borderRadius;
  Object.assign(ghost.style, px(from));
  document.body.appendChild(ghost);
  document.documentElement.classList.add('hero-flying');
  if (page) document.documentElement.classList.add('hero-page');
  const f: Flight = { key, source, ghost, page, start: performance.now(), landed: false, raf: 0 };
  flight = f;
  f.raf = requestAnimationFrame(() => watch(f));
}
