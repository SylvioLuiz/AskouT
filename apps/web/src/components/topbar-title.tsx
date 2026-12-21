import { useSyncExternalStore } from 'react';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

// Título que uma tela pode pôr no lugar da marca na barra do topo (como o Instagram faz no perfil:
// ao rolar, o nome da pessoa sobe para o topo; ao voltar ao começo da página, a marca reaparece).
let current: string | undefined;
const listeners = new Set<() => void>();

export function setTopbarTitle(title: string | undefined): void {
  if (current === title) return;
  current = title;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTopbarTitle(): string | undefined {
  return useSyncExternalStore(subscribe, () => current, () => undefined);
}

/** A marca do app, ou o título da tela quando ela pediu (ex.: nome do perfil ao rolar). */
export function TopbarBrand() {
  const title = useTopbarTitle();
  if (title) {
    return (
      <span key="title" className="wordmark topbar__title" role="heading" aria-level={1}>
        {title}
      </span>
    );
  }
  return (
    <Link key="brand" to="/" className="wordmark" aria-label={t('AskouT, ir para a Home')}>
      {t('AskouT')}
    </Link>
  );
}
