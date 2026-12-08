import { notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { PlaceEventRecord, PublicProfile, VenueRecord } from './types.ts';
import { toPublicProfile } from './types.ts';

/**
 * "Quem estava lá": depois que o evento acaba, quem esteve (check-in no local durante o evento ou "Eu vou") vê as outras
 * pessoas que também estavam, para seguir quem conheceu. Só aparece quem ligou "Aparecer para quem estava no mesmo
 * rolê", e só vê a lista quem também ligou (vale para os dois lados). Bloqueios escondem nos dois sentidos.
 */

export const WHO_WAS_THERE_VISIBLE_PREFIX = 'who-was-there.visible:';
export const WHO_WAS_THERE_SENT_PREFIX = 'who-was-there.sent:';
/** Até quantos dias depois do fim a lista continua aberta. */
export const WHO_WAS_THERE_DAYS = 30;
/** Hora (no fuso do app) a partir da qual o aviso do dia seguinte sai. */
export const WHO_WAS_THERE_NOTICE_HOUR = 12;
/** Só avisa quando há pelo menos esta quantidade de outras pessoas para ver. */
export const WHO_WAS_THERE_MIN_PEOPLE = 2;
/** Check-in até este tempo antes do começo ou depois do fim ainda conta como "estava lá". */
const CHECKIN_SLACK_MS = 2 * 3_600_000;
const LIST_MAX = 300;
const DAY_MS = 86_400_000;
const TIME_ZONE = 'America/Sao_Paulo';
const BATCH = 200;

export interface WhoWasTherePerson extends PublicProfile {
  /** Quem está vendo já segue (ou pediu para seguir). */
  following: boolean;
}

export interface WhoWasThereView {
  /** Evento já acabou e ainda está dentro dos 30 dias. */
  open: boolean;
  /** Quem está vendo esteve no evento. */
  wasThere: boolean;
  /** Quem está vendo aparece para os outros (sem isso, não vê a lista, só quantos são). */
  visible: boolean;
  /** Quantas pessoas que estavam lá aparecem (sem contar quem está vendo). */
  count: number;
  people: WhoWasTherePerson[];
}

function localDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function localHour(date: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(date));
}

