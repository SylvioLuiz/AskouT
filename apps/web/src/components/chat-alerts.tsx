import { useEffect, useState } from 'react';
import { BellIcon, BellOffIcon, XIcon } from './icons.tsx';
import { CHAT_ALERTS_EVENT, disableChatAlerts, enableChatAlerts, readChatAlerts } from '../lib/chat-alerts.ts';
import type { ChatAlertsState } from '../lib/chat-alerts.ts';
import { t } from '../lib/i18n/index.ts';

const DISMISS_KEY = 'askout.chat.browser-alerts-dismissed';

function useChatAlerts(): ChatAlertsState {
  const [state, setState] = useState<ChatAlertsState>(readChatAlerts);
  useEffect(() => {
    const sync = () => setState(readChatAlerts());
    window.addEventListener(CHAT_ALERTS_EVENT, sync);
    // A pessoa pode liberar ou bloquear pelo cadeado da barra de endereço e voltar para a aba.
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener(CHAT_ALERTS_EVENT, sync);
      window.removeEventListener('focus', sync);
    };
  }, []);
  return state;
}

/** Sino no topo da lista de conversas: liga e desliga as notificações de mensagem neste navegador. */
export function ChatAlertsButton() {
  const state = useChatAlerts();
  if (state === 'unsupported') return null;
  const on = state === 'on';
  const label = on ? t('Desligar notificações de mensagens neste navegador') : state === 'denied' ? t('Notificações bloqueadas neste navegador') : t('Ligar notificações de mensagens neste navegador');
  return (
    <button
      type="button"
      className="iconbtn chatalerts__toggle"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => {
        if (on) disableChatAlerts();
        else void enableChatAlerts();
      }}
    >
      {on ? <BellIcon /> : <BellOffIcon />}
    </button>
  );
}

/** Faixa como a do WhatsApp Web: oferece ligar as notificações até a pessoa ligar ou fechar a faixa. */
export function ChatAlertsBanner() {
  const state = useChatAlerts();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (state === 'unsupported' || state === 'on' || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* sem armazenamento: some só até recarregar */
    }
  };
  const denied = state === 'denied';
  return (
    <div className="convrequests chatalerts">
      <button type="button" className="chatalerts__main" disabled={denied} onClick={() => void enableChatAlerts()}>
        <span className="convrequests__icon" aria-hidden="true">
          <BellIcon />
        </span>
        <span className="convrequests__text">
          <strong>{denied ? t('Notificações bloqueadas') : t('Ativar notificações de mensagens')}</strong>
          <span>{denied ? t('Libere as notificações no cadeado da barra de endereço') : t('Receba um aviso quando chegar mensagem com o AskouT aberto')}</span>
        </span>
      </button>
      <button type="button" className="iconbtn chatalerts__close" aria-label={t('Fechar')} onClick={dismiss}>
        <XIcon />
      </button>
    </div>
  );
}
