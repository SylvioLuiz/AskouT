import { fold } from './explore-match.ts';
import { GENRE_WORDS, decay, genreHits } from './recommendation-service.ts';
import type { CoreDeps } from './ports.ts';
import { MUSIC_GENRES, loadTastes, tasteIdsOfCategory, tasteIdsOfEvent } from './tastes.ts';

/** Quanto tempo guardamos cada busca (LGPD: só o necessário para entender o gosto). */
export const SEARCH_SIGNAL_RETENTION_DAYS = 90;
export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 80;
/** Quantos dias para o peso de um sinal cair pela metade no perfil. */
export const PROFILE_HALF_LIFE_DAYS = 30;
/** Peso de cada sinal no perfil (antes da queda pelo tempo). Confirmar ou fazer check-in vale mais que seguir ou pesquisar. */
export const PROFILE_WEIGHTS = { declared: 1, search: 1, searchVenue: 1.5, follow: 1, wish: 1.2, going: 2.5, goingType: 1.5, checkin: 3 } as const;

/** Só o que o perfil lê (assim dá para montar com pouco nos testes). */
export type ProfileDeps = Pick<CoreDeps, 'users' | 'places' | 'discovery' | 'eventRoom' | 'settings' | 'searchSignals'>;

export interface ProfileVenueType {
  id: string;
  label: string;
  /** 0 a 1; satura (vários sinais juntos chegam perto de 1). */
  score: number;
  declared: boolean;
  searches: number;
  going: number;
}
export interface ProfileGenre {
  id: string;
  label: string;
  score: number;
  declared: boolean;
  searches: number;
  going: number;
}
export interface ProfileVenue {
  id: string;
  name: string;
  score: number;
  searches: number;
  confirmed: number;
  checkins: number;
  follows: boolean;
  wish: boolean;
}
export interface TasteProfile {
  venueTypes: ProfileVenueType[];
  genres: ProfileGenre[];
  venues: ProfileVenue[];
  /** Quantas buscas entraram (dentro do prazo). */
  searches: number;
}

/** Pontos viram 0 a 1 de forma que satura: um sinal só vale pouco e vários juntos chegam perto de 1 (nunca passam). */
const saturate = <T extends { score: number }>(rows: T[], half: number): T[] =>
  rows.map((r) => ({ ...r, score: Math.round((r.score / (r.score + half)) * 1000) / 1000 })).sort((a, b) => b.score - a.score);

/**
 * O que sabemos do gosto de uma pessoa, em três eixos: tipo de local (Bares, Baladas...), gênero musical e locais.
 * Junta o que ela declarou, o que pesquisa, os locais que segue e quer ir, e onde confirmou presença ou fez check-in.
 * Cada sinal perde força com o tempo. Sem `behavior`, só entra o que ela declarou (ela desligou o uso do comportamento).
 */
