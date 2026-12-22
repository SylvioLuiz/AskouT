/** Algo deu errado aqui: o elemento balança de lado duas vezes (300 ms). Nada com prefers-reduced-motion. */
export function shake(el: Element | null | undefined): void {
  if (!el || typeof el.animate !== 'function') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  el.animate(
    [{ transform: 'none' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
    { duration: 320, easing: 'ease' },
  );
}

let lastScroll = 0;

/**
 * Leva o campo com erro para a tela se ele estiver fora dela. Vários campos com erro ao mesmo tempo: fica o primeiro
 * que pediu (o de cima, porque os efeitos rodam na ordem da página).
 */
export function revealError(el: Element | null | undefined): void {
  if (!el) return;
  const now = performance.now();
  if (now - lastScroll < 400) return;
  const box = el.getBoundingClientRect();
  if (box.top >= 0 && box.bottom <= window.innerHeight) return;
  lastScroll = now;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
}
