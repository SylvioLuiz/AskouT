/**
 * Botão "voltar" do Android. Antes de tudo, o app web pode tratar o toque (fechar uma folha aberta, por exemplo)
 * cancelando o evento "askout:back". Depois:
 * - Na Home, o histórico não conta mais: chegar à Home "zera" o voltar. O primeiro toque avisa e o segundo, logo
 *   em seguida, fecha o app.
 * - Fora da Home, volta uma tela (histórico do WebView). Se não há tela atrás (aberto por link ou aviso), vai
 *   para a Home.
 */
export interface BackButtonDeps {
  addListener: (event: 'backButton', cb: (e: { canGoBack: boolean }) => void) => unknown;
  exitApp: () => unknown;
  goBack: () => void;
  /** Dispara "askout:back"; devolve false quando o app web cancelou (já tratou o toque). */
  dispatch: () => boolean;
  /** A tela atual é a Home? */
  isHome: () => boolean;
  /** Abre a Home no lugar da tela atual. */
  goHome: () => void;
  /** Mostra o aviso "toque de novo para sair". */
  hint: (text: string, ms: number) => void;
  now?: () => number;
}

/** Tempo para o segundo toque fechar o app. */
export const EXIT_WINDOW_MS = 2000;
export const EXIT_HINT = 'Toque em voltar de novo para sair';

export function installBackButton(deps: BackButtonDeps): void {
  const now = deps.now ?? Date.now;
  let armedAt = -Infinity;
  deps.addListener('backButton', ({ canGoBack }) => {
    if (!deps.dispatch()) return;
    if (deps.isHome()) {
      const t = now();
      if (t - armedAt <= EXIT_WINDOW_MS) {
        armedAt = -Infinity;
        void deps.exitApp();
        return;
      }
      armedAt = t;
      deps.hint(EXIT_HINT, EXIT_WINDOW_MS);
      return;
    }
    armedAt = -Infinity;
    if (canGoBack) deps.goBack();
    else deps.goHome();
  });
}
