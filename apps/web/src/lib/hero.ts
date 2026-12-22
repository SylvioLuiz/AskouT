/**
 * Abrir um post "como no Instagram": a foto tocada sai do lugar dela no feed e cresce até encaixar onde ela fica
 * na tela que abriu (a foto em tela cheia, a página do post ou a capa do evento), enquanto o resto da tela aparece.
 *
 * Funciona com uma cópia da foto (o "fantasma") presa por cima de tudo: ela parte do retângulo da foto tocada e voa
 * até o elemento marcado com `data-hero` igual à chave. Se a tela nova ainda está carregando, o fantasma já vai
 * andando para onde a foto deve ficar (no topo, na largura do conteúdo) e corrige o fim quando a foto aparece.
 * A foto de destino fica invisível durante o voo e aparece no lugar do fantasma quando ele pousa.
 *
 * Na volta é o caminho contrário: a capa do evento volta para o cartaz de onde saiu (em qualquer "voltar": a seta, o
 * botão do aparelho ou o gesto do navegador) e a foto em tela cheia volta para o lugar dela no post.
 */

import { centerInside, clipBehindBars, closestVisible, overlaps } from './hero-box.ts';
import type { Box } from './hero-box.ts';

const FLY_MS = 360;
/** Voltar é um pouco mais rápido que ir. */
const BACK_MS = 320;
const FIX_MS = 180;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** Quanto tempo espera a foto de destino aparecer (a página pode estar buscando o post). */
const WAIT_MS = 1000;
/** Antes de sair andando "às cegas", dá uns quadros para a tela nova desenhar (com cache ela já vem pronta). */
const GRACE_MS = 70;
/** Na volta o feed já está guardado: se o cartaz não aparecer logo, a capa some onde está. */
const BACK_WAIT_MS = 300;

interface Flight {
  key: string;
  source?: Element;
  ghost: HTMLImageElement;
  page: boolean;
  /** Volta para o cartaz do feed: de onde a pessoa tinha saído. */
  back?: Box;
  start: number;
  anim?: Animation;
  target?: HTMLElement;
  landed: boolean;
  raf: number;
}

let flight: Flight | undefined;

/** Eventos abertos por um cartaz: de que tela e de que lugar dela, para a capa saber voltar. */
const origins = new Map<string, { url: string; box: Box }>();
const here = () => window.location.pathname + window.location.search;

/** Chave da foto de um post: a mesma no feed, na foto em tela cheia e na página do post. */
export const heroImageKey = (imageId: string) => `img-${imageId}`;
/** Chave da capa de um evento (o post de evento abre a página do evento). */
export const heroEventKey = (eventId: string) => `ev-${eventId}`;

/** Toque ou clique simples (com Ctrl, Cmd ou o botão do meio o link abre em outra aba, sem animação). */
export function isPlainClick(event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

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

/** Cantos da foto como ela aparece: quando quem arredonda é o quadro em volta (do mesmo tamanho), valem os dele. */
function radiusOf(el: Element): string {
  const box = boxOf(el);
  for (let node: Element | null = el, i = 0; node && i < 5; node = node.parentElement, i++) {
    const b = boxOf(node);
    if (Math.abs(b.left - box.left) + Math.abs(b.top - box.top) + Math.abs(b.width - box.width) + Math.abs(b.height - box.height) > 4) break;
    const radius = getComputedStyle(node).borderRadius;
    if (radius && !/^0(px|%)?$/.test(radius)) return radius;
  }
  return '0px';
}

/** O pedaço da janela que sobra entre a barra de cima e a de baixo. */
function stage(): Box {
  const bar = (selector: string) => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r && r.height > 0 ? r : undefined;
  };
  const top = Math.max(0, bar('.topbar')?.bottom ?? 0);
  const bottom = Math.min(window.innerHeight, bar('.tabbar')?.top ?? window.innerHeight);
  return { left: 0, top, width: window.innerWidth, height: Math.max(0, bottom - top) };
}

const px = (b: Box) => ({ left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });

/** Onde a foto deve ficar enquanto a tela nova não chega: no topo do conteúdo, na largura dele, na proporção da foto. */
function guess(from: Box): Box {
  // Evento ainda carregando, no celular: a capa vai ficar onde está o esqueleto dela.
  const waiting = window.innerWidth < 900 ? document.querySelector('.skelhero') : null;
  if (waiting) return boxOf(waiting);
  const main = document.getElementById('conteudo');
  const area = main?.getBoundingClientRect();
  const width = area && area.width > 0 ? area.width : window.innerWidth;
  const left = area && area.width > 0 ? area.left : 0;
  const height = Math.min(width * (from.height / Math.max(1, from.width)), window.innerHeight * 0.6);
  const top = Math.max(0, area ? area.top : 0);
  return { left, top, width, height };
}

