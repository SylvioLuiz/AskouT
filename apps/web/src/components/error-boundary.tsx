import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { reportCrash } from '../lib/crash-report.ts';
import { t } from '../lib/i18n/index.ts';
import { Button, EmptyState } from './ui.tsx';

interface Props {
  children: ReactNode;
  /** Mudou (ex.: outra tela): tenta desenhar de novo. */
  resetKey?: string;
  /** Ocupa a janela inteira (falha fora da navegação do app). */
  full?: boolean;
}

/** Erro ao desenhar uma tela: antes o app ficava em branco. Registra a falha e deixa a pessoa seguir. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    reportCrash(error, { tela: window.location.pathname, componentes: info.componentStack ?? '' });
  }

  override componentDidUpdate(previous: Props): void {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const message = (
      <EmptyState title={t('Algo deu errado nesta tela')} action={<Button onClick={() => window.location.reload()}>{t('Tentar de novo')}</Button>}>
        {t('Tente de novo. Se continuar, feche e abra o AskouT.')}
      </EmptyState>
    );
    return this.props.full ? <div className="splash">{message}</div> : message;
  }
}
