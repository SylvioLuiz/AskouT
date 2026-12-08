import type { PostRecord } from './types.ts';

/** Semanas do grupo contam no horário de Brasília, de segunda a domingo. */
export const GROUP_STREAK_TIME_ZONE = 'America/Sao_Paulo';

/**
 * Sequência de semanas seguidas em que o grupo de amigos saiu junto (teve evento do grupo que já começou).
 * A semana atual entra na conta quando já teve rolê; enquanto não tiver, a sequência que vem da semana passada
 * continua valendo até domingo, e `atRisk` avisa que falta marcar um rolê para não perder.
 */
export interface GroupStreakView {
  /** Semanas seguidas com rolê, contando a atual se já teve. 0: sem sequência. */
  weeks: number;
  /** Já teve rolê do grupo nesta semana. */
  thisWeek: boolean;
  /** Tem sequência, ainda não saíram nesta semana e não tem rolê marcado até domingo. */
  atRisk: boolean;
}

const DAY_MS = 86_400_000;
const LOCAL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: GROUP_STREAK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Número da semana (segunda a domingo, horário de Brasília) desde 1970. */
export function weekIndex(at: Date): number {
  const day = Date.parse(`${LOCAL_DAY.format(at)}T00:00:00Z`) / DAY_MS;
  // 01/01/1970 foi quinta: +3 alinha o começo da semana na segunda.
  return Math.floor((day + 3) / 7);
}

/** Evento que conta como rolê do grupo: não arquivado, com data, e sem estar adiado para data a definir. */
function counts(post: PostRecord): post is PostRecord & { eventStartsAt: Date } {
  if (post.archivedAt !== null || post.eventTitle === null || post.eventStartsAt === null) return false;
  return !(post.eventPostponedAt && !post.eventPostponedFrom);
}

export function groupStreak(posts: PostRecord[], now: Date): GroupStreakView {
  const current = weekIndex(now);
  const outings = new Set<number>();
  let plannedThisWeek = false;
  for (const p of posts) {
    if (!counts(p)) continue;
    const week = weekIndex(p.eventStartsAt);
    if (p.eventStartsAt.getTime() <= now.getTime()) outings.add(week);
    else if (week === current) plannedThisWeek = true;
  }
  const thisWeek = outings.has(current);
  let weeks = 0;
  for (let w = thisWeek ? current : current - 1; outings.has(w); w--) weeks++;
  return { weeks, thisWeek, atRisk: weeks > 0 && !thisWeek && !plannedThisWeek };
}
