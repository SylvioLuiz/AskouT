/** Estado do menu lateral guardado no navegador: barra recolhida e grupos abertos. */

const COLLAPSED_KEY = 'askout.admin.side.collapsed';
const OPEN_GROUPS_KEY = 'askout.admin.menu.open';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // sem localStorage o menu só não lembra o estado
  }
}

export function readCollapsed(): boolean {
  return read(COLLAPSED_KEY) === '1';
}

export function saveCollapsed(collapsed: boolean): void {
  write(COLLAPSED_KEY, collapsed ? '1' : '0');
}

/** Grupos abertos. Sem nada salvo, undefined (o menu abre só o grupo da página atual). */
export function readOpenGroups(): string[] | undefined {
  const raw = read(OPEN_GROUPS_KEY);
  if (raw === null) return undefined;
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : undefined;
  } catch {
    return undefined;
  }
}

export function saveOpenGroups(open: readonly string[]): void {
  write(OPEN_GROUPS_KEY, JSON.stringify(open));
}

/** Abre ou fecha um grupo, sem repetir ids. */
export function toggleGroup(open: readonly string[], id: string): string[] {
  return open.includes(id) ? open.filter((g) => g !== id) : [...open, id];
}

/** Garante o grupo aberto (ao entrar numa página dele). Devolve a mesma lista se já estava. */
export function ensureOpen(open: readonly string[], id: string | undefined): readonly string[] {
  return id === undefined || open.includes(id) ? open : [...open, id];
}
