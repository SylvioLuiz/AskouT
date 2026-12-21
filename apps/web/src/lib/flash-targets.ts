import type { GoingEvent } from './types.ts';

/**
 * Eventos onde dá para postar flash pelo botão +: os que você vai (ou criou) e que estão acontecendo agora,
 * do que começou primeiro para o mais recente.
 */
export function liveFlashTargets(going: readonly GoingEvent[], now: number): GoingEvent[] {
  return going
    .filter((e) => {
      const start = Date.parse(e.startsAt);
      const end = Date.parse(e.endsAt);
      return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}
