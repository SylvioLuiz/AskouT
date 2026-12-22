import { seriesKey } from './event-series.ts';
import { buildEventCards } from './event-card.ts';
import type { EventCardView } from './event-card.ts';
import { fold, normalizeTag } from './explore-match.ts';
import { distanceMeters } from './geo.ts';
import type { MatchPick, MatchService } from './match-service.ts';
import { MATCH_MAX_PER_VIEW } from './match.ts';
import type { RecoExperiment } from './reco-experiment.ts';
import type { PostService, PostView } from './post-service.ts';
import type { CoreDeps } from './ports.ts';
import type { DirectActivityRow, DwellRecord, EventKind, PostRecord, PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';
import { MUSIC_GENRES } from './tastes.ts';
import { buildTasteProfile, profileFit } from './taste-profile.ts';
import { validationError } from './errors.ts';
import { loadTastes, tasteIdsOfEvent } from './tastes.ts';
import type { TasteOption } from './tastes.ts';

export const RECO_DEFAULT_LIMIT = 6;
export const RECO_MAX_LIMIT = 10;
/** Janela de memória do que a pessoa curtiu, comentou ou olhou. */
export const RECO_HISTORY_DAYS = 60;
/** Quanto tempo atrás uma interação vale metade. */
export const RECO_HALF_LIFE_DAYS = 14;
/** Só olhar o que os amigos curtiram/foram nas últimas semanas. */
export const RECO_FRIEND_DAYS = 14;
/** Menos medições que isto e ainda não há média confiável: usa só o piso. */
export const RECO_MIN_SAMPLES = 8;
/** Um conteúdo só "prende" se passou disso, mesmo que a média da pessoa seja menor. */
export const RECO_MIN_STICKY_MS = 3000;
/** Quem já olhou o post por mais que isto não recebe o mesmo post de novo. */
export const RECO_SEEN_MS = 1500;
/** O mesmo evento aparecendo tantas vezes no bloco sem clique cansa: para de mostrar. */
export const RECO_MAX_IMPRESSIONS = 3;
/** Quanto cada gesto explícito pesa no gosto (tempo na tela vai de 1 a 2). Compartilhar é o mais forte. */
export const RECO_TASTE_LIKE = 1.5;
export const RECO_TASTE_COMMENT = 2;
export const RECO_TASTE_SHARE = 2.5;
/** Confirmar presença é um compromisso: pesa como compartilhar. */
export const RECO_TASTE_GOING = 2.5;
/** Quantos eventos confirmados da própria pessoa entram no gosto. */
export const RECO_GOING_HISTORY = 50;
/**
 * O gosto dos amigos mais próximos também puxa as recomendações, mas menos que as ações da própria pessoa:
 * o gesto de um amigo vale (peso do gesto) x (proximidade, de 0,1 a 1) x este fator. Um amigo no máximo de proximidade
 * pesa 60% do mesmo gesto feito pela própria pessoa.
 */
export const RECO_FRIEND_TASTE_FACTOR = 0.6;
/** Só os amigos mais próximos influenciam o gosto. */
export const RECO_TASTE_FRIENDS = 10;
export const RECO_MAX_FRIENDS = 30;
export const RECO_MAX_PER_SOURCE = 2;
export const RECO_WEIGHTS = { social: 0.55, taste: 0.35, fresh: 0.1, declared: 0.25, popular: 0.05, profile: 0.5 } as const;
/** Gosto declarado: peso de cada sinal que a própria pessoa informou (soma limitada a 1). */
export const DECLARED_TASTE = 0.5;
export const DECLARED_GENRE = 0.3;
export const DECLARED_FOLLOW = 0.6;
export const DECLARED_WISH = 0.6;
/** Quantas confirmações valem nota máxima de popularidade (escala logarítmica). */
export const RECO_POPULAR_FULL = 25;
/** Palavras (sem acento) que ligam um gênero musical do cadastro ao título e às hashtags de um evento. */
export const GENRE_WORDS: Readonly<Record<string, readonly string[]>> = {
  SERTANEJO: ['sertanej'],
  FUNK: ['funk'],
  PAGODE: ['pagode', 'samba'],
  ROCK: ['rock'],
  POP: ['pop'],
  ELETRONICA: ['eletronic', 'techno', 'house', 'edm'],
  RAP: ['rap', 'hip hop', 'hiphop'],
  FORRO: ['forro'],
  MPB: ['mpb'],
};

/** Gêneros do cadastro que aparecem no texto (título sem acento) ou nas hashtags de um evento. */
export function genreHits(genres: readonly string[], text: string, tags: readonly string[]): string[] {
  const hay = ` ${fold(text)} ${tags.join(' ')} `;
  return genres.filter((g) => (GENRE_WORDS[g] ?? []).some((w) => new RegExp(`[^a-z0-9]${w.replace(/ /g, '[ -]?')}`).test(hay)));
}

/** 0 a 1: quanto um conteúdo combina com o que a própria pessoa disse querer (gostos, gêneros, locais que segue, lista Quero ir). */
export function declaredScore(parts: { taste: boolean; genre: boolean; follow: boolean; wish: boolean }): number {
  return Math.min(1, (parts.taste ? DECLARED_TASTE : 0) + (parts.genre ? DECLARED_GENRE : 0) + (parts.follow ? DECLARED_FOLLOW : 0) + (parts.wish ? DECLARED_WISH : 0));
}

/** Popularidade de 0 a 1 pelo número de confirmações (log: o 25º vale pouco mais que o 10º). */
export function popularity(going: number): number {
  return going <= 0 ? 0 : Math.min(1, Math.log1p(going) / Math.log1p(RECO_POPULAR_FULL));
}
/** Evento perto de quem vê (só com a posição da pessoa): só desempata DEPOIS das regras de sempre (amigos, gosto, urgência). */
export const RECO_NEAR_BAND = 0.05;
/** Até onde "perto" conta: a nota vai de 1 (no local) a 0 (nesta distância). */
export const RECO_NEAR_KM = 40;
/** Abaixo desta nota de proximidade, estar perto sozinho não basta para entrar na lista. */
export const RECO_NEAR_MIN = 0.25;

/** Características de um conteúdo, usadas para comparar com o gosto. */
export interface Features {
  tags: string[];
  kind: EventKind | null;
  venueId: string | null;
  authorId: string | null;
  category: string | null;
  /** Título sem acento, só para casar gênero musical. */
  text?: string;
}

export interface Taste {
  tags: Map<string, number>;
  kinds: Map<string, number>;
  venues: Map<string, number>;
  authors: Map<string, number>;
  categories: Map<string, number>;
}

export function emptyTaste(): Taste {
  return { tags: new Map(), kinds: new Map(), venues: new Map(), authors: new Map(), categories: new Map() };
}

export function isEmptyTaste(t: Taste): boolean {
  return t.tags.size + t.kinds.size + t.venues.size + t.authors.size + t.categories.size === 0;
}

const bump = (m: Map<string, number>, key: string | null, w: number) => {
  if (key) m.set(key, (m.get(key) ?? 0) + w);
};

export function addFeatures(taste: Taste, f: Features, weight: number): void {
  for (const t of f.tags) bump(taste.tags, t, weight);
  bump(taste.kinds, f.kind && f.kind !== 'OTHER' ? f.kind : null, weight);
  bump(taste.venues, f.venueId, weight);
  bump(taste.authors, f.authorId, weight);
  bump(taste.categories, f.category, weight);
}

const top = (m: Map<string, number>) => Math.max(0, ...m.values());
const rel = (m: Map<string, number>, key: string | null) => (key && top(m) > 0 ? (m.get(key) ?? 0) / top(m) : 0);

/** 0 a 1: o quanto um conteúdo se parece com o que prendeu a pessoa. Local, autor, tipo, categoria e hashtags. */
export function tasteSimilarity(taste: Taste, f: Features): number {
  const tags = f.tags.reduce((sum, t) => sum + rel(taste.tags, t), 0);
  const kind = f.kind && f.kind !== 'OTHER' ? rel(taste.kinds, f.kind) : 0;
  return Math.min(1, 0.35 * rel(taste.venues, f.venueId) + 0.25 * rel(taste.authors, f.authorId) + 0.25 * kind + 0.15 * rel(taste.categories, f.category) + Math.min(0.5, 0.25 * tags));
}

/** Peso de uma interação que envelhece: vale metade a cada `RECO_HALF_LIFE_DAYS`. */
export function decay(at: Date, now: Date, halfLifeDays = RECO_HALF_LIFE_DAYS): number {
  const days = Math.max(0, (now.getTime() - at.getTime()) / 86_400_000);
  return 0.5 ** (days / halfLifeDays);
}

/** Limite a partir do qual um conteúdo "prendeu": a média da pessoa (com ao menos `RECO_MIN_SAMPLES` medições), nunca menos que o piso. */
export function stickyThreshold(rows: readonly { ms: number }[]): number {
  if (rows.length < RECO_MIN_SAMPLES) return RECO_MIN_STICKY_MS;
  const mean = rows.reduce((a, r) => a + r.ms, 0) / rows.length;
  return Math.max(RECO_MIN_STICKY_MS, mean);
}

/** Peso de um conteúdo que prendeu: cresce devagar com o tempo a mais que a média. */
export function stickyWeight(ms: number, threshold: number): number {
  return ms > threshold ? Math.min(2, 1 + Math.log(ms / threshold)) : 0;
}

/** Quanto as conversas 1 a 1 pesam na proximidade, frente a curtida (1) e comentário (2). */
export const RECO_DM_WEIGHT = 1.5;
export const RECO_DM_ROWS = 3000;

/**
 * Proximidade por mensagens diretas, por amigo. Conta por dia (o 20º "oi" do dia vale pouco mais que o 2º: log),
 * quem manda pesa mais que quem recebe, e dia antigo vale menos. Nunca lê o texto.
 */
export function directCloseness(rows: readonly DirectActivityRow[], now: Date): Map<string, number> {
  const days = new Map<string, { otherId: string; at: Date; sent: number; received: number }>();
  for (const r of rows) {
    const day = r.at.toISOString().slice(0, 10);
    const key = `${r.otherId}|${day}`;
    const d = days.get(key) ?? { otherId: r.otherId, at: r.at, sent: 0, received: 0 };
    if (r.mine) d.sent += 1;
    else d.received += 1;
    days.set(key, d);
  }
  const out = new Map<string, number>();
  for (const d of days.values()) out.set(d.otherId, (out.get(d.otherId) ?? 0) + RECO_DM_WEIGHT * decay(d.at, now) * (Math.log1p(d.sent) + 0.5 * Math.log1p(d.received)));
  return out;
}

export function hashtagsOf(caption: string | null): string[] {
  if (!caption) return [];
  const found = caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(found.map((t) => normalizeTag(t)).filter(Boolean))];
}

