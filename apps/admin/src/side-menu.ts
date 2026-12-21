/** Estado do menu lateral guardado no navegador: barra recolhida (faixa de ícones) ou aberta. */

const COLLAPSED_KEY = 'askout.admin.side.collapsed';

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
