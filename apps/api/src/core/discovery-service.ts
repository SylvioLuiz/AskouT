import { forbidden, notFound, rateLimited, validationError } from './errors.ts';
import { OFFENSIVE_MESSAGE, hasOffensiveText } from './content-filter.ts';
import { distanceMeters } from './geo.ts';
import { decodeImageDataUrl } from './image.ts';
import type { CoreDeps } from './ports.ts';
import { loadTastes, tasteIdsOfCategory, tasteIdsOfEvent } from './tastes.ts';
import type { Actor, PublicProfile, VenueHours, VenueRecord, VenueTipRecord } from './types.ts';
import { toPublicProfile } from './types.ts';

/**
 * Para os dias sem evento: lista "Quero ir" (com aviso quando um amigo também quer o mesmo lugar), dicas dos amigos
 * nos locais, "Aberto agora" no mapa, a roleta "Não sei o que fazer hoje" e o Top 10 de cada nicho (só na gestão até
 * alguém ligar a chave `venue-top.public`).
 */

/** Quantos locais cabem na lista "Quero ir" de uma pessoa. */
export const WISH_MAX = 200;
/** Texto da dica. */
export const TIP_TEXT_MAX = 280;
/** Foto da dica (depois de reduzida no aparelho). */
export const TIP_PHOTO_MAX_BYTES = 300 * 1024;
/** Quantas dicas a mesma pessoa pode deixar em 24 horas (em todos os locais). */
export const TIPS_PER_DAY = 10;
/** Quantas dicas aparecem na página do local. */
export const TIP_LIST_LIMIT = 50;
/** Raio máximo do "Aberto agora" e da roleta. */
export const OPEN_NOW_MAX_RADIUS_KM = 30;
export const OPEN_NOW_DEFAULT_RADIUS_KM = 10;
/** Quantos locais o "Aberto agora" devolve. */
export const OPEN_NOW_LIMIT = 150;
/** Fuso dos horários dos locais. */
export const DISCOVERY_TIME_ZONE = 'America/Sao_Paulo';
/** Chave da gestão que mostra o Top 10 no app. Desligada (ou ausente): só a gestão vê. */
export const VENUE_TOP_SETTING_KEY = 'venue-top.public';
export const TOP_SIZE = 10;
/** Média e peso que puxam a nota de quem tem poucas avaliações (média bayesiana). */
export const TOP_PRIOR_MEAN = 4;
export const TOP_PRIOR_WEIGHT = 5;
/** Check-ins dos últimos dias contam como desempate. */
export const TOP_CHECKIN_DAYS = 90;
/** Quantos locais com nota entram na conta. */
const TOP_SCAN = 2000;
/** Quantos amigos olhamos para "quem segue" (cada um é uma consulta). */
const FRIEND_SCAN = 200;
/** Quantos amigos aparecem em cada grupo do cartão. */
const FRIENDS_SHOWN = 8;
/** Quantos locais a roleta pode pular (os que a pessoa já viu e girou de novo). */
const ROULETTE_EXCLUDE_MAX = 30;

const DAY_MS = 86_400_000;
const WEEK_MIN = 7 * 1440;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** O que o app mostra de um local nesses cartões. */
export interface DiscoveryVenueView {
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
  /** "Já fui": marcado à mão ou com check-in feito no local. */
  been: boolean;
  /** Tem check-in no local: o "Já fui" vale sozinho e não dá para tirar. */
  beenByCheckin: boolean;
  /** Amigos que também querem ir (só amigos: quem se segue nos dois sentidos). */
  friends: PublicProfile[];
}

export interface WishItemView {
  venue: DiscoveryVenueView;
  createdAt: string;
  friends: PublicProfile[];
}

export interface TipView {
  id: string;
  venueId: string;
  text: string;
  /** `/venue-tips/:id/photo` quando há foto. */
  photoUrl: string | null;
  createdAt: string;
  author: PublicProfile;
  /** Quem escreveu é amigo de quem está vendo. */
  friend: boolean;
  /** Quem está vendo pode apagar (escreveu ou é da gestão). */
  canDelete: boolean;
}

export interface OpenNowItem {
  venue: DiscoveryVenueView;
  /** Pelo horário cadastrado: aberto agora, com a hora de fechar. Nulo se o local não tem horário. */
  openUntil: string | null;
  /** Oferta relâmpago no ar agora. */
  offer: { id: string; text: string; endsAt: string } | null;
  /** Evento acontecendo agora. */
  event: { id: string; title: string; endsAt: string } | null;
  distanceM: number;
}

export type RouletteReason = 'WISH' | 'EVENT' | 'OPEN';

export interface RouletteView {
  venue: DiscoveryVenueView;
  reason: RouletteReason;
  event: { id: string; title: string; startsAt: string } | null;
  openUntil: string | null;
  offer: { id: string; text: string } | null;
  distanceM: number;
  friends: {
    /** Com o NOW ligado agora. */
    now: PublicProfile[];
    /** Seguem o local. */
    following: PublicProfile[];
    /** Também querem ir. */
    wanting: PublicProfile[];
  };
}

export interface TopVenueRow {
  rank: number;
  venue: DiscoveryVenueView;
  /** Média das notas (1 a 5), com uma casa. */
  rating: number;
  ratingCount: number;
  checkins: number;
  wishes: number;
  score: number;
}

export interface TopNicheView {
  niche: { id: string; label: string };
  venues: TopVenueRow[];
}

export interface TopView {
  /** O Top 10 aparece no app? */
  public: boolean;
  /** Top 10 geral, de todos os nichos juntos (a gestão abre por aqui). */
  overall: TopVenueRow[];
  niches: TopNicheView[];
}

/** Respostas do questionário "Descobrir". */
export const DISCOVER_ANSWERS = ['NOW', 'TODAY', 'MEET', 'DIFFERENT', 'BUDGET', 'NEAR', 'CALM', 'MUSIC', 'FOOD', 'CULTURE', 'OUTDOOR', 'FREE', 'RATED'] as const;
export type DiscoverAnswer = (typeof DISCOVER_ANSWERS)[number];
/** Quantas sugestões o "Descobrir" devolve. */
export const DISCOVER_RESULTS = 5;
/** Raio que a pessoa pode escolher no "Perto de mim" (km). */
export const DISCOVER_RADIUS_MIN_KM = 1;
export const DISCOVER_RADIUS_MAX_KM = 30;
const DISCOVER_NEAR_KM = 3;
const DISCOVER_CITY_KM = 15;
const DISCOVER_SCAN = 80;

