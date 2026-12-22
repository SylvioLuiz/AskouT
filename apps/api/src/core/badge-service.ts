import { notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { ReferralService } from './referral-service.ts';
import type { Actor, EventRef } from './types.ts';
import { RACE_LAST_GOAL, RACE_WINS_GOAL, type EventRaceService } from './event-race-service.ts';

/**
 * Selos do perfil. Cada selo sai de algo que a pessoa fez de verdade no app, e as regras foram pensadas para que
 * contas falsas (ou combinadas entre amigos) não rendam selo fácil. As regras também estão em GOLIVE.md.
 *
 *  - REFERRAL "Trouxe a galera": amigos confirmados pelo convite (regras em referral-service.ts).
 *  - ORGANIZER "Organizador": criou ORGANIZER_MIN_EVENTS eventos (de pessoa, não em nome de um local) que já começaram
 *    e tiveram mais de duas pessoas, contando quem organizou (ou seja, ORGANIZER_MIN_GUESTS convidados confirmados).
 *    Só contam convidados com conta ativa, sem bloqueio com quem organizou, criada pelo menos GUEST_ACCOUNT_MIN_DAYS
 *    antes do evento, e que confirmaram antes do fim do evento.
 *  - REGULAR "Figurinha carimbada": confirmou presença em REGULAR_MIN_EVENTS eventos que já acabaram. Não contam
 *    eventos da própria pessoa, eventos de exemplo, confirmações feitas depois do fim, nem eventos com menos de
 *    REGULAR_MIN_CROWD confirmados (ela incluída). De cada organizador (pessoa ou local) contam no máximo
 *    REGULAR_PER_ORGANIZER eventos: um amigo criando vários eventos vazios não basta.
 *  - NOW "Bora agora": encontrou pelo NOW (convite aceito) NOW_MIN_PEOPLE pessoas diferentes. Conta pessoas, não
 *    encontros: repetir encontros com a mesma conta não adianta. Só contas ativas e sem bloqueio.
 *  - EXPLORER "Explorador": fez check-in pelo QR em EXPLORER_MIN_VENUES locais diferentes. Conta locais, não
 *    check-ins (voltar ao mesmo bar não adianta). Não contam locais de exemplo, organizações, nem locais que a
 *    própria pessoa administra (dona ou equipe), que têm o QR na mão.
 *  - NIGHT_OWL "Corujão": foi a NIGHT_OWL_MIN_EVENTS eventos que começaram de noite (das NIGHT_START_HOUR às
 *    NIGHT_END_HOUR, horário de Brasília). Mesmas regras do REGULAR (já acabou, com gente, no máximo
 *    REGULAR_PER_ORGANIZER por organizador, sem eventos da própria pessoa).
 *  - LOCAL "De casa": foi a LOCAL_MIN_EVENTS eventos no mesmo local. Mesmas regras do REGULAR, sem o limite por
 *    organizador (a ideia é justamente voltar ao mesmo lugar), e não contam locais que a pessoa administra.
 *  - PHOTOGRAPHER "Fotógrafo do rolê": mandou fotos para o álbum de PHOTOGRAPHER_MIN_ALBUMS rolês diferentes (eventos
 *    ou encontros que já começaram). Só contam álbuns em que mais alguém, sem bloqueio, também estava.
 *  - RACE_WINNER "Foguete": chegou em primeiro em RACE_WINS_GOAL corridas até o evento. RACE_LATE "Atrasadinho":
 *    ficou em último nas corridas de RACE_LAST_GOAL eventos diferentes. Regras das corridas em event-race-service.ts.
 *
 * Os selos são calculados na hora a partir do que já existe no app: mudar uma regra vale para todo mundo, inclusive
 * para o passado, sem precisar de migração.
 *
 * A pessoa pode esconder qualquer selo do perfil; escondido, só ela o vê (marcado como escondido).
 */
/** Convidados que valem (fora quem organizou) para o evento contar: com quem organizou, mais de duas pessoas. */
export const ORGANIZER_MIN_GUESTS = 2;
/** Eventos assim que a pessoa precisa ter organizado para ganhar o selo. */
export const ORGANIZER_MIN_EVENTS = 3;
export const GUEST_ACCOUNT_MIN_DAYS = 7;
export const REGULAR_MIN_EVENTS = 10;
export const REGULAR_MIN_CROWD = 3;
export const REGULAR_PER_ORGANIZER = 2;
export const NOW_MIN_PEOPLE = 5;
export const EXPLORER_MIN_VENUES = 5;
export const NIGHT_OWL_MIN_EVENTS = 5;
/** Começo de noite e fim de madrugada (hora local) para o Corujão: das 22 h às 5 h. */
export const NIGHT_START_HOUR = 22;
export const NIGHT_END_HOUR = 5;
export const LOCAL_MIN_EVENTS = 5;
export const PHOTOGRAPHER_MIN_ALBUMS = 5;
export const BADGE_TIME_ZONE = 'America/Sao_Paulo';
/** Quantos itens recentes olhar em cada conta (eventos criados, presenças e encontros). */
export const BADGE_SCAN_LIMIT = 300;
/** As contagens de quem visita ficam guardadas por este tempo (o próprio perfil sempre recalcula). */
export const BADGE_CACHE_MS = 10 * 60_000;
const BADGE_CACHE_MAX = 5000;

export const BADGE_IDS = ['REFERRAL', 'ORGANIZER', 'REGULAR', 'NOW', 'EXPLORER', 'NIGHT_OWL', 'LOCAL', 'PHOTOGRAPHER', 'RACE_WINNER', 'RACE_LATE'] as const;
export type BadgeId = (typeof BADGE_IDS)[number];

export interface ProfileBadgeView {
  id: BadgeId;
  /** Amigos confirmados (REFERRAL), eventos (ORGANIZER, REGULAR, NIGHT_OWL e LOCAL), pessoas (NOW), locais (EXPLORER) ou rolês com fotos (PHOTOGRAPHER). */
  count: number;
  /** Mínimo para ganhar o selo (o app mostra na explicação): amigos, eventos, pessoas ou locais, como em count. */
  threshold: number;
  /** Só aparece no próprio perfil: o selo está escondido para os outros. */
  hidden: boolean;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Evento de pessoa sem horário de fim: considera que acaba 4 h depois de começar. */
const DEFAULT_EVENT_HOURS = 4;
const hiddenKey = (userId: string) => `profile-badges-hidden:${userId}`;
const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: BADGE_TIME_ZONE, hour: 'numeric', hourCycle: 'h23' });
/** O evento começou de noite ou de madrugada (horário de Brasília)? */
export function isNight(startsAt: Date): boolean {
  const hour = Number(hourFormat.format(startsAt));
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

type Counts = Record<Exclude<BadgeId, 'REFERRAL'>, number>;

export class BadgeService {
  private readonly deps: CoreDeps;
  private readonly referrals: ReferralService;
  private readonly cache = new Map<string, { at: number; counts: Counts }>();
  private races: EventRaceService | undefined;

  constructor(deps: CoreDeps, referrals: ReferralService) {
    this.deps = deps;
    this.referrals = referrals;
  }

  /** As corridas até o evento ficam num serviço criado depois deste (troféus RACE_WINNER e RACE_LATE). */
  useRaces(races: EventRaceService): void {
    this.races = races;
  }

  /** Selos do perfil de `userId`. Quem visita não vê os escondidos; a própria pessoa vê todos que ganhou. */
  async forProfile(userId: string, viewerId: string): Promise<ProfileBadgeView[]> {
    const self = userId === viewerId;
    const [counts, referral, referralHidden, hidden] = await Promise.all([
      this.counts(userId, self),
      this.referrals.badgeCount(userId),
      this.referrals.isBadgeHidden(userId),
      this.hiddenSet(userId),
    ]);
    const all: ProfileBadgeView[] = [];
    if (referral !== null) all.push({ id: 'REFERRAL', count: referral.confirmed, threshold: referral.threshold, hidden: referralHidden });
    if (counts.ORGANIZER >= ORGANIZER_MIN_EVENTS) all.push({ id: 'ORGANIZER', count: counts.ORGANIZER, threshold: ORGANIZER_MIN_EVENTS, hidden: hidden.has('ORGANIZER') });
    if (counts.REGULAR >= REGULAR_MIN_EVENTS) all.push({ id: 'REGULAR', count: counts.REGULAR, threshold: REGULAR_MIN_EVENTS, hidden: hidden.has('REGULAR') });
    if (counts.NOW >= NOW_MIN_PEOPLE) all.push({ id: 'NOW', count: counts.NOW, threshold: NOW_MIN_PEOPLE, hidden: hidden.has('NOW') });
    if (counts.EXPLORER >= EXPLORER_MIN_VENUES) all.push({ id: 'EXPLORER', count: counts.EXPLORER, threshold: EXPLORER_MIN_VENUES, hidden: hidden.has('EXPLORER') });
    if (counts.NIGHT_OWL >= NIGHT_OWL_MIN_EVENTS) all.push({ id: 'NIGHT_OWL', count: counts.NIGHT_OWL, threshold: NIGHT_OWL_MIN_EVENTS, hidden: hidden.has('NIGHT_OWL') });
    if (counts.LOCAL >= LOCAL_MIN_EVENTS) all.push({ id: 'LOCAL', count: counts.LOCAL, threshold: LOCAL_MIN_EVENTS, hidden: hidden.has('LOCAL') });
    if (counts.PHOTOGRAPHER >= PHOTOGRAPHER_MIN_ALBUMS) all.push({ id: 'PHOTOGRAPHER', count: counts.PHOTOGRAPHER, threshold: PHOTOGRAPHER_MIN_ALBUMS, hidden: hidden.has('PHOTOGRAPHER') });
    if (counts.RACE_WINNER >= RACE_WINS_GOAL) all.push({ id: 'RACE_WINNER', count: counts.RACE_WINNER, threshold: RACE_WINS_GOAL, hidden: hidden.has('RACE_WINNER') });
    if (counts.RACE_LATE >= RACE_LAST_GOAL) all.push({ id: 'RACE_LATE', count: counts.RACE_LATE, threshold: RACE_LAST_GOAL, hidden: hidden.has('RACE_LATE') });
    return self ? all : all.filter((b) => !b.hidden);
  }

  /** Esconde ou mostra um selo no próprio perfil. */
  async setHidden(actor: Actor, rawId: unknown, rawHidden: unknown): Promise<{ id: BadgeId; hidden: boolean }> {
    const id = BADGE_IDS.find((b) => b === rawId);
    if (!id) throw notFound('Selo não encontrado');
    if (typeof rawHidden !== 'boolean') throw validationError('Dados inválidos', { hidden: 'Informe true ou false' });
    if (id === 'REFERRAL') {
      await this.referrals.setBadgeHidden(actor, rawHidden);
      return { id, hidden: rawHidden };
    }
    const set = await this.hiddenSet(actor.userId);
    if (rawHidden) set.add(id);
    else set.delete(id);
    await this.deps.settings.set({ key: hiddenKey(actor.userId), value: [...set].join(','), updatedAt: this.deps.clock.now(), updatedBy: actor.userId });
    return { id, hidden: rawHidden };
  }

  private async hiddenSet(userId: string): Promise<Set<BadgeId>> {
    const raw = (await this.deps.settings.get(hiddenKey(userId)))?.value ?? '';
    return new Set(raw.split(',').flatMap((v) => BADGE_IDS.filter((b) => b === v)));
  }

  private async counts(userId: string, fresh: boolean): Promise<Counts> {
    const now = this.deps.clock.now().getTime();
    const cached = this.cache.get(userId);
    if (!fresh && cached && now - cached.at < BADGE_CACHE_MS) return cached.counts;
    const related = new Set(await this.deps.blocks.listRelatedIds(userId));
    const [ORGANIZER, attended, NOW, EXPLORER, PHOTOGRAPHER, races] = await Promise.all([
      this.organizedEvents(userId, related),
      this.attendedEvents(userId, related),
      this.nowPeople(userId, related),
      this.exploredVenues(userId),
      this.photographedAlbums(userId, related),
      this.races ? this.races.trophyCounts(userId) : Promise.resolve({ wins: 0, lastEvents: 0 }),
    ]);
    const counts = { ORGANIZER, ...attended, NOW, EXPLORER, PHOTOGRAPHER, RACE_WINNER: races.wins, RACE_LATE: races.lastEvents };
    if (this.cache.size >= BADGE_CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.delete(userId);
    this.cache.set(userId, { at: now, counts });
    return counts;
  }

  /** Eventos criados pela pessoa que já começaram e reuniram ORGANIZER_MIN_GUESTS convidados que valem (além dela). */
  private async organizedEvents(userId: string, related: Set<string>): Promise<number> {
    const { posts, eventRoom, users, clock } = this.deps;
    const now = clock.now();
    const events = (await posts.listFor([userId], [], { limit: BADGE_SCAN_LIMIT, offset: 0 }, 'EVENT'))
      .map((p) => p.post)
      .filter((p) => p.authorId === userId && !p.venueId && p.eventTitle !== null && p.eventStartsAt !== null && p.eventStartsAt <= now);
    if (events.length === 0) return 0;
    const sizes = await eventRoom.countGoing(events.map((p) => ({ source: 'USER', id: p.id })));
    const accounts = new Map<string, { createdAt: Date } | null>();
    let total = 0;
    for (const post of events) {
      if ((sizes.get(post.id) ?? 0) < ORGANIZER_MIN_GUESTS) continue;
      const startsAt = post.eventStartsAt as Date;
      const endsAt = post.eventEndsAt ?? new Date(startsAt.getTime() + DEFAULT_EVENT_HOURS * HOUR_MS);
      const newestAccount = startsAt.getTime() - GUEST_ACCOUNT_MIN_DAYS * DAY_MS;
      let guests = 0;
      for (const g of await eventRoom.listGoing({ source: 'USER', id: post.id })) {
        if (g.userId === userId || related.has(g.userId) || g.createdAt > endsAt) continue;
        if (!accounts.has(g.userId)) {
          const u = await users.findById(g.userId);
          accounts.set(g.userId, u && u.status === 'ACTIVE' ? { createdAt: u.createdAt } : null);
        }
        const account = accounts.get(g.userId);
        if (account && account.createdAt.getTime() <= newestAccount) guests += 1;
        if (guests >= ORGANIZER_MIN_GUESTS) break;
      }
      if (guests >= ORGANIZER_MIN_GUESTS) total += 1;
    }
    return total;
  }

  /**
   * Eventos que já acabaram em que a pessoa confirmou presença, com gente (REGULAR_MIN_CROWD). Daí saem o REGULAR
   * (no máximo REGULAR_PER_ORGANIZER por organizador), o NIGHT_OWL (só os que começaram de noite, mesmo limite) e o
   * LOCAL (o local onde a pessoa mais foi, fora os que ela administra).
   */
  private async attendedEvents(userId: string, related: Set<string>): Promise<Pick<Counts, 'REGULAR' | 'NIGHT_OWL' | 'LOCAL'>> {
    const { eventRoom, places, posts, clock } = this.deps;
    const now = clock.now();
    const going = await eventRoom.listGoingByUser(userId, BADGE_SCAN_LIMIT);
    const candidates: { ref: EventRef; organizer: string; venueId: string | null; night: boolean }[] = [];
    for (const g of going) {
      const event = await this.eventInfo(g.ref, places, posts);
      if (!event || event.ownerId === userId || (event.ownerId && related.has(event.ownerId))) continue;
      if (event.endsAt > now || g.createdAt > event.endsAt) continue;
      candidates.push({ ref: g.ref, organizer: event.organizer, venueId: event.venueId, night: isNight(event.startsAt) });
    }
    if (candidates.length === 0) return { REGULAR: 0, NIGHT_OWL: 0, LOCAL: 0 };
    const sizes = await eventRoom.countGoing(candidates.map((c) => c.ref));
    const crowded = candidates.filter((c) => (sizes.get(c.ref.id) ?? 0) >= REGULAR_MIN_CROWD);
    const capped = (list: typeof crowded) => {
      const perOrganizer = new Map<string, number>();
      let total = 0;
      for (const c of list) {
        const used = perOrganizer.get(c.organizer) ?? 0;
        if (used >= REGULAR_PER_ORGANIZER) continue;
        perOrganizer.set(c.organizer, used + 1);
        total += 1;
      }
      return total;
    };
    const perVenue = new Map<string, number>();
    for (const c of crowded) if (c.venueId) perVenue.set(c.venueId, (perVenue.get(c.venueId) ?? 0) + 1);
    let LOCAL = 0;
    for (const [venueId, n] of [...perVenue].sort((x, y) => y[1] - x[1])) {
      if (n <= LOCAL) break;
      const venue = await places.findVenue(venueId);
      if (!venue || venue.isSample || venue.ownerId === userId) continue;
      if ((await places.findVenueManager(venue.id, userId))?.status === 'ACCEPTED') continue;
      LOCAL = n;
    }
    return { REGULAR: capped(crowded), NIGHT_OWL: capped(crowded.filter((c) => c.night)), LOCAL };
  }

  /** Álbuns de rolês que já começaram em que a pessoa mandou foto e havia mais alguém (sem bloqueio). */
  private async photographedAlbums(userId: string, related: Set<string>): Promise<number> {
    const { albums, clock } = this.deps;
    const now = clock.now();
    let total = 0;
    for (const album of await albums.listForUser(userId, new Date(0), BADGE_SCAN_LIMIT)) {
      if (album.startedAt > now) continue;
      if ((await albums.countPhotos(album.id, userId)) === 0) continue;
      const others = (await albums.listMembers(album.id)).filter((id) => id !== userId && !related.has(id));
      if (others.length > 0) total += 1;
    }
    return total;
  }

  private async eventInfo(ref: EventRef, places: CoreDeps['places'], posts: CoreDeps['posts']): Promise<{ startsAt: Date; endsAt: Date; organizer: string; ownerId: string | null; venueId: string | null } | null> {
    if (ref.source === 'PLACE') {
      const found = await places.findEvent(ref.id);
      if (!found || found.event.isSample) return null;
      return { startsAt: found.event.startsAt, endsAt: found.event.endsAt, organizer: `V:${found.venue.id}`, ownerId: null, venueId: found.venue.id };
    }
    const post = (await posts.findById(ref.id))?.post;
    if (!post || post.eventStartsAt === null) return null;
    const endsAt = post.eventEndsAt ?? new Date(post.eventStartsAt.getTime() + DEFAULT_EVENT_HOURS * HOUR_MS);
    return { startsAt: post.eventStartsAt, endsAt, organizer: post.venueId ? `V:${post.venueId}` : `U:${post.authorId}`, ownerId: post.authorId, venueId: post.placeVenueId ?? post.venueId ?? null };
  }

  /**
   * Depois de um check-in: quantos locais contam para o Explorador e quantos são precisos.
   * Atualiza o selo na hora (o cache guardaria a contagem antiga por até BADGE_CACHE_MS).
   */
  async explorerProgress(userId: string): Promise<{ venues: number; goal: number }> {
    const venues = await this.exploredVenues(userId);
    this.cache.delete(userId);
    return { venues, goal: EXPLORER_MIN_VENUES };
  }

  /** Locais diferentes com check-in pelo QR, fora os de exemplo, as organizações e os que a pessoa administra. */
  private async exploredVenues(userId: string): Promise<number> {
    const { places } = this.deps;
    let total = 0;
    for (const venueId of await places.listCheckinVenueIds(userId, BADGE_SCAN_LIMIT)) {
      const venue = await places.findVenue(venueId);
      if (!venue || venue.isSample || venue.isOrganization || venue.ownerId === userId) continue;
      if ((await places.findVenueManager(venue.id, userId))?.status === 'ACCEPTED') continue;
      total += 1;
    }
    return total;
  }

  /** Pessoas diferentes encontradas pelo NOW (álbuns dos encontros guardam quem foi). */
  private async nowPeople(userId: string, related: Set<string>): Promise<number> {
    const { albums, users, clock } = this.deps;
    const now = clock.now();
    const rows = (await albums.listForUser(userId, new Date(0), BADGE_SCAN_LIMIT)).filter((a) => a.kind === 'FLASH' && a.startedAt <= now);
    const people = new Set<string>();
    for (const album of rows) {
      for (const id of await albums.listMembers(album.id)) if (id !== userId && !related.has(id)) people.add(id);
    }
    if (people.size < NOW_MIN_PEOPLE) return people.size;
    // findProfilesByIds já ignora contas suspensas.
    return (await users.findProfilesByIds([...people])).length;
  }
}
