import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EndGlow } from '../components/end-glow.tsx';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, FormEvent, MouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ChatHead } from '../components/chat-head.tsx';
import { Avatar, Button, Confirm, EmptyState, ErrorState, GroupAvatar, Loading, Notice, PageHead } from '../components/ui.tsx';
import { VOICE_CANCEL_DX, VOICE_LOCK_DY, VoiceBubble, VoiceRecorderBar } from '../components/voice.tsx';
import type { VoiceControl } from '../components/voice.tsx';
import { haptic } from '../lib/haptics.ts';
import { useFlip } from '../lib/flip.ts';
import { NewConversationSheet } from '../components/new-conversation.tsx';
import { AutoFab } from '../components/auto-fab.tsx';
import { ArchiveIcon, UsersIcon, ArrowUpIcon, BellOffIcon, CameraIcon, ChatIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, CopyIcon, EditIcon, HeartIcon, PlayIcon, ReplyIcon, TrashIcon, MicIcon, MoreIcon, PhotoIcon, PinIcon, PlusIcon, SearchIcon, XIcon } from '../components/icons.tsx';
import { MediaBubble, ReplyThumb, galleryOf } from '../components/chat-media.tsx';
import { ImageEditor } from '../components/image-editor.tsx';
import { canEditImage } from '../lib/image-edit.ts';
import { FileBubble } from '../components/chat-file.tsx';
import { LinkedText } from '../components/linked-text.tsx';
import { applyMentionAt, filterMentionCandidates, mentionQueryBefore } from '../lib/mentions.ts';
import { useOptionalUser } from '../auth.tsx';
import { MatchPin } from '../components/match-pin.tsx';
import { CHAT_FILE_ACCEPT, documentType, fileProblem } from '../lib/chat-file.ts';
import { MessagePopup, ReactionSummary, ReactionsSheet, hasActions } from '../components/message-actions.tsx';
import { Sheet } from '../components/agenda.tsx';
import { CONV_LAYER, ChatPeek, ChatRowMenu } from '../components/chat-peek.tsx';
import { useHistoryLayer } from '../lib/use-history-layer.ts';
import { ChatAlertsBanner, ChatAlertsButton } from '../components/chat-alerts.tsx';
import { lookingAtApp } from '../lib/chat-alerts.ts';
import { pastedImages } from '../lib/chat-paste.ts';
import { useLongPress } from '../components/tile-press.tsx';
import { SwipeRow, useTimeReveal } from '../components/swipe-reply.tsx';
import { useChatBackground } from '../lib/chat-bg.ts';
import { chatColorStyle } from '../lib/chat-color.ts';
import { readDraft, saveDraft } from '../lib/chat-draft.ts';
import { ChatPrefsSheet } from '../components/chat-prefs.tsx';
import { PollLine } from '../components/date-poll-strip.tsx';
import { MeetupBubble } from '../components/meetup.tsx';
import { EventBubble } from '../components/share-event.tsx';
import { RaceLine } from '../components/event-race.tsx';
import { ProfileBubble } from '../components/profile-bubble.tsx';
import { VenueBubble } from '../components/venue-bubble.tsx';
import { peopleLabel } from '../lib/meetup.ts';
import { PlaceMapSheet, SuggestionBubble, SuggestionsSheet } from '../components/suggestions.tsx';
import { api, outbox } from '../client.ts';
import { isNetworkFailure } from '../lib/outbox.ts';
import type { FlushResult, NewOutboxJob } from '../lib/outbox.ts';
import { OutboxBar, useQueued } from '../components/outbox-bar.tsx';
import { OUTBOX_EVENT } from '../components/outbox-flusher.tsx';
import { videoTooLongProblem } from '../lib/video-prepare.ts';
import { readVideoSeconds } from '../lib/media-file.ts';
import { useAsync, useLiveRefresh, usePolling, useShared, useTitle } from '../hooks.ts';
import { minuteOf } from '../lib/stable.ts';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { useWideDesktop } from '../lib/use-desktop.ts';
import type { ConversationTab } from '../lib/chat.ts';
import { allDeletable, announceChatsChanged, breakLabel, copyText, dayPillLabel, firstUnreadId, filterConversations, formatClock, inConversationTab, unreadInTab, groupAlbums, isDoubleTap, LONG_PRESS_MS, listTimeLabel, mergeMessages, mergeStableMessages, previewOf, replyPreview, runPositions, seenLabel, timeBreak } from '../lib/chat.ts';
import type { RunPosition } from '../lib/chat.ts';
import { CHAT_VIDEO_MAX_BYTES, mediaKind, mediaProblem, prepareImage, typingLabel } from '../lib/chat-media.ts';
import { prepareVideoUpload, withMediaType } from '../lib/media-file.ts';
import { canCompressVideo, prepareProgressText } from '../lib/video-prepare.ts';
import { ApiError, toApiError } from '../lib/errors.ts';
import { safeImage } from '../lib/explore.ts';
import { CommentGifView, CommentTools, GifImage } from '../components/comment-tools.tsx';
import type { ChatMessage, CommentGif, ConversationItem, MessageStory, PublicProfile } from '../lib/types.ts';
import { StoryViewer } from '../components/event-story.tsx';
import { Link, navigate } from '../router.tsx';
import { useSwipeTabs } from '../components/swipe-tabs.ts';
import { SwipeToDelete } from '../components/swipe-delete.tsx';
import { t } from '../lib/i18n/index.ts';

export const MESSAGE_MAX = 2000;

// ---------- Lista ----------

const UNDO_MS = 6000;

/** Quando a última conversa foi fechada: a lista entra "voltando" (da esquerda) se acabou de sair de um chat. */
let chatLeftAt = 0;
const BACK_WINDOW_MS = 1500;

/** A aba escolhida (Todas, Individuais, Grupos) fica lembrada enquanto o app está aberto, para voltar do chat nela. */
const CONV_TAB_KEY = 'askout:conv-tab';
const CONV_TABS: readonly ConversationTab[] = ['all', 'direct', 'group'];
function readConvTab(): ConversationTab {
  try {
    const saved = sessionStorage.getItem(CONV_TAB_KEY);
    return saved === 'direct' || saved === 'group' ? saved : 'all';
  } catch {
    return 'all';
  }
}

