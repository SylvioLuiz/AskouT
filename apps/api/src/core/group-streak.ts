import type { CoreDeps } from './ports.ts';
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

/** Evento que conta como rolê do grupo: não arquivado, não cancelado, com data, e sem estar adiado para data a definir. */
function counts(post: PostRecord): post is PostRecord & { eventStartsAt: Date } {
  if (post.archivedAt !== null || post.eventTitle === null || post.eventStartsAt === null || post.eventCancelledAt) return false;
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

/** Dia da semana (0 = domingo) e hora, no horário de Brasília, do aviso "a sequência acaba domingo". */
export const GROUP_STREAK_NUDGE_WEEKDAY = 4;
export const GROUP_STREAK_NUDGE_HOUR = 18;
/** O aviso só vai para sequências a partir de 2 semanas (as que aparecem no app). */
export const GROUP_STREAK_NUDGE_MIN_WEEKS = 2;
const NUDGE_SETTING_KEY = 'group-streak.nudged-week';
const LOCAL_WEEKDAY_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: GROUP_STREAK_TIME_ZONE, weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function weekdayAndHour(at: Date): { weekday: number; hour: number } {
  const parts = LOCAL_WEEKDAY_HOUR.formatToParts(at);
  return { weekday: WEEKDAYS.indexOf(parts.find((p) => p.type === 'weekday')?.value ?? ''), hour: Number(parts.find((p) => p.type === 'hour')?.value ?? 0) };
}

/**
 * Aviso semanal, na quinta a partir das 18 h (Brasília): para cada grupo de amigos com sequência de 2+ semanas em risco
 * (sem rolê nesta semana e nada marcado até domingo), manda a quem está no grupo, menos quem silenciou a conversa,
 * "🔥 3 semanas seguidas no Turma · A sequência acaba no domingo".
 * Roda uma vez por semana: a semana avisada fica guardada nas configurações, então o resto do tempo é uma leitura só.
 * Por grupo: os eventos do grupo (índice por grupo) e os participantes; nada de varrer tabelas grandes. Devolve quantos avisos mandou.
 */
export async function sendGroupStreakNudges(deps: Pick<CoreDeps, 'conversations' | 'posts' | 'settings' | 'clock' | 'notifier'>): Promise<number> {
  const now = deps.clock.now();
  const { weekday, hour } = weekdayAndHour(now);
  if (weekday !== GROUP_STREAK_NUDGE_WEEKDAY || hour < GROUP_STREAK_NUDGE_HOUR) return 0;
  const week = String(weekIndex(now));
  if ((await deps.settings.get(NUDGE_SETTING_KEY))?.value === week) return 0;
  // Marca antes de mandar: se cair no meio, ninguém recebe o aviso duas vezes.
  await deps.settings.set({ key: NUDGE_SETTING_KEY, value: week, updatedAt: now, updatedBy: null });
  let sent = 0;
  for (const conversationId of await deps.conversations.listCommunityIds()) {
    const conversation = await deps.conversations.findById(conversationId);
    if (!conversation || conversation.type !== 'GROUP' || !conversation.community) continue;
    const posts = (await deps.posts.listByOriginGroup(conversationId)).map((r) => r.post);
    const streak = groupStreak(posts, now);
    if (!streak.atRisk || streak.weeks < GROUP_STREAK_NUDGE_MIN_WEEKS) continue;
    const muted = new Set(await deps.conversations.mutedUserIds(conversationId));
    const name = conversation.name ?? 'grupo';
    for (const userId of (await deps.conversations.participantIds(conversationId)) ?? []) {
      if (muted.has(userId)) continue;
      await deps.notifier.notify({
        userId,
        type: 'EVENT_REMINDER',
        title: `🔥 ${streak.weeks} semanas seguidas no ${name}`,
        body: 'A sequência acaba no domingo. Bora marcar um rolê esta semana?',
        url: `/conversas/${conversationId}/grupo`,
        dedupeKey: `group-streak:${conversationId}:${week}`,
      });
      sent += 1;
    }
  }
  return sent;
}
