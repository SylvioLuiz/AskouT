import type { ConversationItem } from './types.ts';
import type { InAppNotice } from './in-app-notice.ts';
import { isNativeApp } from './store-links.ts';

/**
 * Notificações do navegador para mensagens novas, como no WhatsApp Web: com o AskouT aberto numa aba, a pessoa liga
 * na lista de conversas e o computador (ou o celular) avisa quando chega mensagem e ela não está olhando a aba.
 * Funciona sem o servidor de push: quem descobre a mensagem é a própria aba, que já confere a lista de conversas.
 * Fica guardado só neste navegador.
 */

const KEY = 'askout.chat.browser-alerts';
export const CHAT_ALERTS_EVENT = 'askout:chat-alerts-changed';

export type ChatAlertsState = 'unsupported' | 'denied' | 'off' | 'on';

/** Decide o que mostrar. Função pura para dar para testar sem navegador. */
export function chatAlertsState(env: { hasNotification: boolean; secureContext: boolean; native: boolean; permission: NotificationPermission | 'default'; enabled: boolean }): ChatAlertsState {
  // No app (iPhone/Android) quem avisa é o push do aparelho.
  if (env.native || !env.hasNotification || !env.secureContext) return 'unsupported';
  if (env.permission === 'denied') return 'denied';
  return env.enabled && env.permission === 'granted' ? 'on' : 'off';
}

function storedOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function readChatAlerts(): ChatAlertsState {
  const hasNotification = typeof Notification !== 'undefined';
  return chatAlertsState({
    hasNotification,
    secureContext: typeof window !== 'undefined' && window.isSecureContext,
    native: isNativeApp(),
    permission: hasNotification ? Notification.permission : 'default',
    enabled: storedOn(),
  });
}

function store(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* sem armazenamento: vale só enquanto a aba estiver aberta */
  }
  window.dispatchEvent(new Event(CHAT_ALERTS_EVENT));
}

/** Liga (pede a permissão do navegador se ainda não pediu). Devolve como ficou. */
export async function enableChatAlerts(): Promise<ChatAlertsState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  // O Chrome do Android só mostra notificação por um service worker (o mesmo do push, que não guarda cache).
  if (permission === 'granted' && 'serviceWorker' in navigator) await navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  store(permission === 'granted');
  return readChatAlerts();
}

export function disableChatAlerts(): void {
  store(false);
}

/** Total de mensagens não lidas (conversas silenciadas não contam), para o número na aba. */
export function unreadMessages(items: readonly Pick<ConversationItem, 'unread' | 'muted'>[]): number {
  let total = 0;
  for (const c of items) if (!c.muted && c.unread > 0) total += c.unread;
  return total;
}

/** A pessoa está olhando o AskouT agora (aba visível e janela em primeiro plano)? */
export function lookingAtApp(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();
}

/**
 * Mostra a notificação do navegador. Usa o mesmo `tag` do push do servidor (`msg:<conversa>`): se os dois chegarem,
 * o navegador troca um pelo outro em vez de avisar duas vezes. Tocar abre a conversa.
 */
export async function showChatAlert(notice: InAppNotice, icon: string | null, onOpen: (url: string) => void): Promise<void> {
  if (readChatAlerts() !== 'on') return;
  const conversationId = notice.url.split('/').pop() ?? '';
  const options: NotificationOptions = { body: notice.body, tag: `msg:${conversationId}`, icon: icon ?? '/favicon.png', badge: '/favicon.svg', data: { url: notice.url } };
  try {
    // Com o service worker (o mesmo do push), o clique é tratado por ele, que foca a aba e abre a conversa.
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/sw.js') : undefined;
    if (reg) {
      await reg.showNotification(notice.title, options);
      return;
    }
  } catch {
    /* segue para a notificação simples */
  }
  try {
    const n = new Notification(notice.title, options);
    n.onclick = () => {
      window.focus();
      n.close();
      onOpen(notice.url);
    };
  } catch {
    /* Chrome no Android não deixa criar sem service worker: sem aviso */
  }
}
