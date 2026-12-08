import { useSyncExternalStore } from 'react';

/** Largura a partir da qual a tela ganha colunas laterais (abaixo disso, tudo continua empilhado como no celular). */
export const DESKTOP_WIDE_QUERY = '(min-width: 1100px)';

function subscribe(query: string, onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const list = window.matchMedia(query);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** Verdadeiro quando a janela é de computador larga o bastante para as colunas laterais. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => subscribe(query, onChange),
    () => matches(query),
    () => false,
  );
}

export function useWideDesktop(): boolean {
  return useMediaQuery(DESKTOP_WIDE_QUERY);
}

/** Quantas colunas a grade de cartões do perfil usa: 2 no celular, 3 no computador e 4 no computador largo. */
export function useProfileColumns(): number {
  const desktop = useMediaQuery('(min-width: 900px)');
  const wide = useMediaQuery(DESKTOP_WIDE_QUERY);
  return wide ? 4 : desktop ? 3 : 2;
}

/** Reparte os cartões em colunas, um por vez da esquerda para a direita (a ordem de leitura continua a mesma). */
export function splitColumns<T>(items: readonly T[], count: number): T[][] {
  return Array.from({ length: count }, (_, column) => items.filter((_, i) => i % count === column));
}
