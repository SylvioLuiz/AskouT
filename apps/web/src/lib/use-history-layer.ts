import { useEffect, useRef } from 'react';
import { rememberScroll } from '../router.tsx';

/**
 * Camada por cima da tela (menu, prévia) com entrada própria no histórico: o "voltar" do celular, o gesto de voltar
 * e o do navegador fecham a camada em vez de sair da tela de trás. Fechando pelo app (toque fora, Esc, uma opção),
 * a entrada sai do histórico. Enquanto `active` fica ligado, trocar de camada (menu → prévia) usa a mesma entrada.
 */
export function useHistoryLayer(name: string, active: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const onEntry = () => (window.history.state as Record<string, unknown> | null)?.[name] === true;
    rememberScroll();
    if (!onEntry()) {
      const state = (window.history.state as Record<string, unknown> | null) ?? {};
      const idx = typeof state.askoutIdx === 'number' ? state.askoutIdx : 0;
      window.history.pushState({ askoutIdx: idx + 1, [name]: true }, '');
    }
    let closedByBack = false;
    const onPop = () => {
      if (onEntry()) return;
      closedByBack = true;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (closedByBack) return;
      // Fechou pelo app: tira a entrada da camada, para o próximo "voltar" sair da tela de verdade.
      window.setTimeout(() => {
        if (onEntry()) window.history.back();
      }, 0);
    };
  }, [name, active]);
}

/** Sai de uma camada para outra tela: troca a entrada da camada pela tela nova (o "voltar" de lá cai na tela de trás). */
export function navigateFromLayer(name: string, to: string, navigate: (to: string, options?: { replace?: boolean }) => void): void {
  const onEntry = (window.history.state as Record<string, unknown> | null)?.[name] === true;
  navigate(to, onEntry ? { replace: true } : {});
}
