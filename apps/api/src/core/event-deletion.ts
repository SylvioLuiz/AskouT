import type { CoreDeps } from './ports.ts';
import type { EventRef } from './types.ts';
import { formatEventWhen } from './event-changes.ts';

/**
 * Evento excluído (de pessoa ou de local). Só a exclusão: cancelar sem excluir é outra coisa.
 * - Os avisos ligados a ele saem do sino de todo mundo (convites, lembretes, curtidas, comentários, fotos...):
 *   tocar neles levaria a uma página que não existe mais.
 * - Quem tinha confirmado presença (e não foi quem excluiu) recebe um aviso novo, "<evento> foi cancelado",
 *   que não aponta para o evento. Só se o evento ainda não tinha acabado: excluir um evento passado não avisa ninguém.
 */

const BATCH = 25;
/** Sem horário de fim, o evento conta como acabado algumas horas depois do início. */
const DEFAULT_LENGTH_MS = 6 * 3_600_000;

/** Páginas do evento que os avisos usam: a do evento e a do post (curtidas e comentários do evento de pessoa). */
export function eventPaths(ref: EventRef): string[] {
  return ref.source === 'USER' ? [`/eventos/${ref.id}`, `/posts/${ref.id}`] : [`/eventos/${ref.id}`];
}

/** O aviso leva a uma dessas páginas? `/eventos/x`, `/eventos/x?aba=album` e `/eventos/x/...` sim; `/eventos/xy` não. */
export function urlLeadsTo(url: string, paths: readonly string[]): boolean {
  return paths.some((p) => url === p || url.startsWith(`${p}?`) || url.startsWith(`${p}/`) || url.startsWith(`${p}#`));
}

function clip(value: string, max: number): string {
  const chars = Array.from(value.trim());
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`;
}

export interface DeletedEvent {
  ref: EventRef;
  title: string;
  startsAt: Date | null;
  endsAt: Date | null;
}

/** Quem confirmou presença. Ler antes de excluir: depois a lista pode ter ido junto. */
export async function goingBeforeDelete(deps: Pick<CoreDeps, 'eventRoom'>, ref: EventRef): Promise<string[]> {
  try {
    return [...new Set((await deps.eventRoom.listGoing(ref)).map((g) => g.userId))];
  } catch {
    return [];
  }
}

export function cancelledMessage(event: DeletedEvent): { title: string; body: string } {
  const name = clip(event.title, 60);
  const when = event.startsAt ? ` de ${formatEventWhen(event.startsAt)}` : '';
  return { title: `${name} foi cancelado`, body: `O evento${when} foi excluído por quem organizou e não vai mais acontecer.` };
}

/** Depois de excluir: limpa os avisos do evento e avisa quem ia. Falhas aqui nunca chegam a quem excluiu. */
export async function afterEventDeleted(deps: Pick<CoreDeps, 'notifier' | 'clock'>, event: DeletedEvent, going: readonly string[], actorId: string | null): Promise<void> {
  await deps.notifier.forgetPaths?.(eventPaths(event.ref));
  const now = deps.clock.now().getTime();
  const end = event.endsAt?.getTime() ?? (event.startsAt ? event.startsAt.getTime() + DEFAULT_LENGTH_MS : null);
  if (end !== null && end <= now) return;
  const users = going.filter((id) => id !== actorId);
  if (users.length === 0) return;
  const { title, body } = cancelledMessage(event);
  // Leva ao sino (não ao evento, que não existe mais).
  const message = { type: 'EVENT_UPDATE' as const, title, body, url: '/atividades', dedupeKey: `event-deleted:${event.ref.id}`, ...(actorId ? { actorId } : {}) };
  for (let i = 0; i < users.length; i += BATCH) {
    await Promise.all(users.slice(i, i + BATCH).map((userId) => deps.notifier.notify({ userId, ...message }).catch(() => undefined)));
  }
}
