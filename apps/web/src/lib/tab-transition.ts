/**
 * Troca entre as abas principais do app (Home, Explorar, Conversas, NOW...): a tela nova entra deslizando do lado
 * da aba tocada, em vez de aparecer de uma vez. Só vale entre as telas de topo das abas; abrir algo dentro de uma
 * aba (um evento, uma conversa) não passa por aqui.
 */

/** Telas de topo, na ordem em que aparecem (a barra de baixo primeiro, depois as do topo e da lateral). */
export const TAB_ROOTS = ['/', '/explorar', '/conversas', '/now', '/agenda', '/atividades', '/perfil'] as const;

/** Posição da aba de topo deste caminho, ou -1 quando o caminho não é uma tela de topo. */
export function tabIndexOf(pathname: string): number {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (TAB_ROOTS as readonly string[]).indexOf(clean);
}

/** Para onde a tela nova entra: 1 = vem da direita (aba à direita), -1 = vem da esquerda, 0 = sem animação. */
export function tabDirection(from: string, to: string): -1 | 0 | 1 {
  const a = tabIndexOf(from);
  const b = tabIndexOf(to);
  if (a < 0 || b < 0 || a === b) return 0;
  return b > a ? 1 : -1;
}
