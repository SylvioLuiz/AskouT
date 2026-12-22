import { fold } from './explore-match.ts';
import { GENRE_WORDS, RECO_HISTORY_DAYS, RECO_SEEN_MS, declaredScore, genreHits, nearScore } from './recommendation-service.ts';
import type { CoreDeps } from './ports.ts';
import { loadTastes, tasteIdsOfEvent } from './tastes.ts';
import { buildTasteProfile, profileFit } from './taste-profile.ts';
import type { ProfileDeps } from './taste-profile.ts';
import { FEED_JITTER, FEED_SEEN_FACTOR, applyDateFloor, dateBonus, jitter } from './feed-ranking.ts';
import type { ExploreEventItem } from './explore-service.ts';

export type EventRankDeps = ProfileDeps & Pick<CoreDeps, 'dwell'>;

/** Seção da Home: quanto a ordem gira entre uma abertura do app e a seguinte. */
export type EventSection = 'friends' | 'followed' | 'discover';

/** Intensidade da rotação (multiplica o ruído por abertura): amigos quase fixo, locais médio, "para você" alto. */
export const SECTION_ROTATION: Record<EventSection, number> = { friends: 0.35, followed: 1, discover: 2 };
/** Notas dos eventos: o local que a pessoa já confirmou/seguiu/pesquisou pesa mais que a distância. */
export const EVENT_WEIGHTS = { profile: 0.55, near: 0.12, date: 0.16, declared: 0.1, social: 0.1, popular: 0.06, fair: 0.1 } as const;
/** Dias sem aparecer para o local valer a rotação justa inteira. */
export const FAIR_FULL_DAYS = 7;

interface Opts {
  section: EventSection;
  personalize: boolean;
  now: Date;
  position?: { lat: number; lng: number };
  /** Semente da abertura do app (a ordem só muda quando ela muda). */
  seed?: string;
  /** Ids dos autores amigos (eventos criados por amigos ganham força social). */
  friendIds?: ReadonlySet<string>;
  /** Eventos que a pessoa quer ir (ficam fixos no alto). */
  pinned?: ReadonlySet<string>;
}

/**
 * Ordena eventos de uma seção da Home com a mesma nota do feed: local confirmado/pesquisado (perfil de gosto) > proximidade,
 * gostos declarados, data próxima (com piso na posição 8), já visto perde força e rotação por abertura.
 * Na seção "followed" vale também a rotação justa: o local que está há mais tempo fora da tela volta primeiro.
 */
export async function rankEvents(deps: EventRankDeps, viewerId: string, items: readonly ExploreEventItem[], opts: Opts): Promise<ExploreEventItem[]> {
  if (items.length <= 1) return [...items];
  const now = opts.now.getTime();
  const since = new Date(now - RECO_HISTORY_DAYS * 86_400_000);
  const seenEvents = new Set<string>();
  const lastVenueSeen = new Map<string, number>();
  const venueOfEvent = new Map(items.flatMap((e) => [e.id, ...(e.otherDates ?? []).map((d) => d.id)].map((id) => [id, e.venue.id] as const)));
  if (opts.personalize) {
    for (const d of await deps.dwell.listByUser(viewerId, since, 1000)) {
      if (d.targetType !== 'EVENT') continue;
      if (d.ms >= RECO_SEEN_MS || d.shared === true) seenEvents.add(d.targetId);
      const v = venueOfEvent.get(d.targetId);
      if (v) lastVenueSeen.set(v, Math.max(lastVenueSeen.get(v) ?? 0, d.createdAt.getTime()));
    }
  }
  const me = await deps.users.findById(viewerId);
  const catalog = await loadTastes(deps);
  const myTastes = new Set(me?.tastes ?? []);
  const myGenres = me?.musicGenres ?? [];
  const followed = new Set(await deps.places.listFollowedVenueIds(viewerId));
  const wished = new Set((await deps.discovery.listWishes(viewerId, 100)).map((w) => w.venueId));
  const profile = await buildTasteProfile(deps, viewerId, opts.now, { behavior: opts.personalize });
  const genreIds = Object.keys(GENRE_WORDS);
  const seed = `${viewerId}|${opts.section}|${opts.seed ?? opts.now.toISOString().slice(0, 13)}`;
  const amplitude = SECTION_ROTATION[opts.section];
  const scored = items.map((e) => {
    const tasteIds = tasteIdsOfEvent(catalog, { kind: e.kind }, e.venue.category);
    const text = fold(`${e.title} ${e.description ?? ''}`);
    const genres = genreHits(genreIds, text, e.tags);
    const declared = declaredScore({
      taste: tasteIds.some((id) => myTastes.has(id)),
      genre: myGenres.length > 0 && genreHits(myGenres, text, e.tags).length > 0,
      follow: followed.has(e.venue.id),
      wish: wished.has(e.venue.id),
    });
    const social = e.author && opts.friendIds?.has(e.author.userId) ? 1 : 0;
    const popular = Math.min(1, Math.log1p(e.goingCount ?? 0) / Math.log1p(25));
    const last = lastVenueSeen.get(e.venue.id);
    const fair = opts.section === 'followed' && opts.personalize ? (last === undefined ? 1 : Math.min(1, (now - last) / 86_400_000 / FAIR_FULL_DAYS)) : 0;
    const w = EVENT_WEIGHTS;
    const startsAt = new Date(e.startsAt).getTime();
    const base =
      w.profile * profileFit(profile, { venueId: e.venue.id, typeIds: tasteIds, genreIds: genres }).score +
      w.near * (opts.position ? nearScore(opts.position, e.venue) : 0) +
      w.date * dateBonus(startsAt, now) +
      w.declared * declared +
      w.social * social +
      w.popular * popular +
      w.fair * fair;
    // Viu uma das datas do evento que se repete: as outras não contam como novidade.
    const seen = seenEvents.has(e.id) || e.otherDates?.some((d) => seenEvents.has(d.id)) ? FEED_SEEN_FACTOR : 1;
    const pin = opts.pinned?.has(e.id) || wished.has(e.venue.id) && startsAt - now < 72 * 3_600_000 ? 1 : 0;
    return { e, startsAt, score: base * seen + pin + (opts.personalize ? jitter(seed, e.id) * amplitude : 0) };
  });
  scored.sort((a, b) => b.score - a.score || (a.startsAt - b.startsAt) || (a.e.id < b.e.id ? -1 : 1));
  const rows = scored.map((r) => ({ ...r, startsAt: r.startsAt }));
  return applyDateFloor(rows, now).map((r) => r.e);
}
export { FEED_JITTER };
