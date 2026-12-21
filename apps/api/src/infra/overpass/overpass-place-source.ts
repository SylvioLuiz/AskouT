import type { PlaceKind, PlaceSource } from '../../core/ports.ts';
import type { ExternalPlace } from '../../core/types.ts';

const DEFAULT_ENDPOINT = 'https://overpass-api.de/api/interpreter';
/** Photon: busca por nome ou endereço sobre o OpenStreetMap, gratuita e feita para buscar enquanto se digita. */
const DEFAULT_SEARCH_ENDPOINT = 'https://photon.komoot.io/api/';
/** Sem posição, a busca fica no Brasil (oeste, sul, leste, norte). */
const BRAZIL_BBOX = '-74,-34,-34,6';
/**
 * Nominatim: a busca oficial do OpenStreetMap, também gratuita. Só entra quando o Photon falha (fora do ar, lento ou
 * recusando o servidor), porque a política de uso pede no máximo 1 pedido por segundo e não quer busca a cada letra.
 */
const DEFAULT_NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org';
/** Intervalo mínimo entre pedidos ao Nominatim (política: 1 por segundo, para todo o servidor). */
const NOMINATIM_MIN_INTERVAL_MS = 1100;
/** Depois de uma falha do Photon, a busca vai direto ao Nominatim por 1 minuto, sem esperar o Photon de novo. */
const PHOTON_BACKOFF_MS = 60_000;
/** A busca por texto tem pressa (a pessoa está digitando): cada serviço tem até 2 s para responder. */
const SEARCH_TIMEOUT_MS = 2000;
/** Um aviso no log por tipo de falha a cada 5 minutos, para saber que a busca gratuita caiu sem encher o log. */
const WARN_EVERY_MS = 5 * 60_000;
const NOMINATIM_TYPES: Record<string, string> = { node: 'node', way: 'way', relation: 'relation' };
const OSM_LETTER: Record<string, string> = { node: 'N', way: 'W', relation: 'R' };
const OSM_ID_RE = /^(node|way|relation)\/(\d{1,15})$/;
const PHOTON_TYPES: Record<string, string> = { N: 'node', W: 'way', R: 'relation' };
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;

export interface OverpassOptions {
  endpoint?: string;
  /** Endereço da busca por texto (Photon). */
  searchEndpoint?: string;
  /** Endereço do Nominatim, reserva da busca por texto e do lookup. */
  nominatimEndpoint?: string;
  /** Prazo de cada serviço na busca por texto (padrão 2 s). */
  searchTimeoutMs?: number;
  /** Onde avisar que a busca gratuita falhou (padrão: console.warn, que vai para o log do servidor). */
  log?: (line: string) => void;
  /** Identifica o app para os operadores do serviço (política de uso do Overpass). */
  contact?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: { osm_type?: string; osm_id?: number; osm_key?: string; countrycode?: string; osm_value?: string; type?: string; name?: string; street?: string; housenumber?: string; district?: string; city?: string; state?: string };
}

interface NominatimItem {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  name?: string;
  address?: Record<string, string>;
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

/**
 * Lugares (bares, cafés, restaurantes) do OpenStreetMap via Overpass. Dados © contribuidores do OpenStreetMap.
 * Nunca lança: qualquer falha vira `available: false` e o app segue só com os eventos do AskouT.
 * O servidor público é para desenvolvimento; em produção, usar instância própria ou um provedor contratado.
 */
/** Etiquetas do OpenStreetMap para cada tipo de lugar pedido. Sem pedido: bares, baladas, restaurantes e cafés. */
const DEFAULT_OSM_FILTER = { amenity: 'bar|pub|nightclub|cafe|restaurant|biergarten', leisure: '' };
const KIND_OSM: Record<PlaceKind, { amenity?: string[]; leisure?: string[] }> = {
  BAR: { amenity: ['bar', 'pub', 'biergarten'] },
  NIGHT: { amenity: ['nightclub'] },
  FOOD: { amenity: ['restaurant'] },
  CAFE: { amenity: ['cafe', 'ice_cream'] },
  CULTURE: { amenity: ['cinema', 'theatre', 'arts_centre'] },
  GAMES: { leisure: ['bowling_alley', 'amusement_arcade'] },
  OUTDOOR: { leisure: ['park'] },
  SPORT: { leisure: ['stadium', 'sports_centre'] },
};

/** Filtro da consulta do OpenStreetMap para os tipos pedidos, ou o de sempre. */
export function osmFilterFor(kinds: readonly PlaceKind[] | undefined): { amenity: string; leisure: string } {
  const picked = (kinds ?? []).map((k) => KIND_OSM[k]).filter(Boolean);
  if (picked.length === 0) return DEFAULT_OSM_FILTER;
  const amenity = [...new Set(picked.flatMap((p) => p.amenity ?? []))].sort().join('|');
  const leisure = [...new Set(picked.flatMap((p) => p.leisure ?? []))].sort().join('|');
  return { amenity, leisure };
}

export class OverpassPlaceSource implements PlaceSource {
  private readonly endpoint: string;
  private readonly searchEndpoint: string;
  private readonly nominatimEndpoint: string;
  private readonly contact: string;
  private readonly timeoutMs: number;
  private readonly searchTimeoutMs: number;
  private readonly log: (line: string) => void;
  private photonDownUntil = 0;
  private nominatimLastAt = Number.NEGATIVE_INFINITY;
  private readonly warnedAt = new Map<string, number>();
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; places: ExternalPlace[] }>();