export function finalScore(social: number, taste: number, fresh: number, personalize: boolean, declared = 0, popular = 0, profile = 0): number {
  const w = RECO_WEIGHTS;
  const s = Math.min(1, social);
  const base = personalize ? w.social * s + w.taste * taste + w.fresh * fresh : (w.social + w.taste) * s + w.fresh * fresh;
  // O que a pessoa declarou (gostos, locais que segue) e a popularidade somam por cima; o teto continua 1.
  return Math.min(1, base + w.declared * declared + w.popular * popular + w.profile * profile);
}

/**
 * Ordem final: a nota de sempre manda, em faixas de RECO_NEAR_BAND; dentro da faixa, o evento mais perto vem antes.
 * Sem posição (`near` ausente) só vale a nota, como antes.
 */
export function rankOrder(a: { score: number; near: number; id: string }, b: { score: number; near: number; id: string }): number {
  const band = (n: number) => Math.round(n / RECO_NEAR_BAND);
  return band(b.score) - band(a.score) || b.near - a.near || b.score - a.score || (a.id < b.id ? -1 : 1);
}

/** Nota de proximidade de 0 a 1: 1 no local, 0 a RECO_NEAR_KM ou mais. */
export function nearScore(here: { lat: number; lng: number }, venue: { lat: number; lng: number }): number {
  const km = distanceMeters(here, venue) / 1000;
  return Math.max(0, Math.min(1, 1 - km / RECO_NEAR_KM));
}