export function ConversationsScreen({ activeId, split = false, archived = false }: { activeId?: string; split?: boolean; /** Tela "Arquivadas": só as conversas que você arquivou. */ archived?: boolean } = {}) {
  // Lado a lado com o chat (computador): quem dá o título da aba é a conversa aberta.
  useTitle(split && activeId ? undefined : archived ? t('Arquivadas') : t('Conversas'));
  const [cameBack] = useState(() => Date.now() - chatLeftAt < BACK_WINDOW_MS);
  const list = useAsync(() => api.conversations(), []);
  // Convites para grupos de amigos ainda sem resposta (o atalho "Grupos de amigos" mostra quantos). Falha aqui não atrapalha a lista.
  const communities = useAsync(() => api.communities().catch(() => ({ items: [], invites: [] })), []);
  const groupInvites = communities.data?.invites.length ?? 0;
  useLiveRefresh(list.reload, 5_000);
  useEffect(() => {
    if (list.data) announceChatsChanged();
  }, [list.data]);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<ConversationTab>(readConvTab);
  function chooseTab(next: ConversationTab) {
    setTab(next);
    try {
      sessionStorage.setItem(CONV_TAB_KEY, next);
    } catch {
      // Sem armazenamento (aba anônima etc.): a aba só não fica lembrada.
    }
  }
  const [prefsFor, setPrefsFor] = useState<ConversationItem | undefined>();
  const now = new Date();
  // Deslizar a lista para o lado troca entre Todas, Individuais e Grupos.
  const swipeTabs = useSwipeTabs(CONV_TABS, tab, chooseTab);
  // Deslizar uma conversa para a esquerda mostra Arquivar (Desarquivar na tela de arquivadas). Uma aberta por vez.
  const [swipedId, setSwipedId] = useState<string | undefined>();
  const [archiveError, setArchiveError] = useState<string | undefined>();
  // Conversa que recebeu mensagem sobe deslizando até o topo, em vez de a lista pular.
  const convList = useRef<HTMLUListElement>(null);
  useFlip(convList, (list.data?.items ?? []).map((c) => c.id).join(','));
  async function toggleArchive(item: ConversationItem) {
    setSwipedId(undefined);
    setArchiveError(undefined);
    try {
      await api.setChatPrefs(item.id, { archived: item.archived !== true });
      announceChatsChanged();
      list.reload();
    } catch (failure) {
      setArchiveError(toApiError(failure).message);
    }
  }

  // O botão + fica fora do PullRefresh e da lista: os dois ganham `transform` (o puxar e a animação de volta),
  // e um `position: fixed` dentro de um elemento com transform passa a andar junto com ele.
  const fab = (
    <>
      <AutoFab label={t('Nova conversa')} className={split ? 'fab--split' : undefined} onClick={() => setCreating(true)} />
      {creating ? <NewConversationSheet onClose={() => setCreating(false)} /> : null}
    </>
  );

  if (list.loading && !list.data) {
    return (
      <>
        <ConversationsSkeleton />
        {fab}
      </>
    );
  }
  if (list.error && !list.data) return <ErrorState message={list.error.message} onRetry={list.reload} />;
  const all = list.data?.items ?? [];
  // Arquivadas ficam fora da lista principal (numa linha "Arquivadas" no topo); buscando, aparecem junto, como no WhatsApp.
  const archivedItems = all.filter((c) => c.archived === true);
  const searchingNow = query.trim() !== '';
  const items = archived ? archivedItems : searchingNow ? all : all.filter((c) => c.archived !== true);
  const archivedUnread = archivedItems.filter((c) => c.unread > 0 && !c.muted).length;
  const requestCount = archived ? 0 : (list.data?.requestCount ?? 0);
  const requestUnread = list.data?.requestUnread ?? 0;
  const shown = filterConversations(items, query).filter((c) => inConversationTab(c, tab));
  const tabs: { id: ConversationTab; label: string }[] = [
    { id: 'all', label: t('Todas') },
    { id: 'direct', label: t('Individuais') },
    { id: 'group', label: t('Grupos') },
  ];
  const searching = query.trim() !== '';

  return (
    <>
    {archived ? null : fab}
    {/* Lado a lado com o chat, a lista rola numa coluna própria: a luz do fim vale na tela cheia. */}
    {split ? null : <EndGlow />}
    <PullRefresh
      onRefresh={async () => {
        list.reload();
        await new Promise((resolve) => setTimeout(resolve, 700));
      }}
    >
    <div className={`convscreen${cameBack ? ' convscreen--back' : ''}`}>
      {archived ? <PageHead title={t('Arquivadas')} back="/conversas" /> : <PageHead title={t('Conversas')} action={<ChatAlertsButton />} />}
      {archived ? <p className="muted convrequests__help">{t('Conversas arquivadas ficam aqui, só para você. Mensagem nova não tira a conversa daqui.')}</p> : null}
      {archived ? null : <ChatAlertsBanner />}
      {archived ? null : (
      <Link to="/grupos" className={`convrequests groupslink${groupInvites > 0 ? ' convrequests--unread' : ''}`}>
        <span className="convrequests__icon" aria-hidden="true">
          <UsersIcon />
        </span>
        <span className="convrequests__text">
          <strong>{t('Grupos de amigos')}</strong>
          <span>{groupInvites > 0 ? (groupInvites === 1 ? t('1 convite para um grupo') : t('{count} convites para grupos', { count: groupInvites })) : t('Seus grupos, convites e eventos de cada grupo')}</span>
        </span>
        {groupInvites > 0 ? <span className="convrow__count">{groupInvites > 9 ? '9+' : groupInvites}</span> : null}
      </Link>
      )}
      {requestCount > 0 ? (
        <Link to="/conversas/solicitacoes" className={`convrequests${requestUnread > 0 ? ' convrequests--unread' : ''}`}>
          <span className="convrequests__icon" aria-hidden="true">
            <ChatIcon />
          </span>
          <span className="convrequests__text">
            <strong>{t('Solicitações de mensagem')}</strong>
            <span>{requestCount === 1 ? t('1 pessoa que você não segue quer conversar') : t('{count} pessoas que você não segue querem conversar', { count: requestCount })}</span>
          </span>
          {requestUnread > 0 ? (
            <span className="convrow__count" aria-label={requestUnread === 1 ? t('1 não lida') : t('{count} não lidas', { count: requestUnread })}>
              {requestUnread > 9 ? '9+' : requestUnread}
            </span>
          ) : null}
        </Link>
      ) : null}
      {archived && items.length === 0 ? (
        <EmptyState title={t('Nenhuma conversa arquivada')} icon={<ArchiveIcon />}>
          {t('Segure uma conversa na lista e toque em Arquivar para guardá-la aqui.')}
        </EmptyState>
      ) : all.length === 0 ? (
        <EmptyState
          title={t('Nenhuma conversa ainda')}
          action={
            <Link to="/now" className="btn btn--primary">
              {t('Ver quem está no NOW')}
            </Link>
          }
        >
          {t('Quando um convite do NOW for aceito, a conversa com a pessoa abre aqui. Você também pode escrever para qualquer amigo pelo perfil dele ou criar um encontro a partir de um evento.')}
        </EmptyState>
      ) : (
        <>
          <div className="search search--convs" role="search">
            <span className="search__icon" aria-hidden="true">
              <SearchIcon />
            </span>
            <label className="visually-hidden" htmlFor="busca-conversas">
              {t('Buscar nas conversas')}
            </label>
            <input id="busca-conversas" className="search__input search__input--icon" type="search" placeholder={t('Buscar nas conversas')} value={query} maxLength={60} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="segtabs segtabs--fill convtabs" role="tablist" aria-label={t('Tipos de conversa')}>
            {tabs.map((x) => {
              const unread = unreadInTab(items, x.id);
              return (
                <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className="segtabs__tab" onClick={() => chooseTab(x.id)}>
                  {x.label}
                  {unread > 0 ? (
                    <span className="segtabs__n" aria-label={unread === 1 ? t('1 conversa não lida') : t('{count} conversas não lidas', { count: unread })}>
                      {unread > 99 ? '99+' : unread}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="convtabs__panel" {...swipeTabs}>
          {!archived && !searching && archivedItems.length > 0 ? (
            <Link to="/conversas/arquivadas" className="convarchived">
              <span className="convarchived__icon" aria-hidden="true">
                <ArchiveIcon />
              </span>
              <span className="convarchived__label">{t('Arquivadas')}</span>
              <span className="convarchived__n" aria-label={archivedUnread > 0 ? (archivedUnread === 1 ? t('1 conversa não lida') : t('{count} conversas não lidas', { count: archivedUnread })) : undefined}>
                {archivedUnread > 0 ? archivedUnread : archivedItems.length}
              </span>
            </Link>
          ) : null}
          {shown.length === 0 && !searching && tab !== 'all' ? (
            <EmptyState title={tab === 'group' ? t('Nenhum grupo ainda') : t('Nenhuma conversa individual ainda')}>
              {tab === 'group' ? t('Toque em Nova conversa para criar um grupo com seus amigos.') : t('Escreva para um amigo pelo perfil dele ou toque em Nova conversa.')}
            </EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState title={searching ? t('Nada encontrado para "{trim}"', { trim: query.trim() }) : t('Nenhuma conversa encontrada')}>
              {t('Procure pelo nome da pessoa ou do grupo, pelo @usuário ou por um trecho da última mensagem.')}
              {searching ? (
                <>
                  {' '}
                  <button type="button" className="linkbtn" onClick={() => setQuery('')}>
                    {t('Limpar busca')}
                  </button>
                </>
              ) : null}
            </EmptyState>
          ) : (
            <>
            {archiveError ? <Notice tone="error">{archiveError}</Notice> : null}
            <ul className="list convlist" ref={convList}>
              {shown.map((c) => (
                <li key={c.id} className="convitem" data-flip={c.id}>
                  <SwipeToDelete
                    open={swipedId === c.id}
                    onOpenChange={(o) => setSwipedId(o ? c.id : undefined)}
                    onDelete={() => void toggleArchive(c)}
                    label={c.archived === true ? t('Desarquivar') : t('Arquivar')}
                    icon={<ArchiveIcon />}
                    tone="neutral"
                  >
                  <PeekLink item={c} onPrefsChanged={() => list.reload()} to={`/conversas/${c.id}`} className={`convrow${c.unread > 0 ? ' convrow--unread' : ''}${c.id === activeId ? ' convrow--active' : ''}`} aria-current={c.id === activeId ? 'page' : undefined}>
                    {c.venue?.role === 'CUSTOMER' ? <GroupAvatar name={c.venue.name} size={48} imageUrl={safeImage(c.venue.logoUrl)} /> : c.other ? <Avatar profile={c.other} size={48} /> : <GroupAvatar name={c.name ?? t('Grupo')} size={48} imageUrl={c.imageUrl} />}
                    <span className="convrow__body">
                      <span className="convrow__top">
                        <span className="convrow__name">
                          {c.venue?.role === 'CUSTOMER' ? c.venue.name : c.other ? c.other.displayName : (c.name ?? 'Grupo')}
                          {c.venue?.role === 'OWNER' ? <span className="convrow__via"> · {c.venue.name}</span> : null}
                        </span>
                        {c.pinned && !searching ? (
                          <span className="convrow__flag" title={t('Fixada no topo')}>
                            <PinIcon />
                            <span className="visually-hidden">{t('Fixada no topo')}</span>
                          </span>
                        ) : null}
                        {c.muted ? (
                          <span className="convrow__flag" title={t('Avisos silenciados')}>
                            <BellOffIcon />
                            <span className="visually-hidden">{t('Avisos silenciados')}</span>
                          </span>
                        ) : null}
                        {c.lastMessage ? <span className="convrow__time">{listTimeLabel(c.lastMessage.createdAt, now)}</span> : null}
                      </span>
                      <span className="convrow__preview">{previewOf(c.lastMessage)}</span>
                    </span>
                    {c.unread > 0 ? (
                      <span key={c.unread} className={`convrow__count${c.muted ? ' convrow__count--muted' : ''}`} aria-label={c.unread === 1 ? t('1 não lida') : t('{count} não lidas', { count: c.unread })}>
                        {c.unread > 9 ? '9+' : c.unread}
                      </span>
                    ) : null}
                  </PeekLink>
                  <button type="button" className="iconbtn convitem__more" aria-label={t('Opções de {name}', { name: c.other ? c.other.displayName : (c.name ?? t('Grupo')) })} onClick={() => setPrefsFor(c)}>
                    <MoreIcon />
                  </button>
                  </SwipeToDelete>
                </li>
              ))}
            </ul>
            </>
          )}
          </div>
        </>
      )}
      {prefsFor ? (
        <ChatPrefsSheet
          conversationId={prefsFor.id}
          title={prefsFor.other ? prefsFor.other.displayName : (prefsFor.name ?? t('Grupo'))}
          pinned={prefsFor.pinned}
          muted={prefsFor.muted}
          archived={prefsFor.archived === true}
          onClose={() => setPrefsFor(undefined)}
          onChanged={() => list.reload()}
          remove={{ group: prefsFor.type === 'GROUP', community: prefsFor.community === true, left: prefsFor.left === true, onRemoved: () => list.reload() }}
        />
      ) : null}
    </div>
    </PullRefresh>
    </>
  );
}

/**
 * Solicitações de mensagem: conversas começadas por quem você não segue (como no Instagram). Abrir a conversa não
 * avisa a pessoa; lá dentro você aceita, recusa ou bloqueia.
 */
export function MessageRequestsScreen() {
  useTitle(t('Solicitações de mensagem'));
  const list = useAsync(() => api.messageRequests(), []);
  useLiveRefresh(list.reload, 10_000);
  const now = new Date();
  if (list.loading && !list.data) {
    return (
      <div className="convscreen">
        <PageHead title={t('Solicitações de mensagem')} back="/conversas" />
        <p className="muted convrequests__help">{t('Mensagens de quem você não segue. A pessoa só fica sabendo que você viu se você aceitar.')}</p>
        <Loading />
      </div>
    );
  }
  if (list.error && !list.data) return <ErrorState message={list.error.message} onRetry={list.reload} />;
  const items = list.data?.items ?? [];
  return (
    <div className="convscreen">
      <PageHead title={t('Solicitações de mensagem')} back="/conversas" />
      {items.length === 0 ? (
        <EmptyState title={t('Nenhuma solicitação')} icon={<ChatIcon />}>{t('Mensagens de quem você não segue. A pessoa só fica sabendo que você viu se você aceitar.')}</EmptyState>
      ) : (
        <>
        <p className="muted convrequests__help">{t('Mensagens de quem você não segue. A pessoa só fica sabendo que você viu se você aceitar.')}</p>
        <ul className="list convlist">
          {items.map((c) => (
            <li key={c.id} className="convitem">
              <Link to={`/conversas/${c.id}`} className={`convrow${c.unread > 0 ? ' convrow--unread' : ''}`}>
                {c.other ? <Avatar profile={c.other} size={48} /> : null}
                <span className="convrow__body">
                  <span className="convrow__top">
                    <span className="convrow__name">{c.other?.displayName ?? ''}</span>
                    {c.lastMessage ? <span className="convrow__time">{listTimeLabel(c.lastMessage.createdAt, now)}</span> : null}
                  </span>
                  <span className="convrow__preview">{previewOf(c.lastMessage)}</span>
                </span>
                {c.unread > 0 ? (
                  <span className="convrow__count" aria-label={c.unread === 1 ? t('1 não lida') : t('{count} não lidas', { count: c.unread })}>
                    {c.unread > 9 ? '9+' : c.unread}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
    </div>
  );
}

/** Barra no lugar da caixa de texto quando a conversa é uma solicitação recebida: aceitar, recusar ou bloquear. */
function MessageRequestBar({ conversationId, other, onAccepted }: { conversationId: string; other: PublicProfile; onAccepted: () => void }) {
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  async function attempt(action: () => Promise<unknown>, after: () => void) {
    setProblem(undefined);
    try {
      await action();
      announceChatsChanged();
      after();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    }
  }

  async function block() {
    setBlocking(true);
    await attempt(
      async () => {
        await api.declineMessageRequest(conversationId);
        await api.block(other.userId);
      },
      () => navigate('/conversas/solicitacoes', { replace: true }),
    );
    setBlocking(false);
  }

  return (
    <div className="chat__request" role="group" aria-label={t('Solicitação de mensagem')}>
      <p className="chat__requesttext">
        <strong>{t('{name} quer mandar mensagem para você', { name: other.displayName })}</strong>
        <span>{t('Você não segue @{username}. A pessoa só fica sabendo que você viu se você aceitar. Recusar não avisa ninguém.', { username: other.username })}</span>
      </p>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {confirmBlock ? (
        <Confirm
          question={t('Bloquear @{username}? A pessoa não consegue mais mandar mensagem nem ver seu perfil.', { username: other.username })}
          confirmLabel={t('Bloquear')}
          danger
          busy={blocking}
          onConfirm={() => void block()}
          onCancel={() => setConfirmBlock(false)}
        />
      ) : (
        <div className="chat__requestactions">
          <Button variant="secondary" small onClick={() => setConfirmBlock(true)}>
            {t('Bloquear')}
          </Button>
          <Button variant="secondary" small onClick={() => attempt(() => api.declineMessageRequest(conversationId), () => navigate('/conversas/solicitacoes', { replace: true }))}>
            {t('Recusar')}
          </Button>
          <Button small onClick={() => attempt(() => api.acceptMessageRequest(conversationId), onAccepted)}>
            {t('Aceitar')}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * Rota das conversas. No celular é uma tela por vez (lista ou chat); no computador largo, a lista fica à esquerda
 * e a conversa aberta à direita, como nos apps de mensagem de desktop.
 */
export function ConversationsRoute({ conversationId }: { conversationId?: string }) {
  const wide = useWideDesktop();
  if (!wide) return conversationId ? <ChatScreen key={conversationId} conversationId={conversationId} /> : <ConversationsScreen />;
  return (
    <div className="convsplit">
      <div className="convsplit__list">
        <ConversationsScreen split activeId={conversationId} />
      </div>
      <section className="convsplit__chat" aria-label={t('Conversa')}>
        {conversationId ? (
          <ChatScreen key={conversationId} conversationId={conversationId} />
        ) : (
          <div className="convsplit__empty">
            <span className="convsplit__icon" aria-hidden="true">
              <ChatIcon />
            </span>
            <h2 className="convsplit__title">{t('Suas conversas')}</h2>
            <p className="muted">{t('Escolha uma conversa na lista para abrir aqui, ou comece uma nova.')}</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** Larguras do nome e da prévia de cada linha falsa, para não parecer uma grade igual. */
const SKELETON_ROWS: Array<[name: number, preview: number]> = [
  [46, 78],
  [34, 62],
  [52, 70],
  [40, 56],
  [30, 74],
  [44, 64],
];

/**
 * Enquanto a lista carrega: o mesmo cabeçalho, a mesma busca e as mesmas linhas (avatar, nome, hora, prévia e o
 * botão de opções), usando as classes reais, para nada pular de lugar quando as conversas chegam.
 */
function ConversationsSkeleton() {
  return (
    <div className="convscreen" role="status" aria-live="polite">
      <PageHead title={t('Conversas')} />
      <span className="visually-hidden">{t('Carregando conversas…')}</span>
      <div aria-hidden="true">
        <div className="search search--convs">
          <span className="convskel convskel--search" />
        </div>
        <ul className="list convlist">
          {SKELETON_ROWS.map(([name, preview], i) => (
            <li key={i} className="convitem">
              <span className="convrow">
                <span className="convskel convskel--avatar" />
                <span className="convrow__body">
                  <span className="convrow__top">
                    <span className="convrow__name">
                      <span className="convskel convskel--text" style={{ width: `${name * 2.4}px` }} />
                    </span>
                    <span className="convrow__time">
                      <span className="convskel convskel--text convskel--time" />
                    </span>
                  </span>
                  <span className="convrow__preview">
                    <span className="convskel convskel--text" style={{ width: `${preview}%` }} />
                  </span>
                </span>
              </span>
              <span className="iconbtn convitem__more" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------- Conversa ----------

/** Balões falsos do esqueleto do chat: de quem é, a largura (em %) e quantas linhas de texto. */
const CHAT_SKELETON: Array<{ mine: boolean; width: number; lines?: number; pos: RunPosition }> = [
  { mine: false, width: 58, pos: 'first' },
  { mine: false, width: 72, lines: 2, pos: 'last' },
  { mine: true, width: 44, pos: 'first' },
  { mine: true, width: 64, lines: 2, pos: 'last' },
  { mine: false, width: 36, pos: 'single' },
  { mine: true, width: 52, pos: 'single' },
  { mine: false, width: 66, lines: 2, pos: 'first' },
  { mine: false, width: 40, pos: 'last' },
];

/**
 * Enquanto a conversa carrega: o mesmo topo (voltar, foto, nome e opções), balões dos dois lados encostados embaixo
 * (a conversa abre no fim) e a caixa de mensagem, com as classes reais para nada pular quando as mensagens chegam.
 * Antes aparecia o esqueleto genérico de lista (linhas com foto e texto), que não tem nada a ver com um chat.
 */
function ChatSkeleton() {
  return (
    <div className="chat chat--enter chat--pinned chatskel" role="status" aria-live="polite">
      <span className="visually-hidden">{t('Carregando conversa…')}</span>
      <header className="chathead">
        <Link to="/conversas" className="pagehead__back" aria-label={t('Voltar')}>
          <ChevronLeftIcon />
        </Link>
        <span className="chathead__who" aria-hidden="true">
          <span className="convskel chatskel__avatar" />
          <span className="chathead__text">
            <span className="chathead__name">
              <span className="convskel convskel--text chatskel__name" />
            </span>
            <span className="chathead__sub">
              <span className="convskel convskel--text chatskel__sub" />
            </span>
          </span>
        </span>
        <span className="iconbtn chathead__more" aria-hidden="true" />
      </header>
      <div className="chat__thread chatskel__thread" aria-hidden="true">
        {CHAT_SKELETON.map((b, i) => (
          <div key={i} className={`msg${b.mine ? ' msg--mine' : ''} msg--run-${b.pos}${b.pos === 'first' || b.pos === 'single' ? ' chatskel__runstart' : ''}`}>
            {!b.mine ? <span className="msg__face">{b.pos === 'last' || b.pos === 'single' ? <span className="convskel chatskel__face" /> : null}</span> : null}
            <span className={`bubble chatskel__bubble${b.mine ? ' chatskel__bubble--mine' : ''}`} style={{ width: `${b.width}%` }}>
              {Array.from({ length: b.lines ?? 1 }, (_, l) => (
                <span key={l} className="convskel convskel--text chatskel__line" style={l > 0 ? { width: '60%' } : undefined} />
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="chat__dock" aria-hidden="true">
        <div className="composer">
          <span className="convskel chatskel__pill" />
        </div>
      </div>
    </div>
  );
}

const POLL_MS = 5_000;

/**
 * Pedaço da tela que só redesenha quando um dos `deps` muda. A lista de mensagens fica dentro dele: digitar no campo
 * (uma renderização por letra) não redesenha mais todas as bolhas, o que deixava o chat lento em conversa longa.
 */
const Frozen = memo(
  function Frozen({ render }: { render: () => ReactNode; deps: readonly unknown[] }) {
    return <>{render()}</>;
  },
  (a, b) => a.deps.length === b.deps.length && a.deps.every((d, i) => Object.is(d, b.deps[i])),
);
/** Quantas fotos ou vídeos dá para mandar de uma vez. */
const STAGED_MAX = 10;

interface StagedMedia {
  id: string;
  file: File;
  kind: 'IMAGE' | 'VIDEO';
  url: string;
}

/**
 * Story respondido, em cima da resposta, só enquanto ainda está no ar (quando acaba, some da conversa).
 * Tocar abre o story. Quem recebeu a resposta vê a miniatura grande, centralizada; quem respondeu vê uma faixa
 * compacta, "Você respondeu ao story de @fulana", com a miniatura pequena ao lado.
 */
function StoryAttachment({ story, mine }: { story: MessageStory; mine: boolean }) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  if (failed) return null;
  const src = api.storyMediaUrl(story.id);
  const thumb =
    story.kind === 'VIDEO' ? (
      <video src={src} muted playsInline preload="metadata" onError={() => setFailed(true)} />
    ) : (
      <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />
    );
  const label = mine ? t('Você respondeu ao flash de @{username}', { username: story.author.username }) : t('Respondeu ao seu flash');
  return (
    <>
      <button
        type="button"
        className={`bubble__story${mine ? ' bubble__story--sent' : ''}`}
        aria-label={t('{label}. Abrir o flash', { label })}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <span className="bubble__storythumb">{thumb}</span>
        <span className="bubble__storylabel">{label}</span>
      </button>
      {open
        ? createPortal(
        <StoryViewer
          groups={[{ author: story.author, mine: !mine, items: [{ id: story.id, kind: story.kind, caption: story.caption, captionY: story.captionY, createdAt: story.createdAt, expiresAt: story.expiresAt, canDelete: false, ...(story.overlays ? { overlays: story.overlays } : {}) }] }]}
          start={{ group: 0, item: 0 }}
          onClose={() => setOpen(false)}
          onChanged={() => setOpen(false)}
        />,
          document.body,
        )
        : null}
    </>
  );
}

export function ChatScreen({ conversationId }: { conversationId: string }) {
  useEffect(() => () => void (chatLeftAt = Date.now()), []);
  // Conversa ativa, como no WhatsApp Web: só marca como lida com a aba à vista e em foco. Com a aba escondida ou em
  // segundo plano a conversa continua atualizando, mas as mensagens novas ficam não lidas (contam na aba e avisam);
  // ao voltar (foco/visibilidade recarregam a conversa), aí sim marca.
  const loaded = useAsync(() => api.messages(conversationId, { peek: !lookingAtApp() }), [conversationId]);
  useLiveRefresh(loaded.reload, POLL_MS);
  // Cada recarga (a cada 5 s) traz objetos novos: reaproveita os que vieram iguais, para a conversa não redesenhar inteira.
  const view = { ...loaded, data: useShared(loaded.data) };
  const flash = useAsync(() => api.flashInvites(), [conversationId]);
  usePolling(flash.reload, 10_000);
  const flashData = useShared(flash.data);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [older, setOlder] = useState<{ hasMore: boolean; loading: boolean }>({ hasMore: false, loading: false });
  const [draft, setDraft] = useState(() => readDraft(conversationId));
  const [sending, setSending] = useState(false);
  /** Conta os envios: a cada um, a bandeja de emojis do campo fecha. */
  const [sentCount, setSentCount] = useState(0);
  /** Gravando áudio: `hold` enquanto segura o microfone, `locked` gravando sem segurar (travou ou clicou). */
  const [recording, setRecording] = useState<false | 'hold' | 'locked'>(false);
  const voiceControl = useRef<VoiceControl | undefined>(undefined);
  const [voiceSlide, setVoiceSlide] = useState({ dx: 0, dy: 0 });
  const [micHint, setMicHint] = useState(false);
  const lastTouchAt = useRef(0);
  useEffect(() => {
    if (!micHint) return undefined;
    const timer = window.setTimeout(() => setMicHint(false), 2200);
    return () => window.clearTimeout(timer);
  }, [micHint]);

  /**
   * Segurar o microfone grava (como no WhatsApp): soltar envia, arrastar para a esquerda cancela e para cima trava.
   * Toque rápido só mostra a dica. Com mouse, o clique grava no modo travado (onClick).
   */
  function holdMic(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.pointerType === 'mouse' || recording) return;
    e.preventDefault();
    lastTouchAt.current = Date.now();
    const start = { x: e.clientX, y: e.clientY, at: Date.now(), id: e.pointerId };
    setProblem(undefined);
    setMicHint(false);
    setVoiceSlide({ dx: 0, dy: 0 });
    setRecording('hold');
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== start.id) return;
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      setVoiceSlide({ dx, dy });
      if (dx < VOICE_CANCEL_DX) {
        stop();
        haptic('tap');
        voiceControl.current?.finish(false);
      } else if (dy < VOICE_LOCK_DY) {
        stop();
        haptic('tick');
        setRecording('locked');
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== start.id) return;
      stop();
      lastTouchAt.current = Date.now();
      // Toque rápido: não grava nada, só ensina o gesto.
      if (Date.now() - start.at < 350) {
        voiceControl.current?.finish(false);
        setRecording(false);
        setMicHint(true);
        return;
      }
      voiceControl.current?.finish(true);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== start.id) return;
      stop();
      voiceControl.current?.finish(false);
      setRecording(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }
  const [problem, setProblem] = useState<string | undefined>();
  // Mapa dos locais entre vocês, aberto dentro do chat. `search` já abre a busca de outro lugar (vindo da página do NOW).
  /** Mapa em modal: você, o amigo e o local (`place` vazio = o local combinado). */
  const [mapFor, setMapFor] = useState<{ place?: { name: string; lat: number; lng: number } } | undefined>();
  const [suggesting, setSuggesting] = useState<'suggest' | 'search' | undefined>(() => {
    const ask = new URLSearchParams(window.location.search).get('sugerir');
    return ask === 'outro' ? 'search' : ask !== null ? 'suggest' : undefined;
  });
  useEffect(() => {
    // O pedido vem na URL só uma vez: tira para que voltar ou recarregar não abra o mapa de novo.
    if (!new URLSearchParams(window.location.search).has('sugerir')) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);
  const [replyTo, setReplyTo] = useState<ChatMessage | undefined>();
  const background = useChatBackground(conversationId);
  /** Cor escolhida agora há pouco: aparece na hora, antes de a conversa recarregar do servidor. */
  const [pickedColor, setPickedColor] = useState<string | null | undefined>();
  const [actionsFor, setActionsFor] = useState<ChatMessage | undefined>();
  const [reactionsFor, setReactionsFor] = useState<ChatMessage | undefined>();
  const [burst, setBurst] = useState<string | undefined>();
  const lastTap = useRef<{ id: string; at: number; x: number; y: number } | undefined>(undefined);
  const threadRef = useRef<HTMLDivElement>(null);
  const reveal = useTimeReveal(threadRef);
  const [uploading, setUploading] = useState(false);
  /** Otimizando um vídeo antes de enviar (0 a 1). */
  const [prep, setPrep] = useState<number | undefined>();
  const [selected, setSelected] = useState<string[] | undefined>();
  const [deleting, setDeleting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string[] | undefined>();
  const deleteTimer = useRef<number | undefined>(undefined);
  const deleteIds = useRef<string[] | undefined>(undefined);
  const galleryRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** Onde está o cursor no campo (nulo sem foco): a @menção em andamento é a que vem logo antes dele. */
  const [caret, setCaret] = useState<number | null>(null);
  /** Sugestão de @menção destacada (setas do teclado) e o texto em que a lista foi fechada com Esc. */
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState<string | undefined>();
  const me = useOptionalUser();
  const cameraRef = useRef<HTMLInputElement>(null);
  const [staged, setStaged] = useState<StagedMedia[]>([]);
  /** Envios guardados sem internet nesta conversa (saem sozinhos quando a conexão volta). */
  const queued = useQueued(me?.profile.userId, conversationId);
  useEffect(() => {
    const onFlushed = (e: Event) => {
      const result = (e as CustomEvent<FlushResult>).detail;
      const arrived = result.sent.filter((x) => x.job.conversationId === conversationId).map((x) => x.message);
      if (arrived.length > 0) {
        stickToEnd.current = true;
        setMessages((current) => mergeMessages(current, arrived));
      }
      const lost = result.dropped.find((x) => x.job.conversationId === conversationId);
      if (lost) setProblem(t('Um envio guardado sem internet não pôde sair: {reason}', { reason: toApiError(lost.error).message }));
    };
    window.addEventListener(OUTBOX_EVENT, onFlushed);
    return () => window.removeEventListener(OUTBOX_EVENT, onFlushed);
  }, [conversationId]);
  function retryQueued() {
    const owner = me?.profile.userId;
    if (!owner) return;
    void outbox.flush(owner).then((result) => window.dispatchEvent(new CustomEvent<FlushResult>(OUTBOX_EVENT, { detail: result })));
  }
  /** Foto da prévia aberta no editor (girar, recortar, desenhar, escrever). */
  const [editingId, setEditingId] = useState<string | undefined>();
  /** GIF escolhido, ainda não enviado: aparece acima do campo até tocar em enviar. */
  const [pendingGif, setPendingGif] = useState<CommentGif | undefined>();
  const stagedRef = useRef<StagedMedia[]>([]);
  stagedRef.current = staged;
  useEffect(() => () => stagedRef.current.forEach((x) => URL.revokeObjectURL(x.url)), []);
  const typingSentAt = useRef(0);
  const pressTimer = useRef<number | undefined>(undefined);
  const endRef = useRef<HTMLDivElement>(null);
  const lastSeenId = useRef<string | undefined>(undefined);
  const [unseen, setUnseen] = useState(0);
  /** A página inteira rola: vai até o fim do documento, para a última mensagem ficar acima da barra de envio (que é fixa no rodapé). */
  const scrollToEnd = () => window.scrollTo({ top: document.documentElement.scrollHeight });
  const stickToEnd = useRef(true);
  /** Mensagens que a pessoa acabou de mandar daqui: o balão sobe do campo de texto (uma vez só). */
  const justSent = useRef(new Set<string>());
  const loadedFirst = useRef(false);
  /** Primeira mensagem não lida ao abrir: a divisória "Mensagens novas" vem antes dela. */
  const [unreadFrom, setUnreadFrom] = useState<string | undefined>();
  const jumpToUnread = useRef(false);
  /** Longe do fim (rolou para cima): aparece o botão para voltar à última mensagem. */
  const [far, setFar] = useState(false);
  /** Mensagem destacada por um instante (tocou na citação de uma resposta). */
  const [flashId, setFlashId] = useState<string | undefined>();
  /** Dia das mensagens no topo da tela, flutuando enquanto rola. */
  const [dayPill, setDayPill] = useState<string | undefined>();

  // A entrada desliza o topo, a conversa e a caixa só ao abrir. Sem tirar a classe depois, o topo e a caixa deslizavam de
  // novo a cada vez que voltavam à tela (sair da seleção de mensagens, por exemplo), e parecia um tranco.
  const [entering, setEntering] = useState(true);
  const hasData = view.data !== undefined;
  useEffect(() => {
    if (!hasData) return undefined;
    const timer = window.setTimeout(() => setEntering(false), 600);
    return () => window.clearTimeout(timer);
  }, [hasData]);

  const chatName = view.data ? (view.data.other ? view.data.other.displayName : (view.data.name ?? t('Grupo'))) : 'Conversa';
  useTitle(chatName);

  useEffect(() => {
    loadedFirst.current = false;
    setMessages([]);
    setReplyTo(undefined);
    setPickedColor(undefined);
    setActionsFor(undefined);
    setSelected(undefined);
    setDeleting(false);
    setUnseen(0);
    setUnreadFrom(undefined);
    setFar(false);
    setFlashId(undefined);
    lastSeenId.current = undefined;
    setDraft(readDraft(conversationId));
    setStaged((current) => {
      current.forEach((x) => URL.revokeObjectURL(x.url));
      return [];
    });
  }, [conversationId]);

  useEffect(
    () => () => {
      // Saiu da conversa com um "desfazer" em espera: apaga agora, para não perder o pedido.
      const ids = deleteIds.current;
      if (ids) void commitDelete(ids);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversationId],
  );

  useEffect(() => {
    saveDraft(conversationId, draft);
  }, [conversationId, draft]);

  // Esc cancela a resposta (no computador), se não houver seleção aberta.
  useEffect(() => {
    if (!replyTo || selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReplyTo(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replyTo, selected]);

  // Abriu com muitas mensagens novas: leva até a divisória.
  useLayoutEffect(() => {
    if (!jumpToUnread.current || !unreadFrom) return;
    const el = document.getElementById('chat-unread');
    if (!el) return;
    jumpToUnread.current = false;
    el.scrollIntoView({ block: 'center' });
  }, [unreadFrom, messages.length]);

  // Esc sai da seleção.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  useEffect(() => {
    if (!view.data) return;
    // A atualização a cada poucos segundos só redesenha a conversa quando algo mudou de fato.
    // Compara com a lista atual aqui fora: dentro do setMessages o React pode rodar a função só depois, e o aviso se perdia.
    const current = messagesRef.current;
    const merged = mergeStableMessages(current, view.data.messages);
    if (merged !== current) setMessages(merged);
    if (merged !== current || !loadedFirst.current) announceChatsChanged(); // abrir a conversa marca como lida
    if (!loadedFirst.current) {
      loadedFirst.current = true;
      setOlder((o) => ({ ...o, hasMore: view.data!.hasMore }));
      const list = view.data.messages;
      const from = firstUnreadId(list, view.data.myReadAt);
      setUnreadFrom(from);
      // Muitas mensagens novas: abre na divisória (para ler do começo), não no fim.
      const index = from ? list.findIndex((m) => m.id === from) : -1;
      if (index !== -1 && list.length - index > 6) {
        stickToEnd.current = false;
        jumpToUnread.current = true;
      }
    }
  }, [view.data]);

  // A página inteira rola; só acompanha as mensagens novas se a pessoa já estiver perto do fim.
  // Chegar ao fim rolando (ou tentar passar dele) acende uma luzinha em cima da caixa de mensagem, como nos outros apps.
  const [glow, setGlow] = useState(0);
  useEffect(() => {
    const gapToEnd = () => document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
    let atEnd = gapToEnd() < 2;
    let userAt = 0;
    let glowAt = 0;
    let touchY: number | undefined;
    const light = () => {
      const now = performance.now();
      if (now - glowAt < 900) return;
      glowAt = now;
      setGlow((n) => n + 1);
    };
    let pillTimer: number | undefined;
    let pillFrame = 0;
    // Medir as bolhas a cada evento de rolagem travava a rolagem no celular: mede no máximo uma vez por quadro.
    const showPill = () => {
      if (pillFrame) return;
      pillFrame = requestAnimationFrame(() => {
        pillFrame = 0;
        measurePill();
      });
    };
    const measurePill = () => {
      // Dia da primeira mensagem visível logo abaixo do topo fixo da conversa (--chat-top fica no .chat, não no <html>).
      const top = parseFloat(getComputedStyle(chatRef.current ?? document.documentElement).getPropertyValue('--chat-top')) || 72;
      const items = document.querySelectorAll<HTMLElement>('.chat__item[data-at]');
      let at: string | undefined;
      for (const item of items) {
        if (item.getBoundingClientRect().bottom > top + 8) {
          at = item.dataset['at'];
          break;
        }
      }
      setDayPill(at ? dayPillLabel(at, new Date()) : undefined);
      window.clearTimeout(pillTimer);
      pillTimer = window.setTimeout(() => setDayPill(undefined), 1200);
    };
    const onScroll = () => {
      const gap = gapToEnd();
      setFar(gap > 700);
      const byUser = performance.now() - userAt < 1200;
      if (byUser) showPill();
      // Só a pessoa rolando solta o fim. Uma foto que termina de carregar logo depois da rolagem automática aumentava a
      // conversa antes do aviso de rolagem chegar: a distância até o fim parecia grande, o chat parava de acompanhar e as
      // últimas mensagens ficavam escondidas embaixo.
      if (gap < 120) stickToEnd.current = true;
      else if (byUser) stickToEnd.current = false;
      if (stickToEnd.current) setUnseen(0);
      const nowAtEnd = gap < 2;
      // Só quando foi a pessoa que rolou (não a rolagem automática de mensagem nova ou ao abrir a conversa).
      if (nowAtEnd && !atEnd && performance.now() - userAt < 1200) light();
      atEnd = nowAtEnd;
    };
    const onTouchStart = (e: TouchEvent) => {
      userAt = performance.now();
      touchY = e.touches[0]?.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      userAt = performance.now();
      const y = e.touches[0]?.clientY;
      // Já no fim e o dedo ainda subindo (querendo ver mais embaixo): acende de novo.
      if (y !== undefined && touchY !== undefined && touchY - y > 24 && gapToEnd() < 2) {
        light();
        touchY = y;
      }
    };
    const onWheel = (e: WheelEvent) => {
      userAt = performance.now();
      if (e.deltaY > 0 && gapToEnd() < 2) light();
    };
    // Teclado (setas, Page Up) e a barra de rolagem com o mouse também são a pessoa rolando.
    const onOtherInput = (e: Event) => {
      // Digitar no campo não é rolar a conversa.
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]')) return;
      userAt = performance.now();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onOtherInput, { passive: true });
    window.addEventListener('mousedown', onOtherInput, { passive: true });
    return () => {
      window.removeEventListener('keydown', onOtherInput);
      window.removeEventListener('mousedown', onOtherInput);
      window.clearTimeout(pillTimer);
      cancelAnimationFrame(pillFrame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);

  useLayoutEffect(() => {
    if (stickToEnd.current) scrollToEnd();
  }, [messages.length, view.data?.typing.length, staged.length, replyTo]);

  // Mensagens anteriores entram em cima: a tela continua na mesma mensagem. O Chrome já faz isso sozinho; o Safari (iPhone)
  // não, e a conversa saltava para as mensagens antigas.
  const keepPlace = useRef<{ height: number; y: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const place = keepPlace.current;
    if (!place) return;
    keepPlace.current = undefined;
    if (typeof CSS !== 'undefined' && CSS.supports?.('overflow-anchor', 'auto')) return;
    const grew = document.documentElement.scrollHeight - place.height;
    if (grew > 0) window.scrollTo({ top: place.y + grew });
  }, [messages]);

  // Chegou mensagem de outra pessoa enquanto você lia lá em cima: conta para o botão "Novas mensagens".
  useEffect(() => {
    const previous = lastSeenId.current;
    const last = messages[messages.length - 1];
    lastSeenId.current = last?.id;
    if (!previous || !last || last.id === previous || stickToEnd.current) return;
    const from = messages.findIndex((m) => m.id === previous);
    if (from === -1) return;
    const fresh = messages.slice(from + 1).filter((m) => !m.mine && m.kind !== 'SYSTEM').length;
    if (fresh > 0) setUnseen((n) => n + fresh);
  }, [messages]);

  // Fotos e áudios que terminam de carregar depois aumentam a conversa: continua no fim se a pessoa estava lá.
  const hasThread = view.data !== undefined;
  useEffect(() => {
    const el = threadRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stickToEnd.current) scrollToEnd();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasThread]);

  // No celular o topo (nome do amigo) e a caixa de mensagem ficam presos na tela (position: fixed, ver .chat--pinned
  // no CSS). A conversa precisa de um espaço do tamanho deles em cima e embaixo, senão as mensagens passam por baixo:
  // mede os dois sempre que mudam de altura (resposta, fotos na fila, modo seleção) e guarda em --chat-top/--chat-bottom.
  const chatRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = chatRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    let last = '';
    const measure = () => {
      const top = root.querySelector<HTMLElement>(':scope > .chathead, :scope > .selectbar');
      const bottom = root.querySelector<HTMLElement>(':scope > .chat__dock, :scope > .selectactions');
      const topH = top?.offsetHeight ?? 0;
      const bottomH = bottom?.offsetHeight ?? 0;
      // Só age quando o topo ou a caixa mudaram de altura de fato. Ao rolar, a etiqueta do dia e o botão de descer entram e
      // saem da conversa (o MutationObserver chama de novo): perto do fim, isso puxava a tela de volta para a última
      // mensagem a cada rolagem, e a conversa tremia.
      const key = `${topH}|${bottomH}`;
      if (key === last) return;
      last = key;
      root.style.setProperty('--chat-top', `${topH}px`);
      root.style.setProperty('--chat-bottom', `${bottomH}px`);
      // A caixa cresceu (resposta, fotos na fila, texto de várias linhas): continua mostrando a última mensagem.
      if (stickToEnd.current) scrollToEnd();
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      root.querySelectorAll<HTMLElement>(':scope > .chathead, :scope > .selectbar, :scope > .chat__dock, :scope > .selectactions').forEach((el) => sizes.observe(el));
      measure();
    };
    const children = new MutationObserver(watch);
    children.observe(root, { childList: true });
    watch();
    return () => {
      sizes.disconnect();
      children.disconnect();
    };
  }, [hasThread]);

  // Teclado aberto (iPhone): o sistema não encolhe a página, só a parte visível, e empurra a página para cima para
  // mostrar a caixa de texto; o topo preso (position: fixed) sumia acima da tela. Como no WhatsApp, o topo acompanha
  // a parte visível (--chat-vv-top) e a caixa de mensagem fica logo acima do teclado (--chat-kb). Sem teclado, os dois são 0.
  useEffect(() => {
    const root = chatRef.current;
    const vv = window.visualViewport;
    if (!root || !vv) return;
    let frame = 0;
    let wasOpen = false;
    let fullHeight = vv.height;
    let wantEnd = false;
    const timers: number[] = [];
    // Estava no fim da conversa quando tocou no campo: ao abrir o teclado, continua no fim (o teclado cobriria as últimas).
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLTextAreaElement) wantEnd = stickToEnd.current;
    };
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // No Android (tela de ponta a ponta), a parte visível fica uns pixels menor que a janela mesmo sem teclado (barra de
        // navegação): isso não é teclado. Tratado como teclado, a caixa subia e as mensagens apareciam embaixo dela.
        const gap = window.innerHeight - vv.height - vv.offsetTop;
        const kb = gap > 120 ? gap : 0;
        // iPhone: o teclado vira `kb`. Android: a janela encolhe junto (a parte visível diminui, `kb` fica 0).
        // Teclado aberto = a parte visível ficou bem menor que a janela. Não depende de `offsetTop`: com o teclado aberto, rolar
        // muda o `offsetTop`, e o cálculo de `kb` (que desconta o `offsetTop`) caía a 0 e o topo sumia da tela.
        if (window.innerHeight - vv.height <= 120 && vv.height > fullHeight) fullHeight = vv.height;
        const isOpen = window.innerHeight - vv.height > 120 || vv.height < fullHeight - 120;
        // Sem teclado o topo nunca sai do lugar (rolar ou puxar a tela mexia o topo uns pixels); com teclado aberto acompanha a parte visível.
        const top = isOpen ? Math.max(0, vv.offsetTop) : 0;
        root.style.setProperty('--chat-vv-top', `${Math.round(top)}px`);
        root.style.setProperty('--chat-kb', `${Math.round(kb)}px`);
        if (isOpen && !wasOpen && wantEnd) {
          stickToEnd.current = true;
          scrollToEnd();
          // O teclado sobe animando: reafirma o fim até a animação acabar.
          for (const ms of [80, 200, 400]) timers.push(window.setTimeout(() => stickToEnd.current && scrollToEnd(), ms));
        }
        if (isOpen) wantEnd = false;
        wasOpen = isOpen;
      });
    };
    // O teclado fecha com animação e nem sempre avisa no fim: mede de novo um pouco depois de qualquer campo ganhar ou perder o foco.
    // Ex.: depois de buscar um GIF, o último aviso ainda trazia o deslocamento antigo e o topo (nome) ficava fora da tela.
    let settleTimers: number[] = [];
    const settle = () => {
      settleTimers.forEach((id) => window.clearTimeout(id));
      settleTimers = [120, 400, 800].map((ms) => window.setTimeout(update, ms));
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    root.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusin', settle);
    window.addEventListener('focusout', settle);
    update();
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach((id) => window.clearTimeout(id));
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      settleTimers.forEach((id) => window.clearTimeout(id));
      root.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusin', settle);
      window.removeEventListener('focusout', settle);
    };
  }, [hasThread]);

  if (view.loading && !view.data && !view.error) return <ChatSkeleton />;
  if (view.error && !view.data) {
    if (view.error.code === 'NOT_FOUND') {
      return (
        <>
          <PageHead title={t('Conversa')} back="/conversas" />
          <EmptyState
            title={t('Conversa não encontrada')}
            action={
              <Link to="/conversas" className="btn btn--primary">
                {t('Ver conversas')}
              </Link>
            }
          >
            {t('Ela pode ter sido ocultada por um bloqueio.')}
          </EmptyState>
        </>
      );
    }
    return <ErrorState message={view.error.message} onRetry={view.reload} />;
  }
  const data = view.data!;
  const isGroup = data.type === 'GROUP';
  const color = pickedColor !== undefined ? pickedColor : (data.color ?? null);
  const colorStyle = chatColorStyle(color);
  const match = data.other ? flashData?.matches.find((m) => m.other.userId === data.other?.userId) : undefined;
  // A hora do servidor muda a cada recarga; nas bolhas ("Hoje", "Até 21:30") basta o minuto, que não redesenha a lista à toa.
  const bubbleNow = minuteOf(data.now);
  const serverNow = Date.parse(bubbleNow);
  // @menções (só em grupo): quem está na conversa vira destaque no balão; digitando @ aparece a lista para escolher.
  const mentionNames = isGroup ? [...data.members.map((member) => member.profile.username), ...(me ? [me.profile.username] : [])] : undefined;
  const mentionQuery = isGroup && caret !== null && mentionDismissed !== draft ? mentionQueryBefore(draft, caret) : undefined;
  const mentionPeople = mentionQuery !== undefined ? filterMentionCandidates(data.members.map((member) => member.profile), mentionQuery) : [];
  const mentionActive = mentionPeople.length > 0 ? Math.min(mentionIndex, mentionPeople.length - 1) : 0;
  function pickMention(username: string) {
    const next = applyMentionAt(draft, caret ?? draft.length, username);
    setDraft(next.text);
    noteTyping(next.text);
    setCaret(next.caret);
    setMentionIndex(0);
    window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(next.caret, next.caret);
    });
  }

  /**
   * Ctrl+C com o mouse selecionando mais de uma mensagem: copia com a hora e o nome de quem mandou cada uma
   * ("[14:02] Bia: oi"), como no WhatsApp Web. Dentro de uma mensagem só, copia o trecho selecionado, como sempre.
   */
  function copySelection(e: ReactClipboardEvent<HTMLDivElement>) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const ids = messages.filter((m) => {
      const el = document.getElementById(`msg-${m.id}`);
      return el ? sel.containsNode(el, true) : false;
    });
    if (ids.length < 2) return;
    const text = copyText(ids, data?.other?.displayName);
    if (text === '') return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', text);
  }

  /** Responder: marca a mensagem e já abre o teclado no campo. */
  function startReply(m: ChatMessage) {
    setReplyTo(m);
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  /** Vai até a mensagem citada (carregando as anteriores, se preciso) e a destaca por um instante. */
  async function jumpTo(id: string) {
    let list = messages;
    let hasMore = older.hasMore;
    try {
      for (let tries = 0; !list.some((m) => m.id === id) && hasMore && tries < 8; tries += 1) {
        const first = list[0];
        if (!first) break;
        const page = await api.messages(conversationId, { before: first.createdAt });
        list = mergeMessages(page.messages, list);
        hasMore = page.hasMore;
      }
    } catch (failure) {
      setProblem(toApiError(failure).message);
      return;
    }
    if (list !== messages) {
      stickToEnd.current = false;
      const loaded = list;
      setMessages((current) => mergeMessages(loaded, current));
      setOlder({ hasMore, loading: false });
    }
    if (!list.some((m) => m.id === id)) {
      setProblem(t('Essa mensagem é antiga demais para mostrar aqui.'));
      return;
    }
    stickToEnd.current = false;
    setFlashId(id);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })));
    window.setTimeout(() => setFlashId((current) => (current === id ? undefined : current)), 1800);
  }

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    setOlder((o) => ({ ...o, loading: true }));
    stickToEnd.current = false;
    try {
      const page = await api.messages(conversationId, { before: first.createdAt });
      keepPlace.current = { height: document.documentElement.scrollHeight, y: window.scrollY };
      setMessages((current) => mergeMessages(page.messages, current));
      setOlder({ hasMore: page.hasMore, loading: false });
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setOlder((o) => ({ ...o, loading: false }));
    }
  }

  function patchMessage(messageId: string, patch: Partial<ChatMessage>) {
    setMessages((current) => current.map((x) => (x.id === messageId ? { ...x, ...patch } : x)));
  }

  async function sendVoice(audio: string, durationMs: number, wave?: number[]) {
    const message = await api.sendAudio(conversationId, audio, durationMs, replyTo?.id, wave);
    stickToEnd.current = true;
    setReplyTo(undefined);
    setMessages((current) => mergeMessages(current, [message]));
  }

  /** Fotos e vídeos escolhidos (galeria, várias de uma vez, ou câmera) ficam numa prévia até a pessoa enviar. */
  async function pickMedia(event: ChangeEvent<HTMLInputElement>) {
    // Tipo corrigido pela extensão: alguns aparelhos entregam o vídeo sem tipo e o servidor recusava.
    const files = Array.from(event.target.files ?? []).map(withMediaType);
    event.target.value = '';
    await stageMedia(files);
  }

  /** Colar (Ctrl+V no computador, "Colar" no celular) uma imagem copiada: entra na mesma prévia das fotos escolhidas. */
  function pasteMedia(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    const files = pastedImages(event.clipboardData);
    if (files.length === 0) return;
    // Só a imagem: sem isso alguns navegadores colam também o nome do arquivo ou um texto no campo.
    event.preventDefault();
    void stageMedia(files);
  }

  async function stageMedia(files: File[]) {
    if (files.length === 0) return;
    setProblem(undefined);
    const room = STAGED_MAX - staged.length;
    const ok: StagedMedia[] = [];
    // Vídeo grande serve se o aparelho conseguir reduzir antes de enviar (como nos posts).
    const canCompress = files.some((f) => mediaKind(f) === 'VIDEO' && f.size > CHAT_VIDEO_MAX_BYTES) ? await canCompressVideo() : false;
    for (const file of files) {
      // Vídeo que precisa ser reduzido e é longo demais para caber: avisa já, antes de tocar em enviar.
      const trouble = mediaProblem(file, { canCompress }) ?? (mediaKind(file) === 'VIDEO' && file.size > CHAT_VIDEO_MAX_BYTES ? videoTooLongProblem(await readVideoSeconds(file)) : undefined);
      if (trouble) {
        setProblem(trouble);
        continue;
      }
      if (ok.length >= room) {
        setProblem(t('Dá para enviar até {max} fotos ou vídeos de uma vez.', { max: STAGED_MAX }));
        break;
      }
      ok.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, kind: mediaKind(file) === 'IMAGE' ? 'IMAGE' : 'VIDEO', url: URL.createObjectURL(file) });
    }
    if (ok.length > 0) setStaged((current) => [...current, ...ok]);
  }

  /** Documento (PDF, Word...): sai na hora, um por vez, respondendo à mensagem marcada. */
  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setProblem(undefined);
    let reply = replyTo?.id;
    setSending(true);
    setUploading(true);
    try {
      for (const file of files) {
        const trouble = fileProblem(file);
        if (trouble) {
          setProblem(trouble);
          continue;
        }
        const message = await api.sendFile(conversationId, file, file.name, documentType(file.name, file.type) ?? file.type, reply);
        reply = undefined;
        stickToEnd.current = true;
        setMessages((current) => mergeMessages(current, [message]));
      }
      setReplyTo(undefined);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setSending(false);
      setUploading(false);
    }
  }

  /** A foto editada substitui a original na prévia, no mesmo lugar. */
  function applyEdit(id: string, file: File) {
    setEditingId(undefined);
    setStaged((current) =>
      current.map((x) => {
        if (x.id !== id || x.file === file) return x;
        URL.revokeObjectURL(x.url);
        return { ...x, file, url: URL.createObjectURL(file) };
      }),
    );
  }

  function unstage(id: string) {
    setStaged((current) => {
      const gone = current.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return current.filter((x) => x.id !== id);
    });
  }

  async function toggleReaction(m: ChatMessage, emoji: string) {
    try {
      const result = await api.reactMessage(conversationId, m.id, emoji);
      patchMessage(m.id, { reactions: result.reactions });
    } catch (failure) {
      setProblem(toApiError(failure).message);
    }
  }

  function noteTyping(text: string) {
    if (text.trim() === '' || Date.now() - typingSentAt.current < 3_000) return;
    typingSentAt.current = Date.now();
    void api.sendTyping(conversationId).catch(() => undefined);
  }

  // Segurar a mensagem (celular) ou clicar com o botão direito (computador) abre as opções.
  function pressHandlers(m: ChatMessage) {
    if (selected || !hasActions(m)) return {};
    return {
      onContextMenu: (e: MouseEvent) => {
        e.preventDefault();
        setActionsFor(m);
      },
      onTouchStart: () => {
        window.clearTimeout(pressTimer.current);
        pressTimer.current = window.setTimeout(() => setActionsFor(m), LONG_PRESS_MS);
      },
      onTouchEnd: () => window.clearTimeout(pressTimer.current),
      onTouchMove: () => window.clearTimeout(pressTimer.current),
    };
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    const media = staged;
    const gif = pendingGif;
    if ((text === '' && media.length === 0 && !gif) || sending) return;
    // Enviou: a bandeja de emojis fecha, como no Instagram.
    setSentCount((n) => n + 1);
    // Como no Instagram: o campo esvazia na hora e o teclado continua aberto para a próxima mensagem.
    // Se o envio falhar, o texto volta para o campo.
    if (text !== '') setDraft('');
    setSending(true);
    setUploading(media.length > 0);
    setProblem(undefined);
    let reply = replyTo?.id;
    const owner = me?.profile.userId;
    // Sem internet (ou já há algo esperando nesta conversa, que precisa sair antes): o resto vai para a fila do aparelho
    // e sai sozinho quando a conexão voltar, na mesma ordem.
    let queueing = owner !== undefined && outbox.pending(owner, conversationId).length > 0;
    async function deliver(job: NewOutboxJob, now: () => Promise<ChatMessage>): Promise<void> {
      if (!queueing) {
        try {
          const message = await now();
          stickToEnd.current = true;
          justSent.current.add(message.id);
          window.setTimeout(() => justSent.current.delete(message.id), 1000);
          setMessages((current) => mergeMessages(current, [message]));
          return;
        } catch (failure) {
          if (!isNetworkFailure(failure) || owner === undefined) throw failure;
          queueing = true;
        }
      }
      await outbox.add(job);
    }
    try {
      // Primeiro as fotos (na ordem escolhida), depois o GIF, depois o texto, logo abaixo.
      for (const item of media) {
        let blob: Blob;
        if (item.kind === 'IMAGE') blob = await prepareImage(item.file);
        else {
          setPrep(0);
          blob = await prepareVideoUpload(item.file, (fraction) => setPrep(fraction));
          setPrep(undefined);
        }
        const r = reply;
        await deliver({ kind: 'media', owner: owner ?? '', conversationId, blob, ...(r ? { replyTo: r } : {}) }, () => api.sendMedia(conversationId, blob, r));
        reply = undefined;
        unstage(item.id);
      }
      setUploading(false);
      if (gif) {
        const r = reply;
        await deliver({ kind: 'gif', owner: owner ?? '', conversationId, gif, ...(r ? { replyTo: r } : {}) }, () => api.sendGif(conversationId, gif, r));
        reply = undefined;
        setPendingGif(undefined);
      }
      if (text !== '') {
        const r = reply;
        await deliver({ kind: 'text', owner: owner ?? '', conversationId, body: text, ...(r ? { replyTo: r } : {}) }, () => api.sendText(conversationId, text, r));
        typingSentAt.current = 0;
      }
      setReplyTo(undefined);
    } catch (failure) {
      if (text !== '') setDraft((current) => (current === '' ? text : current));
      if (reply === undefined) setReplyTo(undefined);
      setProblem(failure instanceof Error && failure.message === 'grande' ? t('Não consegui reduzir a foto para o tamanho permitido.') : failure instanceof Error && !(failure instanceof ApiError) && failure.message ? failure.message : toApiError(failure).message);
    } finally {
      setSending(false);
      setUploading(false);
      setPrep(undefined);
    }
  }

  // Depois que um local foi aceito, o botão passa a ser para trocar o local (o aceite pode ser cancelado no cartão).
  // Só um local aceito por vez: o mais recente com aceite.
  // Com um encontro do NOW em andamento, só vale o aceite feito depois do convite: o de um encontro anterior não é o lugar deste.
  const agreedMessage = [...messages].reverse().find((m) => m.kind === 'SUGGESTION' && !m.deleted && m.response === 'ACCEPTED' && m.suggestion && (!match || m.createdAt >= match.createdAt));
  const agreed = agreedMessage?.suggestion ? { id: agreedMessage.id, name: agreedMessage.suggestion.venueName, lat: agreedMessage.suggestion.lat, lng: agreedMessage.suggestion.lng } : undefined;
  const placeAgreed = agreed !== undefined;
  // Encontro do NOW fixado no topo da conversa (tempo, local e localizações); tocar abre o encontro.
  const matchPin = match ? (
    <MatchPin
      inviteId={match.id}
      otherName={data.other?.displayName ?? ''}
      agreedName={agreed?.name}
      onSuggest={() => setSuggesting('suggest')}
      onMap={() => setMapFor(agreed ? { place: { name: agreed.name, lat: agreed.lat, lng: agreed.lng } } : {})}
    />
  ) : null;

  const chosen = selected ? messages.filter((m) => selected.includes(m.id)) : [];
  function toggleChosen(id: string) {
    setSelected((current) => {
      if (!current) return current;
      const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
      return next.length === 0 ? undefined : next;
    });
  }
  async function copyChosen() {
    const text = copyText(chosen, data?.other?.displayName);
    if (text === '') return;
    try {
      await navigator.clipboard.writeText(text);
      setSelected(undefined);
    } catch {
      setProblem(t('Não consegui copiar. Tente de novo.'));
    }
  }
  /** Apaga de verdade no servidor. Falhando, a mensagem volta para a tela e o aviso explica. */
  async function commitDelete(ids: string[]) {
    deleteIds.current = undefined;
    window.clearTimeout(deleteTimer.current);
    try {
      for (const id of ids) {
        const updated = await api.deleteMessage(conversationId, id);
        setMessages((current) => mergeMessages(current, [updated]));
      }
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setPendingDelete(undefined);
    }
  }
  /** As mensagens somem da tela na hora; só são apagadas no servidor depois de alguns segundos, para dar tempo de desfazer. */
  function deleteChosen() {
    if (deleteIds.current) void commitDelete(deleteIds.current);
    const ids = chosen.map((m) => m.id);
    setProblem(undefined);
    deleteIds.current = ids;
    setPendingDelete(ids);
    setDeleting(false);
    setSelected(undefined);
    deleteTimer.current = window.setTimeout(() => void commitDelete(ids), UNDO_MS);
  }
  function undoDelete() {
    window.clearTimeout(deleteTimer.current);
    deleteIds.current = undefined;
    setPendingDelete(undefined);
  }

  const moreButton = (m: ChatMessage) => (
    <button type="button" className="msg__more" aria-label={t('Opções da mensagem')} onClick={() => setActionsFor(m)}>
      <MoreIcon />
    </button>
  );

  const visible = messages.filter((m) => !pendingDelete?.includes(m.id));
  const positions = runPositions(visible);
  const posOf = new Map(visible.map((m, i) => [m.id, positions[i] ?? 'single'] as const));
  const albums = groupAlbums(visible);
  const gallery = galleryOf(visible);
  const seen = seenLabel(visible, data.members, isGroup);
  const profileOf = (senderId: string) => (data.other && data.other.userId === senderId ? data.other : data.members.find((x) => x.profile.userId === senderId)?.profile);
  const face = (senderId: string) => {
    const profile = profileOf(senderId);
    return profile ? <Avatar profile={profile} size={28} /> : null;
  };
  const typingProfile = data.other ?? data.members.find((x) => data.typing.includes(x.profile.displayName))?.profile;
  const typingFace = typingProfile ? <Avatar profile={typingProfile} size={28} /> : null;

  /** Toque duplo no balão: coração, como nas DMs. Devolve true se foi o segundo toque. */
  function registerTap(m: ChatMessage, x: number, y: number): boolean {
    if (selected || !data.canSend || m.deleted || !hasActions(m)) return false;
    const now = Date.now();
    const previous = lastTap.current?.id === m.id ? lastTap.current : undefined;
    if (isDoubleTap(previous, { at: now, x, y })) {
      lastTap.current = undefined;
      setBurst(m.id);
      window.setTimeout(() => setBurst((b) => (b === m.id ? undefined : b)), 900);
      if (m.reactions.find((r) => r.mine)?.emoji !== '❤️') void toggleReaction(m, '❤️');
      return true;
    }
    lastTap.current = { id: m.id, at: now, x, y };
    return false;
  }
  function tapBubble(m: ChatMessage, e: MouseEvent) {
    if ((e.target as HTMLElement).closest('button, a, input, textarea, audio, video, [role="slider"]')) return;
    // Arrastar para selecionar texto (computador) não conta como toque na mensagem.
    if (window.getSelection()?.isCollapsed === false) return;
    registerTap(m, e.clientX, e.clientY);
  }

  const row = (m: ChatMessage, pos: RunPosition, cell: boolean) => (
    <SwipeRow key={m.id} className={`msg${m.mine ? ' msg--mine' : ''} msg--run-${pos}${cell ? ' msg--cell' : ''}${selected ? ' msg--selecting' : ''}${selected?.includes(m.id) ? ' msg--selected' : ''}${flashId === m.id ? ' msg--flash' : ''}${justSent.current.has(m.id) ? ' msg--sent' : ''}`} id={`msg-${m.id}`} enabled={data.canSend && hasActions(m) && !selected} onReply={() => startReply(m)}>
      {selected && hasActions(m) ? (
        <button type="button" className="msg__pick" role="checkbox" aria-checked={selected.includes(m.id)} aria-label={t('Selecionar mensagem de {name}, {time}', { name: m.mine ? t('você') : (m.senderName ?? t('contato')), time: formatClock(m.createdAt) })} onClick={() => toggleChosen(m.id)}>
          <span className={`msg__check${selected.includes(m.id) ? ' is-on' : ''}`} aria-hidden="true">{selected.includes(m.id) ? <CheckIcon /> : null}</span>
        </button>
      ) : null}
      {!cell && !m.mine ? <span className="msg__face">{pos === 'last' || pos === 'single' ? face(m.senderId) : null}</span> : null}
      {!cell && !selected && m.mine && hasActions(m) ? moreButton(m) : null}
      <div className={`bubble${m.mine ? ' bubble--mine' : ''}${m.reactions.length > 0 ? ' bubble--reacted' : ''}${m.deleted ? ' bubble--deleted' : m.kind === 'AUDIO' ? ' bubble--voice' : m.kind === 'IMAGE' || m.kind === 'VIDEO' ? ' bubble--media' : m.kind !== 'TEXT' || m.sharedProfile ? ' bubble--card' : ''}`} title={formatClock(m.createdAt)} onClick={(e) => tapBubble(m, e)} {...pressHandlers(m)}>
        {isGroup && !m.mine && m.senderName && (pos === 'first' || pos === 'single') ? <span className="bubble__sender">{m.senderName}</span> : null}
        {m.story && !m.deleted ? <StoryAttachment story={m.story} mine={m.mine} /> : null}
        {m.replyTo && !m.deleted ? (
          <button type="button" className="bubble__quote" aria-label={t('Ir para a mensagem respondida de {name}', { name: m.replyTo.mine ? t('você') : (m.replyTo.senderName ?? '') })} onClick={() => void jumpTo(m.replyTo!.id)}>
            <span className="bubble__quotetext">
              <strong>{m.replyTo.mine ? t('Você') : m.replyTo.senderName}</strong>
              <span>{m.replyTo.deleted ? t('Mensagem apagada') : m.replyTo.preview}</span>
            </span>
            {!m.replyTo.deleted && (m.replyTo.kind === 'IMAGE' || m.replyTo.kind === 'VIDEO') ? <ReplyThumb conversationId={conversationId} messageId={m.replyTo.id} kind={m.replyTo.kind} /> : null}
          </button>
        ) : null}
        {m.deleted ? (
          <p className="bubble__text bubble__text--deleted">{m.mine ? t('Você apagou esta mensagem') : t('Mensagem apagada')}</p>
        ) : m.kind === 'SUGGESTION' && m.suggestion && data.other ? (
          <SuggestionBubble message={m} otherName={data.other.displayName} nowIso={bubbleNow} conversationId={conversationId} onUpdated={(updated) =>
              setMessages((current) =>
                // Aceitar um local cancela o aceite do anterior (o servidor já fez; aqui aparece na hora).
                mergeMessages(updated.response === 'ACCEPTED' ? current.map((x) => (x.id !== updated.id && x.kind === 'SUGGESTION' && x.response === 'ACCEPTED' ? { ...x, response: null, respondedAt: null } : x)) : current, [updated]),
              )
            } onOpenMap={(place) => setMapFor({ place })} agreed={agreed} onSuggestOther={match ? () => setSuggesting('suggest') : undefined} />
        ) : m.kind === 'MEETUP' && m.meetup ? (
          <MeetupBubble meetup={m.meetup} nowIso={bubbleNow} onUpdated={(updated) => setMessages((current) => current.map((x) => (x.id === m.id || x.meetup?.id === updated.id ? { ...x, meetup: updated } : x)))} />
        ) : m.kind === 'AUDIO' && m.audio ? (
          <VoiceBubble message={m} conversationId={conversationId} />
        ) : m.kind === 'IMAGE' || m.kind === 'VIDEO' ? (
          <MediaBubble message={m} conversationId={conversationId} onTap={(x, y) => registerTap(m, x, y)} gallery={gallery} reserve={!cell} />
        ) : m.kind === 'FILE' ? (
          <FileBubble message={m} conversationId={conversationId} />
        ) : m.kind === 'EVENT' && m.event ? (
          <EventBubble event={m.event} />
        ) : m.sharedProfile ? (
          <ProfileBubble card={m.sharedProfile} />
        ) : m.gif ? (
          <CommentGifView gif={m.gif} />
        ) : m.kind === 'TEXT' && m.venue ? (
          // Texto com link da página de um local: o texto e, embaixo, o cartão do local (abre a página no app).
          <>
            <p className="bubble__text"><LinkedText text={m.body} mentions={mentionNames} /></p>
            <VenueBubble venue={m.venue} />
          </>
        ) : m.kind === 'TEXT' && m.event ? (
          // Texto com link de evento: o texto e, embaixo, o cartão do evento (foto, título e link).
          <>
            <p className="bubble__text"><LinkedText text={m.body} mentions={mentionNames} /></p>
            <EventBubble event={m.event} />
          </>
        ) : (
          <p className="bubble__text"><LinkedText text={m.body} mentions={mentionNames} /></p>
        )}
        <ReactionSummary reactions={m.reactions} onOpen={() => setReactionsFor(m)} />
        {burst === m.id ? (
          <span className="bubble__burst" aria-hidden="true">
            <HeartIcon filled />
          </span>
        ) : null}
      </div>
      {!cell && !selected && !m.mine && hasActions(m) ? moreButton(m) : null}
      {!cell ? <time className="msg__stamp" dateTime={m.createdAt}>{formatClock(m.createdAt)}</time> : null}
    </SwipeRow>
  );

  return (
    <div ref={chatRef} className={`chat${entering ? ' chat--enter' : ''} chat--pinned${background ? ' chat--bg' : ''}${colorStyle ? ' chat--colored' : ''}`} style={background || colorStyle ? ({ ...colorStyle, ...(background ? { '--chat-bg': `url(${background})` } : {}) } as CSSProperties) : undefined}>
      {selected ? (
        <header className="selectbar">
          <p className="selectbar__count" role="status">
            {selected.length === 1 ? '1 selecionada' : `${selected.length} selecionadas`}
          </p>
          <button type="button" className="iconbtn selectbar__close" aria-label={t('Cancelar seleção')} onClick={() => setSelected(undefined)}>
            <XIcon />
          </button>
        </header>
      ) : (
      <ChatHead
        conversationId={conversationId}
        other={data.other}
        groupName={data.name}
        groupImageUrl={data.imageUrl}
        below={
          <>
            {matchPin}
            <PollLine conversationId={conversationId} />
            {isGroup ? <RaceLine conversationId={conversationId} /> : null}
          </>
        }
        pinned={data.pinned}
        muted={data.muted}
        onPrefsChanged={view.reload}
        color={color}
        onColorChange={setPickedColor}
        venue={data.venue ?? null}
        subtitle={isGroup ? `${peopleLabel(data.memberCount)} · toque para ver o grupo` : data.venue?.role === 'CUSTOMER' ? t('Página do local') : data.venue?.role === 'OWNER' && data.other ? t('@{username} · mensagem para {venue}', { username: data.other.username, venue: data.venue.name }) : data.other ? `@${data.other.username}` : undefined}
        onCleared={() => {
          setMessages([]);
          setOlder({ hasMore: false, loading: false });
          view.reload();
        }}
      />
      )}

      <div ref={threadRef} className="chat__thread" aria-live="polite" {...reveal} onCopy={copySelection}>
        {older.hasMore ? (
          <div className="chat__older">
            <Button small variant="quiet" loading={older.loading} onClick={loadOlder}>
              {t('Ver mensagens anteriores')}
            </Button>
          </div>
        ) : null}
        {messages.length === 0 ? <p className="muted chat__empty">{data.other ? t('Nenhuma mensagem ainda. Diga oi para {name}.', { name: data.other.displayName }) : t('Nenhuma mensagem ainda. Diga oi para o grupo.')}</p> : null}
        <Frozen
          // Tudo o que as bolhas usam. O texto do campo, o GIF/fotos na fila e o envio ficam de fora de propósito.
          deps={[messages, pendingDelete, selected, flashId, burst, unreadFrom, data.other, data.members, data.canSend, data.type, bubbleNow, match, me, older, conversationId]}
          render={() => {
          let prev: ChatMessage | undefined;
          const unreadLine = (group: readonly ChatMessage[]) =>
            unreadFrom && group.some((m) => m.id === unreadFrom) ? (
              <p className="chat__unread" id="chat-unread">
                <span>{t('Mensagens novas')}</span>
              </p>
            ) : null;
          return albums.map((group) => {
            const first = group[0] as ChatMessage;
            const last = group[group.length - 1] as ChatMessage;
            const showBreak = timeBreak(prev, first);
            prev = last;
            if (first.kind === 'SYSTEM') {
              return (
                <div key={first.id} className="chat__item" data-at={first.createdAt}>
                  {showBreak ? <p className="chat__day">{breakLabel(first.createdAt, new Date(serverNow))}</p> : null}
                  <p className="chat__system">{first.body}</p>
                </div>
              );
            }
            const pos = posOf.get(last.id) ?? 'single';
            if (group.length === 1) {
              return (
                <div key={first.id} className={`chat__item chat__item--${pos}`} data-at={first.createdAt}>
                  {unreadLine(group)}
                  {showBreak ? <p className="chat__day">{breakLabel(first.createdAt, new Date(serverNow))}</p> : null}
                  {row(first, posOf.get(first.id) ?? 'single', false)}
                </div>
              );
            }
            return (
              <div key={first.id} className={`chat__item chat__item--${pos}`} data-at={first.createdAt}>
                {unreadLine(group)}
                {showBreak ? <p className="chat__day">{breakLabel(first.createdAt, new Date(serverNow))}</p> : null}
                <div className={`albumrow${first.mine ? ' albumrow--mine' : ''}`}>
                  {!first.mine ? <span className="msg__face">{pos === 'last' || pos === 'single' ? face(first.senderId) : null}</span> : null}
                  <div className={`album album--${Math.min(group.length, 4)}`} role="group" aria-label={t('{count} fotos', { count: group.length })}>
                    {group.map((m) => row(m, 'middle', true))}
                  </div>
                  <time className="msg__stamp" dateTime={last.createdAt}>{formatClock(last.createdAt)}</time>
                </div>
              </div>
            );
          });
          }}
        />
        {seen ? <p key={seen} className="chat__seen">{seen}</p> : null}
        {data.typing.length > 0 ? (
          <div className="msg msg--typing" role="status">
            <span className="msg__face">{typingFace}</span>
            <div className="bubble typingdots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span className={isGroup ? 'typingdots__who' : 'visually-hidden'}>{typingLabel(data.typing)}</span>
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      {dayPill ? (
        <p className="chat__daypill" aria-hidden="true">
          {dayPill}
        </p>
      ) : null}
      {unseen === 0 && far ? (
        <button
          type="button"
          className="chat__newbtn chat__newbtn--round"
          aria-label={t('Ir para a última mensagem')}
          onClick={() => {
            stickToEnd.current = true;
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
          }}
        >
          <ChevronDownIcon />
        </button>
      ) : null}
      {unseen > 0 ? (
        <button
          type="button"
          className="chat__newbtn"
          onClick={() => {
            stickToEnd.current = true;
            setUnseen(0);
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
          }}
        >
          {unseen === 1 ? t('1 mensagem nova') : t('{count} mensagens novas', { count: unseen })}
          <ChevronDownIcon />
        </button>
      ) : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {uploading ? (
        <p className="muted chat__sending" role="status">
          {prep !== undefined ? prepareProgressText(prep) : t('Enviando…')}
        </p>
      ) : null}
      {selected ? (
        <div className="selectactions" role="toolbar" aria-label={t('Ações para as mensagens selecionadas')}>
          <button type="button" className="selectactions__btn" disabled={selected.length !== 1 || !data.canSend} onClick={() => { const only = chosen[0]; if (only) { startReply(only); setSelected(undefined); } }}>
            <ReplyIcon />
            <span>{t('Responder')}</span>
          </button>
          <button type="button" className="selectactions__btn" disabled={copyText(chosen) === ''} onClick={() => void copyChosen()}>
            <CopyIcon />
            <span>{t('Copiar')}</span>
          </button>
          <button type="button" className="selectactions__btn selectactions__btn--danger" disabled={!allDeletable(chosen)} onClick={() => setDeleting(true)}>
            <TrashIcon />
            <span>{t('Apagar')}</span>
          </button>
        </div>
      ) : data.canSend ? (
        <>
          {data.request === 'OUTGOING' && data.other ? (
            <p className="chat__requestnote">{t('{name} ainda não segue você: sua mensagem chega como solicitação, sem aviso, e a pessoa decide se aceita.', { name: data.other.displayName })}</p>
          ) : null}
          <div className="chat__dock">
          {glow > 0 ? <span key={glow} className="chat__glow" aria-hidden="true" /> : null}
          {replyTo ? (
            <div className="replybar">
              <div className="replybar__text">
                <strong>{t('Respondendo a {name}', { name: replyTo.mine ? t('você') : (replyTo.senderName ?? data.other?.displayName ?? t('mensagem')) })}</strong>
                <span>{replyPreview(replyTo)}</span>
              </div>
              {!replyTo.deleted && (replyTo.kind === 'IMAGE' || replyTo.kind === 'VIDEO') ? <ReplyThumb conversationId={conversationId} messageId={replyTo.id} kind={replyTo.kind} /> : null}
              <button type="button" className="iconbtn" aria-label={t('Cancelar resposta')} onClick={() => setReplyTo(undefined)}>
                <XIcon />
              </button>
            </div>
          ) : null}
            {pendingGif ? (
              <div className="gifstage" role="group" aria-label={t('GIF para enviar')}>
                <span className="gifstage__item">
                  <GifImage url={pendingGif.url} />
                  <button type="button" className="stagebar__remove" aria-label={t('Tirar o GIF')} disabled={sending} onClick={() => setPendingGif(undefined)}>
                    <XIcon />
                  </button>
                </span>
              </div>
            ) : null}
            <OutboxBar queued={queued} onRetry={retryQueued} />
            {staged.length > 0 ? (
              <div className="stagebar" role="group" aria-label={staged.length === 1 ? t('1 item para enviar') : t('{count} itens para enviar', { count: staged.length })}>
                <ul className="stagebar__list">
                  {staged.map((item, i) => (
                    <li key={item.id} className="stagebar__item">
                      {item.kind === 'IMAGE' && canEditImage(item.file.type) ? (
                        <>
                          <button type="button" className="stagebar__open" aria-label={t('Editar foto {n}', { n: i + 1 })} disabled={sending} onClick={() => setEditingId(item.id)}>
                            <img src={item.url} alt="" draggable={false} />
                          </button>
                          <button type="button" className="stagebar__edit" aria-hidden="true" tabIndex={-1} disabled={sending} onClick={() => setEditingId(item.id)}>
                            <EditIcon />
                          </button>
                        </>
                      ) : item.kind === 'IMAGE' ? (
                        <img src={item.url} alt={t('Foto {n}', { n: i + 1 })} draggable={false} />
                      ) : (
                        <span className="stagebar__video">
                          <PlayIcon />
                          <span className="visually-hidden">{t('Vídeo {n}', { n: i + 1 })}</span>
                        </span>
                      )}
                      <button type="button" className="stagebar__remove" aria-label={item.kind === 'IMAGE' ? t('Tirar foto {n}', { n: i + 1 }) : t('Tirar vídeo {n}', { n: i + 1 })} disabled={sending} onClick={() => unstage(item.id)}>
                        <XIcon />
                      </button>
                    </li>
                  ))}
                  {staged.length < STAGED_MAX ? (
                    <li>
                      <button type="button" className="stagebar__add" aria-label={t('Adicionar mais fotos ou vídeos')} disabled={sending} onClick={() => galleryRef.current?.click()}>
                        <PlusIcon />
                      </button>
                    </li>
                  ) : null}
                </ul>
              </div>
            ) : null}
            {mentionPeople.length > 0 ? (
              <div className="chat__mentions">
                <ul className="mentionlist" id="chat-mentions" role="listbox" aria-label={t('Pessoas para mencionar')}>
                  {mentionPeople.map((person, i) => (
                    <li key={person.userId} role="option" aria-selected={i === mentionActive} id={`chat-mention-${i}`}>
                      <button
                        type="button"
                        tabIndex={-1}
                        className={`mentionlist__item${i === mentionActive ? ' mentionlist__item--active' : ''}`}
                        // Tocar na pessoa não tira o foco do campo (o teclado continua aberto).
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pickMention(person.username)}
                      >
                        <Avatar profile={person} size={28} />
                        <span>
                          <strong>{person.displayName || person.username}</strong>
                          <span className="muted"> @{person.username}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <form className="composer" onSubmit={send}>
              <label className="visually-hidden" htmlFor="msg">
                Mensagem para {chatName}
              </label>
              <input ref={galleryRef} type="file" multiple accept="image/*,video/*" className="visually-hidden" aria-label={t('Escolher fotos ou vídeos')} tabIndex={-1} onChange={(e) => void pickMedia(e)} />
              <input ref={fileRef} type="file" multiple accept={CHAT_FILE_ACCEPT} className="visually-hidden" aria-label={t('Escolher arquivo')} tabIndex={-1} onChange={(e) => void pickFile(e)} />
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="visually-hidden" aria-label={t('Tirar foto')} tabIndex={-1} onChange={(e) => void pickMedia(e)} />
              {recording ? (
                <VoiceRecorderBar mode={recording} slide={voiceSlide} control={voiceControl} onSend={sendVoice} onCancel={() => setRecording(false)} onProblem={setProblem} />
              ) : (
                <div className="composer__pill">
                  <button type="button" className="composer__camera" aria-label={t('Tirar foto')} disabled={sending} onClick={() => cameraRef.current?.click()}>
                    <CameraIcon />
                  </button>
                  <textarea
                    ref={inputRef}
                    id="msg"
                    className="composer__input composer__input--pill"
                    rows={1}
                    value={draft}
                    maxLength={MESSAGE_MAX}
                    placeholder={staged.length > 0 ? t('Adicione uma legenda…') : t('Mensagem…')}
                    role={isGroup ? 'combobox' : undefined}
                    aria-autocomplete={isGroup ? 'list' : undefined}
                    aria-expanded={isGroup ? mentionPeople.length > 0 : undefined}
                    aria-controls={mentionPeople.length > 0 ? 'chat-mentions' : undefined}
                    aria-activedescendant={mentionPeople.length > 0 ? `chat-mention-${mentionActive}` : undefined}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      noteTyping(e.target.value);
                      if (isGroup) {
                        setCaret(e.target.selectionStart);
                        setMentionIndex(0);
                      }
                    }}
                    onSelect={isGroup ? (e) => setCaret(e.currentTarget.selectionStart) : undefined}
                    onFocus={isGroup ? (e) => setCaret(e.currentTarget.selectionStart) : undefined}
                    onBlur={() => setCaret(null)}
                    onPaste={pasteMedia}
                    onKeyDown={(e) => {
                      // Lista de @menção aberta: setas escolhem, Enter/Tab marca a pessoa, Esc fecha.
                      if (mentionPeople.length > 0) {
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          const step = e.key === 'ArrowDown' ? 1 : -1;
                          setMentionIndex((mentionActive + step + mentionPeople.length) % mentionPeople.length);
                          return;
                        }
                        if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                          const person = mentionPeople[mentionActive];
                          if (person) {
                            e.preventDefault();
                            pickMention(person.username);
                            return;
                          }
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setMentionDismissed(draft);
                          return;
                        }
                      }
                      // Enter envia no computador; Shift+Enter quebra a linha. No celular o botão envia.
                      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover: hover)').matches) void send(e);
                    }}
                  />
                  {/* Emoji e GIF sempre à mão, como a figurinha do Instagram: dá para mandar um GIF sem escrever nada. */}
                  <CommentTools combined disabled={sending} closeKey={sentCount} onEmoji={(emoji) => setDraft((current) => (Array.from(current).length < MESSAGE_MAX ? current + emoji : current))} onGif={(gif) => setPendingGif(gif)} />
                  {draft.trim() !== '' || staged.length > 0 || pendingGif ? (
                    <>
                      {/* Escrevendo (ou com foto/GIF na fila): o canto vira o botão de enviar, como no Instagram. */}
                      <button
                        type="submit"
                        className="composer__sendtext"
                        disabled={sending}
                        aria-busy={sending || undefined}
                        aria-label={t('Enviar')}
                        // Tocar em enviar não tira o foco do campo: o teclado não fecha (o botão some logo depois, e o foco iria junto).
                        onPointerDown={(e) => {
                          if (document.activeElement === inputRef.current) e.preventDefault();
                        }}
                        onMouseDown={(e) => {
                          if (document.activeElement === inputRef.current) e.preventDefault();
                        }}
                        // iPhone: o toque tira o foco do campo antes do clique, o teclado fecha, a tela se mexe e o clique se perde.
                        // Com o campo em foco, envia já no fim do toque e segura o clique que viria depois.
                        onTouchEnd={(e) => {
                          if (document.activeElement !== inputRef.current) return;
                          e.preventDefault();
                          void send(e as unknown as FormEvent);
                        }}
                      >
                        <ArrowUpIcon />
                      </button>
                    </>
                  ) : (
                    <span className="composer__tools">
                      <AttachMenu disabled={sending} onFile={() => fileRef.current?.click()} onGallery={() => galleryRef.current?.click()} />
                      <button
                        type="button"
                        className="composer__tool composer__mic"
                        aria-label={t('Gravar áudio (segure para gravar e solte para enviar)')}
                        onPointerDown={holdMic}
                        onContextMenu={(e) => e.preventDefault()}
                        onClick={() => {
                          // Toque no celular já foi tratado pelo gesto; aqui é o clique do mouse ou o teclado.
                          if (Date.now() - lastTouchAt.current < 800) return;
                          setProblem(undefined);
                          setRecording('locked');
                        }}
                      >
                        <MicIcon />
                      </button>
                      {micHint ? (
                        <span className="composer__michint" role="status">
                          {t('Segure para gravar, solte para enviar')}
                        </span>
                      ) : null}
                    </span>
                  )}
                </div>
              )}
            </form>
          </div>
        </>
      ) : data.left ? (
        <LeftGroupBar conversationId={conversationId} />
      ) : data.request === 'INCOMING' && data.other ? (
        <MessageRequestBar conversationId={conversationId} other={data.other} onAccepted={view.reload} />
      ) : (
        <Notice>{t('Vocês não se seguem mais. O histórico continua aqui; para mandar mensagem, siga a pessoa.')}</Notice>
      )}

      {actionsFor ? (
        <MessagePopup
          message={actionsFor}
          conversationId={conversationId}
          canSend={data.canSend}
          onClose={() => setActionsFor(undefined)}
          onReply={() => startReply(actionsFor)}
          onSelect={() => setSelected([actionsFor.id])}
          onReacted={(reactions) => patchMessage(actionsFor.id, { reactions })}
          onDeleted={(updated) => setMessages((current) => mergeMessages(current, [updated]))}
        />
      ) : null}

      {reactionsFor ? (
        <ReactionsSheet
          message={messages.find((m) => m.id === reactionsFor.id) ?? reactionsFor}
          conversationId={conversationId}
          canSend={data.canSend}
          onClose={() => setReactionsFor(undefined)}
          onReacted={(reactions) => patchMessage(reactionsFor.id, { reactions })}
        />
      ) : null}

      {(() => {
        const item = staged.find((x) => x.id === editingId);
        return item ? <ImageEditor key={item.id} file={item.file} onDone={(file) => applyEdit(item.id, file)} onCancel={() => setEditingId(undefined)} /> : null;
      })()}
      {pendingDelete ? (
        <div className="undobar" role="status">
          <span>{pendingDelete.length === 1 ? t('Mensagem apagada') : `${pendingDelete.length} mensagens apagadas`}</span>
          <button type="button" onClick={undoDelete}>
            {t('Desfazer')}
          </button>
        </div>
      ) : null}

      {deleting ? (
        <Sheet title={t('Apagar mensagens')} onClose={() => (bulkBusy ? undefined : setDeleting(false))}>
          <Confirm danger question={chosen.length === 1 ? t('Apagar esta mensagem para todos? Você terá alguns segundos para desfazer.') : t('Apagar {length} mensagens para todos? Você terá alguns segundos para desfazer.', { length: chosen.length })} confirmLabel={t('Apagar para todos')} busy={bulkBusy} onCancel={() => setDeleting(false)} onConfirm={deleteChosen} />
        </Sheet>
      ) : null}

      {mapFor ? <PlaceMapSheet inviteId={match?.id} otherName={data.other?.displayName ?? ''} place={mapFor.place} onClose={() => setMapFor(undefined)} /> : null}

      {suggesting && match ? (
        <SuggestionsSheet
          title={placeAgreed ? t('Trocar o lugar combinado') : t('Onde vocês vão se ver?')}
          agreedName={agreed?.name}
          searchOpen={suggesting === 'search'}
          inviteId={match.id}
          conversationId={conversationId}
          otherName={data.other?.displayName ?? ''}
          messages={messages}
          since={match.createdAt}
          onClose={() => setSuggesting(undefined)}
          onSent={(message) => {
            // A folha continua aberta mostrando a confirmação ("Voltar ao chat" fecha).
            stickToEnd.current = true;
            setMessages((current) => mergeMessages(current, [message]));
          }}
        />
      ) : null}
    </div>
  );
}

/** Grupo de que você saiu (ou que foi excluído): as mensagens até ali ficam para ler; excluir tira a conversa da sua lista. */
function LeftGroupBar({ conversationId }: { conversationId: string }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  async function forget() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api.forgetConversation(conversationId);
      navigate('/conversas');
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setBusy(false);
    }
  }
  return (
    <div className="leftbar" role="status">
      <p className="muted">{t('Você não faz mais parte deste grupo. As mensagens até a sua saída continuam aqui para você.')}</p>
      {problem ? <p className="sugcard__problem">{problem}</p> : null}
      {confirming ? (
        <Confirm danger question={t('Excluir esta conversa? Ela some da sua lista e as mensagens somem para você.')} confirmLabel={t('Excluir conversa')} busy={busy} onCancel={() => setConfirming(false)} onConfirm={() => void forget()} />
      ) : (
        <Button full variant="secondary" onClick={() => setConfirming(true)}>
          {t('Excluir conversa')}
        </Button>
      )}
    </div>
  );
}

/** Um clipe só na barra de mensagem: toca e escolhe, num menu em cima, documento ou fotos e vídeos (como no WhatsApp). */
function AttachMenu({ disabled, onFile, onGallery }: { disabled?: boolean; onFile: () => void; onGallery: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const choose = (pick: () => void) => {
    setOpen(false);
    pick();
  };
  return (
    <span ref={rootRef} className="attachmenu">
      <button type="button" className={`composer__tool${open ? ' composer__tool--on' : ''}`} aria-label={t('Anexar')} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.5 11.5 12.6 19.4a5 5 0 0 1-7.1-7.1l8.1-8.1a3.3 3.3 0 0 1 4.7 4.7l-8.1 8.1a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4" />
        </svg>
      </button>
      {open ? (
        <span className="attachmenu__list" role="menu">
          <button type="button" role="menuitem" className="attachmenu__item" onClick={() => choose(onFile)}>
            <span className="attachmenu__icon attachmenu__icon--doc" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5M9 13h6M9 17h6" />
              </svg>
            </span>
            {t('Documento')}
          </button>
          <button type="button" role="menuitem" className="attachmenu__item" onClick={() => choose(onGallery)}>
            <span className="attachmenu__icon attachmenu__icon--media" aria-hidden="true">
              <PhotoIcon />
            </span>
            {t('Fotos e vídeos')}
          </button>
        </span>
      ) : null}
    </span>
  );
}

/**
 * Linha da lista de conversas: tocar abre; segurar (ou botão direito) mostra o menu suspenso com Prévia, Fixar,
 * Silenciar, Marcar como lida, Arquivar, Ver perfil e Apagar/Sair, como no WhatsApp. O menu, a prévia e a
 * confirmação dividem uma entrada no histórico: o "voltar" fecha e a lista continua onde estava.
 */
function PeekLink({ item, to, className, children, onPrefsChanged, ...rest }: { item: ConversationItem; to: string; className: string; children: ReactNode; onPrefsChanged: () => void; 'aria-current'?: 'page' | undefined }) {
  const [layer, setLayer] = useState<'menu' | 'peek' | 'remove' | undefined>();
  const press = useLongPress(() => setLayer('menu'), true);
  const close = useCallback(() => setLayer(undefined), []);
  useHistoryLayer(CONV_LAYER, layer !== undefined, close);
  const anchorId = `convrow-${item.id}`;
  return (
    <>
      <Link {...press} {...rest} id={anchorId} to={to} className={`${className} convrow--press`}>
        {children}
      </Link>
      {layer === 'menu' ? <ChatRowMenu item={item} anchorId={anchorId} onClose={close} onPeek={() => setLayer('peek')} onRemove={() => setLayer('remove')} onChanged={onPrefsChanged} /> : null}
      {layer === 'peek' ? <ChatPeek item={item} onClose={close} /> : null}
      {layer === 'remove' ? (
        <ChatPrefsSheet
          confirmRemove
          conversationId={item.id}
          title={item.other ? item.other.displayName : (item.name ?? t('Grupo'))}
          pinned={item.pinned}
          muted={item.muted}
          onClose={close}
          onChanged={onPrefsChanged}
          remove={{ group: item.type === 'GROUP', community: item.community === true, left: item.left === true, onRemoved: onPrefsChanged }}
        />
      ) : null}
    </>
  );
}
