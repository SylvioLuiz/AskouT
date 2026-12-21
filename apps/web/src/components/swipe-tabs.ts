import { useRef } from 'react';
import type { TouchEvent } from 'react';
import { swipeTarget } from '../lib/swipe-tabs.ts';

/** Faixa da borda esquerda deixada para o gesto de voltar do sistema. */
const EDGE_PX = 24;

/**
 * Handlers de toque que trocam de aba ao deslizar para o lado: esquerda avança, direita volta.
 * Não rouba o gesto de carrosséis ou listas que já rolam na horizontal, nem o "voltar" da borda.
 */
export function useSwipeTabs<T>(tabs: readonly T[], current: T, onChange: (next: T) => void) {
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  return {
    onTouchStart(event: TouchEvent) {
      const touch = event.touches[0];
      const inScroller = event.target instanceof Element && scrollsSideways(event.target, event.currentTarget);
      start.current = event.touches.length === 1 && touch && touch.clientX > EDGE_PX && !inScroller ? { x: touch.clientX, y: touch.clientY } : undefined;
    },
    onTouchEnd(event: TouchEvent) {
      const from = start.current;
      const touch = event.changedTouches[0];
      start.current = undefined;
      if (!from || !touch) return;
      const next = swipeTarget(tabs, current, touch.clientX - from.x, touch.clientY - from.y);
      if (next !== undefined) onChange(next);
    },
    onTouchCancel() {
      start.current = undefined;
    },
  };
}

/** Diz se o toque começou dentro de algo que rola na horizontal (até o elemento do gesto). */
function scrollsSideways(target: Element, stop: Element): boolean {
  for (let el: Element | null = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
  }
  return false;
}