function parsePosition(lat: unknown, lng: unknown): { lat: number; lng: number } | undefined {
  if (lat === undefined && lng === undefined) return undefined;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw validationError('Posição inválida', { lat: 'Envie lat e lng válidos, juntos' });
  }
  return { lat, lng };
}

/** Quem fez o post ou o evento (pessoa ou estabelecimento) e se a pessoa que vê já segue. A Home mostra o botão Seguir. */
export interface RecommendationSource {
  kind: 'PERSON' | 'VENUE';
  /** Id do usuário (pessoa) ou do local (estabelecimento). */
  id: string;
  /** Pessoa: @usuário. Local: nome. */
  name: string;
  /** Só pessoa: para abrir o perfil. */
  username: string | null;
  /** NONE: pode seguir. PENDING: pedido enviado (perfil privado). FOLLOWING: já segue. */
  follow: 'NONE' | 'PENDING' | 'FOLLOWING';
}

export interface RecommendationItem {
  type: 'EVENT' | 'POST';
  /** 0 a 1. */
  score: number;
  reasons: string[];
  /** Amigos que vão (a lista de presença do evento já é pública). */
  friendsGoing: PublicProfile[];
  /** Quantos amigos curtiram ou comentaram (sem dizer quem). */
  friendsEngaged: number;
  event: EventCardView | null;
  post: PostView | null;
  /** Anúncio pago (Match). A tela mostra “Patrocinado”. */
  sponsored: boolean;
  /** Só no Match: por que combina com a pessoa. Nunca revela dados de outras pessoas. */
  match: { tag: string; distanceKm: number } | null;
  /** Quem fez o conteúdo. */
  source: RecommendationSource | null;
}

export interface RecommendationsView {
  /** false quando a pessoa desligou o uso do comportamento dela: só vale o que amigos fizeram. */
  personalized: boolean;
  /**
   * Grupo do teste A/B do bloco, ou null com o teste desligado.
   * No `control` o bloco "Para você" não aparece: só vêm os anúncios Match (`sponsored`), que são pagos e têm de ser entregues.
   * O app não mostra o título "Para você" para o controle.
   */
  group: 'control' | 'treatment' | null;
  items: RecommendationItem[];
}

interface Candidate {
  type: 'EVENT' | 'POST';
  id: string;
  features: Features;
  social: number;
  going: Set<string>;
  engaged: Set<string>;
  /** Evento que ainda vai começar (urgência) ou post recente. */
  freshness: number;
  /** Proximidade de quem vê (0 a 1), só para evento e só com posição. */
  near?: number;
  /** Combinação com o que a própria pessoa declarou (0 a 1) e os motivos em texto. */
  declared: number;
  declaredWhy: string[];
  /** Combinação com o perfil de gosto (0 a 1): local confirmado, pesquisado, tipo e gênero. */
  fit: number;
  /** Popularidade (0 a 1) pelas confirmações. */
  pop: number;
}

