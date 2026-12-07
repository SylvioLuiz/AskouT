import { useState } from 'react';
import { safeStorage } from './hints.ts';

/** Como a pessoa vai até o lugar do encontro: a pé ou de carro. A escolha fica guardada no aparelho. */
export type RouteMode = 'foot' | 'driving';
const KEY = 'askout.now.routeMode';

export function savedRouteMode(): RouteMode {
  return safeStorage()?.getItem(KEY) === 'driving' ? 'driving' : 'foot';
}

/** Modo da rota, igual no cartão do encontro e na página do encontro. */
export function useRouteMode(): [RouteMode, (mode: RouteMode) => void] {
  const [mode, setMode] = useState<RouteMode>(savedRouteMode);
  return [
    mode,
    (next) => {
      setMode(next);
      try {
        safeStorage()?.setItem(KEY, next);
      } catch {
        // sem armazenamento: vale só nesta tela
      }
    },
  ];
}