  constructor(options: OverpassOptions = {}) {
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.searchEndpoint = options.searchEndpoint ?? DEFAULT_SEARCH_ENDPOINT;
    this.nominatimEndpoint = (options.nominatimEndpoint ?? DEFAULT_NOMINATIM_ENDPOINT).replace(/\/+$/, '');
    this.searchTimeoutMs = options.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
    this.log = options.log ?? ((line) => console.warn(line));
    this.contact = options.contact ?? 'sem-contato-configurado';
    this.timeoutMs = options.timeoutMs ?? 6000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async nearby(center: { lat: number; lng: number }, radiusM: number, limit: number, opts?: { kinds?: readonly PlaceKind[] }): Promise<{ available: boolean; places: ExternalPlace[] }> {
    // Arredondar a ~110 m deixa vários pedidos próximos compartilharem o cache e não expõe o ponto exato ao serviço externo.
    const lat = Math.round(center.lat * 1000) / 1000;
    const lng = Math.round(center.lng * 1000) / 1000;
    const filter = osmFilterFor(opts?.kinds);
    const key = `${lat},${lng},${radiusM}${filter === DEFAULT_OSM_FILTER ? '' : `|${filter.amenity}|${filter.leisure}`}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_TTL_MS) return { available: true, places: hit.places.slice(0, limit) };

    try {
      const around = `nwr(around:${Math.round(radiusM)},${lat},${lng})`;
      const parts = [filter.amenity ? `${around}[amenity~"^(${filter.amenity})$"][name];` : '', filter.leisure ? `${around}[leisure~"^(${filter.leisure})$"][name];` : ''].join('');
      const query = `[out:json][timeout:6];(${parts});out center ${Math.max(1, Math.min(limit, 60))};`;
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': `AskouT/0.1 (${this.contact})` },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) return { available: false, places: [] };
      const json = (await response.json()) as { elements?: OverpassElement[] };
      const places = parse(json.elements);
      if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, { at: this.now(), places });
      return { available: true, places: places.slice(0, limit) };
    } catch {
      return { available: false, places: [] };
    }
  }

  private get userAgent(): string {
    return `AskouT/0.1 (${this.contact})`;
  }

  private warn(kind: string, message: string): void {
    const last = this.warnedAt.get(kind);
    if (last !== undefined && this.now() - last < WARN_EVERY_MS) return;
    this.warnedAt.set(kind, this.now());
    this.log(`[osm] ${message}`);
  }

  /**
   * Qualquer lugar pelo nome ou endereço, com dados do OpenStreetMap. Gratuito; resultados guardados 10 minutos.
   * Primeiro o Photon (feito para buscar enquanto se digita); se ele falhar, o Nominatim, com no máximo 1 pedido por segundo.
   */
  async search(text: string, center: { lat: number; lng: number } | undefined, limit: number): Promise<{ available: boolean; places: ExternalPlace[] }> {
    const q = text.trim().replace(/\s+/g, ' ');
    const size = Math.max(1, Math.min(limit, 20));
    const params = new URLSearchParams({ q, limit: String(size) });
    if (center) {
      params.set('lat', String(Math.round(center.lat * 100) / 100));
      params.set('lon', String(Math.round(center.lng * 100) / 100));
    } else {
      params.set('bbox', BRAZIL_BBOX);
    }
    const key = `search|${params.toString().toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_TTL_MS) return { available: true, places: hit.places.map((p) => ({ ...p })) };
    const places = (this.now() >= this.photonDownUntil ? await this.searchPhoton(params, size) : undefined) ?? (await this.searchNominatim(q, center, size));
    if (!places) return { available: false, places: [] };
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { at: this.now(), places });
    return { available: true, places: places.map((p) => ({ ...p })) };
  }

