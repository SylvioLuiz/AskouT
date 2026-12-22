/**
 * Abas com sublinhado (.segtabs, .tabs): ao trocar de aba, o sublinhado desliza da aba antiga até a nova em vez de
 * saltar. Vale para todas as telas sem mexer em cada uma: observa aria-selected nas listas de abas e anima um
 * sublinhado temporário por cima (a aba nova só mostra o próprio sublinhado quando ele chega). Nada com
 * prefers-reduced-motion.
 */
const LISTS = '.segtabs[role="tablist"], .tabs[role="tablist"]';
const last = new WeakMap<Element, HTMLElement>();

function selectedIn(list: Element): HTMLElement | undefined {
  return list.querySelector<HTMLElement>(':scope > [role="tab"][aria-selected="true"]') ?? undefined;
}

function slide(list: HTMLElement, from: HTMLElement, to: HTMLElement): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (!from.isConnected || from.parentElement !== list || from.offsetWidth === 0 || to.offsetWidth === 0) return;
  if (getComputedStyle(list).position === 'static') list.style.position = 'relative';
  const bar = document.createElement('span');
  bar.className = 'tabslide';
  bar.setAttribute('aria-hidden', 'true');
  const top = to.offsetTop + to.offsetHeight - 3;
  bar.style.top = `${top}px`;
  list.appendChild(bar);
  to.classList.add('is-sliding');
  const move = bar.animate(
    [
      { left: `${from.offsetLeft}px`, width: `${from.offsetWidth}px` },
      { left: `${to.offsetLeft}px`, width: `${to.offsetWidth}px` },
    ],
    { duration: 280, easing: 'cubic-bezier(0.34, 1.2, 0.64, 1)', fill: 'forwards' },
  );
  const done = () => {
    bar.remove();
    to.classList.remove('is-sliding');
  };
  move.onfinish = done;
  move.oncancel = done;
}

export function installTabSlide(root: Document = document): void {
  if (typeof MutationObserver === 'undefined' || typeof Element.prototype.animate !== 'function') return;
  const scan = () => root.querySelectorAll(LISTS).forEach((list) => {
    const now = selectedIn(list);
    if (now) last.set(list, now);
  });
  scan();
  new MutationObserver((records) => {
    let added = false;
    for (const record of records) {
      const tab = record.target as HTMLElement;
      if (record.type === 'childList') {
        added = true;
        continue;
      }
      if (tab.getAttribute('aria-selected') !== 'true') continue;
      const list = tab.parentElement;
      if (!list || !list.matches(LISTS)) continue;
      const before = last.get(list);
      last.set(list, tab);
      if (before && before !== tab) slide(list, before, tab);
    }
    // Lista de abas nova na tela (troca de página): só guarda qual está marcada, sem animar.
    if (added) scan();
  }).observe(root.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
}
