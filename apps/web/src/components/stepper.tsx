import { useEffect, useRef } from 'react';
import { MinusIcon, PlusIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';

/**
 * Contador de "−  n  +" para quantidades pequenas (itens, sacos, acompanhantes).
 * Cada botão tem 44 px de alvo; o número fica no meio e é anunciado ao mudar.
 */
export function Stepper({ label, value, min = 0, max, onChange, disabled = false, hint }: { label: string; value: number; min?: number; max: number; onChange: (value: number) => void; disabled?: boolean; hint?: string }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  // O número novo entra na direção do toque: por baixo no +, por cima no −.
  const prev = useRef(value);
  const dir = value > prev.current ? ' stepper__value--up' : value < prev.current ? ' stepper__value--down' : '';
  useEffect(() => {
    prev.current = value;
  }, [value]);
  return (
    <div className="stepfield">
      <span className="stepfield__text">
        <span className="stepfield__label">{label}</span>
        {hint ? <span className="stepfield__hint">{hint}</span> : null}
      </span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" className="stepper__btn" aria-label={t('Menos')} disabled={disabled || value <= min} onClick={() => set(value - 1)}>
          <MinusIcon />
        </button>
        <output key={value} className={`stepper__value${dir}`} aria-live="polite">{value}</output>
        <button type="button" className="stepper__btn" aria-label={t('Mais')} disabled={disabled || value >= max} onClick={() => set(value + 1)}>
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}
