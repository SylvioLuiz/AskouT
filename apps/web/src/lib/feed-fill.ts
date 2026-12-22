import { agendaEventsOnDay, addDays, localDateKey } from './agenda.ts';
import type { AgendaEvent } from './agenda.ts';
import { intlLocale } from './i18n/index.ts';

/**
 * Posts automáticos do AskouT no feed: onde entram (nunca mais que um a cada poucos itens) e para que dia o convite chama.
 */

/**
 * Depois de quantos itens do feed entram os primeiros. Pula os lugares do "Para você" (2 e 15) e das pessoas sugeridas (5).
 * Os seguintes entram um a cada FILL_EVERY itens, misturados aos posts conforme a pessoa desce.
 */
export const FILL_SLOTS = [8, 12, 19, 23] as const;
export const FILL_EVERY = 7;

/** Posição do post automático de número `i` (a partir de 0). */
export function fillSlot(i: number): number {
  return i < FILL_SLOTS.length ? FILL_SLOTS[i]! : FILL_SLOTS[FILL_SLOTS.length - 1]! + (i - FILL_SLOTS.length + 1) * FILL_EVERY;
}
/** Quando o feed acaba antes, no máximo este tanto entra no fim, para preencher o vazio. */
export const FILL_TAIL_MAX = 3;

/** Posição (depois de quantos itens) de cada post automático. Os que não aparecem ficam de fora da lista. */
export function fillSlots(items: number, fills: number, hasMore: boolean): number[] {
  const inside = Array.from({ length: fills }, (_, i) => fillSlot(i)).filter((s) => s <= items);
  // Ainda vem mais feed: os outros esperam a lista chegar à posição deles.
  if (hasMore) return [...inside];
  // Um que já caiu exatamente no fim conta no limite do fim.
  const atEnd = inside.filter((s) => s === items).length;
  const tail = Math.max(0, Math.min(fills - inside.length, FILL_TAIL_MAX - atEnd));
  return [...inside, ...Array.from({ length: tail }, () => items)];
}

export interface InviteDay {
  /** "Sexta", com maiúscula, sem "-feira". */
  label: string;
  /** Valor do campo de data e hora da criação de evento (hora do aparelho). */
  start: string;
}

/** Véspera e dia de Natal, e a última noite do ano: ninguém está "sem planos" por falta de convite. */
const SKIP = new Set(['12-24', '12-25', '12-31']);

/**
 * Próxima sexta, sábado ou domingo (nunca hoje: chamar para hoje é com o NOW) em que a pessoa não tem nada marcado.
 * Sem dia livre nos próximos 8 dias: null, e o convite não aparece.
 */
export function inviteDay(now: Date, events: readonly AgendaEvent[]): InviteDay | null {
  const today = localDateKey(now);
  for (let i = 1; i <= 8; i += 1) {
    const key = addDays(today, i);
    const day = new Date(`${key}T12:00`);
    const weekday = day.getDay();
    if (weekday !== 5 && weekday !== 6 && weekday !== 0) continue;
    if (SKIP.has(key.slice(5)) || agendaEventsOnDay(events, key).length > 0) continue;
    const name = day.toLocaleDateString(intlLocale(), { weekday: 'long' }).replace(/-feira$/, '');
    return { label: name.charAt(0).toUpperCase() + name.slice(1), start: `${key}T${weekday === 0 ? '16:00' : '20:00'}` };
  }
  return null;
}

/** Endereço da criação de evento já preenchida com o dia e o lugar. */
export function newEventPath(input: { start?: string; place?: { name: string; address: string | null; venueId?: string } | null }): string {
  const q = new URLSearchParams({ tipo: 'evento' });
  if (input.start) q.set('inicio', input.start);
  if (input.place) {
    q.set('lugar', input.place.name);
    if (input.place.address) q.set('endereco', input.place.address);
    if (input.place.venueId) q.set('local', input.place.venueId);
  }
  return `/criar?${q.toString()}`;
}

/** O lugar que veio preenchido no endereço da criação de evento, ou null. */
export function placeFromSearch(q: URLSearchParams): { name: string; address: string | null; venueId?: string } | null {
  const name = (q.get('lugar') ?? '').trim().slice(0, 120);
  if (name === '') return null;
  const venueId = q.get('local');
  return { name, address: q.get('endereco')?.trim().slice(0, 200) || null, ...(venueId && /^[\w-]{1,64}$/.test(venueId) ? { venueId } : {}) };
}
