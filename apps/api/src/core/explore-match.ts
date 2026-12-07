import { distanceMeters } from './geo.ts';
import type { EventSearchQuery } from './ports.ts';
import type { PlaceEventRecord, VenueRecord } from './types.ts';
import { dailySession } from './daily-session.ts';

/** Minúsculas e sem acento, para comparar texto. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Hashtag normalizada (sem "#", minúscula, sem acento, só letras/números/_). Vazio se não sobrar nada. */
export function normalizeTag(raw: string): string {
  return fold(raw.replace(/^#+/, '')).replace(/[^a-z0-9_]/g, '');
}

export interface EventMatch {
  event: PlaceEventRecord;
  venue: VenueRecord;
  distanceM: number | null;
}

/** Filtro exato (tempo, tipo, grátis, hashtag, texto, distância). Usado pelo repositório em memória e pelo Prisma. */
export function matchEvent(event: PlaceEventRecord, venue: VenueRecord, q: EventSearchQuery): EventMatch | undefined {
  if (!(event.endsAt > q.from && event.startsAt < q.to)) return undefined;
  if (q.kind && event.kind !== q.kind) return undefined;
  if (q.freeOnly && !event.isFree) return undefined;
  if (q.venueIds && !q.venueIds.includes(event.venueId)) return undefined;
  if (q.tagPrefix && !event.tags.some((t) => t.startsWith(q.tagPrefix as string))) return undefined;
  if (q.text) {
    const needle = fold(q.text);
    const hay = [event.title, venue.name, ...event.tags].map(fold);
    const byCategory = venue.category !== null && (q.venueCategories?.includes(venue.category) ?? false);
    if (!byCategory && !hay.some((h) => h.includes(needle))) return undefined;
  }
  let distanceM: number | null = null;
  if (q.center) {
    distanceM = distanceMeters(q.center, venue);
    if (q.radiusM !== undefined && distanceM > q.radiusM) return undefined;
  }
  return { event: { ...event, tags: [...event.tags] }, venue: { ...venue }, distanceM };
}

/** Mais cedo primeiro, depois mais perto, depois id (estável). */
export function compareMatches(a: EventMatch, b: EventMatch): number {
  return (
    a.event.startsAt.getTime() - b.event.startsAt.getTime() ||
    (a.distanceM ?? 0) - (b.distanceM ?? 0) ||
    (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0)
  );
}

/**
 * Ordem da busca a partir de `at` (o começo do período): evento que acontece todo dia entre duas datas entra pelo
 * horário da sessão desse dia, e não pelo primeiro dia (senão uma exposição de um mês fica sempre no topo).
 */
export function compareMatchesAt(at: Date): (a: EventMatch, b: EventMatch) => number {
  const start = (m: EventMatch) => dailySession(m.event.startsAt, m.event.endsAt, at).startsAt.getTime();
  return (a, b) => (
    start(a) - start(b) ||
    (a.distanceM ?? 0) - (b.distanceM ?? 0) ||
    (a.event.id < b.event.id ? -1 : a.event.id > b.event.id ? 1 : 0)
  );
}

/** Contagem de hashtags com o prefixo, mais usadas primeiro. */
export function countTags(events: PlaceEventRecord[], prefix: string, limit: number): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of events) for (const t of new Set(e.tags)) if (t.startsWith(prefix)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1)).slice(0, limit);
}

/**
 * Só letras e números, sem acento: "What's Bar" e "whats bar" viram "whatsbar". O "y" vale como "i", porque o mesmo nome
 * se escreve das duas formas ("Tokyo" e "Tokio", "Mayara" e "Maiara"). O SQL da busca de locais faz a mesma troca.
 */
export function compactName(text: string): string {
  return fold(text).replace(/y/g, 'i').replace(/[^a-z0-9]/g, '');
}

/** O nome contém o que foi digitado, ignorando acento, maiúsculas, pontuação e espaços. */
export function nameMatches(name: string, text: string): boolean {
  if (fold(name).includes(fold(text))) return true;
  const needle = compactName(text);
  return needle !== '' && compactName(name).includes(needle);
}

/**
 * Menor número de erros (letra trocada, faltando, sobrando ou duas vizinhas invertidas) para achar `needle` dentro de
 * `hay`, em qualquer posição. Para no `max`: devolve `max + 1` quando passa disso.
 */
