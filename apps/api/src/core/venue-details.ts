import { validationError } from './errors.ts';

/**
 * Ficha do local: acessibilidade, público (idade mínima, faixas etárias, perfil) e estrutura (lotação e o que tem).
 * Opções fechadas para o app mostrar ícones e filtrar; as observações são texto livre curto.
 */

export const ACCESSIBILITY_OPTIONS = ['WHEELCHAIR_ENTRANCE', 'ACCESSIBLE_RESTROOM', 'ELEVATOR', 'PCD_PARKING', 'BRAILLE_MENU', 'LIBRAS', 'ASSISTANCE_DOGS', 'QUIET_SPACE'] as const;
export const AUDIENCE_OPTIONS = ['UNIVERSITY', 'LGBT_FRIENDLY', 'FAMILY', 'PET_FRIENDLY', 'AFTER_WORK', 'COUPLES', 'GROUPS', 'SINGLES', 'TOURISTS'] as const;
export const AGE_RANGES = ['18-24', '25-34', '35-44', '45+'] as const;
export const MIN_AGES = [0, 16, 18, 21] as const;
export const STRUCTURE_OPTIONS = ['OUTDOOR_AREA', 'ROOFTOP', 'DANCE_FLOOR', 'STAGE', 'LIVE_MUSIC', 'TABLES', 'BAR_COUNTER', 'SMOKING_AREA', 'AIR_CONDITIONING', 'WIFI', 'PARKING', 'VALET', 'COAT_CHECK', 'KIDS_AREA', 'SPORTS_TV'] as const;
export const VENUE_NOTES_MAX = 300;
export const VENUE_CAPACITY_MAX = 100_000;

export type AccessibilityOption = (typeof ACCESSIBILITY_OPTIONS)[number];
export type AudienceOption = (typeof AUDIENCE_OPTIONS)[number];
export type AgeRange = (typeof AGE_RANGES)[number];
export type StructureOption = (typeof STRUCTURE_OPTIONS)[number];

export interface VenueDetails {
  accessibility: AccessibilityOption[];
  accessibilityNotes: string | null;
  /** Idade mínima para entrar (0 = livre). Nulo = não informado. */
  minAge: number | null;
  /** Faixas de idade de quem mais frequenta. */
  ageRanges: AgeRange[];
  audience: AudienceOption[];
  /** Lotação (quantas pessoas cabem). */
  capacity: number | null;
  structure: StructureOption[];
  structureNotes: string | null;
}

export const EMPTY_VENUE_DETAILS: VenueDetails = { accessibility: [], accessibilityNotes: null, minAge: null, ageRanges: [], audience: [], capacity: null, structure: [], structureNotes: null };

export function isEmptyDetails(d: VenueDetails): boolean {
  return d.accessibility.length === 0 && d.accessibilityNotes === null && d.minAge === null && d.ageRanges.length === 0 && d.audience.length === 0 && d.capacity === null && d.structure.length === 0 && d.structureNotes === null;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/;

function pick<T extends string>(value: unknown, allowed: readonly T[], field: string): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw validationError('Ficha do local inválida', { [field]: 'Escolha da lista' });
  const out: T[] = [];
  for (const v of value) {
    if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw validationError('Ficha do local inválida', { [field]: 'Opção desconhecida' });
    if (!out.includes(v as T)) out.push(v as T);
  }
  // Na ordem da lista, para a ficha sair sempre igual.
  return allowed.filter((a) => out.includes(a));
}

function notes(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validationError('Ficha do local inválida', { [field]: 'Texto inválido' });
  const t = value.trim();
  if (t === '') return null;
  if (t.length > VENUE_NOTES_MAX) throw validationError('Ficha do local inválida', { [field]: `Até ${VENUE_NOTES_MAX} caracteres` });
  if (CONTROL_CHARS_RE.test(t)) throw validationError('Ficha do local inválida', { [field]: 'Texto inválido' });
  return t;
}

/** Confere a ficha vinda do app. Nulo ou tudo vazio vira `null` (sem ficha). */
export function parseVenueDetails(value: unknown): VenueDetails | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw validationError('Ficha do local inválida', { details: 'Dados inválidos' });
  const o = value as Record<string, unknown>;
  let minAge: number | null = null;
  if (o.minAge !== undefined && o.minAge !== null && o.minAge !== '') {
    const n = typeof o.minAge === 'number' ? o.minAge : Number(o.minAge);
    if (!(MIN_AGES as readonly number[]).includes(n)) throw validationError('Ficha do local inválida', { minAge: 'Idade mínima inválida' });
    minAge = n;
  }
  let capacity: number | null = null;
  if (o.capacity !== undefined && o.capacity !== null && o.capacity !== '') {
    const n = typeof o.capacity === 'number' ? o.capacity : Number(o.capacity);
    if (!Number.isInteger(n) || n < 1 || n > VENUE_CAPACITY_MAX) throw validationError('Ficha do local inválida', { capacity: `Lotação entre 1 e ${VENUE_CAPACITY_MAX}` });
    capacity = n;
  }
  const details: VenueDetails = {
    accessibility: pick(o.accessibility, ACCESSIBILITY_OPTIONS, 'accessibility'),
    accessibilityNotes: notes(o.accessibilityNotes, 'accessibilityNotes'),
    minAge,
    ageRanges: pick(o.ageRanges, AGE_RANGES, 'ageRanges'),
    audience: pick(o.audience, AUDIENCE_OPTIONS, 'audience'),
    capacity,
    structure: pick(o.structure, STRUCTURE_OPTIONS, 'structure'),
    structureNotes: notes(o.structureNotes, 'structureNotes'),
  };
  return isEmptyDetails(details) ? null : details;
}

/** Lê a ficha gravada no banco (JSON). Ignora o que não reconhece, nunca lança. */
export function readVenueDetails(json: string | null | undefined): VenueDetails | null {
  if (!json) return null;
  try {
    return parseVenueDetails(JSON.parse(json));
  } catch {
    return null;
  }
}
