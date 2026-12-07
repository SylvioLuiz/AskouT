import { useSyncExternalStore } from 'react';

/** Quantos registros cada tabela da gestão mostra por página. Vale para todas e fica guardado neste navegador. */
export const PAGE_SIZES = [10, 25, 50, 100] as const;
const DEFAULT_SIZE = 25;
const KEY = 'askout.admin.pageSize';

let current = read();
const listeners = new Set<() => void>();

function read(): number {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_SIZE;
  } catch {
    return DEFAULT_SIZE;
  }
}

export function getPageSize(): number {
  return current;
}

export function setPageSize(size: number): void {
  if (!(PAGE_SIZES as readonly number[]).includes(size) || size === current) return;
  current = size;
  try {
    window.localStorage.setItem(KEY, String(size));
  } catch {
    // sem armazenamento: vale só até recarregar
  }
  listeners.forEach((l) => l());
}

export function usePageSize(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPageSize,
    () => DEFAULT_SIZE,
  );
}

/** Números das páginas que aparecem: a primeira, a última e as vizinhas da atual (com "…" no meio). */
export function pageWindow(current: number, pages: number, around = 2): (number | '…')[] {
  const keep = new Set<number>([1, pages]);
  for (let p = current - around; p <= current + around; p++) if (p >= 1 && p <= pages) keep.add(p);
  const out: (number | '…')[] = [];
  let prev = 0;
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - prev === 2) out.push(prev + 1);
    else if (p - prev > 2) out.push('…');
    out.push(p);
    prev = p;
  }
  return out;
}
