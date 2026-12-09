/** Funções para os dias sem evento: tipos das respostas do servidor e textos das opções. */
import { t } from './i18n/index.ts';
import type { PublicProfile } from './types.ts';

export interface DiscoveryVenue {
  id: string;
  name: string;
  address: string | null;
  category: string | null;
  lat: number;
  lng: number;
  coverUrl: string | null;
  logoUrl: string | null;
}

export interface WishStatus {
  wanted: boolean;
  /** "Já fui": marcado à mão ou com check-in no local. */
  been: boolean;
  /** Tem check-in no local: o "Já fui" não dá para tirar. */
  beenByCheckin: boolean;
  friends: PublicProfile[];
}

export interface WishItem {
  venue: DiscoveryVenue;
  createdAt: string;
  friends: PublicProfile[];
}

export interface VenueTip {
  id: string;
  venueId: string;
  text: string;
  photoUrl: string | null;
  createdAt: string;
  author: PublicProfile;
  friend: boolean;
  canDelete: boolean;
}

export interface OpenNowItem {
  venue: DiscoveryVenue;
  openUntil: string | null;
  offer: { id: string; text: string; endsAt: string } | null;
  event: { id: string; title: string; endsAt: string } | null;
  distanceM: number;
}

export interface RoulettePick {
  venue: DiscoveryVenue;
  reason: 'WISH' | 'EVENT' | 'OPEN';
  event: { id: string; title: string; startsAt: string } | null;
  openUntil: string | null;
  offer: { id: string; text: string } | null;
  distanceM: number;
  friends: { now: PublicProfile[]; following: PublicProfile[]; wanting: PublicProfile[] };
}

export const DISCOVER_ANSWERS = ['NOW', 'TODAY', 'MEET', 'DIFFERENT', 'BUDGET', 'NEAR', 'CALM', 'MUSIC', 'FOOD', 'CULTURE', 'OUTDOOR', 'FREE', 'RATED'] as const;

/** Passo "Quando?" do Descobrir: escolha única. "Nos próximos dias" não manda resposta. */
export const DISCOVER_WHEN = ['NOW', 'TODAY', 'SOON'] as const;
export type DiscoverWhen = (typeof DISCOVER_WHEN)[number];
/** Passo "Que clima?": pode marcar vários. */
export const DISCOVER_MOODS = ['MEET', 'CALM', 'MUSIC', 'FOOD', 'CULTURE', 'OUTDOOR'] as const;
/** Passo "Algo mais?": filtros extras. */
export const DISCOVER_EXTRAS = ['DIFFERENT', 'BUDGET', 'FREE', 'RATED'] as const;
/** Raios do "Perto de mim", em km. */
export const DISCOVER_RADII = [1, 3, 5, 10, 20] as const;
export type DiscoverAnswer = (typeof DISCOVER_ANSWERS)[number];

export interface DiscoverSuggestion {
  venue: DiscoveryVenue;
  reasons: string[];
  event: { id: string; title: string; startsAt: string; free: boolean } | null;
  openUntil: string | null;
  offer: { id: string; text: string } | null;
  distanceM: number;
  rating: number | null;
  /** A pessoa já segue o local (ausente em versões antigas da API). */
  following?: boolean;
}

export interface DiscoverCity {
  name: string;
  uf: string | null;
  venues: number;
  /** Centro da cidade (ausente em versões antigas da API). */
  lat?: number;
  lng?: number;
}

/** "Santos - SP". */
export function cityLabel(c: Pick<DiscoverCity, 'name' | 'uf'>): string {
  return c.uf ? `${c.name} - ${c.uf}` : c.name;
}

function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Sugestões enquanto a pessoa digita: primeiro as que começam com o texto, depois as que contêm; as com mais locais antes. */
export function matchCities(cities: readonly DiscoverCity[], text: string, limit = 8): DiscoverCity[] {
  const q = plain(text.replace(/\s+-\s+[A-Za-z]{0,2}$/, ''));
  if (q === '') return cities.slice(0, limit);
  const starts: DiscoverCity[] = [];
  const contains: DiscoverCity[] = [];
  for (const c of cities) {
    const name = plain(c.name);
    if (name.startsWith(q) || plain(cityLabel(c)).startsWith(plain(text))) starts.push(c);
    else if (name.includes(q)) contains.push(c);
  }
  return [...starts, ...contains].slice(0, limit);
}

export interface DiscoverResult {
  where: string;
  items: DiscoverSuggestion[];
  notes: string[];
}

export interface TopVenueRow {
  rank: number;
  venue: DiscoveryVenue;
  rating: number;
  ratingCount: number;
  checkins: number;
  wishes: number;
  score: number;
}

export interface TopNiche {
  niche: { id: string; label: string };
  venues: TopVenueRow[];
}

export interface WhoWasTherePerson extends PublicProfile {
  following: boolean;
}

export interface WhoWasThere {
  open: boolean;
  wasThere: boolean;
  visible: boolean;
  count: number;
  people: WhoWasTherePerson[];
}

