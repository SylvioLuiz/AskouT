import { useEffect, useState } from 'react';
import { t } from '../lib/i18n/index.ts';
import {
  androidAppInstalled,
  androidIntentUrl,
  countView,
  installDueIn,
  installSnoozed,
  iosSchemeUrl,
  isAppLinkPath,
  isAskFirstPath,
  isIosSafari,
  mobilePlatform,
  openSnoozed,
  snoozeInstall,
  snoozeOpen,
  stayInBrowser,
  stayingInBrowser,
  storeUrl,
  syncAppleBanner,
  type MobilePlatform,
} from '../lib/open-in-app.ts';
import { isNativeApp } from '../lib/store-links.ts';
import { usePathname } from '../router.tsx';
import { XIcon } from './icons.tsx';

function local(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function session(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Leva ao app na tela `pathAndQuery`; sem o app, à loja certa (Google Play ou App Store). */
function openApp(platform: MobilePlatform, pathAndQuery: string): void {
  if (platform === 'android') {
    window.location.href = androidIntentUrl(pathAndQuery);
    return;
  }
  // iPhone fora do Safari: tenta o app; se a página continuar na frente, o app não está instalado e vai para a App Store.
  const fallback = window.setTimeout(() => {
    if (document.visibilityState === 'visible') window.location.href = storeUrl('ios');
  }, 1600);
  const cancel = () => {
    if (document.visibilityState === 'hidden') window.clearTimeout(fallback);
  };
  document.addEventListener('visibilitychange', cancel, { once: true });
  window.location.href = iosSchemeUrl(pathAndQuery);
}

/**
 * Site no navegador do celular:
 * - evento e local: o link não abre mais o app sozinho; aqui pergunta "Abrir no app" ou "Continuar no navegador"
 *   (no iPhone também no Safari; no Chrome do Android, só se o app estiver instalado ou o navegador não souber dizer).
 * - numa tela que existe no app (evento, local, perfil, publicação, check-in…), oferece "Abrir no app" na mesma tela.
 *   No Chrome do Android, só quando o app está instalado (ou quando o navegador não sabe dizer). No Safari do iPhone
 *   quem faz isso é a faixa da Apple (meta `apple-itunes-app`), que já sabe se o app está instalado.
 * - depois de navegar um pouco (3 telas e 40 s), sugere baixar o app na loja do aparelho.
 * Dentro do app e no computador, nada aparece.
 */
export function OpenInAppPrompts() {
  const [env] = useState(() => {
    if (typeof window === 'undefined' || isNativeApp()) return undefined;
    const ua = navigator.userAgent;
    const platform = mobilePlatform(ua, navigator.maxTouchPoints);
    return platform === 'other' ? undefined : { platform, iosSafari: platform === 'ios' && isIosSafari(ua) };
  });
  const pathname = usePathname();
  // Android: undefined enquanto pergunta ao Chrome; null quando o navegador não sabe dizer.
  const [installed, setInstalled] = useState<boolean | null | undefined>(env?.platform === 'android' ? undefined : null);
  const [openHidden, setOpenHidden] = useState(() => openSnoozed(local(), Date.now()));
  const [stay, setStay] = useState(() => stayingInBrowser(session()));
  const [installDue, setInstallDue] = useState(false);
  const [installHidden, setInstallHidden] = useState(() => installSnoozed(local(), Date.now()));

  useEffect(() => {
    if (env?.platform !== 'android') return;
    let cancelled = false;
    void androidAppInstalled(navigator).then((v) => {
      if (!cancelled) setInstalled(v ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [env]);

  useEffect(() => {
    if (!env) return;
    if (env.iosSafari) syncAppleBanner(document, window.location.href);
    const now = Date.now();
    const due = installDueIn(countView(session(), now), now);
    if (due === undefined) return;
    const timer = window.setTimeout(() => setInstallDue(true), due);
    return () => window.clearTimeout(timer);
  }, [env, pathname]);

  if (!env || installed === undefined) return null;
  const { platform, iosSafari } = env;
  const here = () => window.location.pathname + window.location.search;

  if (!stay && isAskFirstPath(pathname) && (platform === 'android' ? installed !== false : true)) {
    return (
      <aside className="appnudge appnudge--choice" role="dialog" aria-label={t('Abrir no app do AskouT?')}>
        <div className="appnudge__head">
          <img className="appnudge__icon" src="/apple-touch-icon.png" alt="" width={44} height={44} />
          <div className="appnudge__text">
            <strong className="appnudge__title">{t('Abrir no app do AskouT?')}</strong>
            <span className="appnudge__body">{t('Você pode ver esta tela no app ou continuar aqui no navegador.')}</span>
          </div>
        </div>
        <div className="appnudge__choices">
          <button
            type="button"
            className="btn btn--small appnudge__stay"
            onClick={() => {
              stayInBrowser(session());
              setStay(true);
            }}
          >
            {t('Continuar no navegador')}
          </button>
          <button type="button" className="btn btn--primary btn--small" onClick={() => openApp(platform, here())}>
            {t('Abrir no app')}
          </button>
        </div>
      </aside>
    );
  }

  const showOpen = !openHidden && isAppLinkPath(pathname) && (platform === 'android' ? installed !== false : !iosSafari);
  if (showOpen) {
    return (
      <AppNudge
        title={t('Ver no app do AskouT')}
        body={t('Abre esta mesma tela no app.')}
        action={t('Abrir')}
        onAction={() => openApp(platform, here())}
        onClose={() => {
          snoozeOpen(local(), Date.now());
          setOpenHidden(true);
        }}
      />
    );
  }

  // O convite já leva à loja sozinho.
  if (!installDue || installHidden || pathname.startsWith('/convite/')) return null;
  const hasApp = platform === 'android' && installed === true;
  return (
    <AppNudge
      title={hasApp ? t('Continue no app do AskouT') : t('O AskouT é melhor no app')}
      body={hasApp ? t('Você já tem o app: avisos, NOW e conversas chegam na hora.') : t('Avisos dos rolês, NOW e conversas na hora. É grátis.')}
      action={hasApp ? t('Abrir') : t('Baixar')}
      onAction={() => {
        snoozeInstall(local(), Date.now());
        setInstallHidden(true);
        if (platform === 'android') window.location.href = androidIntentUrl(isAppLinkPath(pathname) ? here() : '/');
        else window.location.href = storeUrl('ios');
      }}
      onClose={() => {
        snoozeInstall(local(), Date.now());
        setInstallHidden(true);
      }}
    />
  );
}

function AppNudge({ title, body, action, onAction, onClose }: { title: string; body: string; action: string; onAction: () => void; onClose: () => void }) {
  return (
    <aside className="appnudge" role="complementary" aria-label={title}>
      <img className="appnudge__icon" src="/apple-touch-icon.png" alt="" width={44} height={44} />
      <div className="appnudge__text">
        <strong className="appnudge__title">{title}</strong>
        <span className="appnudge__body">{body}</span>
      </div>
      <button type="button" className="btn btn--primary btn--small appnudge__action" onClick={onAction}>
        {action}
      </button>
      <button type="button" className="appnudge__close" onClick={onClose} aria-label={t('Fechar')}>
        <XIcon />
      </button>
    </aside>
  );
}
