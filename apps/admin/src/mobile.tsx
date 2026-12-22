import { useEffect, useState } from 'react';
import { Icon } from './icons.tsx';
import { ROUTE_ICONS } from './route-icons.ts';
import { go } from './router.ts';
import type { RoutePath } from './routes.ts';
import { TAB_BAR, cleanHeader, tabLabel } from './mobile-tabs.ts';

/**
 * Celular: a Gestão se comporta como app. Barra de abas embaixo (as telas mais usadas e o "Menu", que abre a gaveta
 * com todas as outras), tabelas viram lista de cartões e janelas viram folhas que sobem de baixo (ver styles.css).
 */
export function TabBar({ route, badge, menuOpen, menuDot, onMenu }: {
  route: RoutePath;
  badge: (path: RoutePath) => number;
  menuOpen: boolean;
  menuDot: boolean;
  onMenu: () => void;
}) {
  const inTabs = (TAB_BAR as readonly RoutePath[]).includes(route);
  return (
    <nav className="tabbar" aria-label="Atalhos">
      {TAB_BAR.map((path) => {
        const on = path === route && !menuOpen;
        const count = badge(path);
        return (
          <a
            key={path}
            href={path}
            className={'tabbar__item' + (on ? ' tabbar__item--on' : '')}
            aria-current={on ? 'page' : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (path === route) window.scrollTo({ top: 0, behavior: 'smooth' });
              else go(path);
            }}
          >
            <span className="tabbar__icon">
              <Icon d={ROUTE_ICONS[path]} size={22} />
              {count > 0 ? <span className="tabbar__count">{count > 99 ? '99+' : count}</span> : null}
            </span>
            <span className="tabbar__label">{tabLabel(path)}</span>
          </a>
        );
      })}
      <button
        type="button"
        className={'tabbar__item' + (menuOpen || !inTabs ? ' tabbar__item--on' : '')}
        aria-expanded={menuOpen}
        aria-controls="side"
        onClick={onMenu}
      >
        <span className="tabbar__icon">
          <Icon d="M4 6h16M4 12h16M4 18h16" size={22} />
          {menuDot ? <span className="tabbar__dot" aria-hidden="true" /> : null}
        </span>
        <span className="tabbar__label">Menu</span>
      </button>
    </nav>
  );
}

/** true depois que a página rolou um pouco: a barra do topo ganha sombra e mostra o título (como num app). */
export function useScrolled(offset = 24): boolean {
  const [scrolled, setScrolled] = useState(() => window.scrollY > offset);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > offset);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [offset]);
  return scrolled;
}

/** Texto do cabeçalho da coluna, sem as setas de ordenar. A coluna dos botões (sem texto ou "Ações") fica sem nome. */
function headerText(th: Element): string {
  const text = cleanHeader(th.textContent ?? '');
  return text === 'Ações' ? '' : text;
}

/**
 * No celular as tabelas viram cartões: cada célula ganha `data-label` com o nome da coluna, que o CSS mostra ao lado do
 * valor. Vale para todas as tabelas `.table` da Gestão, inclusive as que abrem dentro de janelas, sem mexer em cada tela.
 */
export function useTableCards(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const label = () => {
      frame = 0;
      for (const table of document.querySelectorAll<HTMLTableElement>('table.table')) {
        const heads = table.tHead?.rows[0];
        if (!heads) continue;
        // Mapa coluna → nome, levando em conta colspan no cabeçalho.
        const names: string[] = [];
        for (const th of heads.cells) for (let i = 0; i < Math.max(1, th.colSpan); i++) names.push(headerText(th));
        for (const body of table.tBodies) {
          for (const row of body.rows) {
            let col = 0;
            for (const cell of row.cells) {
              const name = cell.colSpan > 1 ? '' : (names[col] ?? '');
              if (cell.getAttribute('data-label') !== name) cell.setAttribute('data-label', name);
              col += Math.max(1, cell.colSpan);
            }
          }
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(label);
    };
    schedule();
    // Só observa filhos e texto: trocar data-label não dispara de novo.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled]);
}