export interface MenuSection {
  title: string | null;
  items: { name: string; price: string | null }[];
}

export interface VenueMenu {
  text: string | null;
  sections: MenuSection[];
  files: { id: string; kind: 'PDF' | 'IMAGE'; url: string; size: number }[];
  updatedAt: string;
}

export interface InsightSlot {
  weekday: number;
  hour: number;
  count: number;
}

export interface VenueInsights {
  period: { days: number; from: string; to: string };
  checkins: { total: number; people: number; firstTime: number; returning: number; returnRate: number | null };
  regulars: { user: PublicProfile; checkins: number }[];
  regularsNotShown: number;
  peaks: InsightSlot[];
  visits: { people: number; closedPeople: number; closedSlots: InsightSlot[]; becameCheckin: number; hasHours: boolean };
  audience: {
    followers: number;
    wishers: number;
    rating: { count: number; average: number | null };
    tips: number;
    ageRanges: { range: AgeRange; share: number }[] | null;
  };
  profile: { hasMenu: boolean; hasHours: boolean; hasDetails: boolean };
}

/* Ficha do local (mesmas opções do servidor). */
export const ACCESSIBILITY_OPTIONS = ['WHEELCHAIR_ENTRANCE', 'ACCESSIBLE_RESTROOM', 'ELEVATOR', 'PCD_PARKING', 'BRAILLE_MENU', 'LIBRAS', 'ASSISTANCE_DOGS', 'QUIET_SPACE'] as const;
export const AUDIENCE_OPTIONS = ['UNIVERSITY', 'LGBT_FRIENDLY', 'FAMILY', 'PET_FRIENDLY', 'AFTER_WORK', 'COUPLES', 'GROUPS', 'SINGLES', 'TOURISTS'] as const;
export const AGE_RANGES = ['18-24', '25-34', '35-44', '45+'] as const;
export const MIN_AGES = [0, 16, 18, 21] as const;
export const STRUCTURE_OPTIONS = ['OUTDOOR_AREA', 'ROOFTOP', 'DANCE_FLOOR', 'STAGE', 'LIVE_MUSIC', 'TABLES', 'BAR_COUNTER', 'SMOKING_AREA', 'AIR_CONDITIONING', 'WIFI', 'PARKING', 'VALET', 'COAT_CHECK', 'KIDS_AREA', 'SPORTS_TV'] as const;
export type AccessibilityOption = (typeof ACCESSIBILITY_OPTIONS)[number];
export type AudienceOption = (typeof AUDIENCE_OPTIONS)[number];
export type AgeRange = (typeof AGE_RANGES)[number];
export type StructureOption = (typeof STRUCTURE_OPTIONS)[number];

export interface VenueDetails {
  accessibility: AccessibilityOption[];
  accessibilityNotes: string | null;
  minAge: number | null;
  ageRanges: AgeRange[];
  audience: AudienceOption[];
  capacity: number | null;
  structure: StructureOption[];
  structureNotes: string | null;
}

export const EMPTY_DETAILS: VenueDetails = { accessibility: [], accessibilityNotes: null, minAge: null, ageRanges: [], audience: [], capacity: null, structure: [], structureNotes: null };

export function isEmptyDetails(d: VenueDetails | null | undefined): boolean {
  return !d || (d.accessibility.length === 0 && !d.accessibilityNotes && d.minAge === null && d.ageRanges.length === 0 && d.audience.length === 0 && d.capacity === null && d.structure.length === 0 && !d.structureNotes);
}

export function accessibilityLabel(o: AccessibilityOption): string {
  switch (o) {
    case 'WHEELCHAIR_ENTRANCE': return t('Entrada para cadeira de rodas');
    case 'ACCESSIBLE_RESTROOM': return t('Banheiro acessível');
    case 'ELEVATOR': return t('Elevador');
    case 'PCD_PARKING': return t('Vaga PCD');
    case 'BRAILLE_MENU': return t('Cardápio em braile');
    case 'LIBRAS': return t('Atendimento em Libras');
    case 'ASSISTANCE_DOGS': return t('Aceita cão-guia');
    case 'QUIET_SPACE': return t('Espaço tranquilo');
  }
}

export function audienceLabel(o: AudienceOption): string {
  switch (o) {
    case 'UNIVERSITY': return t('Universitário');
    case 'LGBT_FRIENDLY': return t('LGBTQIA+ friendly');
    case 'FAMILY': return t('Família');
    case 'PET_FRIENDLY': return t('Pet friendly');
    case 'AFTER_WORK': return t('Happy hour');
    case 'COUPLES': return t('Casais');
    case 'GROUPS': return t('Grupos grandes');
    case 'SINGLES': return t('Solteiros');
    case 'TOURISTS': return t('Turistas');
  }
}

