import { routeLabel } from './routes.ts';
import type { RoutePath } from './routes.ts';

/** Telas da barra de abas do celular (a quinta aba é o "Menu", com todas as outras). */
export const TAB_BAR: readonly RoutePath[] = ['/', '/denuncias', '/pessoas', '/eventos'];

/** Nome curto da aba, para caber embaixo do ícone. */
export function tabLabel(path: RoutePath): string {
  return path === '/' ? 'Início' : routeLabel(path);
}

/** Nome da coluna como aparece no cartão do celular: sem as setas de ordenar e sem espaços sobrando. */
export function cleanHeader(text: string): string {
  return text.replace(/[↕▲▼]/g, '').replace(/\s+/g, ' ').trim();
}