export async function buildTasteProfile(deps: ProfileDeps, userId: string, now: Date, opts: { behavior?: boolean } = {}): Promise<TasteProfile> {
  const behavior = opts.behavior !== false;
  const catalog = await loadTastes(deps);
  const typeLabel = new Map(catalog.map((t) => [t.id, t.label] as const));
  const genreLabel = new Map(MUSIC_GENRES.map((g) => [g.id, g.label] as const));
  const types = new Map<string, ProfileVenueType>();
  const genres = new Map<string, ProfileGenre>();
  const venues = new Map<string, ProfileVenue>();
  const type = (id: string) => {
    if (!types.has(id)) types.set(id, { id, label: typeLabel.get(id) ?? id, score: 0, declared: false, searches: 0, going: 0 });
    return types.get(id)!;
  };
  const genre = (id: string) => {
    if (!genres.has(id)) genres.set(id, { id, label: genreLabel.get(id) ?? id, score: 0, declared: false, searches: 0, going: 0 });
    return genres.get(id)!;
  };
  const venue = (id: string, name: string) => {
    if (!venues.has(id)) venues.set(id, { id, name, score: 0, searches: 0, confirmed: 0, checkins: 0, follows: false, wish: false });
    return venues.get(id)!;
  };
  const venueName = new Map<string, string>();
  const nameOf = async (id: string) => {
    if (!venueName.has(id)) venueName.set(id, (await deps.places.findVenue(id))?.name ?? '');
    return venueName.get(id)!;
  };
  const w = PROFILE_WEIGHTS;
  const decayed = (at: Date) => decay(at, now, PROFILE_HALF_LIFE_DAYS);

  // O que ela declarou (cadastro e configurações): vale sempre, sem queda.
  const me = await deps.users.findById(userId);
  for (const id of me?.tastes ?? []) {
    const t = type(id);
    t.declared = true;
    t.score += w.declared;
  }
  for (const id of me?.musicGenres ?? []) {
    const g = genre(id);
    g.declared = true;
    g.score += w.declared;
  }
  for (const venueId of await deps.places.listFollowedVenueIds(userId)) {
    const v = venue(venueId, await nameOf(venueId));
    v.follows = true;
    v.score += w.follow;
  }
  for (const wish of await deps.discovery.listWishes(userId, 100)) {
    const v = venue(wish.venueId, await nameOf(wish.venueId));
    v.wish = true;
    v.score += w.wish;
  }

  let searches = 0;
  if (behavior) {
    const since = new Date(now.getTime() - SEARCH_SIGNAL_RETENTION_DAYS * 86_400_000);
    // Buscas.
    for (const s of (await deps.searchSignals?.listByUser(userId, since, 500)) ?? []) {
      searches += 1;
      const k = decayed(s.createdAt);
      for (const id of s.tasteIds) {
        const t = type(id);
        t.searches += 1;
        t.score += w.search * k;
      }
      for (const id of s.genres) {
        const g = genre(id);
        g.searches += 1;
        g.score += w.search * k;
      }
      if (s.venueId) {
        const v = venue(s.venueId, await nameOf(s.venueId));
        v.searches += 1;
        v.score += w.searchVenue * k;
      }
    }
    // Presenças confirmadas em eventos de locais: reforçam o local, o tipo dele e o gênero do evento.
    const going = (await deps.eventRoom.listGoingByUser(userId, 120)).filter((g) => g.ref.source === 'PLACE' && g.createdAt >= since);
    const found = await Promise.all(going.map(async (g) => ({ at: g.createdAt, found: await deps.places.findEvent(g.ref.id) })));
    for (const { at, found: f } of found) {
      if (!f) continue;
      const k = decayed(at);
      const v = venue(f.venue.id, f.venue.name);
      v.confirmed += 1;
      v.score += w.going * k;
      for (const id of tasteIdsOfEvent(catalog, { kind: f.event.kind }, f.venue.category)) {
        const t = type(id);
        t.going += 1;
        t.score += w.goingType * k;
      }
      for (const id of genreHits(Object.keys(GENRE_WORDS), f.event.title, f.event.tags)) {
        const g = genre(id);
        g.going += 1;
        g.score += w.goingType * k;
      }
    }
    // Check-ins: esteve lá de verdade.
    for (const c of await deps.discovery.listCheckinsOf(userId, since, 200)) {
      const v = venue(c.venueId, await nameOf(c.venueId));
      v.checkins += 1;
      v.score += w.checkin * decayed(c.createdAt);
      const venueRow = await deps.places.findVenue(c.venueId);
      for (const id of tasteIdsOfCategory(catalog, venueRow?.category)) type(id).score += w.goingType * decayed(c.createdAt);
    }
  }
  return {
    venueTypes: saturate([...types.values()], 3),
    genres: saturate([...genres.values()], 3),
    venues: saturate([...venues.values()], 3),
    searches,
  };
}

/** O que uma busca significa: gostos cadastrados e gêneros que o texto cita, e o local quando é o nome dele. */
export async function deriveSearch(deps: ProfileDeps, rawQuery: string): Promise<{ query: string; tasteIds: string[]; genres: string[]; venueId: string | null } | null> {
  const query = fold(rawQuery).replace(/\s+/g, ' ').trim().slice(0, SEARCH_QUERY_MAX);
  if (query.length < SEARCH_QUERY_MIN) return null;
  const catalog = await loadTastes(deps);
  const tasteIds = tasteIdsOfCategory(catalog, query);
  const genres = genreHits(Object.keys(GENRE_WORDS), query, []);
  let venueId: string | null = null;
  if (query.length >= 3) {
    const found = await deps.places.searchVenues(query, undefined, 0, 5);
    const hit = found.find((m) => fold(m.venue.name) === query) ?? found.find((m) => fold(m.venue.name).startsWith(query));
    venueId = hit?.venue.id ?? null;
  }
  if (tasteIds.length === 0 && genres.length === 0 && venueId === null) return null;
  return { query, tasteIds, genres, venueId };
}

/** Quanto um local combina com o perfil (0 a 1): o local pesa mais, depois o tipo e o gênero. */
export function profileFit(profile: TasteProfile, ctx: { venueId: string | null; typeIds: readonly string[]; genreIds: readonly string[] }): { score: number; venue: number; type: number; genre: number } {
  const venue = ctx.venueId ? (profile.venues.find((v) => v.id === ctx.venueId)?.score ?? 0) : 0;
  const type = Math.max(0, ...ctx.typeIds.map((id) => profile.venueTypes.find((t) => t.id === id)?.score ?? 0));
  const genre = Math.max(0, ...ctx.genreIds.map((id) => profile.genres.find((g) => g.id === id)?.score ?? 0));
  return { score: Math.min(1, PROFILE_FIT.venue * venue + PROFILE_FIT.type * type + PROFILE_FIT.genre * genre), venue, type, genre };
}
/** O local pesa mais que o tipo, e o tipo mais que o gênero. */
export const PROFILE_FIT = { venue: 0.6, type: 0.25, genre: 0.15 } as const;
