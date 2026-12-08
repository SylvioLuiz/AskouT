import { DISCOVERY_TIME_ZONE, localWeekMinute, openUntil } from './discovery-service.ts';
import { forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import { toPublicProfile, type PublicProfile } from './types.ts';
import { canManageVenue } from './venue-access.ts';

export const INSIGHT_PERIODS = [7, 30, 90] as const;
const DAY_MS = 86_400_000;
const CHECKIN_SCAN = 5000;
const VISIT_SCAN = 10000;
const REGULARS_SHOWN = 5;
const SLOTS_SHOWN = 3;
/** Faixa etária só aparece com pelo menos 10 clientes com data de nascimento, e só em porcentagem. */
export const AGE_MIN_SAMPLE = 10;
const AGE_SCAN = 300;

export interface InsightSlot {
  /** 0 = domingo. */
  weekday: number;
  hour: number;
  count: number;
}

export interface VenueInsights {
  period: { days: number; from: string; to: string };
  checkins: { total: number; people: number; firstTime: number; returning: number; returnRate: number | null };
  /** Clientes que voltaram e seguem o local (quem não segue entra só na conta de `regularsNotShown`). */
  regulars: { user: PublicProfile; checkins: number }[];
  regularsNotShown: number;
  peaks: InsightSlot[];
  visits: { people: number; closedPeople: number; closedSlots: InsightSlot[]; becameCheckin: number; hasHours: boolean };
  audience: {
    followers: number;
    wishers: number;
    rating: { count: number; average: number | null };
    tips: number;
    ageRanges: { range: '18-24' | '25-34' | '35-44' | '45+'; share: number }[] | null;
  };
  profile: { hasMenu: boolean; hasHours: boolean; hasDetails: boolean };
}

const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: DISCOVERY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

export function localDay(at: Date): string {
  return DAY_FMT.format(at);
}

function slotOf(at: Date): string {
  const m = localWeekMinute(at);
  return `${Math.floor(m / 1440)}|${Math.floor((m % 1440) / 60)}`;
}

function topSlots(counts: Map<string, number>): InsightSlot[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, SLOTS_SHOWN)
    .map(([key, count]) => {
      const [d, h] = key.split('|');
      return { weekday: Number(d), hour: Number(h), count };
    });
}

