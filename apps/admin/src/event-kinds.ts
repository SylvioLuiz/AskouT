import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api.ts';
import { EVENT_KIND_LABEL, EVENT_KIND_OPTIONS } from './labels.ts';
import type { EventType } from './types.ts';

/**
 * Tipos de evento do catálogo (página "Tipos de evento"). `EVENT_KIND_LABEL` e `EVENT_KIND_OPTIONS` (labels.ts) são
 * trocados no lugar quando a lista chega ou muda; telas que mostram tipos chamam `useEventKinds()` para redesenhar.
 */
let version = 0;
let requested = false;
const listeners = new Set<() => void>();

export function setEventKinds(items: readonly EventType[]): void {
  if (items.length === 0) return;
  for (const key of Object.keys(EVENT_KIND_LABEL)) delete EVENT_KIND_LABEL[key];
  for (const t of items) EVENT_KIND_LABEL[t.id] = t.label;
  EVENT_KIND_OPTIONS.splice(0, EVENT_KIND_OPTIONS.length, ...items.filter((t) => t.active).map((t) => ({ value: t.id, label: t.label })));
  version += 1;
  for (const l of listeners) l();
}

function load(): void {
  if (requested) return;
  requested = true;
  api.eventTypes().then(
    (r) => setEventKinds(r.items),
    () => {
      requested = false;
    },
  );
}

/** Opções para escolher o tipo de um evento: as ativas e, se o evento já tem um tipo desativado, ele também. */
export function eventKindOptionsFor(current: string | null | undefined): { value: string; label: string }[] {
  if (!current || EVENT_KIND_OPTIONS.some((o) => o.value === current)) return EVENT_KIND_OPTIONS;
  return [...EVENT_KIND_OPTIONS, { value: current, label: `${EVENT_KIND_LABEL[current] ?? current} (desativado)` }];
}

export function useEventKinds(): number {
  const v = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => version,
  );
  useEffect(load, []);
  return v;
}
