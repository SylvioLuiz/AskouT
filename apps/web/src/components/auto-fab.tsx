import { useEffect, useState } from 'react';
import { PlusIcon } from './icons.tsx';

/** Quanto tempo o texto do botão fica escrito depois que a tela abre ou a rolagem para. */
const FAB_WIDE_MS = 2200;

/** "+ texto" ao abrir a tela e enquanto a pessoa rola; parado, encolhe para um "+" redondo que não tapa o conteúdo. */
export function AutoFab({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    let timer = window.setTimeout(() => setWide(false), FAB_WIDE_MS);
    function onScroll() {
      setWide(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setWide(false), FAB_WIDE_MS);
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, []);
  return (
    <button type="button" className={`fab fab--auto${wide ? '' : ' fab--mini'}${className ? ` ${className}` : ''}`} onClick={onClick} aria-label={label}>
      <PlusIcon />
      <span className="fab__label" aria-hidden="true">{label}</span>
    </button>
  );
}