function ageOn(birthDate: string, at: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const today = localDay(at);
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  let age = ty - Number(m[1]);
  if (tm < Number(m[2]) || (tm === Number(m[2]) && td < Number(m[3]))) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

/** Números do local para quem administra (Meus locais): quem volta, horários fortes e quem procura com o local fechado. */
export class VenueInsightsService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  /** A página do local foi aberta (o app chama uma vez ao abrir). Quem administra o local não conta. */
  async recordVisit(actorId: string, venueId: string): Promise<{ ok: true }> {
    const venue = await this.deps.places.findVenue(venueId);
    if (!venue) throw notFound('Local não encontrado');
    if (venue.isSample || (await canManageVenue(this.deps.places, actorId, venue))) return { ok: true };
    const now = this.deps.clock.now();
    const closed = Boolean(venue.hours && venue.hours.length === 7) && openUntil(venue.hours, now) === null;
    await this.deps.discovery.recordVenueVisit({ venueId, userId: actorId, day: localDay(now), at: now, closed });
    return { ok: true };
  }

  async insights(actorId: string, venueId: string, rawDays?: unknown): Promise<VenueInsights> {
    const venue = await this.deps.places.findVenue(venueId);
    if (!venue) throw notFound('Local não encontrado');
    if (!(await canManageVenue(this.deps.places, actorId, venue))) throw forbidden('Só quem administra o local vê os números');
    const days = rawDays === undefined || rawDays === null || rawDays === '' ? 30 : Number(rawDays);
    if (!(INSIGHT_PERIODS as readonly number[]).includes(days)) throw validationError('Período inválido', { days: 'Use 7, 30 ou 90 dias' });
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - days * DAY_MS);
    const { discovery, places } = this.deps;

    const [checkins, allTime, visits, followers, wishers, rating, tips, menu] = await Promise.all([
      discovery.listVenueCheckinsSince(venueId, since, CHECKIN_SCAN),
      places.countVenueCheckinsByUser(venueId),
      discovery.listVenueVisitsSince(venueId, since, VISIT_SCAN),
      places.countVenueFollowers(venueId),
      discovery.countVenueWishers(venueId),
      places.venueRating(venueId, actorId),
      discovery.listTips(venueId, 500),
      discovery.getMenu(venueId),
    ]);

    // Check-ins: quem veio, quem é novo e quem voltou (outro dia no período ou já tinha vindo antes).
    const perUser = new Map<string, { count: number; days: Set<string> }>();
    const peakCounts = new Map<string, number>();
    for (const c of checkins) {
      const entry = perUser.get(c.userId) ?? { count: 0, days: new Set<string>() };
      entry.count += 1;
      entry.days.add(localDay(c.createdAt));
      perUser.set(c.userId, entry);
      const slot = slotOf(c.createdAt);
      peakCounts.set(slot, (peakCounts.get(slot) ?? 0) + 1);
    }
    const totals = new Map(allTime.map((r) => [r.userId, r.count]));
    const returningIds: string[] = [];
    for (const [userId, entry] of perUser) if (entry.days.size >= 2 || (totals.get(userId) ?? 0) > entry.count) returningIds.push(userId);
    const people = perUser.size;

    // Clientes fiéis com nome: só quem segue o local (os outros entram na conta).
    returningIds.sort((a, b) => (perUser.get(b)?.count ?? 0) - (perUser.get(a)?.count ?? 0) || (a < b ? -1 : 1));
    const following: string[] = [];
    for (const id of returningIds) {
      if (following.length >= REGULARS_SHOWN) break;
      if (await places.isFollowingVenue(id, venueId)) following.push(id);
    }
    const profiles = new Map((await this.deps.users.findProfilesByIds(following)).map((p) => [p.userId, p]));
    const regulars = following.flatMap((id) => {
      const p = profiles.get(id);
      return p ? [{ user: toPublicProfile(p), checkins: perUser.get(id)?.count ?? 0 }] : [];
    });

    // Página aberta: quantas pessoas, quantas com o local fechado e em que horários.
    const visitors = new Set<string>();
    const closedPeople = new Set<string>();
    const closedCounts = new Map<string, number>();
    for (const v of visits) {
      visitors.add(v.userId);
      if (!v.closed) continue;
      closedPeople.add(v.userId);
      const slot = slotOf(v.at);
      closedCounts.set(slot, (closedCounts.get(slot) ?? 0) + 1);
    }
    let becameCheckin = 0;
    for (const id of visitors) if (perUser.has(id)) becameCheckin += 1;

    // Faixa etária em porcentagem, só com amostra mínima.
    let ageRanges: VenueInsights['audience']['ageRanges'] = null;
    const buckets = { '18-24': 0, '25-34': 0, '35-44': 0, '45+': 0 };
    let known = 0;
    for (const id of [...perUser.keys()].slice(0, AGE_SCAN)) {
      const birth = (await this.deps.users.findById(id))?.birthDate;
      const age = birth ? ageOn(birth, now) : null;
      if (age === null || age < 18) continue;
      known += 1;
      buckets[age < 25 ? '18-24' : age < 35 ? '25-34' : age < 45 ? '35-44' : '45+'] += 1;
    }
    if (known >= AGE_MIN_SAMPLE) {
      ageRanges = (Object.keys(buckets) as (keyof typeof buckets)[]).map((range) => ({ range, share: Math.round((buckets[range] / known) * 100) }));
    }

    const hasHours = Boolean(venue.hours && venue.hours.length === 7);
    const d = venue.details;
    return {
      period: { days, from: since.toISOString(), to: now.toISOString() },
      checkins: {
        total: checkins.length,
        people,
        firstTime: people - returningIds.length,
        returning: returningIds.length,
        returnRate: people > 0 ? Math.round((returningIds.length / people) * 100) : null,
      },
      regulars,
      regularsNotShown: returningIds.length - regulars.length,
      peaks: topSlots(peakCounts),
      visits: { people: visitors.size, closedPeople: closedPeople.size, closedSlots: topSlots(closedCounts), becameCheckin, hasHours },
      audience: {
        followers,
        wishers,
        rating: { count: rating.count, average: rating.count > 0 ? Math.round((rating.sum / rating.count) * 10) / 10 : null },
        tips: tips.length,
        ageRanges,
      },
      profile: {
        hasMenu: Boolean(menu && (menu.text || menu.files.length > 0)),
        hasHours,
        hasDetails: Boolean(d && (d.accessibility.length > 0 || d.audience.length > 0 || d.structure.length > 0 || d.capacity !== null || d.minAge !== null)),
      },
    };
  }
}
