import { t } from '../lib/i18n/index.ts';
import type { EventKind, ExplorePlace } from './types.ts';

export type RangeId = 'today' | 'tonight' | 'tomorrow' | 'friday' | 'saturday' | 'sunday' | 'week' | 'weekend' | 'nextweek' | 'month' | 'any';

/** Filtro "Quando" com que o Explorar abre (e volta ao limpar os filtros): os próximos 30 dias, para a lista não ficar curta. */
export const DEFAULT_RANGE: RangeId = 'any';

export const RANGES: readonly { id: RangeId; label: string }[] = [
  { id: 'today', label: t('Hoje') },
  { id: 'tomorrow', label: t('Amanhã') },
  { id: 'week', label: t('Esta semana') },
  { id: 'weekend', label: t('Fim de semana') },
  { id: 'nextweek', label: t('Próxima semana') },
  { id: 'month', label: t('Este mês') },
  { id: 'any', label: t('Próximos 30 dias') },
];

// A lista de tipos vem da gestão: ver event-types.ts. Reexportada aqui para as telas que já importavam daqui.
export { KINDS, kindLabel } from './event-types.ts';

/** Igual ao da API: quantas pessoas confirmadas para um evento de agora ser "Bombando". */
export const HOT_MIN_GOING = 5;

export const RADIUS_MIN_KM = 1;
export const RADIUS_MAX_KM = 200;
export const RADIUS_DEFAULT_KM = 100;

/** Períodos que só aparecem quando a pessoa escreve a palavra na busca ("hoje à noite", "sexta") ou toca num atalho. */
export const EXTRA_RANGES: readonly { id: RangeId; label: string }[] = [
  { id: 'tonight', label: t('Hoje à noite') },
  { id: 'friday', label: t('Sexta') },
  { id: 'saturday', label: t('Sábado') },
  { id: 'sunday', label: t('Domingo') },
];

export function rangeLabel(id: RangeId): string {
  return RANGES.find((r) => r.id === id)?.label ?? EXTRA_RANGES.find((r) => r.id === id)?.label ?? 'Hoje';
}

/** Próximo dia da semana (0 domingo … 6 sábado) a partir de hoje: hoje mesmo, se for ele. */
function nextWeekday(now: Date, weekday: number): { from: Date; to: Date } {
  const ahead = (weekday - now.getDay() + 7) % 7;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
  return { from: ahead === 0 ? now : start, to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead + 1) };
}

/**
 * Período de cada opção do filtro "Quando", no horário local de quem usa.
 * Semana começa na segunda. O começo nunca é antes de agora (evento que já acabou não entra).
 */
export function rangeFor(id: RangeId, now: Date): { from: Date; to: Date } {
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const dow = (now.getDay() + 6) % 7; // segunda = 0
  const untilNextMonday = 7 - dow;
  switch (id) {
    case 'today':
      return { from: now, to: day(1) };
    case 'tonight': {
      // Das 18h até as 6h do dia seguinte (de madrugada ainda vale a noite de ontem).
      const base = now.getHours() < 6 ? day(-1) : day(0);
      const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 18);
      return { from: start > now ? start : now, to: new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 6) };
    }
    case 'friday':
      return nextWeekday(now, 5);
    case 'saturday':
      return nextWeekday(now, 6);
    case 'sunday':
      return nextWeekday(now, 0);
    case 'tomorrow':
      return { from: day(1), to: day(2) };
    case 'week':
      return { from: now, to: day(untilNextMonday) };
    case 'weekend': {
      const saturday = day(5 - dow);
      return { from: dow >= 5 ? now : saturday, to: day(untilNextMonday) };
    }
    case 'nextweek':
      return { from: day(untilNextMonday), to: day(untilNextMonday + 7) };
    case 'month':
      return { from: now, to: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
    case 'any':
      return { from: now, to: day(30) };
  }
}

/** Texto realmente enviado à busca: menos de 2 letras (ou só "#") não busca, volta ao que está perto. */
export function effectiveQuery(raw: string): string {
  const q = raw.trim();
  if (q.startsWith('#')) return q.replace(/^#+/, '').trim().length >= 1 ? q : '';
  return q.length >= 2 ? q : '';
}

export function sourceName(source: ExplorePlace['source']): string {
  return source === 'ASKOUT' ? t('Local no AskouT') : source === 'GOOGLE' ? t('Local do Google') : t('Local do OpenStreetMap');
}

/** Variação de altura da capa na grade (mosaico), estável por evento. */
export function coverShape(id: string): 'tall' | 'square' | 'wide' {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return (['tall', 'square', 'wide'] as const)[hash % 3] as 'tall' | 'square' | 'wide';
}

/** Uma imagem de evento só vale se for https. */
let assetBase = '';
/** Endereço da API, para as imagens que ela mesma serve (capas enviadas). */
export function setAssetBase(base: string): void {
  assetBase = base;
}

export function safeImage(url: string | null): string | null {
  if (url === null) return null;
  if (url.startsWith('https://')) return url;
  if (/^\/(place-events|venues)\/[\w-]+\/(cover|logo)(\?v=\d+)?$/.test(url) || /^\/posts\/images\/[\w-]+$/.test(url)) return `${assetBase}${url}`;
  return null;
}

/** Um passo da busca automática quando a tela abre vazia: sem tema e/ou raio máximo. */
export interface WidenStep {
  range: RangeId;
  clearThemes: boolean;
  radiusKm: number;
}

/**
 * Do menos para o mais amplo (o Explorar já abre nos próximos 30 dias): primeiro sem o filtro de tema e por fim o raio máximo.
 * Só entra passo que muda alguma coisa: sem tema não há passo "sem tema"; sem localização não há passo de raio.
 */
export function widenSteps(opts: { hasThemes: boolean; located: boolean }): WidenStep[] {
  const steps: WidenStep[] = [];
  if (opts.hasThemes) steps.push({ range: DEFAULT_RANGE, clearThemes: true, radiusKm: RADIUS_DEFAULT_KM });
  if (opts.located) steps.push({ range: DEFAULT_RANGE, clearThemes: opts.hasThemes, radiusKm: RADIUS_MAX_KM });
  return steps;
}

export function activeFilterCount(f: { range: RangeId; kind: EventKind | null; free: boolean; radiusKm: number; hot?: boolean }): number {
  // Com "Bombando" ligado o período não vale, então não conta como filtro.
  return (f.hot ? 1 : f.range !== DEFAULT_RANGE ? 1 : 0) + (f.kind ? 1 : 0) + (f.free ? 1 : 0) + (f.radiusKm !== RADIUS_DEFAULT_KM ? 1 : 0);
}

/** Quantas cores de capa existem (as classes `evtone-0` a `evtone-9` no CSS). */
export const EVENT_TONES = 10;

/**
 * Cor da capa de um evento sem imagem: sai do id, então é sempre a mesma para o mesmo evento e varia de um evento para o
 * outro (antes todos de um tipo, ou todos no escuro, ficavam da mesma cor).
 */
export function eventTone(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % EVENT_TONES;
}