export function structureLabel(o: StructureOption): string {
  switch (o) {
    case 'OUTDOOR_AREA': return t('Área externa');
    case 'ROOFTOP': return t('Rooftop');
    case 'DANCE_FLOOR': return t('Pista de dança');
    case 'STAGE': return t('Palco');
    case 'LIVE_MUSIC': return t('Música ao vivo');
    case 'TABLES': return t('Mesas');
    case 'BAR_COUNTER': return t('Balcão');
    case 'SMOKING_AREA': return t('Área para fumantes');
    case 'AIR_CONDITIONING': return t('Ar-condicionado');
    case 'WIFI': return t('Wi-Fi');
    case 'PARKING': return t('Estacionamento');
    case 'VALET': return t('Manobrista');
    case 'COAT_CHECK': return t('Chapelaria');
    case 'KIDS_AREA': return t('Espaço kids');
    case 'SPORTS_TV': return t('Telão para jogos');
  }
}

export function minAgeLabel(age: number): string {
  return age === 0 ? t('Livre para todas as idades') : t('A partir de {age} anos', { age });
}

export function discoverLabel(a: DiscoverAnswer): string {
  switch (a) {
    case 'TODAY': return t('Hoje');
    case 'MEET': return t('Conhecer gente');
    case 'DIFFERENT': return t('Lugar novo pra mim');
    case 'BUDGET': return t('Gastar pouco');
    case 'NEAR': return t('Bem perto');
    case 'CALM': return t('Lugar tranquilo');
    case 'NOW': return t('Agora');
    case 'MUSIC': return t('Música e agito');
    case 'FOOD': return t('Comer bem');
    case 'CULTURE': return t('Cultura');
    case 'OUTDOOR': return t('Ao ar livre');
    case 'FREE': return t('Só entrada grátis');
    case 'RATED': return t('Bem avaliados');
  }
}

/** Emoji de cada resposta, para os botões do Descobrir. */
export function discoverIcon(a: DiscoverAnswer | DiscoverWhen): string {
  switch (a) {
    case 'NOW': return '⚡';
    case 'TODAY': return '🌙';
    case 'SOON': return '📅';
    case 'MEET': return '🙌';
    case 'CALM': return '🍃';
    case 'MUSIC': return '🎶';
    case 'FOOD': return '🍽️';
    case 'CULTURE': return '🎭';
    case 'OUTDOOR': return '🌳';
    case 'DIFFERENT': return '✨';
    case 'BUDGET': return '💸';
    case 'FREE': return '🎟️';
    case 'RATED': return '⭐';
    case 'NEAR': return '📍';
  }
}

export function discoverWhenLabel(w: DiscoverWhen): string {
  switch (w) {
    case 'NOW': return t('Agora');
    case 'TODAY': return t('Hoje');
    case 'SOON': return t('Nos próximos dias');
  }
}

/** Tipos que vêm crus das fontes de lugares (Google, OSM) e o nome em português. */
const CATEGORY_NAMES: Record<string, string> = {
  bar: 'Bar', pub: 'Pub', night_club: 'Balada', nightclub: 'Balada', restaurant: 'Restaurante', cafe: 'Café', coffee_shop: 'Café',
  bakery: 'Padaria', museum: 'Museu', art_gallery: 'Galeria de arte', movie_theater: 'Cinema', cinema: 'Cinema', theatre: 'Teatro',
  theater: 'Teatro', performing_arts_theater: 'Teatro', park: 'Parque', tourist_attraction: 'Ponto turístico', bowling_alley: 'Boliche',
  stadium: 'Estádio', casino: 'Cassino', amusement_park: 'Parque de diversões', aquarium: 'Aquário', zoo: 'Zoológico', library: 'Biblioteca',
  shopping_mall: 'Shopping', food: 'Comida', meal_takeaway: 'Para levar', brewery: 'Cervejaria', wine_bar: 'Bar de vinhos', karaoke: 'Karaokê',
  arts_centre: 'Centro cultural', community_centre: 'Centro comunitário', beach: 'Praia', event_venue: 'Casa de eventos', concert_hall: 'Casa de shows',
};

/** Tipo do local para mostrar: traduz o tipo cru ("night_club" vira "Balada") e põe a primeira letra maiúscula. */
export function categoryLabel(category: string | null | undefined): string | null {
  const raw = category?.trim();
  if (!raw) return null;
  const known = CATEGORY_NAMES[raw.toLowerCase()];
  if (known) return t(known);
  const text = raw.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** "terça às 20h". */
export function slotLabel(slot: Pick<InsightSlot, 'weekday' | 'hour'>): string {
  return t('{day} às {hour}h', { day: t(WEEKDAY_NAMES[slot.weekday] ?? ''), hour: slot.hour });
}

/** Tamanho do arquivo do cardápio para mostrar ("1,2 MB", "340 KB"). */
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Lê o código do QR de check-in (o link impresso). Aceita só o caminho /checkin/:id?codigo=. */
export function parseCheckinQr(raw: string): { venueId: string; code: string } | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  const m = /^\/checkin\/([^/?#]+)$/.exec(url.pathname);
  const code = url.searchParams.get('codigo');
  if (!m || !code || !/^[A-Za-z0-9_-]{8,128}$/.test(code)) return undefined;
  try {
    return { venueId: decodeURIComponent(m[1] as string), code };
  } catch {
    return undefined;
  }
}