/** Cidade com locais no AskouT, para sugerir enquanto a pessoa digita no Descobrir. */
export interface DiscoverCity {
  name: string;
  /** Sigla do estado ("SP"), quando o endereço traz. */
  uf: string | null;
  venues: number;
  /** Centro da cidade (mediana dos locais): o Explorar usa para buscar "em outra cidade". */
  lat: number;
  lng: number;
}

const CITY_SCAN = 20_000;
const CITY_LIST_MAX = 400;
const CITY_CACHE_MS = 10 * 60_000;

/**
 * Cidade de um endereço no formato do Google/OSM no Brasil: "Rua X, 10 - Bairro, Santos - SP, 11060-000, Brasil".
 * Pega o último trecho "Cidade - UF" entre vírgulas. Sem esse trecho, não arrisca.
 */
export function cityOfAddress(address: string | null | undefined): { name: string; uf: string } | undefined {
  if (!address) return undefined;
  const parts = address.split(',').map((p) => p.trim());
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = /^(.*\S)\s+[-–]\s+([A-Z]{2})$/.exec(parts[i] ?? '');
    if (!m) continue;
    const name = (m[1] ?? '').split(/\s+[-–]\s+/).pop()?.trim() ?? '';
    if (name.length < 2 || /\d/.test(name)) return undefined;
    return { name, uf: m[2] ?? '' };
  }
  return undefined;
}

function cityKey(name: string, uf: string | null): string {
  return `${name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()}|${uf ?? ''}`;
}

export interface DiscoverSuggestion {
  venue: DiscoveryVenueView;
  /** Por que combina, em frases curtas para o cartão. */
  reasons: string[];
  event: { id: string; title: string; startsAt: string; free: boolean } | null;
  openUntil: string | null;
  offer: { id: string; text: string } | null;
  distanceM: number;
  /** Média das notas no AskouT, quando há. */
  rating: number | null;
  /** A pessoa já segue o local. */
  following: boolean;
}

export interface DiscoverView {
  /** Onde a busca foi feita: "perto de você" ou o nome da cidade encontrada. */
  where: string;
  items: DiscoverSuggestion[];
  /** Avisos honestos sobre o que não deu para conferir (ex.: preço). */
  notes: string[];
}

export function discoveryVenue(v: VenueRecord): DiscoveryVenueView {
  return { id: v.id, name: v.name, address: v.address, category: v.category, lat: v.lat, lng: v.lng, coverUrl: v.coverUrl ?? null, logoUrl: v.logoUrl ?? null };
}

export function tipPhotoPath(tipId: string): string {
  return `/venue-tips/${encodeURIComponent(tipId)}/photo`;
}

/** Dia da semana (0 = domingo) e minuto do dia no fuso dos locais. */
export function localWeekMinute(now: Date, timeZone = DISCOVERY_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = WEEKDAYS[get('weekday')] ?? 0;
  return day * 1440 + Number(get('hour')) * 60 + Number(get('minute'));
}

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
}

/**
 * Hora de fechar se o local está aberto agora pelo horário cadastrado, ou nulo. Fechar antes (ou na mesma hora) de
 * abrir é passar da meia-noite; o expediente de sábado pode entrar pelo domingo.
 */
export function openUntil(hours: VenueHours | null | undefined, now: Date, timeZone = DISCOVERY_TIME_ZONE): string | null {
  if (!hours || hours.length !== 7) return null;
  const nowMin = localWeekMinute(now, timeZone);
  for (let d = 0; d < 7; d += 1) {
    const day = hours[d];
    if (!day) continue;
    const open = toMin(day.open);
    const close = toMin(day.close);
    if (!Number.isFinite(open) || !Number.isFinite(close)) continue;
    const length = close > open ? close - open : close + 1440 - open;
    const base = d * 1440 + open;
    for (const shift of [-WEEK_MIN, 0]) if (nowMin >= base + shift && nowMin < base + shift + length) return day.close;
  }
  return null;
}

/** Fim do dia de hoje (meia-noite seguinte) no fuso dos locais, para "o que tem hoje". Nunca menos de 6 horas à frente. */
function endOfLocalDay(now: Date, timeZone = DISCOVERY_TIME_ZONE): Date {
  const minuteOfDay = localWeekMinute(now, timeZone) % 1440;
  const left = Math.max(6 * 60, 1440 - minuteOfDay);
  return new Date(now.getTime() + left * 60_000);
}

/** Nota com peso: poucas avaliações puxam para perto da média geral. */
export function topScore(c: { ratingCount: number; ratingSum: number; checkins: number; wishes: number }): number {
  const bayes = (TOP_PRIOR_MEAN * TOP_PRIOR_WEIGHT + c.ratingSum) / (TOP_PRIOR_WEIGHT + c.ratingCount);
  return bayes + 0.02 * Math.log1p(c.checkins) + 0.01 * Math.log1p(c.wishes);
}

function parseCenter(lat: unknown, lng: unknown): { lat: number; lng: number } {
  const la = typeof lat === 'number' ? lat : typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : NaN;
  const ln = typeof lng === 'number' ? lng : typeof lng === 'string' && lng.trim() !== '' ? Number(lng) : NaN;
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw validationError('Localização inválida', { lat: 'Localização inválida' });
  return { lat: la, lng: ln };
}

function parseRadiusM(value: unknown): number {
  if (value === undefined || value === null || value === '') return OPEN_NOW_DEFAULT_RADIUS_KM * 1000;
  const km = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(km) || km <= 0) throw validationError('Raio inválido', { radiusKm: 'Raio inválido' });
  return Math.min(km, OPEN_NOW_MAX_RADIUS_KM) * 1000;
}

function parseId(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '' || value.length > 64) throw notFound(`${what} não encontrado`);
  return value;
}

