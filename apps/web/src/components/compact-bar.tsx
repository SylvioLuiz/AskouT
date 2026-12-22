import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeftIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';

/**
 * Barra fina que aparece no topo quando a capa da página sai da tela, com o voltar, o título e uma ação à direita.
 * Vai logo depois da capa: um marcador invisível avisa quando ela passou do topo. No computador fica escondida (CSS).
 */
export function CompactBar({ title, onBack, action }: { title: string; onBack: () => void; action?: ReactNode }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = mark.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) => setOn(entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.top < 0));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <span ref={mark} className="evhero__end" aria-hidden="true" />
      <div className={`evbar${on ? ' evbar--on' : ''}`} aria-hidden={!on} inert={!on}>
        <button type="button" className="evbar__btn" onClick={onBack} aria-label={t('Voltar')}>
          <ChevronLeftIcon />
        </button>
        <span className="evbar__title">{title}</span>
        {action ?? <span className="evbar__btn" aria-hidden="true" />}
      </div>
    </>
  );
}
