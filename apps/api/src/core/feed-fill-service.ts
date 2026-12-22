import { cityOfAddress } from './discovery-service.ts';
import { validationError } from './errors.ts';
import { seriesKey } from './event-series.ts';
import type { FeedPollService, FeedPollView } from './feed-poll-service.ts';
import { pollDay } from './feed-poll-service.ts';
import type { CoreDeps } from './ports.ts';

/**
 * Posts automáticos do AskouT que preenchem o feed onde faltam eventos: convite para criar um rolê, um lugar para
 * conhecer e a notícia mais nova do blog, com as enquetes do dia intercaladas entre eles. São do AskouT, nunca de um
 * usuário. Com eventos suficientes na região, só as enquetes continuam (as mesmas do dia para todo mundo).
 */

/** Com este tanto de eventos diferentes na região, nos próximos dias, o feed não precisa de reforço. */
export const FEED_FILL_ENOUGH_EVENTS = 12;
export const FEED_FILL_DAYS = 7;
export const FEED_FILL_RADIUS_KM = 30;
const EVENT_SCAN = 200;
const VENUE_SCAN = 80;
const VENUE_RADII_M = [3_000, 10_000];
/** O lugar do dia gira entre os mais perto. */
const VENUE_POOL = 14;
/** Notícia mais velha que isto não volta ao feed. */
export const FEED_FILL_NEWS_DAYS = 14;
const AREA_RADIUS_M = 1_500;
const DAY_MS = 86_400_000;

export type FeedFillItem =
  | { type: 'INVITE'; area: { name: string; address: string | null } | null }
  | { type: 'POLL'; poll: FeedPollView }
  | { type: 'VENUE'; venue: { id: string; name: string; category: string | null; address: string | null; imageUrl: string; distanceM: number | null } }
  | { type: 'NEWS'; news: { title: string; summary: string; url: string; publishedAt: string } };

const STREET = /^(r|rua|av|avenida|al|alameda|pra[cç]a|p[cç]a|estr|estrada|rod|rodovia|trav|travessa|largo|km|loja|lj|sala|andar|bloco|conj|box|galp[aã]o)\b\.?/i;

/** Bairro de um endereço "Rua X, 10 - Bairro, Cidade - UF" (Google) ou "Rua X, 10 - Bairro - Cidade - UF". Na dúvida, não arrisca. */
export function neighborhoodOfAddress(address: string | null | undefined): string | undefined {
  if (!address || !cityOfAddress(address)) return undefined;
  const parts = address.split(',').map((p) => p.trim());
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const m = /^(.*\S)\s+[-–]\s+[A-Z]{2}$/.exec(parts[i]!);
    if (!m) continue;
    const here = m[1]!.split(/\s+[-–]\s+/);
    const before = here.length > 1 ? here : (parts[i - 1] ?? '').split(/\s+[-–]\s+/);
    if (before.length < 2) return undefined;
    const name = (here.length > 1 ? here[here.length - 2]! : before[before.length - 1]!).trim();
    return name.length < 3 || name.length > 40 || /\d/.test(name) || STREET.test(name) ? undefined : name;
  }
  return undefined;
}

/** O mais repetido entre os endereços mais perto; empate fica com o mais perto. */
export function commonest(names: readonly (string | undefined)[]): string | undefined {
  const count = new Map<string, number>();
  for (const n of names) if (n) count.set(n, (count.get(n) ?? 0) + 1);
  let best: string | undefined;
  for (const [n, c] of count) if (best === undefined || c > count.get(best)!) best = n;
  return best;
}

/** Uma enquete depois de cada um dos outros posts automáticos, para não saírem todas juntas. Sobrando, vão no fim. */
export function interleave<T>(others: readonly T[], polls: readonly T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(others.length, polls.length); i += 1) {
    if (i < others.length) out.push(others[i]!);
    if (i < polls.length) out.push(polls[i]!);
  }
  return out;
}

export class FeedFillService {
  private readonly deps: CoreDeps;
  private readonly polls: FeedPollService;

  constructor(deps: CoreDeps, polls: FeedPollService) {
    this.deps = deps;
    this.polls = polls;
  }

