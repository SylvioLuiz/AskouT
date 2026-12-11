import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const ROW = 44;

export interface WheelOption<T extends string> {
  id: T;
  label: string;
}

interface WheelPickerProps<T extends string> {
  options: readonly WheelOption<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}

/**
 * Roleta de seleção, igual à de horário do iPhone: a lista gira por baixo de uma faixa fixa e o item que para
 * dentro da faixa é o escolhido. Os vizinhos ficam mais apagados quanto mais longe da faixa.
 */
export function WheelPicker<T extends string>({ options, value, onChange, label }: WheelPickerProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const selected = Math.max(0, options.findIndex((o) => o.id === value));
  const [active, setActive] = useState(selected);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Abre já com o item escolhido na faixa.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = selected * ROW;
    // Só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(settle.current), []);

  function indexAt(): number {
    const top = ref.current?.scrollTop ?? 0;
    return Math.min(options.length - 1, Math.max(0, Math.round(top / ROW)));
  }

  function onScroll() {
    setActive(indexAt());
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const option = options[indexAt()];
      if (option) onChange(option.id);
    }, 90);
  }

  function goTo(index: number) {
    const next = Math.min(options.length - 1, Math.max(0, index));
    ref.current?.scrollTo({ top: next * ROW, behavior: 'smooth' });
  }

  return (
    <div className="roll">
      <div className="roll__band" aria-hidden="true" />
      <div
        ref={ref}
        className="roll__list"
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={`roll-${options[active]?.id ?? ''}`}
        onScroll={onScroll}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            goTo(active + 1);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            goTo(active - 1);
          }
        }}
      >
        {options.map((option, i) => (
          <div
            key={option.id}
            id={`roll-${option.id}`}
            role="option"
            aria-selected={i === active}
            className="roll__item"
            style={{ opacity: Math.max(0.25, 1 - Math.abs(i - active) * 0.3), transform: `scale(${Math.max(0.82, 1 - Math.abs(i - active) * 0.06)})` }}
            onClick={() => goTo(i)}
          >
            {option.label}
          </div>
        ))}
      </div>
    </div>
  );
}
