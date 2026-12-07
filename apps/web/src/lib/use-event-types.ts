import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../client.ts';
import { eventTypesVersion, KINDS, setEventTypes, subscribeEventTypes } from './event-types.ts';

let requested = false;

/** Busca os tipos de evento cadastrados pela gestão uma vez por abertura do app; se falhar, ficam os de origem. */
export function loadEventTypes(): void {
  if (requested) return;
  requested = true;
  api
    .eventTypes()
    .then((r) => setEventTypes(r.items))
    .catch(() => {
      requested = false;
    });
}

/** Os tipos ativos, para escolher. Redesenha a tela quando a lista da gestão chega. */
export function useEventTypes(): readonly { id: string; label: string }[] {
  useSyncExternalStore(subscribeEventTypes, eventTypesVersion);
  useEffect(loadEventTypes, []);
  return KINDS;
}