/**
 * Motor de recomendação da Home ("Para você").
 *  1. Proximidade: quem são os amigos com quem a pessoa mais interage (mensagens diretas, curtidas, comentários e tempo olhando os posts deles; as mais recentes pesam mais).
 *  2. Social: eventos a que esses amigos vão e posts que curtiram ou comentaram, pesados pela proximidade.
 *  3. Gosto: o que prendeu a pessoa (ficou mais tempo na tela que a média dela) vira hashtags, tipo de evento, local e autor preferidos;
 *     eventos parecidos entram mesmo sem amigos.
 * Não mostra o que a pessoa já viu, já curtiu ou já vai. Nunca revela quem curtiu o quê.
 */
export class RecommendationService {
  private readonly deps: CoreDeps;
  private readonly postService: PostService;
  private readonly matchService: MatchService;
  private readonly experiment: RecoExperiment;

  constructor(deps: CoreDeps, postService: PostService, matchService: MatchService, experiment: RecoExperiment) {
    this.experiment = experiment;
    this.deps = deps;
    this.postService = postService;
    this.matchService = matchService;
  }

  /** Quem fez o post/evento e se a pessoa já segue: estabelecimento (evento de local, post de local) ou pessoa (post comum). */
  private async sourceOf(viewerId: string, event: EventCardView | null, post: PostView | null): Promise<RecommendationSource | null> {
    if (post && !post.venue) {
      if (post.author.userId === viewerId) return null;
      const f = await this.deps.follows.get(viewerId, post.author.userId);
      return { kind: 'PERSON', id: post.author.userId, name: post.author.username, username: post.author.username, follow: f ? (f.status === 'ACCEPTED' ? 'FOLLOWING' : 'PENDING') : 'NONE' };
    }
    const venue = post?.venue ? { id: post.venue.id, name: post.venue.name } : event && event.venueId ? { id: event.venueId, name: event.venueName } : null;
    if (!venue) return null;
    const following = await this.deps.places.isFollowingVenue(viewerId, venue.id);
    return { kind: 'VENUE', id: venue.id, name: venue.name, username: null, follow: following ? 'FOLLOWING' : 'NONE' };
  }