export class WhoWasThereService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  async status(userId: string): Promise<{ visible: boolean }> {
    return { visible: await this.isVisible(userId) };
  }

  /** Liga ou desliga "Aparecer para quem estava no mesmo rolê". */
  async setVisible(userId: string, value: unknown): Promise<{ visible: boolean }> {
    if (typeof value !== 'boolean') throw validationError('Valor inválido', { visible: 'Use verdadeiro ou falso' });
    const key = WHO_WAS_THERE_VISIBLE_PREFIX + userId;
    if (value) await this.deps.settings.set({ key, value: 'on', updatedAt: this.deps.clock.now(), updatedBy: userId });
    else await this.deps.settings.set({ key, value: 'off', updatedAt: this.deps.clock.now(), updatedBy: userId });
    return { visible: value };
  }

  /** A seção da página do evento encerrado. */
  async list(viewerId: string, rawEventId: unknown): Promise<WhoWasThereView> {
    if (typeof rawEventId !== 'string' || rawEventId === '' || rawEventId.length > 64) throw notFound('Evento não encontrado');
    const found = await this.deps.places.findEvent(rawEventId);
    if (!found || found.event.isSample) throw notFound('Evento não encontrado');
    const { event, venue } = found;
    const now = this.deps.clock.now();
    const visible = await this.isVisible(viewerId);
    const open = event.endsAt <= now && now.getTime() - event.endsAt.getTime() <= WHO_WAS_THERE_DAYS * DAY_MS;
    if (!open) return { open: false, wasThere: false, visible, count: 0, people: [] };
    const attendees = await this.attendees(event, venue);
    const wasThere = attendees.includes(viewerId);
    if (!wasThere) return { open: true, wasThere: false, visible, count: 0, people: [] };
    const related = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const others: string[] = [];
    for (const id of attendees) if (id !== viewerId && !related.has(id) && (await this.isVisible(id))) others.push(id);
    if (!visible) return { open: true, wasThere: true, visible: false, count: others.length, people: [] };
    const profiles = new Map((await this.deps.users.findProfilesByIds(others)).map((p) => [p.userId, p]));
    const people: WhoWasTherePerson[] = [];
    for (const id of others) {
      const p = profiles.get(id);
      if (!p) continue;
      const follow = await this.deps.follows.get(viewerId, id);
      people.push({ ...toPublicProfile(p), following: follow !== undefined });
    }
    // Quem ainda não segue primeiro: é para isso que a lista existe.
    people.sort((a, b) => Number(a.following) - Number(b.following));
    return { open: true, wasThere: true, visible: true, count: people.length, people };
  }

  /**
   * "Vocês já estiveram em N rolês juntos", no perfil de outra pessoa. Só conta quando as duas aparecem para quem
   * estava no mesmo rolê. Um rolê é o mesmo local no mesmo dia (check-in ou "Eu vou" num evento que já aconteceu).
   */
  async together(viewerId: string, otherId: unknown): Promise<{ count: number }> {
    if (typeof otherId !== 'string' || otherId === '' || otherId.length > 64 || otherId === viewerId) return { count: 0 };
    if (await this.deps.blocks.existsEitherWay(viewerId, otherId)) return { count: 0 };
    if (!(await this.isVisible(viewerId)) || !(await this.isVisible(otherId))) return { count: 0 };
    const [a, b] = await Promise.all([this.outings(viewerId), this.outings(otherId)]);
    let count = 0;
    for (const key of a) if (b.has(key)) count += 1;
    return { count };
  }

  /**
   * Aviso do dia seguinte, a partir das 12 h: "N pessoas que estavam em X estão no AskouT". Vai só para quem aparece e
   * esteve lá, uma vez por evento (marcado antes de avisar). Roda no mesmo agendador dos álbuns.
   */
  async sendNotices(): Promise<number> {
    const { eventRoom, places, settings, notifier, blocks, clock } = this.deps;
    const now = clock.now();
    if (localHour(now) < WHO_WAS_THERE_NOTICE_HOUR) return 0;
    const today = localDay(now);
    const rows = await eventRoom.listGoingStartingBetween(new Date(now.getTime() - 2 * DAY_MS), now, BATCH * 10);
    const eventIds = [...new Set(rows.filter((r) => r.ref.source === 'PLACE').map((r) => r.ref.id))].slice(0, BATCH);
    let sent = 0;
    for (const eventId of eventIds) {
      const found = await places.findEvent(eventId);
      if (!found || found.event.isSample || found.event.endsAt > now || localDay(found.event.startsAt) >= today) continue;
      const key = WHO_WAS_THERE_SENT_PREFIX + eventId;
      if (await settings.get(key)) continue;
      await settings.set({ key, value: now.toISOString(), updatedAt: now, updatedBy: null });
      const attendees = await this.attendees(found.event, found.venue);
      const shown: string[] = [];
      for (const id of attendees) if (await this.isVisible(id)) shown.push(id);
      for (const userId of shown) {
        const related = new Set(await blocks.listRelatedIds(userId));
        const n = shown.filter((id) => id !== userId && !related.has(id)).length;
        if (n < WHO_WAS_THERE_MIN_PEOPLE) continue;
        await notifier
          .notify({
            userId,
            type: 'WHO_WAS_THERE',
            title: `${n} pessoas que estavam em ${found.event.title} estão no AskouT`,
            body: 'Veja quem estava lá e siga quem você conheceu',
            url: `/eventos/${encodeURIComponent(eventId)}?secao=quem-estava`,
            dedupeKey: `who-was-there:${eventId}`,
          })
          .catch(() => undefined);
        sent += 1;
      }
    }
    return sent;
  }

  private async isVisible(userId: string): Promise<boolean> {
    return (await this.deps.settings.get(WHO_WAS_THERE_VISIBLE_PREFIX + userId))?.value === 'on';
  }

  /** Quem esteve: "Eu vou" no evento e check-in no local durante o evento (com folga de 2 horas). */
  private async attendees(event: PlaceEventRecord, venue: VenueRecord): Promise<string[]> {
    const [going, checkins] = await Promise.all([
      this.deps.eventRoom.listGoing({ source: 'PLACE', id: event.id }),
      this.deps.discovery.listCheckinUserIds(venue.id, new Date(event.startsAt.getTime() - CHECKIN_SLACK_MS), new Date(event.endsAt.getTime() + CHECKIN_SLACK_MS), LIST_MAX),
    ]);
    // "Não fui" tira a pessoa (ela mesma disse que não estava).
    const out: string[] = [];
    for (const id of [...going.map((g) => g.userId), ...checkins]) {
      if (out.includes(id)) continue;
      if (await this.deps.eventRoom.isMissed({ source: 'PLACE', id: event.id }, id)) continue;
      out.push(id);
    }
    return out.slice(0, LIST_MAX);
  }

  /** Rolês da pessoa (local + dia), nos últimos 365 dias. */
  private async outings(userId: string): Promise<Set<string>> {
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - 365 * DAY_MS);
    const keys = new Set<string>();
    for (const c of await this.deps.discovery.listCheckinsOf(userId, since, 500)) keys.add(`${c.venueId}|${localDay(c.createdAt)}`);
    for (const g of await this.deps.eventRoom.listGoingByUser(userId, 300)) {
      if (g.ref.source !== 'PLACE') continue;
      if (await this.deps.eventRoom.isMissed(g.ref, userId)) continue;
      const found = await this.deps.places.findEvent(g.ref.id);
      if (!found || found.event.isSample || found.event.startsAt > now || found.event.startsAt < since) continue;
      keys.add(`${found.venue.id}|${localDay(found.event.startsAt)}`);
    }
    return keys;
  }
}