export function typoDistance(needle: string, hay: string, max: number): number {
  const n = needle.length;
  if (n === 0) return 0;
  // Linha a linha (cada letra de `hay`); a coluna 0 vale 0 em toda linha: o trecho pode começar em qualquer posição.
  let prev2: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let best = prev[n]!;
  for (let j = 1; j <= hay.length; j += 1) {
    const cur = [0];
    for (let i = 1; i <= n; i += 1) {
      const cost = needle[i - 1] === hay[j - 1] ? 0 : 1;
      let v = Math.min(prev[i]! + 1, cur[i - 1]! + 1, prev[i - 1]! + cost);
      if (i > 1 && j > 1 && needle[i - 1] === hay[j - 2] && needle[i - 2] === hay[j - 1]) v = Math.min(v, prev2[i - 2]! + 1);
      cur.push(v);
    }
    best = Math.min(best, cur[n]!);
    if (best === 0) return 0;
    prev2 = prev;
    prev = cur;
  }
  return best > max ? max + 1 : best;
}

/** Quantos erros de digitação valem para um texto deste tamanho: nenhum até 4 letras, 1 até 8, 2 a partir de 9. */
export function typoAllowance(length: number): number {
  return length < 5 ? 0 : length < 9 ? 1 : 2;
}

/**
 * O nome combina com o que foi digitado mesmo com erro de digitação ("buxicho" acha "Buxixo", "bar do joao" acha
 * "Bar do João"): sem espaços e sem acento, o texto cabe dentro do nome com poucos erros.
 */
export function nameMatchesFuzzy(name: string, text: string): boolean {
  if (nameMatches(name, text)) return true;
  const allowed = typoAllowance(compactName(text).length);
  if (allowed === 0) return false;
  return typoDistance(soundKey(text), soundKey(name), allowed) <= allowed;
}

/**
 * Nome compacto escrito "como se fala", para o erro de digitação mais comum não custar nada: "ch", "sh" e "x" valem o
 * mesmo ("Buxixo" e "Buchicho"), "ph" vira "f", "k" vira "c", "w" vira "v", "ç" vira "s" e letra dobrada vale uma só.
 */
export function soundKey(text: string): string {
  return fold(text)
    .replace(/ç/g, 's')
    .replace(/y/g, 'i')
    .replace(/[^a-z0-9]/g, '')
    .replace(/[cs]h/g, 'x')
    .replace(/ph/g, 'f')
    .replace(/k/g, 'c')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1');
}

/** Local pelo nome: o que contém o texto, ou (com `fuzzy`) o que fica a poucos erros de digitação dele. */
export function matchVenue(venue: VenueRecord, text: string, center: { lat: number; lng: number } | undefined, radiusM: number): { venue: VenueRecord; distanceM: number | null; fuzzy?: true } | undefined {
  const exact = nameMatches(venue.name, text);
  if (!exact && !nameMatchesFuzzy(venue.name, text)) return undefined;
  let distanceM: number | null = null;
  if (center) {
    distanceM = distanceMeters(center, venue);
    // Raio 0: sem limite de distância, a posição só serve para pôr os mais perto primeiro.
    if (radiusM > 0 && distanceM > radiusM) return undefined;
  }
  return { venue: { ...venue }, distanceM, ...(exact ? {} : { fuzzy: true as const }) };
}

/** Ordem da busca de locais: quem contém o texto antes de quem só chegou perto (erro de digitação), depois o mais perto. */
export function compareVenueMatches(a: { venue: VenueRecord; distanceM: number | null; fuzzy?: true }, b: { venue: VenueRecord; distanceM: number | null; fuzzy?: true }): number {
  return (a.fuzzy ? 1 : 0) - (b.fuzzy ? 1 : 0) || (a.distanceM ?? 0) - (b.distanceM ?? 0) || (a.venue.id < b.venue.id ? -1 : 1);
}

/**
 * Lugar de fora (Google/OpenStreetMap) achado pelo texto: o nome combina (mesmo com erro de digitação), ou cada palavra
 * digitada aparece no nome ou no endereço ("buxixo mogi" acha o "Buxixo Bar" de Mogi das Cruzes).
 */
export function placeMatchesQuery(name: string, address: string | null | undefined, text: string): boolean {
  if (nameMatchesFuzzy(name, text)) return true;
  const words = fold(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (words.length < 2) return false;
  const hay = soundKey(`${name} ${address ?? ''}`);
  return words.every((w) => {
    const allowed = typoAllowance(w.length);
    return typoDistance(soundKey(w), hay, allowed) <= allowed;
  });
}
