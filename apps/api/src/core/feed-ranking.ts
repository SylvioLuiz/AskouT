import { fold } from './explore-match.ts';
import { GENRE_WORDS, nearScore, RECO_HISTORY_DAYS, RECO_SEEN_MS, RECO_TASTE_COMMENT, RECO_TASTE_LIKE, RECO_DM_ROWS, addFeatures, declaredScore, decay, directCloseness, emptyTaste, genreHits, hashtagsOf, isEmptyTaste, stickyThreshold, stickyWeight, tasteSimilarity } from './recommendation-service.ts';
import type { Features } from './recommendation-service.ts';
import type { CoreDeps } from './ports.ts';
import { loadTastes, tasteIdsOfEvent } from './tastes.ts';
import { buildTasteProfile, profileFit } from './taste-profile.ts';
import type { EventKind } from './types.ts';

/** Quantas entradas mais novas do Início entram na ordenação por relevância; o que for mais antigo continua em ordem de data. */
export const FEED_RANK_WINDOW = 200;
/** Meia-vida da novidade de uma entrada no Início (dias). */
export const FEED_HALF_LIFE_DAYS = 1.5;
export const FEED_WEIGHTS = { recent: 0.25, affinity: 0.2, taste: 0.08, engagement: 0.08, declared: 0.04, profile: 0.17, date: 0.1, near: 0.08 } as const;
/** Evento que começa em até este tanto de horas ganha bônus de data (cai até 0 nesse prazo). */
export const FEED_DATE_HOURS = 72;
/** Evento que começa em até este tanto de horas nunca fica abaixo da posição `FEED_DATE_FLOOR`. */
export const FEED_IMMINENT_HOURS = 24;
export const FEED_DATE_FLOOR = 8;
/** Variação por abertura: entre notas parecidas a ordem muda, sem deixar um item ruim passar na frente de um bom. */
export const FEED_JITTER = 0.03;
/** Quem a pessoa já olhou com atenção perde força (o feed não repete o que ela já viu), mas continua alcançável. */
export const FEED_SEEN_FACTOR = 0.6;
/** Base de afinidade pela relação: a própria pessoa, amigo (segue e é seguido) ou só seguido. */
export const FEED_REL_SELF = 0.45;
export const FEED_REL_FRIEND = 0.35;
export const FEED_REL_FOLLOWING = 0.15;
export const FEED_REL_VENUE = 0.4;
/** No máximo este tanto de entradas seguidas do mesmo autor. */
export const FEED_MAX_RUN = 2;

/** O que o ranking precisa saber de cada entrada do Início (post, repost ou evento de local repostado). */
export interface FeedCandidate {
  key: string;
  /** Instante da entrada (post ou repost) em ms. */
  at: number;
  /** Autor do post, ou quem posta pelo local. null em evento de local repostado. */
  authorId: string | null;
  venueId: string | null;
  /** Quem repostou (conta como relação, se não houver autor mais forte). */
  byId: string | null;
  features: Features;
  /** Já tem curtidas/comentários? */
  likes: number;
  comments: number;
  postId: string | null;
  /** Categoria do local (só evento de local), para os gostos declarados. */
  category: string | null;
  /** Posts de local/evento: venue seguido ou administrado. */
  venueFollowed: boolean;
  /** Quando o evento começa (ms), se a entrada é um evento. */
  startsAt: number | null;
  /** Evento de local (para saber se a pessoa já viu). */
  eventId: string | null;
  /** Onde fica o local, para a distância. */
  venuePos: { lat: number; lng: number } | null;
}

export const recencyScore = (at: number, now: number): number => 0.5 ** (Math.max(0, now - at) / 86_400_000 / FEED_HALF_LIFE_DAYS);
export const engagementScore = (likes: number, comments: number): number => Math.min(1, Math.log1p(likes + 2 * comments) / Math.log1p(30));

export function feedScore(parts: { recent: number; affinity: number; taste: number; engagement: number; declared: number; profile?: number; date?: number; near?: number; seen: boolean }): number {
  const w = FEED_WEIGHTS;
  const base = w.recent * parts.recent + w.affinity * Math.min(1, parts.affinity) + w.taste * parts.taste + w.engagement * parts.engagement + w.declared * parts.declared + w.profile * (parts.profile ?? 0) + w.date * (parts.date ?? 0) + w.near * (parts.near ?? 0);
  return parts.seen ? base * FEED_SEEN_FACTOR : base;
}

