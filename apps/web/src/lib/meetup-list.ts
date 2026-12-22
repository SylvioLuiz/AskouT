import type { MeetupView } from './types.ts';

/** Encontros do mesmo evento, juntos. `repeated`: há mais de um encontro para o mesmo evento. */
export interface MeetupEventGroup {
  key: string;
  title: string;
  venueName: string | null;
  startsAt: string;
  endsAt: string;
  meetups: MeetupView[];
  repeated: boolean;
  /** Quantos desses você criou e ainda pode apagar. */
  mineCount: number;
}

/** O mesmo evento pelo ID de origem; sem ele, pelo nome e horário (encontro de evento apagado). */
export function meetupEventKey(m: Pick<MeetupView, 'eventRef' | 'title' | 'startsAt'>): string {
  return m.eventRef ? `ref:${m.eventRef}` : `sem:${m.title.trim().toLowerCase()}|${m.startsAt}`;
}

/** Ordem dentro do evento: o que vale primeiro (ativo, com mais gente confirmada); cancelados no fim. */
function rank(a: MeetupView, b: MeetupView): number {
  if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
  return b.confirmedCount - a.confirmedCount || b.invitedCount - a.invitedCount || (a.id < b.id ? -1 : 1);
}

/**
 * Junta os encontros por evento. Os eventos com encontros repetidos vêm primeiro; depois, do mais próximo
 * (ou mais recente) ao mais antigo, pela data do evento.
 */
export function groupMeetupsByEvent(items: readonly MeetupView[]): MeetupEventGroup[] {
  const byKey = new Map<string, MeetupView[]>();
  for (const m of items) {
    const key = meetupEventKey(m);
    const list = byKey.get(key);
    if (list) list.push(m);
    else byKey.set(key, [m]);
  }
  const groups: MeetupEventGroup[] = [];
  for (const [key, list] of byKey) {
    const meetups = [...list].sort(rank);
    const head = meetups[0]!;
    groups.push({
      key,
      title: head.title,
      venueName: head.event?.venueName ?? null,
      startsAt: head.startsAt,
      endsAt: head.endsAt,
      meetups,
      repeated: meetups.length > 1,
      mineCount: meetups.filter((m) => m.myStatus === 'ORGANIZER').length,
    });
  }
  return groups.sort((a, b) => Number(b.repeated) - Number(a.repeated) || b.startsAt.localeCompare(a.startsAt) || (a.key < b.key ? -1 : 1));
}

/** Quantos encontros sobram além de um por evento (o que dá para limpar). */
export function extraMeetupCount(groups: readonly MeetupEventGroup[]): number {
  return groups.reduce((n, g) => n + (g.repeated ? g.meetups.length - 1 : 0), 0);
}
