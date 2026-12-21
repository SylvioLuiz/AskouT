import type { CoreDeps, PlaceKind } from './ports.ts';
import { PLACE_KINDS } from './ports.ts';
import type { EventPageService } from './event-page-service.ts';
import { forbidden, notFound, validationError } from './errors.ts';
import { distanceMeters, type LatLng } from './geo.ts';
import { chosenRadiusM, SUGGESTION_EXTERNAL_MAX_RADIUS_M, SUGGESTION_MAX_RADIUS_M, SUGGESTION_RADIUS_M } from './suggestion-service.ts';
import { loadTastes, tasteIdsOfCategory, tasteIdsOfEvent } from './tastes.ts';
import type { EventRef, PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';

/**
 * "Lugares bons para todos" de um evento: cada participante compartilha (se quiser) uma localização aproximada, e o app
 * sugere bares, eventos e lugares que ficam bem para o grupo todo, não só para duas pessoas como no NOW.
 *
 * Como escolhe: a matriz de distâncias (cada lugar candidato × cada pessoa) dá, para cada lugar, a distância média e a
 * da pessoa que fica mais longe. A busca parte da mediana geométrica do grupo (o ponto que soma menos deslocamento) e a
 * ordem pesa as duas: um lugar bom é perto em média e não deixa ninguém muito longe.
 *
 * Privacidade: a posição é guardada arredondada a ~1 km, nunca é mostrada a ninguém (nem no mapa) e as distâncias da
 * resposta são médias e máximos do grupo, também arredondados.
 */

/** Climas que a pessoa pode pedir (os mesmos ids do Descobrir, para o app reaproveitar nomes e ícones). */
export const EVENT_PLACE_VIBES = ['CALM', 'MUSIC', 'MEET', 'BUDGET', 'RATED'] as const;
export type EventPlaceVibe = (typeof EVENT_PLACE_VIBES)[number];

/** Precisão guardada: 0,01 grau (~1 km). */
const POSITION_STEP = 0.01;
/** Localização compartilhada vale por 30 dias; depois a pessoa precisa compartilhar de novo. */
export const EVENT_PLACE_POSITION_TTL_MS = 30 * 24 * 3_600_000;
/** Sugestões só fazem sentido com ao menos duas pessoas. */
export const EVENT_PLACE_MIN_PEOPLE = 2;
export const EVENT_PLACE_MAX_ITEMS = 15;
/** Distâncias na resposta: arredondadas a 100 m. */
const DISTANCE_STEP_M = 100;

export interface EventPlaceItem {
  key: string;
  source: 'EVENT' | 'VENUE' | 'OSM' | 'GOOGLE';
  title: string;
  /** Local do AskouT (evento ou rolê cadastrado): leva à página do local. */
  venueId?: string;
  /** Evento do AskouT: leva à página do evento. */
  eventId?: string;
  venueName: string;
  category: string | null;
  startsAt: string | null;
  endsAt: string | null;
  sample: boolean;
  lat: number;
  lng: number;
  /** Nota do AskouT (média das avaliações), quando houver. */
  rating: number | null;
  ratingCount: number | null;
  photoRef: string | null;
  photoAuthor: string | null;
  mapsUri: string | null;
  /** Gostos (tipos de rolê) do lugar. */
  tasteIds: string[];
  /** Distância até você (null se você não compartilhou), média do grupo e de quem fica mais longe, em metros. */
  myDistanceM: number | null;
  avgDistanceM: number;
  maxDistanceM: number;
  /** Por que o lugar entrou ("Fica bem para todos", "Está rolando agora"...). */
  reasons: string[];
}

export interface EventPlacesView {
  /** Você compartilhou a sua localização com este evento. */
  shared: boolean;
  /** Quem participa (dono, confirmados e o grupo do evento) e quantos compartilharam. */
  participantCount: number;
  sharedCount: number;
  /** Quem compartilhou (só perfis, nunca a posição). */
  sharers: PublicProfile[];
  /** NEED_MORE: menos de duas pessoas compartilharam. */
  reason: 'NEED_MORE' | null;
  /** Ponto de equilíbrio do grupo, arredondado (~1 km). Nulo sem gente suficiente. */
  center: LatLng | null;
  radiusM: number;
  placesAvailable: boolean;
  items: EventPlaceItem[];
}

export interface EventPlacesQuery {
  vibes?: unknown;
  tastes?: unknown;
  radiusKm?: unknown;
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;
const roundCoord = (n: number) => Math.round(roundTo(n, POSITION_STEP) * 100) / 100;
const roundDistance = (m: number) => Math.round(roundTo(m, DISTANCE_STEP_M));

/** Lista vinda da URL ("A,B" ou ["A","B"]), só com os valores permitidos, sem repetir. */
function parseList(value: unknown, allowed: readonly string[], max = 12): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const id = v.trim().toUpperCase();
    if (allowed.includes(id) && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Mediana geométrica (Weiszfeld): o ponto que minimiza a soma das distâncias até todos. Num grupo, é o "meio do
 * caminho" que menos faz a turma andar e, ao contrário da média, não é puxado por uma pessoa que mora longe.
 * As contas são num plano local (graus de longitude encolhidos pela latitude), que basta para uma cidade.
 */
export function geometricMedian(points: readonly LatLng[]): LatLng {
  if (points.length === 0) throw new Error('sem pontos');
  const cos = Math.max(0.01, Math.cos((points.reduce((s, p) => s + p.lat, 0) / points.length) * (Math.PI / 180)));
  const xy = points.map((p) => ({ x: p.lng * cos, y: p.lat }));
  let x = xy.reduce((s, p) => s + p.x, 0) / xy.length;
  let y = xy.reduce((s, p) => s + p.y, 0) / xy.length;
  for (let i = 0; i < 100; i += 1) {
    let wx = 0;
    let wy = 0;
    let w = 0;
    let onPoint = false;
    for (const p of xy) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < 1e-9) {
        onPoint = true;
        continue;
      }
      wx += p.x / d;
      wy += p.y / d;
      w += 1 / d;
    }
    if (w === 0) break;
    const nx = wx / w;
    const ny = wy / w;
    const moved = Math.hypot(nx - x, ny - y);
    x = nx;
    y = ny;
    if (moved < 1e-7 || (onPoint && moved < 1e-6)) break;
  }
  return { lat: y, lng: x / cos };
}

/**
 * Matriz de distâncias: para cada lugar, a distância até cada pessoa. Devolve a média e o máximo (em metros) de cada
 * lugar, na ordem dos lugares.
 */
export function distanceMatrix(places: readonly LatLng[], people: readonly LatLng[]): { avg: number; max: number; each: number[] }[] {
  return places.map((place) => {
    const each = people.map((p) => distanceMeters(place, p));
    const sum = each.reduce((s, d) => s + d, 0);
    return { avg: each.length > 0 ? sum / each.length : 0, max: each.length > 0 ? Math.max(...each) : 0, each };
  });
}

/** Custo de um lugar em km: metade a média do grupo, metade quem fica mais longe (ninguém sai muito prejudicado). */
export function fairnessCostKm(avgM: number, maxM: number): number {
  return (0.5 * avgM + 0.5 * maxM) / 1000;
}

/** Raio automático: cresce com o tamanho do grupo no mapa (3 km para quem está perto, até 25 km). */
export function groupRadiusM(center: LatLng, people: readonly LatLng[]): number {
  const far = Math.max(0, ...people.map((p) => distanceMeters(center, p)));
  return Math.round(Math.min(SUGGESTION_MAX_RADIUS_M, Math.max(SUGGESTION_RADIUS_M, far * 0.4)));
}

const LOUD = ['NIGHT', 'SHOW'];
const CALM = ['CAFE', 'CULTURE', 'OUTDOOR', 'FOOD'];
const SOCIAL = ['BAR', 'NIGHT', 'SHOW', 'GAMES', 'RPG'];
const CHEAP = ['BAR', 'CAFE', 'OUTDOOR'];
const MUSIC_KINDS = ['SHOW', 'NIGHT', 'PARTY'];
const RATED_MIN = 4.3;

interface Candidate {
  item: Omit<EventPlaceItem, 'myDistanceM' | 'avgDistanceM' | 'maxDistanceM' | 'reasons'>;
  eventKind: string | null;
  free: boolean;
  happeningNow: boolean;
}

/** O lugar combina com o clima pedido? */
function fitsVibe(vibe: EventPlaceVibe, c: Candidate): boolean {
  const tastes = c.item.tasteIds;
  const loud = tastes.some((t) => LOUD.includes(t)) || (c.eventKind !== null && MUSIC_KINDS.includes(c.eventKind));
  switch (vibe) {
    case 'CALM':
      return !loud && tastes.some((t) => CALM.includes(t));
    case 'MUSIC':
      return loud;
    case 'MEET':
      return c.item.source === 'EVENT' || tastes.some((t) => SOCIAL.includes(t));
    case 'BUDGET':
      return (c.item.source === 'EVENT' && c.free) || (!tastes.includes('NIGHT') && tastes.some((t) => CHEAP.includes(t)));
    case 'RATED':
      return c.item.rating !== null && c.item.rating >= RATED_MIN;
  }
}

const VIBE_REASON: Record<EventPlaceVibe, string> = {
  CALM: 'Clima mais tranquilo',
  MUSIC: 'Tem música e agito',
  MEET: 'Bom para a turma toda',
  BUDGET: 'Costuma sair mais em conta',
  RATED: 'Bem avaliado no AskouT',
};

export class EventPlacesService {
  private readonly deps: CoreDeps;
  private readonly events: EventPageService;

  constructor(deps: CoreDeps, events: EventPageService) {
    this.deps = deps;
    this.events = events;
  }

  /** Quem participa do evento criado por uma pessoa: dono, confirmados e quem está no grupo do evento. */
  private async context(viewerId: string, rawId: unknown): Promise<{ ref: EventRef; participantIds: string[]; startsAt: Date | null; endsAt: Date | null }> {
    const { ref, moderatorId } = await this.events.access(viewerId, rawId);
    if (ref.source !== 'USER' || moderatorId === null) throw notFound('Sugestões de lugares só existem em eventos criados por pessoas');
    const { eventRoom, conversations, posts } = this.deps;
    const ids = new Set<string>([moderatorId]);
    for (const g of await eventRoom.listGoing(ref)) ids.add(g.userId);
    for (const groupId of await conversations.groupIdsForEventPost(ref.id)) {
      const conversation = await conversations.findById(groupId);
      if (conversation?.type !== 'GROUP') continue;
      for (const id of (await conversations.participantIds(groupId)) ?? []) ids.add(id);
    }
    if (!ids.has(viewerId)) throw forbidden('Só quem vai ao evento vê as sugestões de lugares');
    const post = (await posts.findById(ref.id))?.post;
    return { ref, participantIds: [...ids], startsAt: post?.eventStartsAt ?? null, endsAt: post?.eventEndsAt ?? null };
  }

  /** Compartilha a sua localização (arredondada a ~1 km) com o evento. */
  async share(viewerId: string, rawId: unknown, input: { lat?: unknown; lng?: unknown }): Promise<{ shared: true }> {
    const lat = typeof input.lat === 'number' ? input.lat : Number(input.lat);
    const lng = typeof input.lng === 'number' ? input.lng : Number(input.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw validationError('Localização inválida', { lat: 'Localização inválida' });
    const { ref } = await this.context(viewerId, rawId);
    await this.deps.eventRoom.savePlacePosition(ref, viewerId, { lat: roundCoord(lat), lng: roundCoord(lng) }, this.deps.clock.now());
    return { shared: true };
  }

  /** Para de compartilhar a localização com o evento. */
  async stopSharing(viewerId: string, rawId: unknown): Promise<{ shared: false }> {
    const { ref } = await this.events.access(viewerId, rawId);
    await this.deps.eventRoom.deletePlacePosition(ref, viewerId);
    return { shared: false };
  }

  async forEvent(viewerId: string, rawId: unknown, query: EventPlacesQuery = {}): Promise<EventPlacesView> {
    const { ref, participantIds, startsAt, endsAt } = await this.context(viewerId, rawId);
    const { eventRoom, blocks, users, clock } = this.deps;
    const now = clock.now();
    const members = new Set(participantIds);
    // Só quem ainda participa e compartilhou há menos de 30 dias.
    const positions = (await eventRoom.listPlacePositions(ref)).filter((p) => members.has(p.userId) && now.getTime() - p.updatedAt.getTime() <= EVENT_PLACE_POSITION_TTL_MS);
    const mine = positions.find((p) => p.userId === viewerId);
    const hidden = new Set(await blocks.listRelatedIds(viewerId));
    const sharerIds = positions.map((p) => p.userId).filter((u) => u === viewerId || !hidden.has(u));
    const sharers = (await users.findProfilesByIds(sharerIds)).map(toPublicProfile);
    const base = { shared: mine !== undefined, participantCount: members.size, sharedCount: positions.length, sharers };
    if (positions.length < EVENT_PLACE_MIN_PEOPLE) return { ...base, reason: 'NEED_MORE', center: null, radiusM: 0, placesAvailable: true, items: [] };

    const vibes = parseList(query.vibes, EVENT_PLACE_VIBES) as EventPlaceVibe[];
    const catalog = await loadTastes(this.deps);
    const tastes = parseList(query.tastes, catalog.map((t) => t.id.toUpperCase())).map((id) => catalog.find((t) => t.id.toUpperCase() === id)!.id);

    const people = positions.map((p) => ({ lat: p.lat, lng: p.lng }));
    const center = geometricMedian(people);
    const radiusM = chosenRadiusM(query.radiusKm) ?? groupRadiusM(center, people);

    // Eventos do AskouT na janela do evento (ou nas próximas 12 horas, se ele já começou ou não tem data).
    const from = startsAt && startsAt > now ? new Date(startsAt.getTime() - 2 * 3_600_000) : now;
    const to = new Date(Math.max(from.getTime() + 12 * 3_600_000, endsAt?.getTime() ?? 0));
    const kinds = tastes.filter((t): t is PlaceKind => (PLACE_KINDS as readonly string[]).includes(t));
    const [events, venues, external] = await Promise.all([
      this.deps.places.findEventsNear(center, radiusM, from, to, 40),
      this.deps.discovery.listVenuesNear(center, radiusM, 60),
      this.deps.placeSource.nearby(center, Math.min(radiusM, SUGGESTION_EXTERNAL_MAX_RADIUS_M), 20, kinds.length > 0 ? { kinds } : undefined),
    ]);

    const candidates: Candidate[] = [];
    const seen = new Set<string>();
    const nameKey = (name: string) => name.trim().toLowerCase();
    for (const { event, venue } of events) {
      if (event.postponedAt || event.cancelledAt || seen.has(`venue:${venue.id}`)) continue;
      seen.add(`venue:${venue.id}`);
      seen.add(nameKey(venue.name));
      candidates.push({
        item: { key: `event:${event.id}`, source: 'EVENT', title: event.title, venueId: venue.id, eventId: event.id, venueName: venue.name, category: venue.category, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString(), sample: event.isSample || venue.isSample, lat: venue.lat, lng: venue.lng, rating: null, ratingCount: null, photoRef: null, photoAuthor: null, mapsUri: null, tasteIds: tasteIdsOfEvent(catalog, { kind: event.kind }, venue.category) },
        eventKind: event.kind,
        free: event.isFree,
        happeningNow: event.startsAt <= now && event.endsAt > now,
      });
    }
    for (const venue of venues) {
      if (venue.isSample || venue.isOrganization || seen.has(`venue:${venue.id}`) || seen.has(nameKey(venue.name))) continue;
      seen.add(`venue:${venue.id}`);
      seen.add(nameKey(venue.name));
      candidates.push({
        item: { key: `venue:${venue.id}`, source: 'VENUE', title: venue.name, venueId: venue.id, venueName: venue.name, category: venue.category, startsAt: null, endsAt: null, sample: false, lat: venue.lat, lng: venue.lng, rating: null, ratingCount: null, photoRef: null, photoAuthor: null, mapsUri: null, tasteIds: tasteIdsOfCategory(catalog, venue.category) },
        eventKind: null,
        free: false,
        happeningNow: false,
      });
    }
    for (const p of external.places) {
      if (seen.has(nameKey(p.name))) continue;
      seen.add(nameKey(p.name));
      candidates.push({
        item: { key: `${p.source.toLowerCase()}:${p.externalId}`, source: p.source, title: p.name, venueName: p.name, category: p.category, startsAt: null, endsAt: null, sample: false, lat: p.lat, lng: p.lng, rating: null, ratingCount: null, photoRef: p.photoRef ?? null, photoAuthor: p.photoAuthor ?? null, mapsUri: p.mapsUri ?? null, tasteIds: tasteIdsOfCategory(catalog, p.category) },
        eventKind: null,
        free: false,
        happeningNow: false,
      });
    }

    // Nota do AskouT dos locais cadastrados (o clima "Bem avaliado" e o desempate usam).
    await Promise.all(
      candidates.map(async (c) => {
        if (!c.item.venueId) return;
        const r = await this.deps.places.venueRating(c.item.venueId, viewerId);
        if (r.count > 0) {
          c.item.rating = Math.round((r.sum / r.count) * 10) / 10;
          c.item.ratingCount = r.count;
        }
      }),
    );

    const inRadius = candidates.filter((c) => distanceMeters(c.item, center) <= radiusM);
    const filtered = inRadius.filter((c) => (tastes.length === 0 || c.item.tasteIds.some((t) => tastes.includes(t))) && (vibes.length === 0 || vibes.some((v) => fitsVibe(v, c))));
    const matrix = distanceMatrix(
      filtered.map((c) => c.item),
      people,
    );
    const myAt = mine ? { lat: mine.lat, lng: mine.lng } : undefined;
    const scored = filtered.map((c, i) => {
      const { avg, max } = matrix[i]!;
      let cost = fairnessCostKm(avg, max);
      const reasons: string[] = [];
      if (c.happeningNow) {
        cost -= 1;
        reasons.push('Está rolando agora');
      } else if (c.item.source === 'EVENT') {
        cost -= 0.6;
        reasons.push('Tem evento no dia');
      }
      if (c.item.rating !== null) cost -= (c.item.rating - 3.5) * 0.4;
      for (const v of vibes) if (fitsVibe(v, c)) reasons.push(VIBE_REASON[v]);
      return { c, avg, max, cost, reasons };
    });
    scored.sort((a, b) => a.cost - b.cost || a.max - b.max);
    // "Fica bem para todos": quem fica mais longe anda perto do mínimo possível entre os lugares achados.
    const bestMax = Math.min(...scored.map((s) => s.max));
    const items: EventPlaceItem[] = scored.slice(0, EVENT_PLACE_MAX_ITEMS).map(({ c, avg, max, reasons }) => ({
      ...c.item,
      myDistanceM: myAt ? roundDistance(distanceMeters(c.item, myAt)) : null,
      avgDistanceM: roundDistance(avg),
      maxDistanceM: roundDistance(max),
      reasons: [...(max <= bestMax * 1.15 + 500 ? ['Fica bem para todos'] : []), ...reasons],
    }));
    return { ...base, reason: null, center: { lat: roundCoord(center.lat), lng: roundCoord(center.lng) }, radiusM, placesAvailable: external.available, items };
  }
}
