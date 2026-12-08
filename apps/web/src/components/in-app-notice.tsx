import { useEffect, useRef, useState } from 'react';
import { api } from '../client.ts';
import { previewOf } from '../lib/chat.ts';
import { initials } from '../lib/avatar.ts';
import { lookingAtApp, readChatAlerts, showChatAlert } from '../lib/chat-alerts.ts';
import { chatBaseline, freshBellNotices, freshChatNotices, type InAppNotice } from '../lib/in-app-notice.ts';
import type { ConversationItem } from '../lib/types.ts';
import { navigate } from '../router.tsx';

const SHOW_MS = 5000;

/**
 * Com o app aberto, aviso novo (sino) e mensagem nova descem do topo em qualquer tela, como o convite do NOW:
 * somem em 5 s, ao empurrar para cima ou ao tocar (que abre a tela do aviso). Um de cada vez, na ordem em que chegaram.
 */
export function InAppNotices({ pathname, chats, latestUnreadAt }: { pathname: string; chats: readonly ConversationItem[] | undefined; latestUnreadAt: string | null | undefined }) {
  const [queue, setQueue] = useState<InAppNotice[]>([]);
  const [leaving, setLeaving] = useState(false);
  const seenBell = useRef<Set<string> | undefined>(undefined);
  const lastChat = useRef<Map<string, string> | undefined>(undefined);
  const path = useRef(pathname);
  path.current = pathname;
  const drag = useRef<{ y: number } | undefined>(undefined);
  const box = useRef<HTMLButtonElement>(null);

  const push = (items: InAppNotice[]) => {
    if (items.length === 0) return;
    setQueue((q) => [...q, ...items.filter((n) => !q.some((x) => x.key === n.key))].slice(-5));
  };

  // Mensagens: a lista de conversas já é atualizada pelo Shell (a cada 15 s e quando chega push).
  useEffect(() => {
    if (!chats) return;
    if (!lastChat.current) {
      lastChat.current = chatBaseline(chats);
      return;
    }
    // Notificações do navegador ligadas e a pessoa fora da aba: o aviso sai pelo sistema (como no WhatsApp Web), não
    // pelo topo da tela. Com a aba escondida até a conversa aberta avisa, porque ela não está sendo lida.
    const alerting = !lookingAtApp() && readChatAlerts() === 'on';
    const openPath = alerting && document.visibilityState === 'hidden' ? '' : path.current;
    const fresh = freshChatNotices(lastChat.current, chats, openPath, (c) => previewOf(c.lastMessage));
    if (!alerting) {
      push(fresh);
      return;
    }
    for (const n of fresh) {
      const icon = n.avatar?.url ? (n.avatar.url.startsWith('/') ? api.assetUrl(n.avatar.url) : n.avatar.url) : null;
      void showChatAlert(n, icon, navigate);
    }
  }, [chats]);

  // Sino: quando muda o "último não lido", busca a lista e mostra só o que é novo.
  useEffect(() => {
    let cancelled = false;
    api
      .notifications()
      .then((list) => {
        if (cancelled) return;
        if (!seenBell.current) {
          seenBell.current = new Set(list.items.map((n) => n.id));
          return;
        }
        push(freshBellNotices(seenBell.current, list.items, path.current));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [latestUnreadAt]);

  const shown = queue[0];
  // Abriu a tela do aviso por outro caminho: ele some.
  useEffect(() => {
    if (shown && shown.url.split(/[?#]/)[0] === pathname) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!shown) return undefined;
    setLeaving(false);
    const timer = window.setTimeout(() => hide(), SHOW_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown?.key]);

  function next() {
    setLeaving(false);
    setQueue((q) => q.slice(1));
  }

  function hide() {
    setLeaving(true);
    window.setTimeout(next, 220);
  }

  if (!shown) return null;
  const avatarUrl = shown.avatar?.url ? (shown.avatar.url.startsWith('/') ? api.assetUrl(shown.avatar.url) : shown.avatar.url) : null;
  return (
    <button
      ref={box}
      key={shown.key}
      type="button"
      className={`apptoast${leaving ? ' apptoast--out' : ''}`}
      aria-live="polite"
      onClick={() => {
        next();
        navigate(shown.url);
      }}
      onPointerDown={(e) => {
        drag.current = { y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!drag.current || !box.current) return;
        box.current.style.transform = `translate(-50%, ${Math.min(0, e.clientY - drag.current.y)}px)`;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = undefined;
        if (!d || !box.current) return;
        box.current.style.transform = '';
        if (e.clientY - d.y < -30) {
          e.preventDefault();
          hide();
        }
      }}
    >
      <span className="apptoast__face" aria-hidden="true">
        {avatarUrl ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span>{shown.avatar ? initials(shown.avatar.name) : 'A'}</span>}
      </span>
      <span className="apptoast__text">
        <strong>{shown.title}</strong>
        {shown.body ? <span>{shown.body}</span> : null}
      </span>
      <span className="apptoast__line" aria-hidden="true" />
    </button>
  );
}
