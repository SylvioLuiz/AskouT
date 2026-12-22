import { SEARCH_SIGNAL_RETENTION_DAYS, deriveSearch } from './taste-profile.ts';
import { byDayAndNightlife } from './explore-priority.ts';
import { dailySession, isDailyEvent } from './daily-session.ts';
import { ratingView } from './venue-service.ts';
import { notFound, validationError } from './errors.ts';
import { fold, nameMatches, normalizeTag, placeMatchesQuery, searchWords } from './explore-match.ts';
import { distanceMeters } from './geo.ts';
import { VISITOR_ID } from './visitor.ts';
import { isAdultEvent } from './adult-content.ts';
import { categoriesForText, loadTastes, tasteIdsOfEvent } from './tastes.ts';
import type { CoreDeps } from './ports.ts';
import type { BoostService } from './boost-service.ts';
import type { ProfileService } from './profile-service.ts';
import type { EventKind, ExternalPlace, PlaceEventRecord, PostRecord, Profile, VenueHours, VenueRecord } from './types.ts';
import { isEventKindKey, loadEventTypes } from './event-types.ts';
import { rankEvents } from './event-rank.ts';
import { firstStart, groupSeries } from './event-series.ts';
import type { EventDateRef } from './event-series.ts';
import type { EventSection } from './event-rank.ts';

export const EXPLORE_DEFAULT_RADIUS_KM = 100;
export const EXPLORE_MAX_RADIUS_KM = 200;
/** Busca por nome ou #tag não limita por distância: procura em qualquer lugar (o raio vale só para o que aparece ao abrir). */
export const EXPLORE_SEARCH_RADIUS_M = 1_000_000;
export const EXPLORE_MAX_OFFSET = 2000;
export const EXPLORE_MAX_SPAN_DAYS = 62;
export const EXPLORE_DEFAULT_SPAN_DAYS = 30;
/** Busca pelo nome sem período escolhido: evento com o texto no título aparece até um ano à frente. */
export const EXPLORE_NAME_HORIZON_DAYS = 365;
/** Feed da Home (locais seguidos): traz todos os eventos dos locais seguidos, também os de daqui a semanas. */
export const FOLLOWED_SPAN_DAYS = 365;
/** Sem corte prático: todos os eventos dos locais seguidos que ainda não acabaram (o teto só protege o servidor). */
export const FOLLOWED_LIMIT = 500;
export const EXPLORE_QUERY_MAX = 80;
/** Mínimo de letras para gastar uma busca paga no Google. */
const GOOGLE_SEARCH_MIN_CHARS = 3;
/** Resultado gratuito a mais que isto da pessoa não conta como "achou": um homônimo em outra cidade não esconde o lugar daqui. */
const NEAR_ENOUGH_M = 30_000;
/** Dois resultados com o mesmo nome a até 1 km um do outro são o mesmo lugar (na busca para vincular um rolê). */
const SAME_PLACE_M = 1000;
/** "Bombando": mínimo de pessoas com presença confirmada num evento que está acontecendo agora. */
export const EXPLORE_HOT_MIN_GOING = 5;
/** Raio máximo para a busca de lugares em fontes externas (OpenStreetMap/Google). */
export const EXPLORE_EXTERNAL_MAX_RADIUS_M = 10_000;
/** Quanto a lista espera as fontes de fora (Google/OpenStreetMap) por perto; passou disso, mostra só os locais do AskouT. */
export const EXPLORE_EXTERNAL_DEADLINE_MS = 1500;
/** Prazo de cada busca de lugar pelo nome nas fontes de fora (OpenStreetMap, Google): passou disso, segue sem ela. */
const PLACE_SEARCH_DEADLINE_MS = 2500;

/** Espera `p` até `ms`; se demorar ou falhar, devolve `fallback` (a resposta atrasada ainda alimenta o cache da fonte). */
function withDeadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}
const EVENT_LIMIT = 40;
/** Datas lidas além da página pedida, para juntar as do mesmo evento antes de contar a página. */
const SERIES_POOL = 5000;
/** Sugestões ao digitar: datas lidas para sobrarem 3 eventos diferentes. */
const SUGGEST_POOL = 60;
const VENUE_LIMIT = 15;
/** Locais trazidos pelo tipo cadastrado na busca por texto ("balada"): os mais perto primeiro. */
const CATEGORY_VENUE_LIMIT = 80;
const MAP_PLACE_LIMIT = 40;
const TAG_LIMIT = 10;
const PEOPLE_LIMIT = 10;
/** Quantos eventos públicos criados por pessoas entram numa página do Explorar. */
const PEOPLE_EVENT_LIMIT = 40;
/** Quantos eventos de pessoas do período são olhados por página do Explorar. */
const PEOPLE_EVENT_ROWS = 500;
const DAY_MS = 86_400_000;
/** Início: quantos eventos dos amigos aparecem no topo (os que começam antes primeiro). */
export const FRIENDS_EVENTS_LIMIT = 100;
/** "Veja mais" na Home: quantos eventos por página, e até onde olhar para a frente (sem limite prático de data). */
export const DISCOVER_PAGE = 15;
export const DISCOVER_SPAN_DAYS = 365 * 5;
/** Teto de segurança (não um corte do conteúdo): o Veja mais olha todos os eventos que ainda não acabaram. */
const DISCOVER_POOL = 50_000;
const DISCOVER_MAX_OFFSET = 50_000;
/** Maior raio do filtro de localização da Home (o mesmo do Explorar). */
const DISCOVER_MAX_RADIUS_KM = 200;
/** "Para você" de locais: quantos locais para seguir a Home mostra. */
export const SUGGESTED_VENUES_LIMIT = 12;
/** Raios (m) tentados em ordem até achar locais suficientes perto da pessoa; o último é "qualquer distância". */
const SUGGESTED_RADII_M = [15_000, 50_000, 150_000, 0];

/** Quanto mais perto, mais cedo: faixas em vez de metro a metro, para o dia do evento ainda ordenar dentro da faixa. */
function distanceBand(distanceM: number | null): number {
  if (distanceM === null) return 0;
  if (distanceM <= 10_000) return 0;
  if (distanceM <= 30_000) return 1;
  if (distanceM <= 100_000) return 2;
  return 3;
}

export interface SuggestedVenueItem {
  id: string;
  name: string;
  category: string | null;
  address: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  distanceM: number | null;
  followerCount: number;
  /** Próximo evento do local, quando há. */
  next: { title: string; startsAt: string } | null;
}

export interface ExploreInput {
  q?: unknown;
  lat?: unknown;
  lng?: unknown;
  radiusKm?: unknown;
  /** Quantos eventos pular, para carregar mais ao rolar. */
  offset?: unknown;
  from?: unknown;
  to?: unknown;
  kind?: unknown;
  free?: unknown;
  /** "Bombando": só eventos acontecendo agora com muita gente confirmada. */
  hot?: unknown;
  /** `false`: a pessoa desligou o uso do comportamento, então esta busca não vira sinal de gosto. */
  track?: unknown;
  /** A pessoa pediu "Procurar no Google" na busca por nome. */
  google?: unknown;
  /** Período padrão ("Próximos 30 dias"): na busca pelo nome, o título que combina vale até um ano à frente. */
  anyDate?: unknown;
  /** Busca com texto só dentro do raio (a busca no mapa, "Buscar nesta área"). Sem isto, texto procura em qualquer distância. */
  area?: unknown;
}

/** Sugestões enquanto a pessoa digita: poucas linhas de cada, pelo começo das palavras. */
export interface ExploreSuggestView {
  q: string;
  venues: { id: string; name: string; category: string | null; distanceM: number | null }[];
  events: { id: string; title: string; startsAt: string; endsAt: string; venueName: string }[];
  tags: { tag: string; count: number }[];
  people: { userId: string; username: string; displayName: string; avatarUrl: string | null }[];
}