/** Ordem final: pela nota; empate (ou nota igual) fica a mais nova. Não deixa mais que `FEED_MAX_RUN` seguidas do mesmo autor se houver alternativa. */
/** Bônus de data: 1 no início do evento, cai até 0 em `FEED_DATE_HOURS`; evento passado ou sem data não ganha. */
export function dateBonus(startsAt: number | null, now: number): number {
  if (startsAt === null) return 0;
  const hours = (startsAt - now) / 3_600_000;
  return hours < 0 ? 0 : Math.max(0, 1 - hours / FEED_DATE_HOURS);
}

/** Variação de -FEED_JITTER a +FEED_JITTER, fixa para a mesma chave e semente (a ordem não muda ao rolar). */
export function jitter(seed: string, key: string): number {
  let h = 2166136261;
  for (const ch of `${seed}|${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return ((h % 2001) / 1000 - 1) * FEED_JITTER;
}

/** Quem começa logo (em até `FEED_IMMINENT_HOURS`) sobe até a posição `FEED_DATE_FLOOR`, sem precisar ser o primeiro. */
export function applyDateFloor<T extends { startsAt: number | null }>(rows: readonly T[], now: number): T[] {
  const out = [...rows];
  const imminent = (r: T) => r.startsAt !== null && r.startsAt >= now && r.startsAt - now <= FEED_IMMINENT_HOURS * 3_600_000;
  const limit = FEED_DATE_FLOOR - 1;
  for (let i = limit + 1; i < out.length; i += 1) {
    if (!imminent(out[i]!)) continue;
    const [moved] = out.splice(i, 1);
    out.splice(limit, 0, moved!);
  }
  return out;
}

export function diversify<T extends { score: number; at: number; key: string; authorId: string | null }>(rows: readonly T[]): T[] {
  const left = [...rows].sort((a, b) => b.score - a.score || b.at - a.at || (a.key < b.key ? -1 : 1));
  const out: T[] = [];
  while (left.length > 0) {
    const run = out.slice(-FEED_MAX_RUN);
    const blocked = (r: T) => r.authorId !== null && run.length === FEED_MAX_RUN && run.every((o) => o.authorId === r.authorId);
    const i = left.findIndex((r) => !blocked(r));
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]!);
  }
  return out;
}

/**
 * Ordena as entradas mais novas do Início por relevância para a pessoa. Sinais: novidade, afinidade com o autor
 * (relação, mensagens 1 a 1, curtidas e comentários dela, tempo olhando), gosto (o que ela curtiu e o que prendeu),
 * engajamento do post e o que ela declarou (gostos, gêneros, locais que segue). Sem `personalize`, só vale relação e novidade.
 * A nota usa o instante de `now` (a hora cheia, para a ordem não mudar entre páginas).
 */
export async function rankFeed(deps: CoreDeps, viewerId: string, candidates: readonly FeedCandidate[], opts: { personalize: boolean; now: Date; position?: { lat: number; lng: number } }): Promise<FeedCandidate[]> {
  if (candidates.length <= 1) return [...candidates];
  const now = opts.now.getTime();
  const since = new Date(now - RECO_HISTORY_DAYS * 86_400_000);
  const friends = new Set(await deps.follows.listFriendIds(viewerId));
  const following = new Set(await deps.follows.listFollowingIds(viewerId));

  // Afinidade por autor, e gosto, só do que a própria pessoa fez.
  const raw = new Map<string, number>();
  const bump = (id: string | undefined, w: number) => {
    if (id) raw.set(id, (raw.get(id) ?? 0) + w);
  };
  const taste = emptyTaste();
  const seen = new Set<string>();
  const seenEvents = new Set<string>();
  if (opts.personalize) {
    const dwell = await deps.dwell.listByUser(viewerId, since, 1000);
    const threshold = stickyThreshold(dwell.filter((d) => d.ms > 0));
    const mine = await deps.posts.listEngagement(viewerId, since, 500);
    const postCache = new Map<string, Awaited<ReturnType<typeof deps.posts.findById>>>();
    const postOf = async (id: string) => {
      if (!postCache.has(id)) postCache.set(id, await deps.posts.findById(id));
      return postCache.get(id);
    };
    const feat = (p: NonNullable<Awaited<ReturnType<typeof postOf>>>['post']): Features => ({ tags: hashtagsOf(p.caption), kind: p.eventTitle ? p.eventKind : null, venueId: p.venueId ?? null, authorId: p.authorId, category: null });
    for (const row of mine) {
      const p = await postOf(row.postId);
      if (!p) continue;
      bump(p.post.authorId, (row.kind === 'COMMENT' ? 2 : 1) * decay(row.at, opts.now));
      addFeatures(taste, feat(p.post), (row.kind === 'COMMENT' ? RECO_TASTE_COMMENT : RECO_TASTE_LIKE) * decay(row.at, opts.now, 30));
    }
    for (const d of dwell) {
      if (d.targetType === 'EVENT') {
        if (d.ms >= RECO_SEEN_MS || d.shared === true) seenEvents.add(d.targetId);
        continue;
      }
      if (d.ms >= RECO_SEEN_MS || d.shared === true) seen.add(d.targetId);
      const w = stickyWeight(d.ms, threshold);
      if (w <= 0) continue;
      const p = await postOf(d.targetId);
      if (!p) continue;
      bump(p.post.authorId, 1.5 * w * decay(d.createdAt, opts.now));
      addFeatures(taste, feat(p.post), w * decay(d.createdAt, opts.now, 30));
    }
    for (const [id, w] of directCloseness(await deps.conversations.directActivity(viewerId, since, RECO_DM_ROWS), opts.now)) bump(id, w);
  }
  const maxRaw = Math.max(0, ...raw.values());

  // Declarado.
  const me = await deps.users.findById(viewerId);
  const catalog = await loadTastes(deps);
  const myTastes = new Set(me?.tastes ?? []);
  const myGenres = me?.musicGenres ?? [];
  const wished = new Set((await deps.discovery.listWishes(viewerId, 100)).map((w) => w.venueId));

  const seed = `${viewerId}|${opts.now.toISOString()}`;
  const profile = await buildTasteProfile(deps, viewerId, opts.now, { behavior: opts.personalize });
  const genreIds = Object.keys(GENRE_WORDS);
  const scored = candidates.map((c) => {
    const who = c.authorId ?? c.byId;
    const rel = who === viewerId ? FEED_REL_SELF : who && friends.has(who) ? FEED_REL_FRIEND : who && following.has(who) ? FEED_REL_FOLLOWING : c.venueFollowed ? FEED_REL_VENUE : 0;
    const learned = maxRaw > 0 && who ? 0.65 * ((raw.get(who) ?? 0) / maxRaw) : 0;
    const affinity = Math.min(1, rel + learned);
    const kind: EventKind | null = c.features.kind;
    const tasteIds = kind ? tasteIdsOfEvent(catalog, { kind }, c.category) : [];
    const declared = declaredScore({
      taste: tasteIds.some((id) => myTastes.has(id)),
      genre: myGenres.length > 0 && genreHits(myGenres, c.features.text ?? fold(''), c.features.tags).length > 0,
      follow: c.venueFollowed,
      wish: c.venueId !== null && wished.has(c.venueId),
    });
    const score = feedScore({
      recent: recencyScore(c.at, now),
      affinity,
      taste: opts.personalize && !isEmptyTaste(taste) ? tasteSimilarity(taste, c.features) : 0,
      engagement: engagementScore(c.likes, c.comments),
      declared,
      date: dateBonus(c.startsAt, now),
      near: opts.position && c.venuePos ? nearScore(opts.position, c.venuePos) : 0,
      profile: profileFit(profile, { venueId: c.venueId, typeIds: tasteIds, genreIds: genreHits(genreIds, c.features.text ?? '', c.features.tags) }).score,
      seen: (c.postId !== null && seen.has(c.postId)) || (c.eventId !== null && seenEvents.has(c.eventId)),
    });
    return { ...c, score: score + jitter(seed, c.key) };
  });
  return applyDateFloor(diversify(scored), now);
}

/** Hora cheia: a ordem não muda entre uma página e a seguinte dentro da mesma hora. */
export function quantizeNow(now: Date): Date {
  return new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
}
