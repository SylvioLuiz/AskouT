import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { TrashIcon } from './icons.tsx';
import { SLOP } from '../lib/swipe.ts';
import { haptic } from '../lib/haptics.ts';

/** Largura do botão vermelho que aparece atrás da linha. */
export const SWIPE_ACTION_WIDTH = 88;

/** Quanto a linha anda para a esquerda com o dedo em `dx` (negativo = esquerda), partindo de `start` (0 ou aberta). */
export function swipeDeleteOffset(start: number, dx: number): number {
  const raw = start - dx;
  if (raw <= 0) return 0;
  // Depois do botão, endurece (borracha), como no iOS.
  if (raw <= SWIPE_ACTION_WIDTH) return raw;
  return SWIPE_ACTION_WIDTH + (raw - SWIPE_ACTION_WIDTH) * 0.25;
}

/** Soltou: fica aberta se passou da metade do botão. */
export function swipeDeleteOpens(offset: number): boolean {
  return offset >= SWIPE_ACTION_WIDTH / 2;
}

/**
 * Linha que, arrastada para a esquerda, mostra o botão vermelho de excluir (como no Mail e no WhatsApp). Soltar depois
 * da metade deixa aberta; tocar na linha aberta fecha (sem abrir o item). Só uma aberta por vez: quem usa guarda qual.
 */
export function SwipeToDelete({ open, onOpenChange, onDelete, label, icon, tone = 'danger', children }: { open: boolean; onOpenChange: (open: boolean) => void; onDelete: () => void; label: string; /** Ícone do botão (padrão: lixeira). */ icon?: ReactNode; /** `neutral` para ações que não apagam, como arquivar. */ tone?: 'danger' | 'neutral'; children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ pointer: number; x: number; y: number; start: number; offset: number; mode: 'unknown' | 'swipe' | 'scroll' } | undefined>(undefined);
  const swallowClick = useRef(false);

  function paint(offset: number, animate: boolean) {
    const row = rowRef.current;
    if (!row) return;
    row.style.transition = animate ? 'transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    row.style.transform = offset === 0 ? '' : `translateX(${-offset}px)`;
  }

  useEffect(() => {
    paint(open ? SWIPE_ACTION_WIDTH : 0, true);
  }, [open]);

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const start = open ? SWIPE_ACTION_WIDTH : 0;
    gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start, offset: start, mode: 'unknown' };
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId || g.mode === 'scroll') return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (g.mode === 'unknown') {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (Math.abs(dx) > Math.abs(dy) && (dx < 0 || g.start > 0)) {
        g.mode = 'swipe';
        event.currentTarget.setPointerCapture(event.pointerId);
      } else {
        g.mode = 'scroll';
        return;
      }
    }
    const offset = swipeDeleteOffset(g.start, dx + (dx < 0 ? SLOP : -SLOP));
    if (swipeDeleteOpens(offset) !== swipeDeleteOpens(g.offset)) haptic('tick');
    g.offset = offset;
    paint(offset, false);
  }

  function up(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    gesture.current = undefined;
    if (g.mode === 'swipe') {
      swallowClick.current = true;
      const next = !cancelled && swipeDeleteOpens(g.offset);
      paint(next ? SWIPE_ACTION_WIDTH : 0, true);
      if (next !== open) onOpenChange(next);
      return;
    }
    // Toque na linha aberta: só fecha.
    if (g.mode === 'unknown' && open) {
      swallowClick.current = true;
      onOpenChange(false);
    }
  }

  function click(event: ReactMouseEvent<HTMLDivElement>) {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className={`swipedel${tone === 'neutral' ? ' swipedel--neutral' : ''}${open ? ' is-open' : ''}`}>
      <button type="button" className="swipedel__action" tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={onDelete}>
        {icon ?? <TrashIcon />}
        <span>{label}</span>
      </button>
      <div
        ref={rowRef}
        className="swipedel__row"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={(e) => up(e, false)}
        onPointerCancel={(e) => up(e, true)}
        onClickCapture={click}
        onDragStart={(e) => e.preventDefault()}
      >
        {children}
      </div>
    </div>
  );
}