export interface ExploreEventItem {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  kind: EventKind;
  isFree: boolean;
  imageUrl: string | null;
  tags: string[];
  /** Dado de exemplo para teste, nunca um evento real. */
  sample: boolean;
  venue: { id: string; name: string; address: string | null; category: string | null; lat: number; lng: number; logoUrl: string | null };
  distanceM: number | null;
  /** Quem consulta já postou este evento no próprio perfil (só na consulta de um evento). */
  postedByMe?: boolean;
  /** Quantas pessoas confirmaram presença (só no filtro "Bombando"). */
  goingCount?: number;
  /** Impulsionado (anúncio pago) pelo responsável do local. A tela mostra “Patrocinado”. */
  sponsored?: boolean;
  /** Evento criado por uma pessoa (público): quem criou. Sem isto, o evento é de um local. */
  author?: { userId: string; username: string; displayName: string; avatarUrl: string | null };
  /**
   * Acontece todo dia entre duas datas (exposição, temporada): `startsAt`/`endsAt` são a sessão do dia (ou a próxima),
   * e aqui ficam o primeiro dia (com o horário de abertura) e o último (com o de fechamento).
   */
  daily?: { from: string; until: string };
  /** Quando o evento foi publicado no AskouT (só no "Veja mais"): a Home o encaixa entre os posts por esta data. */
  publishedAt?: string;
  /** Cancelado por quem organiza. Só vem quando está cancelado. */
  cancelled?: boolean;
  /** Só para maiores de 18 (ver adult-content.ts). Só vem quando é: some da resposta para quem não pode ver. */
  adultOnly?: boolean;
  /** Adiado sem nova data (a data guardada é a antiga). Só vem quando está adiado. */
  postponed?: boolean;
  /** Listas da Home e do Explorar: as próximas datas do mesmo evento no mesmo lugar, que não aparecem como outros itens. */
  otherDates?: EventDateRef[];
}

export interface ExplorePlaceItem {
  key: string;
  source: 'ASKOUT' | 'GOOGLE' | 'OSM';
  name: string;
  category: string | null;
  address: string | null;
  lat: number;
  lng: number;
  sample: boolean;
  distanceM: number | null;
  rating: number | null;
  ratingCount: number | null;
  photoRef: string | null;
  photoAuthor: string | null;
  mapsUri: string | null;
  /** Só em local do AskouT: o que a lista mostra do perfil (logo, seguidores, horários) e se a pessoa já segue. */
  venue: ExplorePlaceVenue | null;
  /** Local impulsionado (anúncio pago). A tela mostra “Patrocinado”. */
  sponsored?: boolean;
  /** Só uma rua, sem número (busca por endereço): ao vincular, o app pede o número. */
  street?: boolean;
}

export interface ExplorePlaceVenue {
  id: string;
  logoUrl: string | null;
  hours: VenueHours | null;
  followerCount: number;
  following: boolean;
  claimed: boolean;
  /** Capa do local (a imagem enviada para ele); a lista mostra no card. */
  coverUrl: string | null;
}

export interface ExploreView {
  /** NEARBY: sem texto (eventos perto); TAG: busca por #; SEARCH: busca por texto. */
  mode: 'NEARBY' | 'TAG' | 'SEARCH';
  q: string;
  /** Houve posição para filtrar por distância. */
  located: boolean;
  radiusKm: number;
  from: string;
  to: string;
  events: ExploreEventItem[];
  /** Há mais eventos depois destes (pedir de novo com `offset`). */
  hasMore: boolean;
  offset: number;
  places: ExplorePlaceItem[];
  people: Awaited<ReturnType<ProfileService['search']>>;
  tags: { tag: string; count: number }[];
  /** false quando a fonte externa de lugares não respondeu. */
  placesAvailable: boolean;
  /** Dá para pedir a busca no Google (`google=1`): o nome digitado ainda não foi procurado lá. */
  canSearchGoogle?: boolean;
  /** O Google atingiu o limite do dia: a busca segue só no AskouT e no OpenStreetMap. */
  googlePaused?: true;
}

function parseNumber(raw: unknown, field: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(n)) throw validationError('Valor inválido', { [field]: 'Informe um número' });
  return n;
}

function parseDate(raw: unknown, field: string): Date | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const d = typeof raw === 'string' ? new Date(raw) : undefined;
  if (!d || Number.isNaN(d.getTime())) throw validationError('Data inválida', { [field]: 'Use o formato ISO 8601' });
  return d;
}

function parseBool(raw: unknown): boolean {
  return raw === true || raw === 'true' || raw === '1' || raw === 1;
}

/**
 * `at`: a partir de quando a tela olha (agora, ou o começo do período). Evento que acontece todo dia entre duas datas
 * sai com o horário da sessão desse dia (ou da próxima) e `daily` com o período inteiro; assim qualquer versão do app
 * mostra "hoje, 14h às 20h" em vez de "acontecendo agora, até daqui a um mês".
 */
export function toEventItem(event: PlaceEventRecord, venue: VenueRecord, distanceM: number | null, at: Date): ExploreEventItem {
  const daily = isDailyEvent(event.startsAt, event.endsAt);
  const session = dailySession(event.startsAt, event.endsAt, at);
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
    ...(daily ? { daily: { from: event.startsAt.toISOString(), until: event.endsAt.toISOString() } } : {}),
    kind: event.kind,
    isFree: event.isFree,
    // Evento sem imagem usa a capa do estabelecimento.
    imageUrl: event.imageUrl ?? venue.coverUrl ?? null,
    tags: [...event.tags],
    sample: event.isSample || venue.isSample,
    venue: { id: venue.id, name: venue.name, address: venue.address, category: venue.category, lat: venue.lat, lng: venue.lng, logoUrl: venue.logoUrl ?? null },
    distanceM: distanceM === null ? null : Math.round(distanceM),
    ...(event.createdAt ? { publishedAt: event.createdAt.toISOString() } : {}),
    ...(event.cancelledAt ? { cancelled: true } : {}),
    ...(event.postponedAt && !event.postponedFrom ? { postponed: true } : {}),
    ...(isAdultEvent(event, venue) ? { adultOnly: true } : {}),
  };
}

/** Evento criado por uma pessoa (um post com evento) no formato da lista. Sem título ou datas, não é evento: `undefined`. */
function personEventItem(post: PostRecord, venue: VenueRecord | undefined, distanceM: number | null, author: Profile): ExploreEventItem | undefined {
  if (post.eventTitle === null || !post.eventStartsAt || !post.eventEndsAt) return undefined;
  return {
    id: post.id,
    title: post.eventTitle,
    description: post.caption,
    startsAt: post.eventStartsAt.toISOString(),
    endsAt: post.eventEndsAt.toISOString(),
    kind: post.eventKind,
    isFree: false,
    imageUrl: venue?.coverUrl ?? null,
    tags: [],
    sample: venue?.isSample ?? false,
    venue: venue
      ? { id: venue.id, name: venue.name, address: venue.address, category: venue.category, lat: venue.lat, lng: venue.lng, logoUrl: venue.logoUrl ?? null }
      : { id: '', name: post.placeName ?? '', address: post.placeAddress, category: null, lat: 0, lng: 0, logoUrl: null },
    distanceM: distanceM === null ? null : Math.round(distanceM),
    author: { userId: author.userId, username: author.username, displayName: author.displayName, avatarUrl: author.avatarUrl ?? null },
    publishedAt: post.createdAt.toISOString(),
    ...(post.eventCancelledAt ? { cancelled: true } : {}),
    ...(post.eventPostponedAt && !post.eventPostponedFrom ? { postponed: true } : {}),
  };
}

/** Quantos anúncios a Home mostra de uma vez. */
export const EXPLORE_SPONSORED_LIMIT = 2;

/** Parâmetros opcionais das seções da Home: posição, semente da abertura do app e se pode personalizar. */
export interface SectionInput {
  lat?: unknown;
  lng?: unknown;
  seed?: unknown;
  personalize?: unknown;
}

