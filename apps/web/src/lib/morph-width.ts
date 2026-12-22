import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Botão que troca de texto ("Seguir" → "Seguindo"): o primeiro filho de `box` muda de largura suavemente quando
 * `state` muda, em vez de pular e empurrar os vizinhos. Nada com prefers-reduced-motion.
 */
export function useWidthMorph(box: RefObject<HTMLElement | null>, state: string, ms = 260): void {
  const last = useRef<{ state: string; width: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const el = box.current?.firstElementChild as HTMLElement | null | undefined;
    if (!el) return;
    const width = el.getBoundingClientRect().width;
    const before = last.current;
    last.current = { state, width };
    if (!before || before.state === state || Math.abs(before.width - width) < 1) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof el.animate !== 'function') return;
    el.animate([{ width: `${before.width}px`, overflow: 'hidden' }, { width: `${width}px`, overflow: 'hidden' }], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  });
}