export class DiscoveryService {
  private readonly deps: CoreDeps;
  private readonly random: () => number;

  constructor(deps: CoreDeps, random: () => number = Math.random) {
    this.deps = deps;
    this.random = random;
  }

  // ---------- "Quero ir" ----------

  /** Coloca o local na lista. Se um amigo também quer, os dois recebem aviso (uma vez por dupla e local). */
  async wish(actorId: string, rawVenueId: unknown): Promise<WishStatus> {
    const { discovery, clock } = this.deps;
    const venue = await this.listableVenue(rawVenueId);
    const now = clock.now();
    if (!(await discovery.hasWish(actorId, venue.id)) && (await discovery.countWishes(actorId)) >= WISH_MAX) {
      throw validationError(`Sua lista "Quero ir" já tem ${WISH_MAX} lugares. Tire algum para colocar outro.`);
    }
    const added = await discovery.addWish(actorId, venue.id, now);
    const friendIds = await this.friendIds(actorId);
    const wanting = friendIds.length === 0 ? [] : await discovery.listWishersAmong(venue.id, friendIds);
    if (added && wanting.length > 0) await this.notifyMatches(actorId, venue, wanting, now);
    return { wanted: true, ...(await this.beenOf(actorId, venue.id)), friends: await this.profiles(wanting.slice(0, FRIENDS_SHOWN)) };
  }

  async unwish(actorId: string, rawVenueId: unknown): Promise<WishStatus> {
    const venueId = parseId(rawVenueId, 'Local');
    await this.deps.discovery.removeWish(actorId, venueId);
    return { wanted: false, ...(await this.beenOf(actorId, venueId)), friends: [] };
  }

  /** Para os botões da página do local. */
  async wishStatus(actorId: string, rawVenueId: unknown): Promise<WishStatus> {
    const venueId = parseId(rawVenueId, 'Local');
    const { discovery } = this.deps;
    const friendIds = await this.friendIds(actorId);
    const [wanted, been, wanting] = await Promise.all([
      discovery.hasWish(actorId, venueId),
      this.beenOf(actorId, venueId),
      friendIds.length === 0 ? [] : discovery.listWishersAmong(venueId, friendIds),
    ]);
    return { wanted, ...been, friends: await this.profiles(wanting.slice(0, FRIENDS_SHOWN)) };
  }

  // ---------- "Já fui" ----------

  /** Marca que a pessoa já conheceu o local. Quem foi não precisa mais dele no "Quero ir": sai da lista. */
  async markBeen(actorId: string, rawVenueId: unknown): Promise<WishStatus> {
    const venue = await this.listableVenue(rawVenueId);
    const { discovery, clock } = this.deps;
    await discovery.addBeen(actorId, venue.id, clock.now());
    await discovery.removeWish(actorId, venue.id);
    return this.wishStatus(actorId, venue.id);
  }

  /** Tira a marca feita à mão. Se houver check-in no local, continua valendo "Já fui". */
  async unmarkBeen(actorId: string, rawVenueId: unknown): Promise<WishStatus> {
    const venueId = parseId(rawVenueId, 'Local');
    await this.deps.discovery.removeBeen(actorId, venueId);
    return this.wishStatus(actorId, venueId);
  }

  private async beenOf(actorId: string, venueId: string): Promise<{ been: boolean; beenByCheckin: boolean }> {
    const [marked, lastCheckin] = await Promise.all([this.deps.discovery.hasBeen(actorId, venueId), this.deps.places.lastVenueCheckin(venueId, actorId)]);
    const beenByCheckin = lastCheckin !== undefined;
    return { been: marked || beenByCheckin, beenByCheckin };
  }

  /** A lista da pessoa, mais recentes primeiro, com os amigos que também querem cada lugar. */
  async wishes(actorId: string): Promise<{ items: WishItemView[]; max: number }> {
    const { discovery, places } = this.deps;
    const friendIds = await this.friendIds(actorId);
    const items: WishItemView[] = [];
    for (const wish of await discovery.listWishes(actorId, WISH_MAX)) {
      const venue = await places.findVenue(wish.venueId);
      if (!venue) continue;
      const wanting = friendIds.length === 0 ? [] : await discovery.listWishersAmong(venue.id, friendIds);
      items.push({ venue: discoveryVenue(venue), createdAt: wish.createdAt.toISOString(), friends: await this.profiles(wanting.slice(0, FRIENDS_SHOWN)) });
    }
    return { items, max: WISH_MAX };
  }

  private async notifyMatches(actorId: string, venue: VenueRecord, friendIds: string[], now: Date): Promise<void> {
    const { discovery, notifier, users } = this.deps;
    const me = await users.findProfileById(actorId);
    if (!me) return;
    for (const friendId of friendIds) {
      if (!(await discovery.claimWishMatch(venue.id, actorId, friendId, now))) continue;
      const friend = await users.findProfileById(friendId);
      if (!friend) continue;
      const url = `/quero-ir?local=${encodeURIComponent(venue.id)}`;
      const pair = [actorId, friendId].sort().join(':');
      const body = 'Vocês dois querem ir. Que tal marcar uma data?';
      await Promise.all([
        notifier.notify({ userId: friendId, type: 'WISH_MATCH', title: `${me.displayName} também quer ir a ${venue.name}`, body, url, dedupeKey: `wish-match:${venue.id}:${pair}`, actorId }).catch(() => undefined),
        notifier.notify({ userId: actorId, type: 'WISH_MATCH', title: `${friend.displayName} também quer ir a ${venue.name}`, body, url, dedupeKey: `wish-match:${venue.id}:${pair}`, actorId: friendId }).catch(() => undefined),
      ]);
    }
  }

  // ---------- Dicas ----------