export class ExploreService {
  private readonly deps: CoreDeps;
  private readonly profiles: ProfileService;
  private readonly boosts: BoostService;

  constructor(deps: CoreDeps, profiles: ProfileService, boosts: BoostService) {
    this.boosts = boosts;
    this.deps = deps;
    this.profiles = profiles;
  }

  /** Eventos que ainda não acabaram nos locais que a pessoa segue, para o feed. */
  async followedEvents(actorId: string, input: SectionInput = {}): Promise<{ events: ExploreEventItem[] }> {
    const venueIds = await this.deps.places.listFollowedVenueIds(actorId);
    if (venueIds.length === 0) return { events: [] };
    const from = this.deps.clock.now();
    const to = new Date(from.getTime() + FOLLOWED_SPAN_DAYS * DAY_MS);
    const found = await this.deps.places.searchEvents({ from, to, venueIds, limit: FOLLOWED_LIMIT });
    const items = found.map((r) => toEventItem(r.event, r.venue, null, from));
    return { events: await this.rankSection(actorId, groupSeries(items), 'followed', input) };
  }

  /**
   * Início: eventos criados pelos amigos (seguimento mútuo) que ainda não acabaram, os que começam antes primeiro.
   * Vêm antes dos eventos dos locais. Uma consulta pelos autores (só os amigos), mais uma para os perfis e uma por local.
   */
  async friendsEvents(actorId: string, input: SectionInput = {}): Promise<{ events: ExploreEventItem[] }> {
    const friendIds = await this.deps.follows.listFriendIds(actorId);
    if (friendIds.length === 0) return { events: [] };
    const from = this.deps.clock.now();
    const to = new Date(from.getTime() + FOLLOWED_SPAN_DAYS * DAY_MS);
    const rows = await this.deps.posts.listUpcomingEventsByAuthors(friendIds, from, to, FRIENDS_EVENTS_LIMIT);
    if (rows.length === 0) return { events: [] };
    const venueIds = [...new Set(rows.flatMap(({ post }) => (post.placeVenueId ? [post.placeVenueId] : [])))];
    const [profiles, venues] = await Promise.all([
      this.deps.users.findProfilesByIds([...new Set(rows.map(({ post }) => post.authorId))]),
      Promise.all(venueIds.map((id) => this.deps.places.findVenue(id))),
    ]);
    // Suspensos não voltam de `findProfilesByIds`: o evento deles fica de fora.
    const authors = new Map(profiles.map((p) => [p.userId, p]));
    const venueById = new Map(venues.flatMap((v) => (v ? [[v.id, v] as const] : [])));
    const events = rows.flatMap(({ post }) => {
      const author = authors.get(post.authorId);
      if (!author) return [];
      const item = personEventItem(post, post.placeVenueId ? venueById.get(post.placeVenueId) : undefined, null, author);
      return item ? [item] : [];
    });
    return { events: await this.rankSection(actorId, groupSeries(events), 'friends', input, new Set(friendIds)) };
  }

  /** Ordena uma seção da Home com a nota única de eventos (ver `event-rank.ts`). */
  private async rankSection(actorId: string, items: ExploreEventItem[], section: EventSection, input: SectionInput, friendIds?: ReadonlySet<string>): Promise<ExploreEventItem[]> {
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    const position = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
    const personalize = !(input.personalize === false || input.personalize === 'false');
    const seed = typeof input.seed === 'string' && input.seed.length > 0 ? input.seed.slice(0, 40) : undefined;
    return rankEvents(this.deps, actorId, items, { section, personalize, now: this.deps.clock.now(), position, seed, friendIds });
  }