  /** Photon; `undefined` quando falha (e aí fica 1 minuto sem tentar). */
  private async searchPhoton(params: URLSearchParams, size: number): Promise<ExternalPlace[] | undefined> {
    try {
      const response = await this.fetchImpl(`${this.searchEndpoint}?${params.toString()}`, {
        headers: { 'user-agent': this.userAgent },
        signal: AbortSignal.timeout(this.searchTimeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = (await response.json()) as { features?: PhotonFeature[] };
      return parsePhoton(json.features).slice(0, size);
    } catch (error) {
      this.photonDownUntil = this.now() + PHOTON_BACKOFF_MS;
      this.warn('photon', `busca no Photon falhou (${describe(error)}); usando o Nominatim por 1 minuto`);
      return undefined;
    }
  }

  /** Respeita o limite de 1 pedido por segundo do Nominatim: se o último foi agora há pouco, não pede. */
  private takeNominatimSlot(): boolean {
    if (this.now() - this.nominatimLastAt < NOMINATIM_MIN_INTERVAL_MS) return false;
    this.nominatimLastAt = this.now();
    return true;
  }

  /** Nominatim (reserva do Photon); `undefined` quando falha ou quando ainda não deu 1 segundo do último pedido. */
  private async searchNominatim(q: string, center: { lat: number; lng: number } | undefined, size: number): Promise<ExternalPlace[] | undefined> {
    if (!this.takeNominatimSlot()) return undefined;
    const params = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', countrycodes: 'br', 'accept-language': 'pt-BR', limit: String(size) });
    // Com posição, os resultados perto vêm primeiro (a caixa só dá preferência, não corta os de longe).
    if (center) {
      const lat = Math.round(center.lat * 100) / 100;
      const lng = Math.round(center.lng * 100) / 100;
      params.set('viewbox', `${lng - 0.5},${lat + 0.5},${lng + 0.5},${lat - 0.5}`);
    }
    try {
      const response = await this.fetchImpl(`${this.nominatimEndpoint}/search?${params.toString()}`, {
        headers: { 'user-agent': this.userAgent, 'accept-language': 'pt-BR' },
        signal: AbortSignal.timeout(this.searchTimeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return parseNominatim((await response.json()) as NominatimItem[]).slice(0, size);
    } catch (error) {
      this.warn('nominatim', `busca no Nominatim falhou (${describe(error)})`);
      return undefined;
    }
  }

  /** Um lugar do OpenStreetMap pelo id (`node/123`, `way/45`...), para confirmar que existe antes de criar o local. */
  async lookup(externalId: string): Promise<ExternalPlace | undefined> {
    const match = OSM_ID_RE.exec(externalId);
    if (!match) return undefined;
    try {
      const query = `[out:json][timeout:6];${match[1]}(${match[2]});out center tags;`;
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': this.userAgent },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = (await response.json()) as { elements?: OverpassElement[] };
      return parse(json.elements).find((p) => p.externalId === externalId);
    } catch (error) {
      // Overpass fora do ar: confere no Nominatim, para o lugar achado na busca poder virar local do AskouT.
      this.warn('overpass-lookup', `lookup no Overpass falhou (${describe(error)}); tentando o Nominatim`);
      return this.lookupNominatim(match[1]!, match[2]!, externalId);
    }
  }

  private async lookupNominatim(type: string, id: string, externalId: string): Promise<ExternalPlace | undefined> {
    if (!this.takeNominatimSlot()) return undefined;
    const params = new URLSearchParams({ osm_ids: `${OSM_LETTER[type]}${id}`, format: 'jsonv2', addressdetails: '1', 'accept-language': 'pt-BR' });
    try {
      const response = await this.fetchImpl(`${this.nominatimEndpoint}/lookup?${params.toString()}`, {
        headers: { 'user-agent': this.userAgent, 'accept-language': 'pt-BR' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return parseNominatim((await response.json()) as NominatimItem[], { keepAreas: true }).find((p) => p.externalId === externalId);
    } catch (error) {
      this.warn('nominatim-lookup', `lookup no Nominatim falhou (${describe(error)})`);
      return undefined;
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.name === 'TimeoutError' ? 'demorou demais' : error.message.slice(0, 80);
  return 'erro';
}

/** Resultados do Nominatim no mesmo formato dos do Photon: só do Brasil, sem bairro, cidade ou área. */
function parseNominatim(items: NominatimItem[] | undefined, opts: { keepAreas?: boolean } = {}): ExternalPlace[] {
  if (!Array.isArray(items)) return [];
  const out: ExternalPlace[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const a = item.address ?? {};
    const type = item.osm_type ? NOMINATIM_TYPES[item.osm_type] : undefined;
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    const name = item.name?.trim() || (a.road?.trim() && a.house_number?.trim() ? `${a.road.trim()}, ${a.house_number.trim()}` : undefined);
    if (!name || name.length > 120 || !type || typeof item.osm_id !== 'number' || !Number.isInteger(item.osm_id) || item.osm_id <= 0) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (a.country_code && a.country_code.toLowerCase() !== 'br') continue;
    if (!opts.keepAreas && (item.category === 'boundary' || (item.category === 'place' && item.type !== 'house'))) continue;
    const externalId = `${type}/${item.osm_id}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const street = [a.road, a.house_number].filter(Boolean).join(', ');
    const district = a.suburb ?? a.neighbourhood ?? a.city_district;
    const city = a.city ?? a.town ?? a.municipality ?? a.village;
    const address = [street, district, city, a.state].filter(Boolean).join(' - ').slice(0, 200);
    const isStreet = item.category === 'highway';
    out.push({ externalId, source: 'OSM', name, category: item.type ?? null, lat, lng, address: address || null, ...(isStreet ? { street: true } : {}) });
  }
  return out;
}

function parse(elements: OverpassElement[] | undefined): ExternalPlace[] {
  if (!Array.isArray(elements)) return [];
  const out: ExternalPlace[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    const name = el.tags?.name?.trim();
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!name || name.length > 120 || typeof el.id !== 'number' || typeof el.type !== 'string') continue;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const externalId = `${el.type}/${el.id}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const tags = el.tags ?? {};
    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(', ');
    const address = [street, tags['addr:suburb'], tags['addr:city']].filter(Boolean).join(' - ').slice(0, 200);
    const isStreet = typeof tags.highway === 'string' && !tags.amenity && !tags.leisure && !tags.tourism;
    out.push({ externalId, source: 'OSM', name, category: tags.amenity ?? tags.leisure ?? tags.tourism ?? null, lat, lng, ...(address ? { address } : {}), ...(isStreet ? { street: true } : {}) });
  }
  return out;
}

function parsePhoton(features: PhotonFeature[] | undefined): ExternalPlace[] {
  if (!Array.isArray(features)) return [];
  const out: ExternalPlace[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const p = f.properties ?? {};
    // Endereço com número (casa, prédio) costuma vir sem nome no OpenStreetMap: vira "Rua X, 123".
    const name = p.name?.trim() || (p.street?.trim() && p.housenumber?.trim() ? `${p.street.trim()}, ${p.housenumber.trim()}` : undefined);
    const type = p.osm_type ? PHOTON_TYPES[p.osm_type] : undefined;
    const [lng, lat] = f.geometry?.coordinates ?? [];
    if (!name || name.length > 120 || !type || typeof p.osm_id !== 'number' || !Number.isInteger(p.osm_id) || p.osm_id <= 0) continue;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // O app é do Brasil: um "Bico Doce" dos Açores só enche a lista. Bairro, cidade, vilarejo e área de proteção
    // (`place`, `boundary`) também não são lugar para combinar um encontro; endereço com número (`place=house`) fica.
    if (p.countrycode && p.countrycode.toUpperCase() !== 'BR') continue;
    if (p.osm_key === 'boundary' || (p.osm_key === 'place' && p.osm_value !== 'house')) continue;
    const externalId = `${type}/${p.osm_id}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const street = [p.street, p.housenumber].filter(Boolean).join(', ');
    const address = [street, p.district, p.city, p.state].filter(Boolean).join(' - ').slice(0, 200);
    const isStreet = p.osm_key === 'highway' || p.type === 'street';
    out.push({ externalId, source: 'OSM', name, category: p.osm_value ?? null, lat, lng, address: address || null, ...(isStreet ? { street: true } : {}) });
  }
  return out;
}
