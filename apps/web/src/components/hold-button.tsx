import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { haptic } from '../lib/haptics.ts';
import { t } from '../lib/i18n/index.ts';

export const HOLD_MS = 1200;

/**
 * Segurar para confirmar: para ações sem volta. O fundo enche enquanto o dedo fica no botão;
 * soltar antes cancela. Teclado: segurar Enter ou Espaço. Leitor de tela (clique sem ponteiro) confirma direto.
 */
export function HoldButton({ children, onConfirm, busy = false, disabled = false, small = false }: { children: ReactNode; onConfirm: () => void; busy?: boolean; disabled?: boolean; small?: boolean }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const done = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function start() {
    if (disabled || busy || timer.current !== undefined) return;
    done.current = false;
    setHolding(true);
    haptic('tick');
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      done.current = true;
      setHolding(false);
      haptic('success');
      onConfirm();
    }, HOLD_MS);
  }
  function stop() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  }

  return (
    <button
      type="button"
      className={`holdbtn${holding ? ' holdbtn--holding' : ''}${small ? ' holdbtn--small' : ''}`}
      style={{ ['--hold-ms' as string]: `${HOLD_MS}ms` }}
      disabled={disabled || busy}
      aria-busy={busy}
      aria-describedby={undefined}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        start();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === 'Enter' || event.key === ' ') stop();
      }}
      onClick={(event) => {
        // Clique sem ponteiro nem teclado (leitor de tela, acesso por voz): não dá para segurar, confirma direto.
        if (event.detail === 0 && !done.current && timer.current === undefined && !holding) onConfirm();
      }}
    >
      <span className="holdbtn__fill" aria-hidden="true" />
      <span className="holdbtn__label">{busy ? t('Aguarde…') : holding ? t('Continue segurando…') : children}</span>
    </button>
  );
}
