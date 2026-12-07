import { t } from './i18n/index.ts';
import type { EventKind } from './types.ts';

/**
 * Os tipos de evento ("Show", "Festa"...). A lista vem da API (a gestão cadastra em "Tipos de evento");
 * `DEFAULT_TYPES` é a de origem: vale até a API responder e se ela não responder. A ordem é a das telas.
 * `EVENT_TYPES` (todos, com os desativados) e `KINDS` (só os ativos, para escolher) são listas vivas, trocadas no lugar
 * por `setEventTypes`; telas que desenham a lista usam `useEventTypes()` para redesenhar quando ela chegar.
 */
export interface EventTypeDefinition {
  id: EventKind;
  label: string;
  /** Chave do desenho em event-type-icons.ts. */
  icon: string;
  /** Desativado pela gestão: não aparece para escolher, mas os eventos que já têm o tipo continuam com nome e ícone. */
  active: boolean;
}

/** Os tipos de origem (os mesmos de DEFAULT_EVENT_TYPES na API). Os textos passam pelo t() para a tradução achar. */
const DEFAULT_TYPES: readonly EventTypeDefinition[] = [
  { id: 'DIGITAL', label: 'Digital', icon: 'monitor', active: true },
  { id: 'SHOW', label: 'Show', icon: 'music', active: true },
  { id: 'CINEMA', label: 'Cinema', icon: 'film', active: true },
  { id: 'THEATER', label: 'Espetáculos', icon: 'masks', active: true },
  { id: 'EXHIBITION', label: 'Exposição', icon: 'image', active: true },
  { id: 'GASTRONOMY', label: 'Gastronomia', icon: 'food', active: true },
  { id: 'NIGHT', label: 'Noite', icon: 'moon', active: true },
  { id: 'PARTY', label: 'Festa', icon: 'party', active: true },
  { id: 'OUTDOOR', label: 'Ar livre', icon: 'tree', active: true },
  { id: 'SPORT', label: 'Esporte', icon: 'trophy', active: true },
  { id: 'OTHER', label: 'Outros', icon: 'star', active: true },
];

const build = (d: EventTypeDefinition): EventTypeDefinition => ({ id: d.id, label: t(d.label), icon: d.icon, active: d.active !== false });

/** Todos os tipos, com os desativados (para mostrar nome e ícone de eventos que já os usam). */
export const EVENT_TYPES: EventTypeDefinition[] = DEFAULT_TYPES.map(build);
/** Só os ativos, na ordem da gestão: o que aparece para escolher na criação, na edição e no filtro do Explorar. */
export const KINDS: { id: EventKind; label: string }[] = EVENT_TYPES.filter((k) => k.active).map((k) => ({ id: k.id, label: k.label }));

type Listener = () => void;
const listeners = new Set<Listener>();
let version = 0;

/** Troca a lista (resposta da API). Lista vazia ou estragada é ignorada: o app nunca fica sem tipos. */
export function setEventTypes(definitions: readonly EventTypeDefinition[]): void {
  const valid = definitions.filter((d) => typeof d?.id === 'string' && typeof d.label === 'string' && d.label !== '');
  if (valid.length === 0) return;
  EVENT_TYPES.splice(0, EVENT_TYPES.length, ...valid.map(build));
  KINDS.splice(0, KINDS.length, ...EVENT_TYPES.filter((k) => k.active).map((k) => ({ id: k.id, label: k.label })));
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeEventTypes(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const eventTypesVersion = (): number => version;

export function eventTypeOf(kind: EventKind | null | undefined): EventTypeDefinition | undefined {
  return EVENT_TYPES.find((k) => k.id === kind);
}

/** Nome do tipo; tipo que o app não conhece aparece como Outros. */
export function kindLabel(kind: EventKind | null | undefined): string {
  return eventTypeOf(kind)?.label ?? t('Outros');
}

/** Tipos para escolher num evento: os ativos e, se o evento já tem um tipo desativado, ele também (para não trocar sem querer). */
export function kindsFor(current: EventKind | null | undefined): { id: EventKind; label: string }[] {
  if (!current || KINDS.some((k) => k.id === current)) return KINDS;
  const type = eventTypeOf(current);
  return type ? [...KINDS, { id: type.id, label: type.label }] : KINDS;
}