function findTarget(f: Flight): HTMLElement | undefined {
  if (f.back) {
    const cards = [...document.querySelectorAll<HTMLElement>(`[data-hero-card="${CSS.escape(f.key)}"]`)];
    return cards[closestVisible(cards.map(boxOf), f.back, stage())];
  }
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
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: f.target && !f.page ? 90 : 160, easing: 'ease-out' });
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
    const rest = f.back ? BACK_MS : f.anim ? Math.max(FIX_MS + 60, FLY_MS - waited + GRACE_MS) : FLY_MS;
    moveTo(f, boxOf(target), rest, () => land(f), radiusOf(target));
    return;
  }
  if (waited > (f.back ? BACK_WAIT_MS : WAIT_MS)) return finish(f);
  if (!f.back && !f.anim && waited > GRACE_MS) moveTo(f, guess(boxOf(f.ghost)), FLY_MS, undefined, '0px');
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
  if (page && source.hasAttribute('data-hero-card')) origins.set(key, { url: here(), box: from });
  takeOff({ key, source, page }, url, from, radiusOf(source));
}

/** Põe a cópia da foto por cima da tela e começa a procurar o destino. */
function takeOff(route: Pick<Flight, 'key' | 'source' | 'page' | 'back'>, url: string, from: Box, radius: string) {
  if (flight) finish(flight);
  const ghost = makeGhost(url, from, radius);
  if (route.page) ghost.classList.add('heroghost--page');
  document.documentElement.classList.add('hero-flying');
  if (route.page) document.documentElement.classList.add('hero-page');
  const f: Flight = { ...route, ghost, start: performance.now(), landed: false, raf: 0 };
  flight = f;
  // Na volta, um quadro a mais: o roteador devolve a rolagem do feed no próximo, e só depois o cartaz está no lugar.
  f.raf = requestAnimationFrame(() => (f.back ? (f.raf = requestAnimationFrame(() => watch(f))) : watch(f)));
}

function makeGhost(url: string, box: Box, radius: string): HTMLImageElement {
  const ghost = document.createElement('img');
  ghost.src = url;
  ghost.alt = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.referrerPolicy = 'no-referrer';
  ghost.className = 'heroghost';
  ghost.style.borderRadius = radius;
  Object.assign(ghost.style, px(box));
  document.body.appendChild(ghost);
  return ghost;
}

/** Voltou da página do evento para a tela de onde ela foi aberta: a capa volta para o cartaz. */
function flyBack() {
  if (reducedMotion() || typeof CSS === 'undefined' || !CSS.escape) return;
  // Ainda é a tela do evento (o "voltar" pode ter fechado só uma foto): o React troca de tela depois deste aviso.
  const cover = document.querySelector<HTMLElement>('.evhero__img[data-hero]');
  const key = cover?.dataset['hero'];
  const origin = key ? origins.get(key) : undefined;
  if (!cover || !key || !origin || origin.url !== here()) return;
  origins.delete(key);
  const url = sourceUrl(cover);
  const from = boxOf(cover);
  // Página rolada e capa fora da vista: não há o que voltar voando.
  if (!url || !overlaps(from, stage())) return;
  takeOff({ key, page: true, back: origin.box }, url, from, radiusOf(cover));
}
// Na captura, para rodar antes de o React desmontar a página do evento.
if (typeof window !== 'undefined') window.addEventListener('popstate', flyBack, { capture: true });

/**
 * Fechando a foto em tela cheia: ela volta para o lugar dela no post. Devolve quanto dura (ms), ou `undefined` quando a
 * foto não está à vista na tela de trás (aí quem chama fecha do jeito antigo).
 * Se a pessoa passou para outra foto, o carrossel do post vai junto.
 */
export function flyHome(image: HTMLImageElement, key: string): number | undefined {
  if (reducedMotion() || typeof CSS === 'undefined' || !CSS.escape) return undefined;
  const url = sourceUrl(image);
  const from = boxOf(image);
  if (!url || from.width < 2 || from.height < 2) return undefined;
  const area = stage();
  let home: HTMLElement | undefined;
  let to: Box | undefined;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-hero="${CSS.escape(key)}"]`)) {
    if (el === image || el.closest('.photoview')) continue;
    const frame = el.closest<HTMLElement>('.pcarousel') ?? el;
    if (!centerInside(boxOf(frame), area)) continue;
    const track = el.closest<HTMLElement>('.pcarousel__track');
    if (track && !centerInside(boxOf(el), boxOf(track))) track.scrollLeft += boxOf(el).left - boxOf(track).left;
    home = el;
    to = boxOf(el);
    break;
  }
  if (!home || !to) return undefined;
  if (flight) finish(flight);
  const place = home;
  const ghost = makeGhost(url, from, '0px');
  const end = { ...px(to), borderRadius: radiusOf(place), clipPath: clipBehindBars(to, area) };
  image.style.opacity = '0';
  place.style.opacity = '0';
  const anim = ghost.animate([{ ...px(from), borderRadius: '0px', clipPath: 'inset(0px 0px 0px 0px)' }, end], { duration: BACK_MS, easing: EASE, fill: 'forwards' });
  const done = () => {
    place.style.removeProperty('opacity');
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, easing: 'ease-out' }).onfinish = () => ghost.remove();
  };
  anim.onfinish = done;
  anim.oncancel = done;
  return BACK_MS;
}
