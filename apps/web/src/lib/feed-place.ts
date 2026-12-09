/**
 * Onde o feed da Home procura eventos ("Veja mais"): perto da pessoa (o padrão) ou numa cidade escolhida no ícone de
 * localização, com um raio. Fica guardado neste aparelho. Sem raio, vale qualquer distância (os mais perto primeiro).
 */
export interface FeedCity {
  label: string;
  lat: number;
  lng: number;
}

export interface FeedPlace {
  city: FeedCity | null;
  /** null = qualquer distância. */
  radiusKm: number | null;
}

export const FEED_RADIUS_MIN_KM = 1;
export const FEED_RADIUS_MAX_KM = 200;
/** Raio que entra ao escolher uma cidade sem raio: o tamanho de uma cidade grande e arredores. */
export const FEED_CITY_RADIUS_KM = 30;
export const DEFAULT_FEED_PLACE: FeedPlace = { city: null, radiusKm: null };

const KEY = 'askout.feed.place';
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function validCoord(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

function validRadius(r: unknown): r is number {
  return typeof r === 'number' && Number.isFinite(r) && r >= FEED_RADIUS_MIN_KM && r <= FEED_RADIUS_MAX_KM;
}

export function readFeedPlace(storage: StorageLike | undefined): FeedPlace {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(KEY) ?? null;
  } catch {
    raw = null;
  }
  if (!raw) return DEFAULT_FEED_PLACE;
  try {
    const parsed = JSON.parse(raw) as { city?: { label?: unknown; lat?: unknown; lng?: unknown } | null; radiusKm?: unknown };
    const c = parsed.city;
    const city = c && typeof c.label === 'string' && c.label.trim() && validCoord(c.lat, c.lng) ? { label: c.label.slice(0, 80), lat: c.lat as number, lng: c.lng as number } : null;
    return { city, radiusKm: validRadius(parsed.radiusKm) ? Math.round(parsed.radiusKm) : null };
  } catch {
    return DEFAULT_FEED_PLACE;
  }
}

export function saveFeedPlace(storage: StorageLike | undefined, place: FeedPlace): void {
  try {
    if (isDefaultFeedPlace(place)) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify(place));
  } catch {
    // sem armazenamento: vale só nesta visita
  }
}

/** Nada mudado: perto da pessoa, qualquer distância. É o que deixa o ícone vazado (mudado, ele fica rosa e preenchido). */
export function isDefaultFeedPlace(place: FeedPlace): boolean {
  return place.city === null && place.radiusKm === null;
}

/** Escolheu uma cidade: sem raio, entra o de uma cidade (com raio "qualquer distância" a cidade só mudaria a ordem). */
export function withCity(place: FeedPlace, city: FeedCity): FeedPlace {
  return { city, radiusKm: place.radiusKm ?? FEED_CITY_RADIUS_KM };
}

/** Centro e raio que vão para a API: a cidade escolhida ou a posição da pessoa; o raio só com um centro. */
export function feedQuery(place: FeedPlace, here: { lat: number; lng: number } | undefined): { lat?: number; lng?: number; radiusKm?: number } {
  const center = place.city ?? here;
  if (!center) return {};
  return { lat: center.lat, lng: center.lng, ...(place.radiusKm !== null ? { radiusKm: place.radiusKm } : {}) };
}