  async fill(viewerId: string, input: { lat?: unknown; lng?: unknown; radiusKm?: unknown } = {}): Promise<{ enough: boolean; items: FeedFillItem[] }> {
    const num = (v: unknown, field: string): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) throw validationError('Valor inválido', { [field]: 'Informe um número' });
      return n;
    };
    const lat = num(input.lat, 'lat');
    const lng = num(input.lng, 'lng');
    if ((lat === undefined) !== (lng === undefined)) throw validationError('Posição incompleta', { lat: 'Envie lat e lng juntos' });
    if (lat !== undefined && lng !== undefined && (Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
    const radiusKm = Math.min(200, Math.max(1, num(input.radiusKm, 'radiusKm') ?? FEED_FILL_RADIUS_KM));
    const center = lat !== undefined && lng !== undefined ? { lat, lng } : undefined;

    const [polls, enough] = await Promise.all([this.polls.today(viewerId), this.enoughEvents(center, radiusKm * 1000)]);
    const pollItems = polls.map((poll): FeedFillItem => ({ type: 'POLL', poll }));
    if (enough) return { enough, items: pollItems };
    const [area, venue, news] = await Promise.all([this.area(center), this.venue(viewerId, center, radiusKm * 1000), this.news()]);
    return { enough, items: interleave([{ type: 'INVITE', area }, ...venue, ...news], pollItems) };
  }

  /** O mesmo evento em dias diferentes conta uma vez. */
  private async enoughEvents(center: { lat: number; lng: number } | undefined, radiusM: number): Promise<boolean> {
    const from = this.deps.clock.now();
    const to = new Date(from.getTime() + FEED_FILL_DAYS * DAY_MS);
    const rows = await this.deps.places.searchEvents({ ...(center ? { center, radiusM } : {}), from, to, limit: EVENT_SCAN });
    return new Set(rows.map((r) => seriesKey({ title: r.event.title, venueId: r.venue.id }) ?? r.event.id)).size >= FEED_FILL_ENOUGH_EVENTS;
  }

  /** O bairro (ou a cidade) da pessoa, pelos endereços dos locais mais perto. A posição não vai para nenhum serviço de fora. */
  private async area(center: { lat: number; lng: number } | undefined): Promise<{ name: string; address: string | null } | null> {
    if (!center) return null;
    // Primeiro bem perto; só sem nada ali é que olha a região toda (para saber a cidade).
    let near = await this.deps.places.searchVenues('', center, AREA_RADIUS_M, 12);
    if (near.length === 0) near = await this.deps.places.searchVenues('', center, FEED_FILL_RADIUS_KM * 1000, 12);
    const cities = near.map((r) => cityOfAddress(r.venue.address)).map((c) => (c ? `${c.name} - ${c.uf}` : undefined));
    const city = commonest(cities.slice(0, 5));
    const hood = commonest(near.filter((r) => (r.distanceM ?? Infinity) <= AREA_RADIUS_M).slice(0, 7).map((r) => neighborhoodOfAddress(r.venue.address)));
    if (hood) return { name: hood, address: city ?? null };
    return city ? { name: city.replace(/ - [A-Z]{2}$/, ''), address: city } : null;
  }

  /** Um local com foto que a pessoa ainda não segue; muda a cada dia. */
  private async venue(viewerId: string, center: { lat: number; lng: number } | undefined, radiusM: number): Promise<FeedFillItem[]> {
    if (!center) return [];
    const followed = new Set(await this.deps.places.listFollowedVenueIds(viewerId));
    let rows: Awaited<ReturnType<typeof this.deps.places.searchVenues>> = [];
    // Os mais perto primeiro: o raio só cresce enquanto não há opções suficientes para variar.
    for (const r of [...VENUE_RADII_M.filter((x) => x < radiusM), radiusM]) {
      rows = (await this.deps.places.searchVenues('', center, r, VENUE_SCAN)).filter(({ venue: v }) => v.coverUrl && !followed.has(v.id) && !v.isSample && !v.isOrganization && !v.isUserCreated && v.ownerId !== viewerId);
      if (rows.length >= VENUE_POOL) break;
    }
    if (rows.length === 0) return [];
    const pool = rows.slice(0, VENUE_POOL);
    const { venue: v, distanceM } = pool[Math.floor(Date.parse(pollDay(this.deps.clock.now())) / DAY_MS) % pool.length]!;
    return [{ type: 'VENUE', venue: { id: v.id, name: v.name, category: v.category, address: v.address, imageUrl: v.coverUrl!, distanceM: distanceM === null ? null : Math.round(distanceM) } }];
  }

  private async news(): Promise<FeedFillItem[]> {
    const blog = this.deps.blog;
    const post = blog ? (await blog.posts.published(1))[0] : undefined;
    const at = post?.publishedAt;
    if (!blog || !post || !at || this.deps.clock.now().getTime() - at.getTime() > FEED_FILL_NEWS_DAYS * DAY_MS) return [];
    return [{ type: 'NEWS', news: { title: post.title, summary: post.summary, url: `${blog.siteUrl}/blog/${post.slug}/`, publishedAt: at.toISOString() } }];
  }
}
