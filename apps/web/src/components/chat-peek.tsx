import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../client.ts';
import { announceChatsChanged, previewOf } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import type { ChatView, ConversationItem } from '../lib/types.ts';
import { navigate } from '../router.tsx';
import { navigateFromLayer } from '../lib/use-history-layer.ts';
import { Avatar, Button, GroupAvatar, Loading, Notice } from './ui.tsx';
import { ArchiveIcon, BellOffIcon, CheckCircleIcon, EyeIcon, LogoutIcon, PinIcon, TrashIcon, UserIcon } from './icons.tsx';

const PEEK_MESSAGES = 15;
/** Nome da entrada no histórico do menu e da prévia (o "voltar" fecha a camada e fica na lista). */
export const CONV_LAYER = 'convLayer';

function nameOf(item: ConversationItem): string {
  return item.venue?.role === 'CUSTOMER' ? item.venue.name : item.other ? item.other.displayName : (item.name ?? t('Grupo'));
}

/**
 * O dedo que segurou a conversa ainda está na tela quando a camada aparece. Ao soltar, o navegador pode mandar um
 * toque para o fundo, que fechava a prévia na hora. Como nos apps nativos, o fundo só fecha num gesto novo.
 */
function useArmed() {
  const armed = useRef(false);
  useEffect(() => {
    const arm = () => {
      armed.current = true;
    };
    const opts = { capture: true, passive: true } as const;
    // Começa a contar só depois deste quadro: o "soltar" do toque longo ainda pode estar a caminho.
    const frame = window.requestAnimationFrame(() => {
      window.addEventListener('pointerdown', arm, opts);
      window.addEventListener('touchstart', arm, opts);
      window.addEventListener('keydown', arm, opts);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', arm, opts);
      window.removeEventListener('touchstart', arm, opts);
      window.removeEventListener('keydown', arm, opts);
    };
  }, []);
  return armed;
}

/**
 * Prévia da conversa (opção "Prévia" do menu ao segurar): as últimas mensagens sem marcar como lidas, com
 * "Abrir conversa". Toque fora ou "voltar" fecha e a lista continua onde estava.
 */
export function ChatPeek({ item, onClose }: { item: ConversationItem; onClose: () => void }) {
  const [view, setView] = useState<ChatView | undefined>();
  const [error, setError] = useState<string | undefined>();
  const armed = useArmed();
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    api.messages(item.id, { limit: PEEK_MESSAGES, peek: true }).then(
      (v) => alive && setView(v),
      (failure) => alive && setError(toApiError(failure).message),
    );
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [item.id, onClose]);

  // Abre já na mensagem mais nova, como a conversa.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body) body.scrollTop = body.scrollHeight;
  }, [view]);

  const name = nameOf(item);
  const messages = view?.messages.slice(-PEEK_MESSAGES) ?? [];
  return createPortal(
    <div className="chatpeek" role="dialog" aria-modal="true" aria-label={t('Prévia da conversa com {name}', { name })} onClick={(event) => event.target === event.currentTarget && armed.current && onClose()}>
      <div className="chatpeek__card">
        <div className="chatpeek__head">
          {item.other ? <Avatar profile={item.other} size={36} /> : <GroupAvatar name={name} size={36} imageUrl={item.imageUrl} />}
          <strong className="chatpeek__name">{name}</strong>
        </div>
        <div className="chatpeek__body" ref={bodyRef}>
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
        <Button full onClick={() => navigateFromLayer(CONV_LAYER, `/conversas/${item.id}`, navigate)}>{t('Abrir conversa')}</Button>
        <Button full variant="secondary" onClick={onClose}>{t('Fechar')}</Button>
      </div>
    </div>,
    document.body,
  );
}

const EDGE = 12;
const GAP = 8;

/**
 * Menu ao segurar uma conversa na lista (como no WhatsApp): a linha fica em destaque sobre o fundo escurecido e as
 * opções aparecem logo abaixo (ou acima, sem espaço): Prévia, Fixar, Silenciar, Marcar como lida, Arquivar, Ver
 * perfil e Apagar conversa / Sair do grupo.
 */
