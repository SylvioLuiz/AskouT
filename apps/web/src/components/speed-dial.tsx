import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PlusIcon } from './icons.tsx';
import { haptic } from '../lib/haptics.ts';

export interface SpeedDialAction {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}

/** Flutuante com menu: um "+" que abre atalhos com rótulo em cima dele. Toque fora ou Esc fecha. */
export function SpeedDial({ label, actions }: { label: string; actions: readonly SpeedDialAction[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <>
      {open ? <div className="dial__scrim" aria-hidden="true" /> : null}
      <div className={`dial${open ? ' dial--open' : ''}`} ref={wrap}>
        {open ? (
          <ul className="dial__menu" role="menu" aria-label={label}>
            {actions.map((a) => (
              <li key={a.key} role="none">
                <button
                  type="button"
                  role="menuitem"
                  className="dial__item"
                  onClick={() => {
                    setOpen(false);
                    a.onClick();
                  }}
                >
                  <span className="dial__label">{a.label}</span>
                  <span className="dial__icon" aria-hidden="true">{a.icon}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          className="dial__main"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => {
            haptic('tap');
            setOpen((v) => !v);
          }}
        >
          <PlusIcon />
        </button>
      </div>
    </>
  );
}