  /**
   * "Veja mais" na Home: eventos públicos que estão acontecendo ou ainda vão acontecer, sem limite de data (locais e pessoas
   * com perfil público). Com a posição da pessoa, os mais perto vêm primeiro e os mais longe depois; sem ela, os que começam antes.
   * A contagem das datas começa de hoje: não continua de onde a seção dos locais seguidos parou, então os eventos desses locais também entram.
   * `sort=recent`: do publicado mais recente ao mais antigo (a Home encaixa estes eventos entre os posts pela data de publicação).
   */
  async discover(actorId: string, input: { lat?: unknown; lng?: unknown; radiusKm?: unknown; offset?: unknown; others?: unknown; sort?: unknown; seed?: unknown; personalize?: unknown }): Promise<{ events: ExploreEventItem[]; hasMore: boolean; offset: number; located: boolean }> {
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    if (lat !== undefined && lng !== undefined && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const center = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
    const offset = parseNumber(input.offset, 'offset') ?? 0;
    if (!Number.isInteger(offset) || offset < 0 || offset > DISCOVER_MAX_OFFSET) throw validationError('Posição da lista inválida', { offset: `Entre 0 e ${DISCOVER_MAX_OFFSET}` });
    // Raio escolhido no ícone de localização da Home (com uma cidade ou perto da pessoa). Sem ele, vale qualquer distância.
    const radiusKm = parseNumber(input.radiusKm, 'radiusKm');
    if (radiusKm !== undefined && (!center || radiusKm < 1 || radiusKm > DISCOVER_MAX_RADIUS_KM)) throw validationError('Raio inválido', { radiusKm: center ? `Entre 1 e ${DISCOVER_MAX_RADIUS_KM} km` : 'Envie lat e lng com o raio' });
    const radiusM = radiusKm !== undefined ? radiusKm * 1000 : undefined;
    // `others=hide` esconde os eventos fora dos tipos escolhidos; o padrão é mandá-los para o fim da lista.
    // Pronto para a gestão ligar mais adiante: hoje o app não manda o parâmetro.
    const hideOthers = input.others === 'hide';
    const from = this.deps.clock.now();
    const to = new Date(from.getTime() + DISCOVER_SPAN_DAYS * DAY_MS);
    const [found, people, user, catalog, friendIds] = await Promise.all([
      this.deps.places.searchEvents({ ...(center ? { center } : {}), ...(radiusM !== undefined ? { radiusM } : {}), from, to, limit: DISCOVER_POOL, prefilterCap: DISCOVER_POOL }),
      this.peopleEvents(actorId, { center, radiusM: radiusM ?? 40_000_000, from, to, kind: undefined, freeOnly: false, limit: 2000, rows: 5000 }),
      this.deps.users.findById(actorId),
      loadTastes(this.deps),
      this.deps.follows.listFriendIds(actorId),
    ]);
    // Eventos criados por amigos vêm antes dos de locais (e dos de outras pessoas).
    const friends = new Set(friendIds);
    const byFriend = (item: ExploreEventItem): boolean => item.author !== undefined && item.author !== null && friends.has(item.author.userId);
    // Tipos que a pessoa escolheu: quem marcou tudo (ou nada) vê tudo igual, sem ordem especial.
    const chosen = new Set((user?.tastes ?? []).filter((id) => catalog.some((t) => t.id === id)));
    const prioritize = chosen.size > 0 && chosen.size < catalog.length;
    const wanted = (item: ExploreEventItem): boolean => !prioritize || tasteIdsOfEvent(catalog, item, item.venue.category).some((id) => chosen.has(id));
    const inRadius = (item: ExploreEventItem): boolean => radiusM === undefined || (item.distanceM !== null && item.distanceM <= radiusM);
    const all = [...found.map((r) => toEventItem(r.event, r.venue, r.distanceM, from)), ...people].filter(inRadius);
    // O mesmo evento em vários dias entra uma vez só, antes de ordenar: assim as páginas contam eventos, não datas.
    const items = groupSeries(prioritize && hideOthers ? all.filter(wanted) : all);
    const recent = input.sort === 'recent';
    const sorted = recent
      ? [...items].sort((a, b) => (a.publishedAt ?? '') < (b.publishedAt ?? '') ? 1 : (a.publishedAt ?? '') > (b.publishedAt ?? '') ? -1 : a.id < b.id ? -1 : 1)
      : null;
    // Amigos e tipos escolhidos continuam na frente; dentro de cada faixa vale a nota única de eventos (perfil de gosto, distância, data, rotação).
    const ranked = sorted ? null : await this.rankSection(actorId, items, 'discover', { lat, lng, seed: input.seed, personalize: input.personalize }, friends);
    const ordered = sorted ?? ranked!
      .map((item, i) => ({ item, i, tier: (byFriend(item) ? 0 : 2) + (wanted(item) ? 0 : 1), band: center ? distanceBand(item.distanceM) : 0 }))
      .sort((a, b) => a.tier - b.tier || a.band - b.band || a.i - b.i)
      .map((x) => x.item);
    return { events: ordered.slice(offset, offset + DISCOVER_PAGE), hasMore: ordered.length > offset + DISCOVER_PAGE, offset, located: Boolean(center) };
  }

  /**
   * "Para você" de locais: locais do AskouT para seguir, os mais perto da pessoa primeiro (quem é de Mogi vê locais de Mogi).
   * Sem posição, os mais seguidos. Ficam de fora os que ela já segue, os dela, os de teste e os sem página pública.
   */
  async suggestedVenues(actorId: string, input: { lat?: unknown; lng?: unknown }): Promise<{ venues: SuggestedVenueItem[]; located: boolean }> {
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    if (lat !== undefined && lng !== undefined && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const center = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
    const { places } = this.deps;
    const followed = new Set(await places.listFollowedVenueIds(actorId));
    let pool: { venue: VenueRecord; distanceM: number | null }[] = [];
    for (const radiusM of center ? SUGGESTED_RADII_M : [0]) {
      const rows = await places.searchVenues('', center, radiusM, 200);
      pool = rows.filter(({ venue }) => !followed.has(venue.id) && !venue.isSample && venue.ownerId !== actorId && !venue.isOrganization && !venue.isUserCreated);
      if (pool.length >= SUGGESTED_VENUES_LIMIT) break;
    }
    const now = this.deps.clock.now();
    const ranked = await Promise.all(
      pool.map(async ({ venue, distanceM }) => {
        const upcoming = (await places.listVenueEvents(venue.id)).filter((e) => e.endsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
        return { venue, distanceM, followerCount: await places.countVenueFollowers(venue.id), upcoming };
      }),
    );
    // Preferência: perto e com capa. Perto sem capa ainda vem antes de longe com capa (faixa de distância pesa 2, a falta de capa pesa 1).
    const score = (r: { venue: VenueRecord; distanceM: number | null }): number => distanceBand(r.distanceM) * 2 + (r.venue.coverUrl ? 0 : 1);
    ranked.sort((a, b) => score(a) - score(b) || Number(Boolean(b.upcoming)) - Number(Boolean(a.upcoming)) || b.followerCount - a.followerCount || (a.distanceM ?? 0) - (b.distanceM ?? 0));
    return {
      located: Boolean(center),
      venues: ranked.slice(0, SUGGESTED_VENUES_LIMIT).map(({ venue, distanceM, followerCount, upcoming }) => ({
        id: venue.id,
        name: venue.name,
        category: venue.category,
        address: venue.address,
        logoUrl: venue.logoUrl ?? null,
        coverUrl: venue.coverUrl ?? null,
        distanceM: distanceM === null ? null : Math.round(distanceM),
        followerCount,
        next: upcoming ? { title: upcoming.title, startsAt: upcoming.startsAt.toISOString() } : null,
      })),
    };
  }

  /**
   * Anúncios para a Home: eventos impulsionados (ou o próximo evento de um local impulsionado) que ainda não acabaram.
   * Não usa dados da pessoa para escolher: a lista só gira com o passar das horas. Quem bloqueou o anunciante, ou foi bloqueado por ele, não vê.
   */
  async sponsored(actorId: string): Promise<{ events: ExploreEventItem[] }> {
    const now = this.deps.clock.now();
    const active = await this.boosts.activeTargets(now);
    const ordered = [...active.boosts].sort((a, b) => (a.id < b.id ? -1 : 1));
    const shift = ordered.length === 0 ? 0 : Math.floor(now.getTime() / 3_600_000) % ordered.length;
    const rotated = [...ordered.slice(shift), ...ordered.slice(0, shift)];
    const out: ExploreEventItem[] = [];
    const seen = new Set<string>();
    for (const boost of rotated) {
      if (out.length >= EXPLORE_SPONSORED_LIMIT) break;
      if (await this.deps.blocks.existsEitherWay(actorId, boost.ownerId)) continue;
      let pick: { event: PlaceEventRecord; venue: VenueRecord } | undefined;
      if (boost.target === 'EVENT' && boost.eventId) {
        const found = await this.deps.places.findEvent(boost.eventId);
        if (found && found.event.endsAt.getTime() > now.getTime()) pick = found;
      } else if (boost.target === 'VENUE') {
        const venue = await this.deps.places.findVenue(boost.venueId);
        const next = (await this.deps.places.listVenueEvents(boost.venueId)).filter((e) => e.endsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
        if (venue && next) pick = { event: next, venue };
      }
      if (!pick || seen.has(pick.event.id)) continue;
      seen.add(pick.event.id);
      out.push({ ...toEventItem(pick.event, pick.venue, null, now), sponsored: true });
    }
    return { events: out };
  }

  /**
   * Explorar: sem texto devolve os eventos perto; com texto busca eventos, lugares, pessoas e hashtags (`#texto` só hashtags e eventos).
   * A posição vale só para esta consulta; nada é guardado.
   */
  /** A busca vira sinal de gosto (tipo de local, gênero musical, local pesquisado). Nunca atrapalha a busca. */
  private async rememberSearch(userId: string, rawQ: string): Promise<void> {
    const repo = this.deps.searchSignals;
    if (!repo) return;
    try {
      const d = await deriveSearch(this.deps, rawQ);
      if (!d) return;
      const now = this.deps.clock.now();
      // Quem digita aos poucos (ex.: "rock", "rock bar") não conta a mesma busca várias vezes em seguida.
      const recent = await repo.listByUser(userId, new Date(now.getTime() - 120_000), 5);
      const sig = (x: { tasteIds: string[]; genres: string[]; venueId: string | null }) => `${[...x.tasteIds].sort().join(',')}|${[...x.genres].sort().join(',')}|${x.venueId ?? ''}`;
      if (recent.some((r) => sig(r) === sig(d))) return;
      await repo.add({ id: this.deps.ids.next(), userId, ...d, createdAt: now });
      await repo.deleteOlderThan(userId, new Date(now.getTime() - SEARCH_SIGNAL_RETENTION_DAYS * 86_400_000));
    } catch {
      /* o sinal é um extra: se falhar, a busca segue */
    }
  }

  async search(actorId: string, input: ExploreInput, opts: { withPeople?: boolean } = {}): Promise<ExploreView> {
    const withPeople = opts.withPeople !== false;
    const { places, clock } = this.deps;

    const rawQ = typeof input.q === 'string' ? input.q.trim() : '';
    // eslint-disable-next-line no-control-regex
    if (rawQ.length > EXPLORE_QUERY_MAX || /[\u0000-\u001f\u007f]/.test(rawQ)) throw validationError('Busca inválida', { q: `Até ${EXPLORE_QUERY_MAX} caracteres, sem caracteres de controle` });

    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    if (lat !== undefined && lng !== undefined && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const center = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;

    const radiusKm = parseNumber(input.radiusKm, 'radiusKm') ?? EXPLORE_DEFAULT_RADIUS_KM;
    if (radiusKm < 1 || radiusKm > EXPLORE_MAX_RADIUS_KM) throw validationError('Raio inválido', { radiusKm: `Entre 1 e ${EXPLORE_MAX_RADIUS_KM} km` });
    const radiusM = Math.round(radiusKm * 1000);
    const offset = parseNumber(input.offset, 'offset') ?? 0;
    if (!Number.isInteger(offset) || offset < 0 || offset > EXPLORE_MAX_OFFSET) throw validationError('Posição da lista inválida', { offset: `Entre 0 e ${EXPLORE_MAX_OFFSET}` });
    if (rawQ !== '' && offset === 0 && input.track !== false && input.track !== 'false') await this.rememberSearch(actorId, rawQ);

    const now = clock.now();
    const hot = parseBool(input.hot);
    // "Bombando" olha só o que está acontecendo agora: o período escolhido não vale.
    const from = hot ? now : (parseDate(input.from, 'from') ?? now);
    const to = hot ? new Date(now.getTime() + 1) : (parseDate(input.to, 'to') ?? new Date(from.getTime() + EXPLORE_DEFAULT_SPAN_DAYS * DAY_MS));
    if (to <= from) throw validationError('Período inválido', { to: 'O fim precisa ser depois do início' });
    if (to.getTime() - from.getTime() > EXPLORE_MAX_SPAN_DAYS * DAY_MS) throw validationError('Período longo demais', { to: `No máximo ${EXPLORE_MAX_SPAN_DAYS} dias` });

    let kind: EventKind | undefined;
    if (input.kind !== undefined && input.kind !== null && input.kind !== '') {
      if (!isEventKindKey(input.kind) || !(await loadEventTypes(this.deps)).some((t) => t.id === input.kind)) throw validationError('Tipo de evento inválido', { kind: 'Tipo desconhecido' });
      kind = input.kind;
    }
    const freeOnly = parseBool(input.free);
    // Período padrão (a pessoa não escolheu data): o app manda anyDate; versões antigas mandam "de agora até daqui a ~30 dias".
    const span = to.getTime() - from.getTime();
    const defaultPeriod =
      !hot &&
      (parseBool(input.anyDate) ||
        (Math.abs(from.getTime() - now.getTime()) <= DAY_MS && span >= (EXPLORE_DEFAULT_SPAN_DAYS - 2) * DAY_MS && span <= (EXPLORE_DEFAULT_SPAN_DAYS + 1) * DAY_MS));
    const nameTo = defaultPeriod ? new Date(from.getTime() + EXPLORE_NAME_HORIZON_DAYS * DAY_MS) : undefined;

    const isTag = rawQ.startsWith('#');
    const tag = isTag ? normalizeTag(rawQ) : '';
    const text = isTag ? '' : rawQ;
    // Sem texto, vale o raio escolhido (padrão 100 km). Busca por nome ou #tag procura em qualquer distância e vai trazendo mais conforme rola.
    const searching = rawQ !== '';
    // "Buscar nesta área" (mapa): o texto também respeita o raio.
    const inArea = parseBool(input.area) && center !== undefined;
    const searchRadiusM = searching && !inArea ? EXPLORE_SEARCH_RADIUS_M : radiusM;
    const base = { center, radiusM: center && (!searching || inArea) ? radiusM : undefined, from, to, kind, freeOnly, limit: offset + SERIES_POOL };
    // Eventos de pessoas entram em todas as páginas: cada página leva os que começam entre o primeiro evento de local dela
    // e o primeiro da página seguinte (a primeira página leva também os de antes; a última, os de depois).
    // As datas do mesmo evento são juntadas antes: `ordered` é a lista inteira, já sem repetidos, e a página sai dela.
    const pagePeople = async (ordered: ExploreEventItem[], more: { radiusM: number; needle?: string; nameAnywhere?: boolean; nameTo?: Date }): Promise<ExploreEventItem[]> => {
      const start = ordered[offset];
      if (hot || !withPeople || (offset > 0 && !start)) return [];
      const next = ordered[offset + EVENT_LIMIT];
      const people = groupSeries(await this.peopleEvents(actorId, { center, from, to, kind, freeOnly, limit: PEOPLE_EVENT_ROWS, ...more }));
      return people
        .filter((p) => (offset === 0 || firstStart(p) >= firstStart(start!)) && (!next || firstStart(p) < firstStart(next)))
        .slice(0, PEOPLE_EVENT_LIMIT);
    };
    const pageOf = (ordered: ExploreEventItem[]): ExploreEventItem[] => {
      const rows = ordered.slice(offset, offset + EVENT_LIMIT);
      // Impulsionados sobem para o começo da página (a ordem entre os demais não muda) e levam o selo “Patrocinado”.
      return hot ? rows : [...rows.filter((i) => i.sponsored), ...rows.filter((i) => !i.sponsored)];
    };

    const toItems = async (rows: { event: PlaceEventRecord; venue: VenueRecord; distanceM: number | null }[]): Promise<ExploreEventItem[]> => {
      // Sessão diária que só cai depois do período (a de hoje já acabou e o período é só hoje): fica de fora.
      const items = rows.map((r) => toEventItem(r.event, r.venue, r.distanceM, from)).filter((i) => !i.daily || i.startsAt < to.toISOString());
      if (!hot) {
        const active = await this.boosts.activeTargets(now);
        const marked = items.map((i) => (active.eventIds.has(i.id) || active.venueIds.has(i.venue.id) ? { ...i, sponsored: true } : i));
        return groupSeries(marked);
      }
      const counts = await this.deps.eventRoom.countGoing(items.map((i) => ({ source: 'PLACE' as const, id: i.id })));
      return items
        .map((i) => ({ ...i, goingCount: counts.get(i.id) ?? 0 }))
        .filter((i) => i.goingCount >= EXPLORE_HOT_MIN_GOING)
        .sort((a, b) => b.goingCount - a.goingCount || (a.startsAt < b.startsAt ? -1 : 1));
    };

    const empty: ExploreView = {
      mode: rawQ === '' ? 'NEARBY' : isTag ? 'TAG' : 'SEARCH',
      q: rawQ,
      located: Boolean(center),
      radiusKm,
      from: from.toISOString(),
      to: to.toISOString(),
      events: [],
      hasMore: false,
      offset,
      places: [],
      people: [],
      tags: [],
      placesAvailable: true,
    };

    // Da segunda página em diante (offset > 0) vêm só mais eventos: lugares, pessoas e hashtags já estão na primeira.
    const first = offset === 0;

    if (rawQ === '') {
      const ordered = await toItems(await places.searchEvents(base));
      const people = await pagePeople(ordered, { radiusM });
      return { ...empty, events: hot ? pageOf(ordered) : mixByStart(pageOf(ordered), people), hasMore: !hot && ordered.length > offset + EVENT_LIMIT };
    }

    if (isTag) {
      const [found, tags] = await Promise.all([
        tag ? places.searchEvents({ ...base, tagPrefix: tag }) : Promise.resolve([]),
        first ? places.listTags(tag, from, to, TAG_LIMIT) : Promise.resolve([]),
      ]);
      const ordered = await toItems(found);
      return { ...empty, events: pageOf(ordered), hasMore: ordered.length > offset + EVENT_LIMIT, tags };
    }

    // Texto livre: eventos, hashtags, lugares e pessoas, em qualquer distância.
    const foldedTag = normalizeTag(text);
    // Palavra de tipo ("balada"): os tipos de local que ela cobre trazem os locais e também os eventos desses locais.
    const categories = await this.categoriesOfText(text);
    const categoriesByWord = await this.categoriesByWord(text);
    const [found, tags, venues, people] = await Promise.all([
      // Evento com o texto no nome aparece mesmo fora do raio ("Perto de mim", outra cidade, "Buscar nesta área").
      places.searchEvents({ ...base, text, venueCategories: categories, categoriesByWord, relevance: true, nameAnywhere: true, ...(nameTo ? { nameTo } : {}) }),
      first && foldedTag ? places.listTags(foldedTag, from, to, TAG_LIMIT) : Promise.resolve([]),
      first ? places.searchVenues(text, center, searchRadiusM, VENUE_LIMIT) : Promise.resolve([]),
      first && withPeople && text.length >= 2 ? this.profiles.search(actorId, text, PEOPLE_LIMIT).catch(() => []) : Promise.resolve([]),
    ]);
    const ordered = await toItems(found);
    const fromPeople = await pagePeople(ordered, { radiusM: searchRadiusM, needle: fold(text), nameAnywhere: true, ...(nameTo ? { nameTo } : {}) });
    const events = hot ? pageOf(ordered) : mixByRelevance(pageOf(ordered), fromPeople);
    const hasMore = !hot && ordered.length > offset + EVENT_LIMIT;
    if (!first) return { ...empty, events, hasMore };
    // Quem digita uma palavra de tipo ("balada") também vê os locais que têm esse tipo cadastrado, depois dos que têm a palavra no nome.
    const byCategory = categories.length > 0 ? await places.listVenuesByCategories(categories, center, searchRadiusM, CATEGORY_VENUE_LIMIT) : [];
    const named = new Set(venues.map((v) => v.venue.id));
    venues.push(...byCategory.filter((v) => !named.has(v.venue.id)));

    const { placeItems, placesAvailable, canSearchGoogle, googlePaused } = await this.collectPlaces(actorId, venues, {
      center,
      radiusM: searchRadiusM,
      now,
      needle: !kind && !freeOnly && text.length >= 2 ? fold(text) : undefined,
      text,
      google: parseBool(input.google),
      limit: VENUE_LIMIT,
    });

    return { ...empty, events, hasMore, places: placeItems, people, tags, placesAvailable, canSearchGoogle, ...(googlePaused ? { googlePaused: true as const } : {}) };
  }

  /**
   * Sugestões enquanto digita: até 4 locais (pelo nome, mais perto primeiro), 3 eventos dos próximos 30 dias, 3 # e
   * 3 pessoas. Leve de propósito: sem lugares de fora (Google/OSM) e sem contar seguidores.
   */
  async suggest(actorId: string, input: { q?: unknown; lat?: unknown; lng?: unknown }): Promise<ExploreSuggestView> {
    const raw = typeof input.q === 'string' ? input.q.trim() : '';
    // eslint-disable-next-line no-control-regex
    if (raw.length > EXPLORE_QUERY_MAX || /[\u0000-\u001f\u007f]/.test(raw)) throw validationError('Busca inválida', { q: `Até ${EXPLORE_QUERY_MAX} caracteres, sem caracteres de controle` });
    const text = raw.replace(/^#+/, '').trim();
    const empty: ExploreSuggestView = { q: raw, venues: [], events: [], tags: [], people: [] };
    if (text.length < 2) return empty;
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    const center = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
    const now = this.deps.clock.now();
    const to = new Date(now.getTime() + EXPLORE_DEFAULT_SPAN_DAYS * DAY_MS);
    const onlyTags = raw.startsWith('#');
    const [venues, events, tags, people] = await Promise.all([
      onlyTags ? Promise.resolve([]) : this.deps.places.searchVenues(text, center, 0, 4),
      onlyTags ? Promise.resolve([]) : this.deps.places.searchEvents({ ...(center ? { center } : {}), from: now, to, text, relevance: true, limit: SUGGEST_POOL, prefilterCap: 200 }),
      normalizeTag(text) ? this.deps.places.listTags(normalizeTag(text), now, to, 3) : Promise.resolve([]),
      onlyTags ? Promise.resolve([]) : this.profiles.search(actorId, text, 3).catch(() => []),
    ]);
    return {
      q: raw,
      venues: venues.map(({ venue, distanceM }) => ({ id: venue.id, name: venue.name, category: venue.category, distanceM: distanceM === null ? null : Math.round(distanceM) })),
      events: groupSeries(events.map(({ event, venue }) => toEventItem(event, venue, null, now)))
        .slice(0, 3)
        .map((item) => ({ id: item.id, title: item.title, startsAt: item.startsAt, endsAt: item.endsAt, venueName: item.venue.name })),
      tags,
      people: people.map((p) => ({ userId: p.userId, username: p.username, displayName: p.displayName, avatarUrl: p.avatarUrl })),
    };
  }

  /** Para cada palavra da busca (3 letras ou mais), os tipos de local com ela no nome ("balada" → as baladas). */
  private async categoriesByWord(text: string): Promise<Record<string, readonly string[]>> {
    const words = searchWords(text).filter((w) => w.length >= 3);
    if (words.length < 2) return {};
    // Só o tipo com a palavra no nome ("balada" → Balada): pelos gostos, "samba" traria todos os bares.
    const rows = await this.deps.places.countVenuesByCategory();
    const out: Record<string, readonly string[]> = {};
    for (const w of words) {
      const own = new RegExp(`(?<![a-z0-9])${w}`);
      const cats = [...new Set(rows.map((r) => r.category).filter((c): c is string => c !== null && own.test(fold(c))))];
      if (cats.length > 0) out[w] = cats;
    }
    return out;
  }

  /** Tipos de local cadastrados que têm a palavra digitada (ou são de um gosto que usa essa palavra). */
  private async categoriesOfText(text: string): Promise<string[]> {
    if (text.length < 3) return [];
    const [catalog, rows] = await Promise.all([loadTastes(this.deps), this.deps.places.countVenuesByCategory()]);
    return categoriesForText(catalog, rows, text);
  }

  /**
   * Eventos públicos criados por pessoas, para entrar na lista do Explorar junto com os dos locais.
   * Fora: evento privado ou arquivado, conta suspensa, bloqueio em qualquer sentido e perfil privado que quem consulta não segue.
   * Com posição, só os que têm local (rolê vinculado do AskouT) dentro do raio, a não ser os que têm o texto buscado no nome. "Grátis" não se aplica: eles não informam preço.
   */
  private async peopleEvents(
    actorId: string,
    opts: { center: { lat: number; lng: number } | undefined; radiusM: number; from: Date; to: Date; kind: EventKind | undefined; freeOnly: boolean; needle?: string; nameAnywhere?: boolean; nameTo?: Date; limit?: number; rows?: number },
  ): Promise<ExploreEventItem[]> {
    if (opts.freeOnly) return [];
    const { posts, places, users, blocks, follows } = this.deps;
    // Começou até 1 dia antes do período e ainda não acabou também vale (evento em andamento).
    const lower = new Date(opts.from.getTime() - DAY_MS);
    const until = opts.nameTo && opts.nameTo > opts.to ? opts.nameTo : opts.to;
    const rows = await posts.listEventsStartingBetween(lower, until, opts.rows ?? PEOPLE_EVENT_ROWS);
    const out: ExploreEventItem[] = [];
    for (const { post } of rows) {
      if (out.length >= (opts.limit ?? PEOPLE_EVENT_LIMIT)) break;
      if (post.eventTitle === null || !post.eventStartsAt || !post.eventEndsAt || post.eventPrivate || post.archivedAt !== null) continue;
      // Busca pelo nome: o evento com o texto no título entra em qualquer distância (e mesmo sem local vinculado) e, sem período escolhido, até `nameTo`.
      const byName = opts.nameAnywhere === true && opts.needle !== undefined && opts.needle !== '' && fold(post.eventTitle).includes(opts.needle);
      if (post.eventEndsAt.getTime() <= opts.from.getTime() || post.eventStartsAt.getTime() >= (byName ? until : opts.to).getTime()) continue;
      if (opts.kind && post.eventKind !== opts.kind) continue;
      if (opts.needle && !fold(`${post.eventTitle} ${post.placeName ?? ''} ${post.caption ?? ''}`).includes(opts.needle)) continue;
      const venue = post.placeVenueId ? await places.findVenue(post.placeVenueId) : undefined;
      const distanceM = opts.center && venue ? distanceMeters(opts.center, { lat: venue.lat, lng: venue.lng }) : null;
      if (opts.center && !byName && (distanceM === null || distanceM > opts.radiusM)) continue;
      if (post.authorId !== actorId) {
        const account = await users.findById(post.authorId);
        if (!account || account.status !== 'ACTIVE') continue;
        if (await blocks.existsEitherWay(actorId, post.authorId)) continue;
      }
      const author = await users.findProfileById(post.authorId);
      if (!author) continue;
      if (author.isPrivate && post.authorId !== actorId && (await follows.get(actorId, post.authorId))?.status !== 'ACCEPTED') continue;
      const item = personEventItem(post, venue, distanceM, author);
      if (item) out.push(item);
    }
    return out;
  }

  /** Locais do AskouT já achados + de fora (Google/OSM) na mesma região, sem repetir, com os impulsionados primeiro. */
  private async collectPlaces(
    actorId: string,
    venues: { venue: VenueRecord; distanceM: number | null }[],
    opts: { center: { lat: number; lng: number } | undefined; radiusM: number; now: Date; needle?: string | undefined; text?: string; google?: boolean; all?: boolean; limit: number },
  ): Promise<{ placeItems: ExplorePlaceItem[]; placesAvailable: boolean; canSearchGoogle: boolean; googlePaused: boolean }> {
    const { places, placeSource } = this.deps;
    const { center, radiusM, now, needle } = opts;
    // A busca por perto nas fontes de fora começa já, junto com o perfil dos locais, e não segura a lista além do prazo.
    const nearbyPromise =
      center && (needle !== undefined || opts.all)
        ? withDeadline(placeSource.nearby(center, Math.min(radiusM, EXPLORE_EXTERNAL_MAX_RADIUS_M), opts.all ? 80 : 60), EXPLORE_EXTERNAL_DEADLINE_MS, { available: false, places: [] as ExternalPlace[] })
        : undefined;
    const profiles = await Promise.all(
      venues.map(async ({ venue }) => ({ id: venue.id, followerCount: await places.countVenueFollowers(venue.id), following: await places.isFollowingVenue(actorId, venue.id), rating: await places.venueRating(venue.id, actorId) })),
    );
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    const placeItems: ExplorePlaceItem[] = venues.map(({ venue, distanceM }) => ({
      key: `askout:${venue.id}`,
      source: 'ASKOUT',
      name: venue.name,
      category: venue.category,
      address: venue.address,
      lat: venue.lat,
      lng: venue.lng,
      sample: venue.isSample,
      distanceM: distanceM === null ? null : Math.round(distanceM),
      rating: ratingView(profileById.get(venue.id)!.rating).average,
      ratingCount: profileById.get(venue.id)!.rating.count || null,
      photoRef: venue.photoRef ?? null,
      photoAuthor: venue.photoAuthor ?? null,
      mapsUri: null,
      venue: { id: venue.id, logoUrl: venue.logoUrl ?? null, hours: venue.hours ?? null, followerCount: profileById.get(venue.id)?.followerCount ?? 0, following: profileById.get(venue.id)?.following ?? false, claimed: (venue.ownerId ?? null) !== null, coverUrl: venue.coverUrl ?? null },
    }));

    {
      const active = await this.boosts.activeTargets(now);
      const marked = placeItems.map((p) => (p.venue && active.venueIds.has(p.venue.id) ? { ...p, sponsored: true } : p));
      placeItems.splice(0, placeItems.length, ...marked.filter((p) => p.sponsored), ...marked.filter((p) => !p.sponsored));
    }

    let placesAvailable = true;
    let googleTried = false;
    const typed = opts.text?.trim() ?? '';
    const premiumOk = placeSource.premiumSearch === true && actorId !== VISITOR_ID;
    const byName = needle !== undefined && typed.length >= GOOGLE_SEARCH_MIN_CHARS && typeof placeSource.search === 'function';
    const near = center && (needle !== undefined || opts.all);
    if (near || byName) {
      const dist = (p: { lat: number; lng: number }): number | null => (center ? distanceMeters(center, p) : null);
      // Na busca por texto, só os que combinam com o texto (mesmo com erro de digitação).
      const wanted = (p: ExternalPlace) => needle === undefined || placeMatchesQuery(p.name, p.address, typed);
      const extra: { p: ExternalPlace; d: number | null }[] = [];
      const add = (list: ExternalPlace[]) => {
        for (const p of list) if (wanted(p) && !extra.some((e) => e.p.externalId === p.externalId && e.p.source === p.source)) extra.push({ p, d: dist(p) });
      };
      if (near && nearbyPromise) {
        const ext = await nearbyPromise;
        placesAvailable = ext.available;
        add(ext.places);
      }
      // A busca por perto só devolve os ~20 mais famosos da região: um bar pequeno nunca está entre eles, mesmo com raio grande.
      // Quando a pessoa digitou um nome, procura pelo nome em qualquer lugar (com ou sem posição): primeiro no OpenStreetMap,
      // que é grátis; se nada ali (nem no AskouT) tem esse nome perto da pessoa, ou se ela pediu, no Google (teto diário).
      if (byName && placeSource.search) {
        const free = await placeSource.search(typed, center, 10);
        add(free.places);
        placesAvailable = near ? placesAvailable || free.available : free.available;
        const close = (d: number | null) => d === null || d <= NEAR_ENOUGH_M;
        const found =
          venues.some((v) => nameMatches(v.venue.name, typed) && close(v.distanceM)) ||
          extra.some((e) => nameMatches(e.p.name, typed) && close(e.d));
        if (premiumOk && (opts.google === true || !found)) {
          googleTried = true;
          const paid = await placeSource.search(typed, center, 10, { premium: true });
          if (paid.available) {
            add(paid.places);
            placesAvailable = true;
          }
        }
      }
      const seen = new Set(placeItems.map((p) => fold(p.name)));
      const known = new Set(venues.flatMap(({ venue }) => (venue.externalKey ? [venue.externalKey] : [])));
      // O mais perto primeiro; sem posição, na ordem da fonte (a mais relevante primeiro).
      if (center) extra.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
      for (const { p, d } of extra) {
        if (placeItems.length >= opts.limit) break;
        const name = fold(p.name);
        if (seen.has(name) || known.has(`${p.source.toLowerCase()}:${p.externalId}`)) continue;
        // Rua solta do OpenStreetMap não é lugar para ir.
        if (p.street && needle !== undefined) continue;
        seen.add(name);
        placeItems.push({
          key: `${p.source.toLowerCase()}:${p.externalId}`,
          source: p.source,
          name: p.name,
          category: p.category,
          address: p.address ?? null,
          lat: p.lat,
          lng: p.lng,
          sample: false,
          distanceM: d === null ? null : Math.round(d),
          rating: p.rating ?? null,
          ratingCount: p.ratingCount ?? null,
          photoRef: p.photoRef ?? null,
          photoAuthor: p.photoAuthor ?? null,
          mapsUri: p.mapsUri ?? null,
          venue: null,
        });
      }
    }
    return {
      placeItems,
      placesAvailable,
      canSearchGoogle: byName && premiumOk && !googleTried,
      googlePaused: byName && placeSource.premiumPaused === true,
    };
  }

  /** Locais perto para o mapa do Explorar: os do AskouT e os de fora, sem filtro de texto. Exige posição. */
  async mapPlaces(actorId: string, input: ExploreInput): Promise<{ places: ExplorePlaceItem[]; placesAvailable: boolean }> {
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if (lat === undefined || lng === undefined) throw validationError('Posição necessária', { lat: 'Envie lat e lng' });
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const radiusKm = parseNumber(input.radiusKm, 'radiusKm') ?? EXPLORE_DEFAULT_RADIUS_KM;
    if (radiusKm < 1 || radiusKm > EXPLORE_MAX_RADIUS_KM) throw validationError('Raio inválido', { radiusKm: `Entre 1 e ${EXPLORE_MAX_RADIUS_KM} km` });
    const center = { lat, lng };
    const radiusM = Math.round(radiusKm * 1000);
    const venues = await this.deps.places.searchVenues('', center, radiusM, MAP_PLACE_LIMIT);
    const { placeItems, placesAvailable } = await this.collectPlaces(actorId, venues, { center, radiusM, now: this.deps.clock.now(), all: true, limit: MAP_PLACE_LIMIT });
    return { places: placeItems, placesAvailable };
  }

  /**
   * Vincular um rolê: busca pelo nome ou endereço os locais do AskouT (em qualquer lugar) e, na fonte externa (Google),
   * qualquer lugar que combine, mesmo longe ou fora dos tipos de bar. Com posição, o que está perto vem primeiro.
   */
  async searchPlaces(actorId: string, input: { q?: unknown; lat?: unknown; lng?: unknown; google?: unknown }): Promise<{ places: ExplorePlaceItem[]; placesAvailable: boolean; canSearchGoogle: boolean; googlePaused?: true }> {
    const text = typeof input.q === 'string' ? input.q.trim() : '';
    // eslint-disable-next-line no-control-regex
    if (text.length < 2 || text.length > EXPLORE_QUERY_MAX || /[\u0000-\u001f\u007f]/.test(text)) throw validationError('Busca inválida', { q: `De 2 a ${EXPLORE_QUERY_MAX} caracteres` });
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    if (lat !== undefined && lng !== undefined && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const center = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;

    // Primeiro o banco de locais do AskouT, pelo nome, sem limite de distância mas com os mais perto da pessoa na frente
    // (o banco escolhe os mais perto antes de cortar no limite). O mapa de fora (OpenStreetMap e, se preciso, o Google) completa.
    const source = this.deps.placeSource;
    // O Google cobra por busca: só entra quando a pessoa pede ("buscar no Google") e com pelo menos 3 letras.
    // Sem isso, a busca usa o AskouT e o OpenStreetMap, que são gratuitos.
    const premium = (input.google === true || input.google === 'true' || input.google === '1') && text.length >= GOOGLE_SEARCH_MIN_CHARS;
    const canSearchGoogle = source.premiumSearch === true && !premium && text.length >= GOOGLE_SEARCH_MIN_CHARS;
    // A fonte de fora começa já, junto com o banco, e não segura a resposta além do prazo.
    const extPromise = source.search ? withDeadline(source.search(text, center, 10, { premium }), PLACE_SEARCH_DEADLINE_MS, { available: false, places: [] as ExternalPlace[] }) : undefined;
    const venues = await this.deps.places.searchVenues(text, center, 0, VENUE_LIMIT);
    const { placeItems } = await this.collectPlaces(actorId, venues, { center: undefined, radiusM: 0, now: this.deps.clock.now(), limit: VENUE_LIMIT });

    if (!source.search || !extPromise) return { places: placeItems, placesAvailable: false, canSearchGoogle: false };
    let ext = await extPromise;
    // Sem nada no AskouT nem no OpenStreetMap, a pessoa cairia num beco sem saída (um bar pequeno quase nunca está no OSM):
    // o Google entra sozinho. Continua barrado pelo teto diário e pela memória de 10 minutos; com resultados, segue só no botão.
    let autoGoogle = false;
    // Também entra quando só há homônimos longe da pessoa (um "Buxixo" do Rio não pode esconder o de Mogi).
    const close = (d: number | null): boolean => d !== null && d <= NEAR_ENOUGH_M;
    const freeNear = placeItems.some((i) => close(i.distanceM)) || ext.places.some((p) => (center ? close(distanceMeters(center, p)) : true));
    if (!premium && source.premiumSearch === true && text.length >= GOOGLE_SEARCH_MIN_CHARS && !freeNear && (center !== undefined || (placeItems.length === 0 && ext.places.length === 0))) {
      const paid = await withDeadline(source.search(text, center, 10, { premium: true }), PLACE_SEARCH_DEADLINE_MS, { available: false, places: [] as ExternalPlace[] });
      if (paid.available) {
        const keys = new Set(ext.places.map((p) => `${p.source}:${p.externalId}`));
        ext = { available: true, places: [...paid.places.filter((p) => !keys.has(`${p.source}:${p.externalId}`)), ...ext.places] };
        autoGoogle = paid.places.length > 0;
      }
    }
    // Um local do AskouT esconde o de fora com o mesmo nome (é ele, já cadastrado). Entre os de fora, o mesmo nome só
    // é repetido quando está perto (duas entradas do mesmo prédio): campi e filiais com o mesmo nome em bairros ou
    // cidades diferentes ("UNIFESP" da Vila Clementino, de Guarulhos, de São José dos Campos) aparecem todos, cada um
    // com o seu endereço.
    const askoutNames = new Set(placeItems.map((p) => fold(p.name)));
    const seen = new Map<string, { lat: number; lng: number }[]>();
    const remember = (name: string, at: { lat: number; lng: number }) => seen.set(name, [...(seen.get(name) ?? []), at]);
    const repeated = (name: string, at: { lat: number; lng: number }) => askoutNames.has(name) || (seen.get(name) ?? []).some((other) => distanceMeters(other, at) <= SAME_PLACE_M);
    const known = new Set(venues.flatMap(({ venue }) => (venue.externalKey ? [venue.externalKey] : [])));
    // Com a posição, o mais perto vem primeiro: o "Bico Doce" de Santos antes do homônimo do interior.
    const ordered = center ? [...ext.places].sort((a, b) => distanceMeters(center, a) - distanceMeters(center, b)) : ext.places;
    for (const p of ordered) {
      const key = `${p.source.toLowerCase()}:${p.externalId}`;
      const name = fold(p.name);
      if (known.has(key) || repeated(name, p)) continue;
      remember(name, p);
      placeItems.push({
        key,
        source: p.source,
        name: p.name,
        category: p.category,
        address: p.address ?? null,
        lat: p.lat,
        lng: p.lng,
        sample: false,
        distanceM: center ? Math.round(distanceMeters(center, { lat: p.lat, lng: p.lng })) : null,
        rating: p.rating ?? null,
        ratingCount: p.ratingCount ?? null,
        photoRef: p.photoRef ?? null,
        photoAuthor: p.photoAuthor ?? null,
        mapsUri: p.mapsUri ?? null,
        venue: null,
        ...(p.street ? { street: true } : {}),
      });
    }
    // Google sem cota hoje: o app avisa por que o botão sumiu (ou por que "buscar no Google" trouxe só o OpenStreetMap).
    const googlePaused = source.premiumPaused === true && text.length >= GOOGLE_SEARCH_MIN_CHARS;
    return { places: placeItems, placesAvailable: ext.available, canSearchGoogle: canSearchGoogle && !autoGoogle, ...(googlePaused ? { googlePaused: true as const } : {}) };
  }

  /** Um evento pelo id. Com posição, inclui a distância (usada só nesta resposta). */
  async event(actorId: string, id: unknown, input: { lat?: unknown; lng?: unknown } = {}): Promise<ExploreEventItem> {
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) throw notFound('Evento não encontrado');
    const lat = parseNumber(input.lat, 'lat');
    const lng = parseNumber(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    const found = await this.deps.places.findEvent(id);
    if (!found) throw notFound('Evento não encontrado');
    const distance = lat !== undefined && lng !== undefined ? distanceMeters({ lat, lng }, found.venue) : null;
    return { ...toEventItem(found.event, found.venue, distance, this.deps.clock.now()), postedByMe: await this.deps.profileEvents.has(actorId, id) };
  }
}

/** Junta os eventos dos locais (patrocinados primeiro, como vieram) com os das pessoas: por dia, com bares, noite e baladas na frente. */
/** Busca com texto: patrocinados, depois a ordem de relevância que veio do banco, e por fim os eventos de pessoas. */
function mixByRelevance(placeItems: ExploreEventItem[], peopleItems: ExploreEventItem[]): ExploreEventItem[] {
  return [...placeItems.filter((i) => i.sponsored), ...placeItems.filter((i) => !i.sponsored), ...peopleItems];
}

function mixByStart(placeItems: ExploreEventItem[], peopleItems: ExploreEventItem[]): ExploreEventItem[] {
  const sponsored = placeItems.filter((i) => i.sponsored);
  const rest = byDayAndNightlife([...placeItems.filter((i) => !i.sponsored), ...peopleItems]);
  return [...sponsored, ...rest];
}
