import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../client.ts';
import { previewOf } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import type { ChatView, ConversationItem } from '../lib/types.ts';
import { navigate } from '../router.tsx';
import { Avatar, Button, GroupAvatar, Loading } from './ui.tsx';
import { PinIcon } from './icons.tsx';

const PEEK_MESSAGES = 15;

/**
 * Prévia da conversa ao segurar na lista (como no WhatsApp): as últimas mensagens sem marcar como lidas,
 * com "Abrir conversa", "Fixar no topo" (ou "Desafixar") e, na conversa com uma pessoa, "Ver perfil". Toque fora fecha.
 */
export function ChatPeek({ item, onClose, onPrefsChanged }: { item: ConversationItem; onClose: () => void; onPrefsChanged?: () => void }) {
  const [view, setView] = useState<ChatView | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [pinning, setPinning] = useState(false);
  const [pinProblem, setPinProblem] = useState<string | undefined>();

  async function togglePin() {
    setPinning(true);
    setPinProblem(undefined);
    try {
      await api.setChatPrefs(item.id, { pinned: !item.pinned });
      onPrefsChanged?.();
      onClose();
    } catch (failure) {
      setPinProblem(toApiError(failure).message);
      setPinning(false);
    }
  }

  useEffect(() => {
    let alive = true;
    api.messages(item.id, { limit: PEEK_MESSAGES, peek: true }).then(
      (v) => alive && setView(v),
      (failure) => alive && setError(toApiError(failure).message),
    );
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      document.removeEventListener('keydown', onKey);
    };
  }, [item.id, onClose]);

  const name = item.venue?.role === 'CUSTOMER' ? item.venue.name : item.other ? item.other.displayName : (item.name ?? t('Grupo'));
  const messages = view?.messages.slice(-PEEK_MESSAGES) ?? [];
  return createPortal(
    <div className="chatpeek" role="dialog" aria-modal="true" aria-label={t('Prévia da conversa com {name}', { name })} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="chatpeek__card">
        <div className="chatpeek__head">
          {item.other ? <Avatar profile={item.other} size={36} /> : <GroupAvatar name={name} size={36} imageUrl={item.imageUrl} />}
          <strong className="chatpeek__name">{name}</strong>
        </div>
        <div className="chatpeek__body">
          {error ? <p className="muted">{error}</p> : !view ? <Loading shape="list" /> : messages.length === 0 ? <p className="muted chatpeek__empty">{t('Nenhuma mensagem ainda.')}</p> : (
            <ul className="chatpeek__list">
              {messages.map((m) => (
                <li key={m.id} className={`chatpeek__msg${m.mine ? ' chatpeek__msg--mine' : ''}`}>
                  {m.senderName && !m.mine ? <span className="chatpeek__who">{m.senderName}</span> : null}
                  {m.kind === 'TEXT' ? m.body : previewOf(m)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="chatpeek__actions">
        {pinProblem ? <p className="chatpeek__problem" role="alert">{pinProblem}</p> : null}
        <Button full onClick={() => { onClose(); navigate(`/conversas/${item.id}`); }}>{t('Abrir conversa')}</Button>
        {onPrefsChanged ? (
          <Button full variant="secondary" disabled={pinning} onClick={() => void togglePin()}>
            <PinIcon />
            {item.pinned ? t('Desafixar conversa') : t('Fixar no topo')}
          </Button>
        ) : null}
        {item.other ? (
          <Button full variant="secondary" onClick={() => { onClose(); navigate(`/u/${encodeURIComponent(item.other!.username)}`); }}>
            {t('Ver perfil de {name}', { name: item.other.displayName })}
          </Button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
