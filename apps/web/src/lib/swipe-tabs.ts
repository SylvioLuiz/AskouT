/** Distância mínima, em px, para um arrasto contar como troca de aba. */
export const SWIPE_MIN_DX = 50;

/**
 * Decide para qual aba um deslize horizontal leva. Devolve undefined quando o
 * gesto é curto, mais vertical do que horizontal, ou já está na primeira/última aba.
 * Deslizar para a esquerda (dx negativo) avança; para a direita, volta.
 */
export function swipeTarget<T>(tabs: readonly T[], current: T, dx: number, dy: number): T | undefined {
  if (Math.abs(dx) < SWIPE_MIN_DX || Math.abs(dx) < Math.abs(dy) * 1.5) return undefined;
  const index = tabs.indexOf(current);
  if (index < 0) return undefined;
  return tabs[index + (dx < 0 ? 1 : -1)];
}
