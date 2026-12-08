import { useEffect, useRef, useState } from 'react';
import { api } from '../client.ts';
import { installedApp, updateNeeded, type UpdateNeeded } from '../lib/app-update.ts';
import { t } from '../lib/i18n/index.ts';
import { Sheet } from './agenda.tsx';
import { Button } from './ui.tsx';

/** Ao voltar do segundo plano, confere de novo no máximo uma vez por este intervalo. */
const RECHECK_MS = 30 * 60_000;

/** "Agora não" vale até o app ser aberto de novo (fica só na memória desta abertura). */
let dismissedThisRun = false;

/** Leva para a página do AskouT na loja: dentro do app, sair para um endereço de fora abre a App Store ou o Google Play. */
function openStore(url: string): void {
  window.location.href = url;
}

/**
 * Ao abrir o app (iPhone e Android), se a versão instalada é mais antiga que a da loja (informada pela gestão), pede para
 * atualizar. Abaixo da versão mínima a tela não fecha: só dá para ir à loja. No navegador não aparece.
 */
export function AppUpdatePrompt() {
  const [need, setNeed] = useState<UpdateNeeded | null>(null);
  const lastCheck = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      lastCheck.current = Date.now();
      const installed = await installedApp();
      if (!installed || cancelled) return;
      try {
        const result = updateNeeded(installed, await api.appVersion());
        if (!cancelled) setNeed(result?.kind === 'optional' && dismissedThisRun ? null : result);
      } catch {
        // Sem rede ou servidor fora: segue sem aviso.
      }
    };
    void check();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck.current >= RECHECK_MS) void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!need) return null;

  if (need.kind === 'required') {
    return (
      <div className="appupdate" role="alertdialog" aria-modal="true" aria-labelledby="appupdate-title" aria-describedby="appupdate-text">
        <img className="appupdate__icon" src="/apple-touch-icon.png" alt="" width={88} height={88} />
        <h1 id="appupdate-title" className="appupdate__title">
          {t('Atualize o AskouT')}
        </h1>
        <p id="appupdate-text" className="appupdate__text">
          {t('Esta versão do app não é mais aceita. Baixe a versão mais recente na loja para continuar.')}
        </p>
        <Button full onClick={() => openStore(need.storeUrl)}>
          {need.platform === 'ios' ? t('Atualizar na App Store') : t('Atualizar no Google Play')}
        </Button>
        <p className="appupdate__version">{t('Versão instalada: {v}', { v: need.installed })}</p>
      </div>
    );
  }

  function later() {
    dismissedThisRun = true;
    setNeed(null);
  }

  return (
    <Sheet title={t('Nova versão do AskouT')} onClose={later}>
      <p className="muted sheet__lead">
        {need.latest
          ? t('A versão {latest} já está na loja (a sua é a {installed}). Atualize para ter as novidades e correções.', { latest: need.latest, installed: need.installed })
          : t('Há uma versão nova na loja. Atualize para ter as novidades e correções.')}
      </p>
      <div className="sheetactions">
        <Button full onClick={() => openStore(need.storeUrl)}>
          {t('Atualizar agora')}
        </Button>
        <Button variant="quiet" full onClick={later}>
          {t('Agora não')}
        </Button>
      </div>
    </Sheet>
  );
}