  async recommend(viewerId: string, input: { personalize?: unknown; limit?: unknown; lat?: unknown; lng?: unknown } = {}): Promise<RecommendationsView> {
    const personalize = input.personalize === undefined ? true : input.personalize === true;
    if (input.limit !== undefined && (typeof input.limit !== 'number' || !Number.isInteger(input.limit) || input.limit < 1 || input.limit > RECO_MAX_LIMIT)) {
      throw validationError('Limite inválido', { limit: `Entre 1 e ${RECO_MAX_LIMIT}` });
    }
    const limit = (input.limit as number | undefined) ?? RECO_DEFAULT_LIMIT;
    const here = parsePosition(input.lat, input.lng);
    const group = await this.experiment.groupFor(viewerId);
    const { clock, posts, places, eventRoom } = this.deps;
    const now = clock.now();
    const since = new Date(now.getTime() - RECO_HISTORY_DAYS * 86_400_000);

    const postCache = new Map<string, Awaited<ReturnType<typeof posts.findById>>>();
    const postOf = async (id: string) => {
      if (!postCache.has(id)) postCache.set(id, await posts.findById(id));
      return postCache.get(id);
    };
    const eventCache = new Map<string, Awaited<ReturnType<typeof places.findEvent>>>();
    const eventOf = async (id: string) => {
      if (!eventCache.has(id)) eventCache.set(id, await places.findEvent(id));
      return eventCache.get(id);
    };
    const seriesOf = async (c: Candidate): Promise<string | null> => {
      if (c.type === 'EVENT') {
        const e = await eventOf(c.id);
        return e ? seriesKey({ title: e.event.title, venueId: e.venue.id }) : null;
      }
      const p = (await postOf(c.id))?.post;
      return p?.eventTitle ? seriesKey({ title: p.eventTitle, venueId: p.placeVenueId ?? null, placeName: p.placeName, authorId: p.authorId }) : null;
    };
    // Aquece os caches em paralelo (em lotes): os laços abaixo leem do cache e deixam de ir ao banco um por vez.
    const warm = async (ids: Iterable<string>, load: (id: string) => Promise<unknown>) => {
      const list = [...new Set(ids)];
      for (let i = 0; i < list.length; i += 25) await Promise.all(list.slice(i, i + 25).map(load));
    };
    const postFeatures = (p: PostRecord): Features => ({ tags: hashtagsOf(p.caption), kind: p.eventTitle ? p.eventKind : null, venueId: p.venueId ?? null, authorId: p.authorId, category: null, text: p.eventTitle ?? undefined });
    const eventFeatures = (e: { tags: string[]; kind: EventKind; venueId: string; title?: string }, category: string | null): Features => ({ tags: e.tags, kind: e.kind, venueId: e.venueId, authorId: null, category: category ? fold(category) : null, text: e.title });

    const friendIds = await this.deps.follows.listFriendIds(viewerId);
    const friendSet = new Set(friendIds);

    // Gosto declarado: o que a pessoa escolheu no cadastro, os locais que segue e a lista "Quero ir". Não é comportamento
    // (não depende de ela deixar o uso do comportamento ligado): ela mesma disse que quer.
    const me = await this.deps.users.findById(viewerId);
    const catalog: TasteOption[] = await loadTastes(this.deps);
    const myTastes = new Set(me?.tastes ?? []);
    const myGenres = me?.musicGenres ?? [];
    const followedVenues = new Set(await places.listFollowedVenueIds(viewerId));
    const wishedVenues = new Set((await this.deps.discovery.listWishes(viewerId, 100)).map((w) => w.venueId));
    // Perfil de gosto: o que ela declarou + o que pesquisa + onde confirmou e fez check-in. Sem personalizar, só o declarado.
    const profile = await buildTasteProfile(this.deps, viewerId, now, { behavior: personalize });
    const tasteLabel = new Map(catalog.map((o) => [o.id, o.label] as const));
    const genreLabel = new Map(MUSIC_GENRES.map((g) => [g.id, g.label] as const));
    const applyDeclared = (c: Candidate) => {
      const f = c.features;
      const ids = c.type === 'EVENT' ? tasteIdsOfEvent(catalog, { kind: f.kind ?? 'OTHER' }, f.category) : f.kind ? tasteIdsOfEvent(catalog, { kind: f.kind }, null) : [];
      const hitTaste = ids.find((id) => myTastes.has(id));
      const hitGenre = myGenres.length > 0 ? genreHits(myGenres, f.text ?? '', f.tags)[0] : undefined;
      const follow = f.venueId !== null && followedVenues.has(f.venueId);
      const wish = f.venueId !== null && wishedVenues.has(f.venueId);
      const typeIds = ids;
      const genreIds = genreHits(Object.keys(GENRE_WORDS), f.text ?? '', f.tags);
      const fit = profileFit(profile, { venueId: f.venueId, typeIds, genreIds });
      c.fit = fit.score;
      c.declared = declaredScore({ taste: hitTaste !== undefined, genre: hitGenre !== undefined, follow, wish });
      c.declaredWhy = [
        ...(wish ? ['Está na sua lista Quero ir'] : []),
        ...(follow ? ['De um local que você segue'] : []),
        ...(hitGenre ? [`Tem a ver com ${genreLabel.get(hitGenre) ?? hitGenre}`] : []),
        ...(hitTaste ? [`Do seu gosto: ${tasteLabel.get(hitTaste) ?? hitTaste}`] : []),
        ...(fit.venue >= 0.4 && !follow && !wish ? ['Você costuma ir a este local'] : []),
        ...(fit.genre >= 0.4 && !hitGenre ? [`Tem a ver com ${genreLabel.get(genreIds[0] ?? '') ?? 'o que você procura'}`] : []),
      ];
    };

    // Medições de permanência (só se a pessoa não desligou).
    const dwell: DwellRecord[] = personalize ? await this.deps.dwell.listByUser(viewerId, since, 1000) : [];
    // Cliques e compartilhamentos sem tempo (0 ms) não entram na média de tempo da pessoa.
    const threshold = stickyThreshold(dwell.filter((d) => d.ms > 0));

    // 1. Proximidade com cada amigo.
    const raw = new Map<string, number>();
    const add = (friendId: string | undefined, w: number) => {
      if (friendId && friendSet.has(friendId)) raw.set(friendId, (raw.get(friendId) ?? 0) + w);
    };
    const mine = await posts.listEngagement(viewerId, since, 500);
    const viewerEngaged = new Set(mine.map((m) => m.postId));
    await warm([...mine.map((m) => m.postId), ...dwell.filter((d) => d.targetType === 'POST').map((d) => d.targetId)], postOf);
    await warm(dwell.filter((d) => d.targetType !== 'POST').map((d) => d.targetId), eventOf);
    for (const row of mine) add((await postOf(row.postId))?.post.authorId, (row.kind === 'COMMENT' ? 2 : 1) * decay(row.at, now));
    for (const d of dwell) {
      const w = d.targetType === 'POST' ? stickyWeight(d.ms, threshold) : 0;
      if (w > 0) add((await postOf(d.targetId))?.post.authorId, 1.5 * w * decay(d.createdAt, now));
    }
    if (personalize) for (const [id, w] of directCloseness(await this.deps.conversations.directActivity(viewerId, since, RECO_DM_ROWS), now)) add(id, w);
    const maxRaw = Math.max(0, ...raw.values());
    const closeness = (id: string) => 0.1 + (maxRaw > 0 ? 0.9 * ((raw.get(id) ?? 0) / maxRaw) : 0);
    const circle = [...friendIds].sort((a, b) => closeness(b) - closeness(a) || (a < b ? -1 : 1)).slice(0, RECO_MAX_FRIENDS);

    // 2. Gosto a partir do que prendeu.
    const taste = emptyTaste();
    if (personalize) {
      // Gestos explícitos: o que a pessoa curtiu, comentou ou compartilhou diz mais que o tempo na tela.
      for (const row of mine) {
        const p = await postOf(row.postId);
        if (p) addFeatures(taste, postFeatures(p.post), (row.kind === 'COMMENT' ? RECO_TASTE_COMMENT : RECO_TASTE_LIKE) * decay(row.at, now, 30));
      }
      for (const { ref, createdAt } of await eventRoom.listGoingByUser(viewerId, RECO_GOING_HISTORY)) {
        const w = RECO_TASTE_GOING * decay(createdAt, now, 30);
        if (ref.source === 'PLACE') {
          const e = await eventOf(ref.id);
          if (e) addFeatures(taste, eventFeatures(e.event, e.venue.category), w);
        } else {
          const p = await postOf(ref.id);
          if (p && p.post.eventTitle) addFeatures(taste, postFeatures(p.post), w);
        }
      }
      for (const d of dwell) {
        if (d.shared !== true) continue;
        const w = RECO_TASTE_SHARE * decay(d.createdAt, now, 30);
        if (d.targetType === 'POST') {
          const p = await postOf(d.targetId);
          if (p) addFeatures(taste, postFeatures(p.post), w);
        } else {
          const e = await eventOf(d.targetId);
          if (e) addFeatures(taste, eventFeatures(e.event, e.venue.category), w);
        }
      }
      for (const d of dwell) {
        const w = stickyWeight(d.ms, threshold) * decay(d.createdAt, now, 30);
        if (w <= 0) continue;
        if (d.targetType === 'POST') {
          const p = await postOf(d.targetId);
          if (p) addFeatures(taste, postFeatures(p.post), w);
        } else {
          const e = await eventOf(d.targetId);
          if (e) addFeatures(taste, eventFeatures(e.event, e.venue.category), w);
        }
      }
    }

    // O que ela já viu ou já fez não volta.
    const seenPosts = new Set(dwell.filter((d) => d.targetType === 'POST' && (d.ms >= RECO_SEEN_MS || d.shared === true)).map((d) => d.targetId));
    const sharedEvents = new Set(dwell.filter((d) => d.targetType === 'EVENT' && d.shared === true).map((d) => d.targetId));
    const impressions = new Map<string, number>();
    for (const d of dwell) if (d.targetType === 'EVENT' && d.source === 'RECO' && d.ms > 0) impressions.set(d.targetId, (impressions.get(d.targetId) ?? 0) + 1);

    // 3. Candidatos.
    const cands = new Map<string, Candidate>();
    const candidate = (type: 'EVENT' | 'POST', id: string, features: Features, freshness: number): Candidate => {
      const key = `${type}:${id}`;
      let c = cands.get(key);
      if (!c) {
        c = { type, id, features, social: 0, going: new Set(), engaged: new Set(), freshness, declared: 0, declaredWhy: [], fit: 0, pop: 0 };
        cands.set(key, c);
      }
      return c;
    };
    const upcomingFreshness = (startsAt: Date) => {
      const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
      return hours <= 48 ? 1 : hours <= 24 * 7 ? 0.5 : 0.2;
    };
    const postFreshness = (createdAt: Date) => 0.5 ** ((now.getTime() - createdAt.getTime()) / 86_400_000 / 3);

    // O que cada amigo próximo foi ou curtiu, lido uma vez só: serve de candidato e de gosto.
    const friendData = new Map<string, { going: Awaited<ReturnType<typeof eventRoom.listGoingByUser>>; engaged: Awaited<ReturnType<typeof posts.listEngagement>> }>();
    const friendRows = await Promise.all(
      circle.map(async (friendId) => ({
        friendId,
        going: await eventRoom.listGoingByUser(friendId, 20),
        engaged: await posts.listEngagement(friendId, new Date(now.getTime() - RECO_FRIEND_DAYS * 86_400_000), 30),
      })),
    );
    for (const { friendId, going, engaged } of friendRows) friendData.set(friendId, { going, engaged });
    await warm([...friendRows.flatMap((f) => f.engaged.map((r) => r.postId)), ...friendRows.flatMap((f) => f.going.filter((g) => g.ref.source === 'USER').map((g) => g.ref.id))], postOf);
    await warm(friendRows.flatMap((f) => f.going.filter((g) => g.ref.source === 'PLACE').map((g) => g.ref.id)), eventOf);

    // Gosto dos amigos mais próximos, com peso menor que o das ações da própria pessoa.
    if (personalize) {
      const close = circle.slice(0, RECO_TASTE_FRIENDS);
      const postIds = close.flatMap((f) => [...(friendData.get(f)?.engaged.map((r) => r.postId) ?? []), ...(friendData.get(f)?.going.filter((g) => g.ref.source === 'USER').map((g) => g.ref.id) ?? [])]);
      const visible = await this.postService.visibleIds(viewerId, postIds);
      for (const friendId of close) {
        const k = closeness(friendId) * RECO_FRIEND_TASTE_FACTOR;
        const data = friendData.get(friendId)!;
        for (const row of data.engaged) {
          const p = visible.has(row.postId) ? await postOf(row.postId) : undefined;
          if (p) addFeatures(taste, postFeatures(p.post), k * (row.kind === 'COMMENT' ? RECO_TASTE_COMMENT : RECO_TASTE_LIKE) * decay(row.at, now, 30));
        }
        for (const { ref, createdAt } of data.going) {
          const w = k * RECO_TASTE_GOING * decay(createdAt, now, 30);
          if (ref.source === 'PLACE') {
            const e = await eventOf(ref.id);
            if (e) addFeatures(taste, eventFeatures(e.event, e.venue.category), w);
          } else if (visible.has(ref.id)) {
            const p = await postOf(ref.id);
            if (p) addFeatures(taste, postFeatures(p.post), w);
          }
        }
      }
    }

    for (const friendId of circle) {
      const w = closeness(friendId);
      const data = friendData.get(friendId)!;
      for (const { ref } of data.going) {
        if (ref.source === 'PLACE') {
          const e = await eventOf(ref.id);
          if (!e || e.event.endsAt <= now) continue;
          const c = candidate('EVENT', e.event.id, eventFeatures(e.event, e.venue.category), upcomingFreshness(e.event.startsAt));
          if (here) c.near = nearScore(here, e.venue);
          c.social += w;
          c.going.add(friendId);
        } else {
          const p = await postOf(ref.id);
          if (!p || p.post.authorId === viewerId || !p.post.eventEndsAt || p.post.eventEndsAt <= now || p.post.archivedAt) continue;
          const c = candidate('POST', p.post.id, postFeatures(p.post), upcomingFreshness(p.post.eventStartsAt ?? now));
          c.social += w;
          c.going.add(friendId);
        }
      }
      for (const row of data.engaged) {
        const p = await postOf(row.postId);
        if (!p || p.post.archivedAt || p.post.authorId === viewerId || p.post.authorId === friendId) continue;
        const c = candidate('POST', p.post.id, postFeatures(p.post), postFreshness(p.post.createdAt));
        c.social += w * (row.kind === 'COMMENT' ? 0.8 : 0.6);
        c.engaged.add(friendId);
      }
    }
    // Eventos dos próximos 14 dias entram sempre: quem tem gosto (declarado ou do uso), segue locais ou é novo no app
    // (sem amigos nem histórico) recebe o que combina e o que está bombando, em vez de um bloco vazio.
    {
      const upcoming = await places.searchEvents({ from: now, to: new Date(now.getTime() + 14 * 86_400_000), limit: 200 });
      for (const { event, venue } of upcoming) {
        const c = candidate('EVENT', event.id, eventFeatures(event, venue.category), upcomingFreshness(event.startsAt));
        if (here) c.near = nearScore(here, venue);
      }
    }
    // Com a posição da pessoa, entram também os eventos perto dela, mesmo sem amigos nem gosto marcado. Vêm depois dos que
    // já pontuam pelas regras de sempre: perto só desempata (ver rankOrder).
    if (here) {
      const nearby = await places.searchEvents({ center: here, radiusM: RECO_NEAR_KM * 1000, from: now, to: new Date(now.getTime() + 14 * 86_400_000), limit: 80 });
      for (const { event, venue } of nearby) {
        const c = candidate('EVENT', event.id, eventFeatures(event, venue.category), upcomingFreshness(event.startsAt));
        c.near = nearScore(here, venue);
      }
    }

    // Gosto declarado e popularidade (confirmações) de cada candidato.
    const goingCounts = await eventRoom.countGoing([...cands.values()].map((c) => ({ source: c.type === 'EVENT' ? ('PLACE' as const) : ('USER' as const), id: c.id })));
    for (const c of cands.values()) {
      applyDeclared(c);
      c.pop = popularity(goingCounts.get(c.id) ?? 0);
    }

    // 4. Nota, filtros e diversidade.
    const scored: { c: Candidate; score: number; sim: number }[] = [];
    // Sem nenhum sinal (nem amigos, gosto, perto, declarado ou confirmações) fica de reserva: só entra para completar a lista.
    const reserve: { c: Candidate; score: number; sim: number }[] = [];
    for (const c of cands.values()) {
      if (c.type === 'POST' && (seenPosts.has(c.id) || viewerEngaged.has(c.id))) continue;
      if (c.type === 'EVENT' && (sharedEvents.has(c.id) || (impressions.get(c.id) ?? 0) >= RECO_MAX_IMPRESSIONS || (await eventRoom.isGoing({ source: 'PLACE', id: c.id }, viewerId)))) continue;
      if (c.type === 'POST' && (await eventRoom.isGoing({ source: 'USER', id: c.id }, viewerId))) continue;
      const sim = personalize ? tasteSimilarity(taste, c.features) : 0;
      const row = { c, sim, score: finalScore(c.social, sim, c.freshness, personalize, c.declared, c.pop, c.fit) };
      if (c.social === 0 && sim === 0 && (c.near ?? 0) < RECO_NEAR_MIN && c.declared === 0 && c.fit === 0 && c.pop === 0) {
        if (c.type === 'EVENT') reserve.push(row);
        continue;
      }
      scored.push(row);
    }
    // Cold start: sem amigos, sem histórico e sem nada declarado, completa a lista com o que vem aí (mais popular e mais perto primeiro).
    const cold = circle.length === 0 && isEmptyTaste(taste) && myTastes.size === 0 && myGenres.length === 0 && followedVenues.size === 0 && wishedVenues.size === 0;
    if (cold && scored.length < limit) scored.push(...reserve);
    scored.sort((a, b) => rankOrder({ score: a.score, near: a.c.near ?? 0, id: a.c.id }, { score: b.score, near: b.c.near ?? 0, id: b.c.id }));

    const perSource = new Map<string, number>();
    const picked: typeof scored = [];
    // O mesmo evento em outro dia não ocupa outro lugar no bloco: fica a data de nota maior.
    const pickedSeries = new Set<string>();
    for (const row of scored) {
      const series = await seriesOf(row.c);
      if (series && pickedSeries.has(series)) continue;
      const source = row.c.features.venueId ?? row.c.features.authorId ?? row.c.id;
      if ((perSource.get(source) ?? 0) >= RECO_MAX_PER_SOURCE) continue;
      // Posts precisam ser visíveis para quem está vendo (perfil privado, evento privado, bloqueio).
      if (row.c.type === 'POST' && (await this.postService.viewsByIds(viewerId, [row.c.id])).length === 0) continue;
      perSource.set(source, (perSource.get(source) ?? 0) + 1);
      picked.push(row);
      if (series) pickedSeries.add(series);
      if (picked.length >= limit) break;
    }

    // 5. Montagem.
    const eventCards = await buildEventCards(this.deps, picked.filter((p) => p.c.type === 'EVENT').map((p) => p.c.id));
    const postViews = new Map((await this.postService.viewsByIds(viewerId, picked.filter((p) => p.c.type === 'POST').map((p) => p.c.id))).map((v) => [v.id, v] as const));
    const goingIds = [...new Set(picked.flatMap((p) => [...p.c.going]))];
    const profiles = new Map((await this.deps.users.findProfilesByIds(goingIds)).map((p) => [p.userId, toPublicProfile(p)] as const));

    const items: RecommendationItem[] = [];
    for (const { c, sim, score } of picked) {
      const event = c.type === 'EVENT' ? (eventCards.get(c.id) ?? null) : null;
      const post = c.type === 'POST' ? (postViews.get(c.id) ?? null) : null;
      if (!event && !post) continue;
      const friendsGoing = [...c.going].sort((a, b) => closeness(b) - closeness(a)).flatMap((id) => (profiles.has(id) ? [profiles.get(id) as PublicProfile] : [])).slice(0, 3);
      const reasons: string[] = [];
      if (c.going.size === 1 && friendsGoing[0]) reasons.push(`${friendsGoing[0].displayName} vai`);
      else if (c.going.size > 1 && friendsGoing[0]) reasons.push(`${friendsGoing[0].displayName} e mais ${c.going.size - 1} ${c.going.size - 1 === 1 ? 'amigo vão' : 'amigos vão'}`);
      if (c.engaged.size > 0) reasons.push(c.engaged.size === 1 ? '1 amigo curtiu ou comentou' : `${c.engaged.size} amigos curtiram ou comentaram`);
      if (sim > 0) {
        const tag = c.features.tags.find((t) => taste.tags.has(t));
        reasons.push(tag ? `Tem a ver com #${tag}` : c.features.venueId && taste.venues.has(c.features.venueId) ? 'De um local que você curte' : 'Parecido com o que você curte');
      }
      reasons.push(...c.declaredWhy);
      if (c.pop >= 0.5) reasons.push('Bombando');
      if ((c.near ?? 0) >= 0.5) reasons.push('Perto de você');
      items.push({ type: c.type, score: Math.round(score * 100) / 100, reasons, friendsGoing, friendsEngaged: c.engaged.size, event, post, sponsored: false, match: null, source: await this.sourceOf(viewerId, event, post) });
    }

    // 6. Anúncios Match (pagos): só para quem tem região salva, mora no raio e tem o gosto validado. Entram em segundo lugar.
    if (personalize) {
      const picks: MatchPick[] = [];
      for (const pick of await this.matchService.forViewer(viewerId, now)) {
        const id = pick.event.id;
        if (sharedEvents.has(id) || (impressions.get(id) ?? 0) >= RECO_MAX_IMPRESSIONS || (await eventRoom.isGoing({ source: 'PLACE', id }, viewerId))) continue;
        picks.push(pick);
        if (picks.length >= MATCH_MAX_PER_VIEW) break;
      }
      const cards = await buildEventCards(this.deps, picks.map((p) => p.event.id));
      for (const pick of picks) {
        const event = cards.get(pick.event.id);
        if (!event) continue;
        const at = items.findIndex((i) => i.event?.id === pick.event.id);
        if (at >= 0) items.splice(at, 1);
        const km = Math.max(1, Math.round(pick.distanceM / 1000));
        const sponsoredItem: RecommendationItem = {
          type: 'EVENT',
          score: 1,
          reasons: [`Combina com você: #${pick.tag}`, km <= 1 ? 'Pertinho de você' : `A cerca de ${km} km de você`],
          friendsGoing: [],
          friendsEngaged: 0,
          event,
          post: null,
          sponsored: true,
          match: { tag: pick.tag, distanceKm: km },
          source: await this.sourceOf(viewerId, event, null),
        };
        items.splice(Math.min(1, items.length), 0, sponsoredItem);
      }
      if (items.length > limit) items.length = limit;
    }
    // Teste A/B: o controle não recebe nada orgânico. O anúncio Match fica, porque é pago (e o app esconde o título do bloco).
    if (group === 'control') items.splice(0, items.length, ...items.filter((i) => i.sponsored));
    return { personalized: personalize, group, items };
  }
}