export function ChatRowMenu({ item, anchorId, onClose, onPeek, onRemove, onChanged }: { item: ConversationItem; anchorId: string; onClose: () => void; onPeek: () => void; onRemove: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [pos, setPos] = useState<{ top: number; left: number } | undefined>();
  const menuRef = useRef<HTMLDivElement>(null);
  const armed = useArmed();

  // Trava a rolagem enquanto o menu está aberto (senão a linha sai de baixo dele) e tira texto que o toque selecionou.
  useLayoutEffect(() => {
    window.getSelection()?.removeAllRanges();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  // A linha segurada aparece em destaque por cima do fundo escurecido: uma cópia dela, no mesmo lugar (a lista pode
  // estar numa coluna com camada própria no computador, e a linha de verdade não passaria por cima do fundo).
  const liftRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = document.getElementById(anchorId);
    const rect = row?.getBoundingClientRect();
    const lift = liftRef.current;
    if (row && rect && lift) {
      const copy = row.cloneNode(true) as HTMLElement;
      copy.removeAttribute('id');
      copy.removeAttribute('href');
      copy.setAttribute('aria-hidden', 'true');
      copy.tabIndex = -1;
      lift.replaceChildren(copy);
      Object.assign(lift.style, { top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    }
    const menuH = menuRef.current?.offsetHeight ?? 300;
    const menuW = menuRef.current?.offsetWidth ?? 240;
    const left = Math.min(Math.max(EDGE, (rect?.right ?? window.innerWidth) - menuW - EDGE), window.innerWidth - menuW - EDGE);
    let top = (rect?.bottom ?? window.innerHeight / 2) + GAP;
    if (top + menuH + EDGE > window.innerHeight) top = Math.max(EDGE, (rect?.top ?? window.innerHeight / 2) - GAP - menuH);
    setPos({ top, left: Math.max(EDGE, left) });
  }, [anchorId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
      onChanged();
      announceChatsChanged();
      onClose();
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setBusy(false);
    }
  }

  const leftGroup = item.type === 'GROUP' && item.left === true;
  const removeLabel = leftGroup ? t('Excluir conversa') : item.type === 'GROUP' ? t('Sair do grupo') : t('Apagar conversa');
  const entry = (key: string, label: string, icon: ReactNode, onClick: () => void, danger = false) => (
    <li key={key}>
      <button type="button" role="menuitem" className={`msgpop__item${danger ? ' msgpop__item--danger' : ''}`} disabled={busy} onClick={onClick}>
        <span>{label}</span>
        {icon}
      </button>
    </li>
  );

  return createPortal(
    <div className="msgpop convmenu" role="dialog" aria-modal="true" aria-label={t('Opções de {name}', { name: nameOf(item) })}>
      <div className="msgpop__scrim" onClick={() => armed.current && onClose()} />
      <div ref={liftRef} className="convmenu__lift" onClick={() => armed.current && onClose()} />
      <div ref={menuRef} className="msgpop__menu" style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        <ul role="menu">
          {entry('peek', t('Prévia'), <EyeIcon />, onPeek)}
          {item.unread > 0 ? entry('read', t('Marcar como lida'), <CheckCircleIcon />, () => void run(() => api.markRead(item.id))) : null}
          {item.archived ? null : entry('pin', item.pinned ? t('Desafixar conversa') : t('Fixar no topo'), <PinIcon />, () => void run(() => api.setChatPrefs(item.id, { pinned: !item.pinned })))}
          {entry('mute', item.muted ? t('Reativar avisos') : t('Silenciar avisos'), <BellOffIcon />, () => void run(() => api.setChatPrefs(item.id, { muted: !item.muted })))}
          {entry('archive', item.archived ? t('Desarquivar') : t('Arquivar'), <ArchiveIcon />, () => void run(() => api.setChatPrefs(item.id, { archived: !item.archived })))}
          {item.other ? entry('profile', t('Ver perfil'), <UserIcon />, () => navigateFromLayer(CONV_LAYER, `/u/${encodeURIComponent(item.other!.username)}`, navigate)) : null}
          {entry('remove', removeLabel, leftGroup || item.type !== 'GROUP' ? <TrashIcon /> : <LogoutIcon />, onRemove, true)}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
