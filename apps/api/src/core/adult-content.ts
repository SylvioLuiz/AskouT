import { ADULT_AGE, ageOn } from './age-service.ts';
import type { PlaceEventRecord, VenueRecord } from './types.ts';

/**
 * Eventos +18. Um evento de local é +18 quando quem organiza marcou "Só para maiores de 18" ou quando a ficha do local
 * diz idade mínima 18 ou 21. Some para quem não confirmou ter 18 anos: visitante que respondeu "não" (ou ainda não
 * respondeu) e conta com data de nascimento de menor ou sem data. Ninguém é bloqueado: só deixa de ver esses eventos.
 */
export function isAdultEvent(event: Pick<PlaceEventRecord, 'adultOnly'>, venue: Pick<VenueRecord, 'details'> | undefined): boolean {
  if (event.adultOnly === true) return true;
  const minAge = venue?.details?.minAge ?? null;
  return minAge !== null && minAge >= ADULT_AGE;
}

/** A conta pode ver eventos +18? Só com data de nascimento informada e 18 anos ou mais. */
export function canSeeAdultContent(birthDate: string | null | undefined, now: Date): boolean {
  return Boolean(birthDate) && ageOn(birthDate as string, now) >= ADULT_AGE;
}

/** Cabeçalho que o app manda, sem login, quando o visitante respondeu que tem 18 anos ou mais. */
export const VISITOR_ADULT_HEADER = 'x-askout-adult';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isAdultItem(value: unknown): boolean {
  return isPlainObject(value) && value['adultOnly'] === true;
}

/**
 * Tira de uma resposta todos os itens marcados `adultOnly: true` que estão em listas, em qualquer profundidade.
 * Não mexe em buffers, datas nem outros objetos que não sejam JSON simples. Devolve uma cópia só onde mudou.
 */
export function stripAdultItems<T>(value: T): T {
  return strip(value, 0) as T;
}

function strip(value: unknown, depth: number): unknown {
  if (depth > 12) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out: unknown[] = [];
    for (const item of value) {
      if (isAdultItem(item)) {
        changed = true;
        continue;
      }
      const next = strip(item, depth + 1);
      if (next !== item) changed = true;
      out.push(next);
    }
    return changed ? out : value;
  }
  if (isPlainObject(value)) {
    let copy: Record<string, unknown> | undefined;
    for (const [key, child] of Object.entries(value)) {
      const next = strip(child, depth + 1);
      if (next !== child) {
        copy ??= { ...value };
        copy[key] = next;
      }
    }
    return copy ?? value;
  }
  return value;
}

/** A resposta inteira é um evento +18 (a página do evento): quem não pode ver recebe "não encontrado". */
export function isAdultResponse(value: unknown): boolean {
  return isAdultItem(value);
}