  /** `{text, photo?}`: a foto é data URL (JPEG, PNG ou WebP) de até 300 KB. */
  async createTip(actorId: string, rawVenueId: unknown, input: Record<string, unknown>): Promise<TipView> {
    const { discovery, clock, ids } = this.deps;
    const venue = await this.listableVenue(rawVenueId);
    const text = typeof input.text === 'string' ? input.text.trim().replace(/\n{3,}/g, '\n\n') : '';
    if (text === '') throw validationError('Escreva a dica', { text: 'Escreva a dica' });
    if (text.length > TIP_TEXT_MAX) throw validationError(`A dica pode ter até ${TIP_TEXT_MAX} caracteres`, { text: `Até ${TIP_TEXT_MAX} caracteres` });
    if (CONTROL_CHARS_RE.test(text)) throw validationError('Texto inválido', { text: 'Texto inválido' });
    if (hasOffensiveText(text, true)) throw validationError(OFFENSIVE_MESSAGE, { text: OFFENSIVE_MESSAGE });
    const photo = input.photo === undefined || input.photo === null || input.photo === '' ? null : decodeImageDataUrl(input.photo, TIP_PHOTO_MAX_BYTES, '300 KB');
    const now = clock.now();
    if ((await discovery.countTipsSince(actorId, new Date(now.getTime() - DAY_MS))) >= TIPS_PER_DAY) {
      throw rateLimited(`Você já deixou ${TIPS_PER_DAY} dicas hoje. Volte amanhã para deixar mais.`);
    }
    const tip: VenueTipRecord = { id: ids.next(), venueId: venue.id, authorId: actorId, text, photoMime: photo?.mime ?? null, createdAt: now };
    await discovery.createTip(tip, photo ? { mime: photo.mime, data: photo.bytes } : null);
    const author = await this.deps.users.findProfileById(actorId);
    if (!author) throw notFound('Pessoa não encontrada');
    return this.tipView(tip, author, false, true);
  }

  /** Dicas do local: de amigos primeiro, depois as mais novas. Sem quem tem bloqueio com quem está vendo. */
  async tips(actor: Actor, rawVenueId: unknown): Promise<{ items: TipView[]; textMax: number; photoMaxBytes: number }> {
    const venueId = parseId(rawVenueId, 'Local');
    const { discovery, blocks, users } = this.deps;
    const [rows, related, friendIds] = await Promise.all([discovery.listTips(venueId, TIP_LIST_LIMIT * 2), blocks.listRelatedIds(actor.userId), this.deps.follows.listFriendIds(actor.userId)]);
    const hidden = new Set(related);
    const friends = new Set(friendIds);
    const visible = rows.filter((t) => !hidden.has(t.authorId));
    const authors = new Map((await users.findProfilesByIds([...new Set(visible.map((t) => t.authorId))])).map((p) => [p.userId, p]));
    const items = visible
      .flatMap((t) => {
        const author = authors.get(t.authorId);
        return author ? [this.tipView(t, author, friends.has(t.authorId), t.authorId === actor.userId || actor.role === 'ADMIN')] : [];
      })
      .sort((a, b) => Number(b.friend) - Number(a.friend) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, TIP_LIST_LIMIT);
    return { items, textMax: TIP_TEXT_MAX, photoMaxBytes: TIP_PHOTO_MAX_BYTES };
  }

  /** Quem escreveu apaga a própria dica; a gestão apaga qualquer uma (fica na auditoria). */
  async deleteTip(actor: Actor, rawTipId: unknown): Promise<{ deleted: true }> {
    const { discovery } = this.deps;
    const tip = await discovery.findTip(parseId(rawTipId, 'Dica'));
    if (!tip) throw notFound('Dica não encontrada');
    if (tip.authorId !== actor.userId && actor.role !== 'ADMIN') throw forbidden('Só quem escreveu pode apagar esta dica');
    await discovery.deleteTip(tip.id);
    if (tip.authorId !== actor.userId) {
      const author = await this.deps.users.findProfileById(tip.authorId);
      await this.deps.admin.addAudit({
        id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action: 'VENUE_TIP_REMOVED', targetType: 'VENUE', targetId: tip.venueId,
        note: author ? `Dica de @${author.username}` : null, createdAt: this.deps.clock.now(), targetLabel: null, changes: null,
      });
    }
    return { deleted: true };
  }

