import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Lista que muda de ordem (conversa que recebeu mensagem, item comprado que desce): cada filho com `data-flip`
 * desliza da posição antiga para a nova (técnica FLIP: mede, inverte com transform, solta). Só transform, e nada
 * com prefers-reduced-motion. Itens novos ou que saíram não animam aqui. As posições são medidas a cada render, mas
 * só animam quando `order` muda (filtro ou aba trocando não deslizam nada).
 */
export function useFlip(list: RefObject<HTMLElement | null>, order: string, ms = 420): void {
  const last = useRef(new Map<string, number>());
  const lastOrder = useRef(order);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const items = Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-flip]'));
    const now = new Map(items.map((el) => [el.dataset.flip ?? '', el.offsetTop]));
    const before = last.current;
    last.current = now;
    const changed = lastOrder.current !== order;
    lastOrder.current = order;
    if (!changed || before.size === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (const el of items) {
      const was = before.get(el.dataset.flip ?? '');
      const is = now.get(el.dataset.flip ?? '');
      if (was === undefined || is === undefined || was === is) continue;
      el.animate([{ transform: `translateY(${was - is}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
  });
}