  tipPhoto(rawTipId: unknown): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (typeof rawTipId !== 'string' || rawTipId === '' || rawTipId.length > 64) return Promise.resolve(undefined);
    return this.deps.discovery.findTipPhoto(rawTipId);
  }

  private tipView(t: VenueTipRecord, author: PublicProfile, friend: boolean, canDelete: boolean): TipView {
    return {
      id: t.id,
      venueId: t.venueId,
      text: t.text,
      photoUrl: t.photoMime ? tipPhotoPath(t.id) : null,
      createdAt: t.createdAt.toISOString(),
      author: toPublicProfile({ ...author, bio: null }),
      friend,
      canDelete,
    };
  }

  // ---------- "Aberto agora" ----------

  /** Locais perto abertos agora (pelo horário), com oferta no ar ou com evento acontecendo. Mais perto primeiro. */
  async openNow(rawLat: unknown, rawLng: unknown, rawRadiusKm?: unknown): Promise<{ items: OpenNowItem[] }> {
    const center = parseCenter(rawLat, rawLng);
    const radiusM = parseRadiusM(rawRadiusKm);
    return { items: await this.openNowAt(center, radiusM) };
  }

  private async openNowAt(center: { lat: number; lng: number }, radiusM: number): Promise<OpenNowItem[]> {
    const { discovery, offers, places, clock } = this.deps;
    const now = clock.now();
    const [withHours, activeOffers, live] = await Promise.all([
      discovery.listVenuesWithHoursNear(center, radiusM, OPEN_NOW_LIMIT * 2),
      offers.listActive(now),
      places.findEventsNear(center, radiusM, now, now, OPEN_NOW_LIMIT),
    ]);
    const byId = new Map<string, OpenNowItem>();
    const entry = (venue: VenueRecord): OpenNowItem | undefined => {
      if (venue.isSample || venue.isOrganization) return undefined;
      const distanceM = Math.round(distanceMeters(center, venue));
      if (distanceM > radiusM) return undefined;
      let item = byId.get(venue.id);
      if (!item) {
        item = { venue: discoveryVenue(venue), openUntil: openUntil(venue.hours, now), offer: null, event: null, distanceM };
        byId.set(venue.id, item);
      }
      return item;
    };
    for (const venue of withHours) {
      if (openUntil(venue.hours, now)) entry(venue);
    }
    for (const offer of activeOffers) {
      if (offer.endsAt <= now) continue;
      const venue = byId.get(offer.venueId) ? undefined : await places.findVenue(offer.venueId);
      const item = venue ? entry(venue) : byId.get(offer.venueId);
      if (item && !item.offer) item.offer = { id: offer.id, text: offer.text, endsAt: offer.endsAt.toISOString() };
    }
    for (const { event, venue } of live) {
      if (event.isSample || event.postponedAt || event.cancelledAt) continue;
      const item = entry(venue);
      if (item && !item.event) item.event = { id: event.id, title: event.title, endsAt: event.endsAt.toISOString() };
    }
    return [...byId.values()].sort((a, b) => a.distanceM - b.distanceM).slice(0, OPEN_NOW_LIMIT);
  }

  // ---------- Roleta ----------

  /**
   * "Não sei o que fazer hoje": sorteia um lugar perto entre os da lista "Quero ir", os que têm evento hoje e os
   * abertos agora (nessa ordem de peso), e mostra quais amigos estão com o NOW ligado, seguem ou também querem ir.
   * `exclude`: ids que a pessoa já viu nesta rodada. Nulo quando não há nada perto.
   */
  async roulette(actorId: string, rawLat: unknown, rawLng: unknown, rawExclude?: unknown): Promise<{ pick: RouletteView | null; candidates: number }> {
    const center = parseCenter(rawLat, rawLng);
    const radiusM = OPEN_NOW_DEFAULT_RADIUS_KM * 1000;
    const exclude = new Set(
      (Array.isArray(rawExclude) ? rawExclude : typeof rawExclude === 'string' ? rawExclude.split(',') : [])
        .filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= 64)
        .slice(0, ROULETTE_EXCLUDE_MAX),
    );
    const { discovery, places, clock } = this.deps;
    const now = clock.now();
    type Candidate = { venue: VenueRecord; reason: RouletteReason; weight: number; event: RouletteView['event']; openUntil: string | null; offer: RouletteView['offer']; distanceM: number };
    const pool = new Map<string, Candidate>();
    const add = (c: Candidate) => {
      if (exclude.has(c.venue.id) || c.venue.isSample || c.venue.isOrganization) return;
      const old = pool.get(c.venue.id);
      if (!old) {
        pool.set(c.venue.id, c);
        return;
      }
      old.weight += c.weight;
      old.event ??= c.event;
      old.offer ??= c.offer;
      old.openUntil ??= c.openUntil;
      if (c.reason === 'WISH' || (c.reason === 'EVENT' && old.reason === 'OPEN')) old.reason = c.reason;
    };

    const [wishes, today, open] = await Promise.all([
      discovery.listWishes(actorId, WISH_MAX),
      places.findEventsNear(center, radiusM, now, endOfLocalDay(now), 40),
      this.openNowAt(center, radiusM),
    ]);
    for (const wish of wishes) {
      const venue = await places.findVenue(wish.venueId);
      if (!venue) continue;
      const distanceM = Math.round(distanceMeters(center, venue));
      if (distanceM > radiusM) continue;
      add({ venue, reason: 'WISH', weight: 3, event: null, openUntil: openUntil(venue.hours, now), offer: null, distanceM });
    }
    for (const { event, venue } of today) {
      if (event.isSample || event.postponedAt || event.cancelledAt) continue;
      add({ venue, reason: 'EVENT', weight: 2, event: { id: event.id, title: event.title, startsAt: event.startsAt.toISOString() }, openUntil: null, offer: null, distanceM: Math.round(distanceMeters(center, venue)) });
    }
    for (const item of open) {
      const venue = await places.findVenue(item.venue.id);
      if (!venue) continue;
      add({ venue, reason: 'OPEN', weight: item.offer ? 1.5 : 1, event: null, openUntil: item.openUntil, offer: item.offer ? { id: item.offer.id, text: item.offer.text } : null, distanceM: item.distanceM });
    }

    const candidates = [...pool.values()];
    if (candidates.length === 0) return { pick: null, candidates: 0 };
    const total = candidates.reduce((sum, c) => sum + c.weight, 0);
    let roll = this.random() * total;
    let chosen = candidates[candidates.length - 1] as Candidate;
    for (const c of candidates) {
      roll -= c.weight;
      if (roll < 0) {
        chosen = c;
        break;
      }
    }

    const friendIds = await this.friendIds(actorId);
    const scan = friendIds.slice(0, FRIEND_SCAN);
    const [sessions, wanting, following] = await Promise.all([
      friendIds.length === 0 ? [] : this.deps.flash.listActiveSessions(friendIds, now),
      friendIds.length === 0 ? [] : discovery.listWishersAmong(chosen.venue.id, friendIds),
      Promise.all(scan.map(async (id) => ((await places.isFollowingVenue(id, chosen.venue.id)) ? id : null))),
    ]);
    const nowIds = [...new Set(sessions.map((s) => s.userId))];
    return {
      pick: {
        venue: discoveryVenue(chosen.venue),
        reason: chosen.reason,
        event: chosen.event,
        openUntil: chosen.openUntil,
        offer: chosen.offer,
        distanceM: chosen.distanceM,
        friends: {
          now: await this.profiles(nowIds.slice(0, FRIENDS_SHOWN)),
          following: await this.profiles(following.filter((id): id is string => id !== null).slice(0, FRIENDS_SHOWN)),
          wanting: await this.profiles(wanting.slice(0, FRIENDS_SHOWN)),
        },
      },
      candidates: candidates.length,
    };
  }

  // ---------- "Descobrir" (questionário) ----------

  /**
   * Questionário: `{answers: DiscoverAnswer[], lat?, lng?, radiusKm?, city?, exclude?}`. Com `city`, procura a cidade pelo nome
   * (fonte gratuita); sem ela, usa a posição. Devolve até 5 lugares, com o motivo de cada um.
   */
  async discover(actorId: string, input: Record<string, unknown>): Promise<DiscoverView> {
    const answers = new Set<DiscoverAnswer>((Array.isArray(input.answers) ? input.answers : []).filter((a): a is DiscoverAnswer => typeof a === 'string' && (DISCOVER_ANSWERS as readonly string[]).includes(a)));
    const exclude = new Set((Array.isArray(input.exclude) ? input.exclude : []).filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= 64).slice(0, ROULETTE_EXCLUDE_MAX));
    const cityText = typeof input.city === 'string' ? input.city.trim().slice(0, 80) : '';
    let center: { lat: number; lng: number };
    let where = 'perto de você';
    let radiusM: number;
    if (cityText !== '') {
      const found = (await this.knownCity(cityText)) ?? (await this.findCity(cityText)) ?? (await this.findCity(cityText.replace(/\s*[-–,]\s*[A-Za-z]{2}$/, '')));
      if (!found) throw validationError('Não encontrei essa cidade', { city: 'Confira o nome da cidade' });
      center = { lat: found.lat, lng: found.lng };
      where = found.name;
      radiusM = DISCOVER_CITY_KM * 1000;
    } else {
      if (input.lat === undefined || input.lng === undefined) throw validationError('Diga a cidade ou use sua localização', { city: 'Diga a cidade ou use sua localização' });
      center = parseCenter(input.lat, input.lng);
      const asked = Number(input.radiusKm);
      const km = Number.isFinite(asked) && asked > 0 ? Math.min(DISCOVER_RADIUS_MAX_KM, Math.max(DISCOVER_RADIUS_MIN_KM, asked)) : answers.has('NEAR') ? DISCOVER_NEAR_KM : OPEN_NOW_DEFAULT_RADIUS_KM;
      radiusM = km * 1000;
      // Raio curto vale como "quero algo perto": a distância pesa mais na ordem.
      if (km <= DISCOVER_NEAR_KM) answers.add('NEAR');
    }
    // "Agora" é um "hoje" mais apertado: só o que está aberto ou começa logo.
    if (answers.has('NOW')) answers.add('TODAY');

    const { discovery, places, clock } = this.deps;
    const now = clock.now();
    const until = answers.has('TODAY') ? endOfLocalDay(now) : new Date(now.getTime() + 3 * DAY_MS);
    const [catalog, events, open, nearby, wishes, visited, followed] = await Promise.all([
      loadTastes(this.deps),
      places.findEventsNear(center, radiusM, now, until, 60),
      this.openNowAt(center, radiusM),
      discovery.listVenuesNear(center, radiusM, DISCOVER_SCAN * 2),
      discovery.listWishes(actorId, WISH_MAX),
      places.listCheckinVenueIds(actorId, 500),
      places.listFollowedVenueIds(actorId),
    ]);
    const followedSet = new Set(followed);
    const familiar = new Set([...visited, ...followed]);
    const wished = new Set(wishes.map((w) => w.venueId));

    type Cand = { venue: VenueRecord; event: { id: string; title: string; startsAt: Date; free: boolean; kind: string } | null; openUntil: string | null; offer: { id: string; text: string } | null };
    const pool = new Map<string, Cand>();
    const take = (venue: VenueRecord): Cand | undefined => {
      if (exclude.has(venue.id) || venue.isSample || venue.isOrganization) return undefined;
      let c = pool.get(venue.id);
      if (!c) {
        c = { venue, event: null, openUntil: openUntil(venue.hours, now), offer: null };
        pool.set(venue.id, c);
      }
      return c;
    };
    for (const { event, venue } of events) {
      if (event.isSample || event.postponedAt || event.cancelledAt) continue;
      const c = take(venue);
      if (c && (!c.event || event.startsAt < c.event.startsAt)) c.event = { id: event.id, title: event.title, startsAt: event.startsAt, free: event.isFree, kind: event.kind };
    }
    for (const item of open) {
      const venue = pool.get(item.venue.id)?.venue ?? (await places.findVenue(item.venue.id));
      const c = venue ? take(venue) : undefined;
      if (c && item.offer) c.offer = { id: item.offer.id, text: item.offer.text };
    }
    for (const venue of nearby) take(venue);
    // Fora de "hoje", só entra local aberto agora ou com evento quando a pessoa pede para sair hoje.
    const soon = new Date(now.getTime() + 90 * 60_000);
    // "Agora": evento que só começa mais tarde não conta.
    if (answers.has('NOW')) for (const c of pool.values()) if (c.event && c.event.startsAt > soon) c.event = null;
    // Antes de cortar a lista: primeiro quem tem evento ou está aberto e quem combina com o clima pedido.
    const moodTastes: Record<string, string[]> = { MUSIC: ['NIGHT', 'SHOW'], FOOD: ['FOOD'], CULTURE: ['CULTURE'], OUTDOOR: ['OUTDOOR'], CALM: ['CAFE', 'CULTURE', 'OUTDOOR', 'FOOD'], MEET: ['NIGHT', 'SHOW', 'BAR', 'GAMES', 'RPG'] };
    const wanted = [...answers].flatMap((a) => moodTastes[a] ?? []);
    const fit = (c: Cand) => {
      const tastes = tasteIdsOfCategory(catalog, c.venue.category);
      return (c.event ? 2 : 0) + (c.openUntil ? 2 : 0) + (wanted.some((t) => tastes.includes(t)) ? 1 : 0);
    };
    // Hoje/agora: entra quem tem evento, quem está aberto e quem não cadastrou horário (escolhido pelo clima).
    // Só sai quem tem horário e está fechado agora.
    const list = [...pool.values()]
      .filter((c) => !answers.has('TODAY') || c.event || c.openUntil || !c.venue.hours)
      .filter((c) => !answers.has('FREE') || c.event?.free)
      .sort((a, b) => fit(b) - fit(a))
      .slice(0, DISCOVER_SCAN);

    const scored: { c: Cand; score: number; reasons: string[]; rating: number | null; distanceM: number }[] = [];
    for (const c of list) {
      const distanceM = Math.round(distanceMeters(center, c.venue));
      if (distanceM > radiusM) continue;
      const tastes = new Set([...tasteIdsOfCategory(catalog, c.venue.category), ...(c.event ? tasteIdsOfEvent(catalog, { kind: c.event.kind }, c.venue.category) : [])]);
      const r = await places.venueRating(c.venue.id, actorId);
      const rating = r.count > 0 ? Math.round((r.sum / r.count) * 10) / 10 : null;
      const reasons: string[] = [];
      let score = 1;
      const loud = tastes.has('NIGHT') || tastes.has('SHOW');
      const calm = ['CAFE', 'CULTURE', 'OUTDOOR', 'FOOD'].some((t) => tastes.has(t));
      if (c.event) {
        score += 1.5;
        const today = c.event.startsAt <= endOfLocalDay(now);
        reasons.push(c.event.startsAt <= now ? `Está rolando agora: ${c.event.title}` : today ? `Tem evento hoje: ${c.event.title}` : `Tem evento nos próximos dias: ${c.event.title}`);
        if (answers.has('TODAY') && today) score += 1;
      }
      if (!c.openUntil && !c.event && answers.has('TODAY')) score -= c.venue.hours ? 0 : 0.5;
      if (c.openUntil) {
        score += answers.has('TODAY') ? 1.5 : 0.5;
        reasons.push(`Aberto agora, até ${c.openUntil}`);
      }
      if (c.offer) {
        score += answers.has('BUDGET') ? 1.5 : 0.5;
        reasons.push(`Oferta no ar: ${c.offer.text}`);
      }
      if (wished.has(c.venue.id)) {
        score += 1;
        reasons.push('Está na sua lista "Quero ir"');
      }
      if (rating !== null) score += (rating - 3) * 0.4;
      if (answers.has('MEET')) {
        if (c.event) score += 1.5;
        if (loud || tastes.has('BAR') || tastes.has('GAMES') || tastes.has('RPG')) {
          score += 1;
          reasons.push('Lugar bom para conhecer gente');
        }
      }
      if (answers.has('DIFFERENT')) {
        if (familiar.has(c.venue.id) || r.mine !== null) score -= 3;
        else {
          score += 1;
          reasons.push('Você ainda não foi');
        }
      }
      if (answers.has('BUDGET')) {
        if (c.event?.free) {
          score += 2;
          reasons.push('Entrada gratuita');
        }
        if (tastes.has('NIGHT')) score -= 1;
      }
      if (answers.has('CALM')) {
        if (calm && !loud) {
          score += 1.5;
          reasons.push('Clima mais tranquilo');
        }
        if (loud) score -= 2;
      }
      if (answers.has('MUSIC')) {
        if (loud) {
          score += 2;
          reasons.push('Tem música e agito');
        } else score -= 1.5;
      }
      if (answers.has('FOOD')) {
        if (tastes.has('FOOD')) {
          score += 2;
          reasons.push('Bom para comer');
        } else score -= 1.5;
      }
      if (answers.has('CULTURE')) {
        if (tastes.has('CULTURE')) {
          score += 2;
          reasons.push('Programa cultural');
        } else score -= 1.5;
      }
      if (answers.has('OUTDOOR')) {
        if (tastes.has('OUTDOOR')) {
          score += 2;
          reasons.push('Ao ar livre');
        } else score -= 1.5;
      }
      if (answers.has('FREE') && c.event?.free && !answers.has('BUDGET')) reasons.push('Entrada gratuita');
      if (answers.has('RATED')) {
        if (rating === null) score -= 1;
        else if (rating >= 4) {
          score += 1.5;
          reasons.push(`Bem avaliado no AskouT (${rating.toFixed(1).replace('.', ',')})`);
        } else score -= 1.5;
      }
      score -= (distanceM / 1000) * (answers.has('NEAR') ? 0.3 : 0.05);
      if (answers.has('NEAR') && distanceM <= 1500) reasons.push('Bem pertinho');
      score += this.random() * 0.3;
      scored.push({ c, score, reasons, rating, distanceM });
    }
    scored.sort((a, b) => b.score - a.score);
    const notes: string[] = [];
    if (answers.has('BUDGET')) notes.push('O AskouT ainda não tem o preço dos locais. Usei entrada gratuita e ofertas como pista, então vale conferir antes.');
    if (scored.length === 0 && answers.has('FREE')) notes.push('Não achei evento de entrada gratuita com essas escolhas.');
    else if (scored.length === 0) notes.push(answers.has('TODAY') ? 'Não achei nada aberto ou com evento hoje por aqui.' : 'Não achei lugares por aqui ainda.');
    return {
      where,
      notes,
      items: scored.slice(0, DISCOVER_RESULTS).map(({ c, reasons, rating, distanceM }) => ({
        venue: discoveryVenue(c.venue),
        reasons: reasons.slice(0, 3),
        event: c.event ? { id: c.event.id, title: c.event.title, startsAt: c.event.startsAt.toISOString(), free: c.event.free } : null,
        openUntil: c.openUntil,
        offer: c.offer,
        distanceM,
        rating,
        following: followedSet.has(c.venue.id),
      })),
    };
  }

  /** Cidade pelo nome, só na fonte gratuita (OpenStreetMap). */
  private cityCache: { at: number; items: DiscoverCity[] } | undefined;

  /** Cidades onde o AskouT tem locais, as com mais locais primeiro. Guardada por 10 minutos. */
  async cities(): Promise<{ items: DiscoverCity[] }> {
    const now = this.deps.clock.now().getTime();
    if (this.cityCache && now - this.cityCache.at < CITY_CACHE_MS) return { items: this.cityCache.items };
    return { items: await this.cityIndex() };
  }

  /** Cidades com o centro (mediana dos locais), para o Descobrir achar a cidade sem depender da busca externa. */
  private async cityIndex(): Promise<DiscoverCity[]> {
    const now = this.deps.clock.now().getTime();
    if (this.cityCache && now - this.cityCache.at < CITY_CACHE_MS) return this.cityCache.items;
    const counts = new Map<string, Omit<DiscoverCity, 'lat' | 'lng'> & { lats: number[]; lngs: number[] }>();
    for (const v of await this.deps.discovery.listVenueAddresses(CITY_SCAN)) {
      const city = cityOfAddress(v.address);
      if (!city) continue;
      const key = cityKey(city.name, city.uf);
      const row = counts.get(key) ?? { name: city.name, uf: city.uf, venues: 0, lats: [], lngs: [] };
      row.venues += 1;
      row.lats.push(v.lat);
      row.lngs.push(v.lng);
      counts.set(key, row);
    }
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    const items = [...counts.values()]
      .sort((a, b) => b.venues - a.venues || a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, CITY_LIST_MAX)
      .map(({ name, uf, venues, lats, lngs }) => ({ name, uf, venues, lat: median(lats), lng: median(lngs) }));
    this.cityCache = { at: now, items };
    return items;
  }

  /** "Mogi das Cruzes - SP", "Mogi das Cruzes, SP" ou só "mogi das cruzes": primeiro nas cidades com locais. */
  private async knownCity(text: string): Promise<{ name: string; lat: number; lng: number } | undefined> {
    const m = /^(.*?)\s*[-–,]\s*([A-Za-z]{2})$/.exec(text.trim());
    const name = (m ? m[1] : text) ?? '';
    const uf = m?.[2]?.toUpperCase();
    const index = await this.cityIndex();
    const hits = index.filter((c) => cityKey(c.name, '') === cityKey(name, '') && (!uf || c.uf === uf));
    const best = hits[0];
    return best ? { name: best.name, lat: best.lat, lng: best.lng } : undefined;
  }

  private async findCity(text: string): Promise<{ name: string; lat: number; lng: number } | undefined> {
    const source = this.deps.placeSource;
    if (!source.search || text.length < 2) return undefined;
    const found = await source.search(text, undefined, 1).catch(() => ({ available: false, places: [] }));
    const place = found.places[0];
    return place ? { name: place.name, lat: place.lat, lng: place.lng } : undefined;
  }

  // ---------- Top 10 por nicho ----------

  /** Para a gestão: o ranking de cada nicho (gostos do cadastro) e se ele aparece no app. */
  async adminTop(actor: Actor): Promise<TopView> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    return { public: await this.topIsPublic(), ...(await this.buildTop()) };
  }

  /** Liga ou desliga o Top 10 no app (fica na auditoria). */
  async setTopPublic(actor: Actor, value: unknown): Promise<TopView> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    if (typeof value !== 'boolean') throw validationError('Valor inválido', { public: 'Use verdadeiro ou falso' });
    const before = await this.topIsPublic();
    const now = this.deps.clock.now();
    await this.deps.settings.set({ key: VENUE_TOP_SETTING_KEY, value: value ? 'on' : 'off', updatedAt: now, updatedBy: actor.userId });
    if (before !== value) {
      await this.deps.admin.addAudit({
        id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action: value ? 'VENUE_TOP_SHOWN' : 'VENUE_TOP_HIDDEN', targetType: 'SETTING', targetId: VENUE_TOP_SETTING_KEY,
        note: null, createdAt: now, targetLabel: 'Top 10 dos locais', changes: [{ field: 'Aparece no app', before: before ? 'Sim' : 'Não', after: value ? 'Sim' : 'Não' }],
      });
    }
    return { public: value, ...(await this.buildTop()) };
  }

  /** No app: só quando a gestão ligou. Desligado, responde como se a página não existisse. */
  async publicTop(): Promise<{ niches: TopNicheView[] }> {
    if (!(await this.topIsPublic())) throw notFound('Não encontrado');
    return { niches: (await this.buildTop()).niches.filter((n) => n.venues.length > 0) };
  }

  /** O app pergunta se mostra a entrada do Top 10 (sem montar o ranking). */
  async topAvailable(): Promise<{ available: boolean }> {
    return { available: await this.topIsPublic() };
  }

  private async topIsPublic(): Promise<boolean> {
    return (await this.deps.settings.get(VENUE_TOP_SETTING_KEY))?.value === 'on';
  }

  private async buildTop(): Promise<{ overall: TopVenueRow[]; niches: TopNicheView[] }> {
    const now = this.deps.clock.now();
    const [catalog, candidates] = await Promise.all([loadTastes(this.deps), this.deps.discovery.topCandidates(new Date(now.getTime() - TOP_CHECKIN_DAYS * DAY_MS), TOP_SCAN)]);
    const rated = candidates.filter((c) => c.ratingCount > 0).map((c) => ({ ...c, score: topScore(c), niches: tasteIdsOfCategory(catalog, c.venue.category) }));
    rated.sort((a, b) => b.score - a.score || b.ratingCount - a.ratingCount || a.venue.name.localeCompare(b.venue.name, 'pt-BR'));
    const rows = (list: typeof rated): TopVenueRow[] =>
      list.slice(0, TOP_SIZE).map((c, i) => ({
        rank: i + 1,
        venue: discoveryVenue(c.venue),
        rating: Math.round((c.ratingSum / c.ratingCount) * 10) / 10,
        ratingCount: c.ratingCount,
        checkins: c.checkins,
        wishes: c.wishes,
        score: Math.round(c.score * 1000) / 1000,
      }));
    return {
      overall: rows(rated),
      niches: catalog.map((taste) => ({ niche: { id: taste.id, label: taste.label }, venues: rows(rated.filter((c) => c.niches.includes(taste.id))) })),
    };
  }

  // ---------- apoio ----------

  /** Local que pode entrar na lista ou receber dica: existe, não é exemplo nem organização. */
  private async listableVenue(rawVenueId: unknown): Promise<VenueRecord> {
    const venue = await this.deps.places.findVenue(parseId(rawVenueId, 'Local'));
    if (!venue || venue.isSample || venue.isOrganization) throw notFound('Local não encontrado');
    return venue;
  }

  /** Amigos (seguem nos dois sentidos), sem quem tem bloqueio. */
  private async friendIds(userId: string): Promise<string[]> {
    const [friends, related] = await Promise.all([this.deps.follows.listFriendIds(userId), this.deps.blocks.listRelatedIds(userId)]);
    const hidden = new Set(related);
    return friends.filter((id) => id !== userId && !hidden.has(id));
  }

  private async profiles(ids: string[]): Promise<PublicProfile[]> {
    if (ids.length === 0) return [];
    const found = new Map((await this.deps.users.findProfilesByIds(ids)).map((p) => [p.userId, toPublicProfile(p)]));
    return ids.flatMap((id) => {
      const p = found.get(id);
      return p ? [p] : [];
    });
  }
}
