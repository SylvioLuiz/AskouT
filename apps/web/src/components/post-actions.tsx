import { useEffect, useRef, useState } from 'react';
import { shareOrigin } from '../lib/public-origin.ts';
import { Sheet } from './agenda.tsx';
import { CropEditor } from './crop.tsx';
import { EventDates } from './event-dates.tsx';
import { CommentGifView, CommentTools, ReplyBanner, ReplyButton } from './comment-tools.tsx';
import { removeComment, replyPrefill, threadComments } from '../lib/comment-threads.ts';
import { EventKindPicker } from './event-kind-picker.tsx';
import { EventExtrasFields } from './event-extras.tsx';
import { EditEventSheet } from './event-edit.tsx';
import { extrasDraftFrom, extrasFromDraft } from '../lib/event-extras.ts';
import type { EventExtrasDraft } from '../lib/event-extras.ts';
import { ArrowUpIcon, CropIcon, HeartIcon, TrashIcon } from './icons.tsx';
import { VenueLogo } from './venue-logo.tsx';
import { Avatar, Button, Confirm, Field, Loading, Notice } from './ui.tsx';
import { ShareSheet } from './share-sheet.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import { cropPostPhoto } from '../lib/image.ts';
import type { CropRect } from '../lib/crop.ts';
import { toApiError } from '../lib/errors.ts';
import { trackShare } from './dwell.tsx';
import { timeAgo } from '../lib/format.ts';
import { applyMention, mentionQueryAt, splitMentions } from '../lib/mentions.ts';
import { eventProblem, isoToLocalInput, localToIso, POST_CAPTION_MAX } from '../lib/post-draft.ts';
import { postLink, postShareText } from '../lib/share.ts';
import { chatLinkMessage } from '../lib/share-targets.ts';
import { cardCaption, cardInvite } from '../lib/share-card.ts';
import type { ShareCard } from '../lib/share-card.ts';
import { formatWhen } from '../lib/chat.ts';
import type { CommentGif, EventKind, PostComment, PostView, PublicProfile, ReportReason } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

export type PostGone = 'deleted' | 'hidden' | 'archived';

// ---------- Menu ⋯ ----------

/** Opções do post: de outra pessoa (denunciar, não tenho interesse) ou suas (editar, ajustar, arquivar, excluir). */
export function PostMenuSheet({ post, onClose, onEdit, onAdjust, onReport, onArchiveToggle, onNotInterested, onDelete, onRemoveTag, onRestoreTag, busy }: {
  post: PostView;
  onClose: () => void;
  onEdit: () => void;
  onAdjust: () => void;
  onReport: () => void;
  onArchiveToggle: () => void;
  onNotInterested: () => void;
  onDelete: () => void;
  /** Só quando você está marcado (marcação aceita) no post de outra pessoa. */
  onRemoveTag?: (() => void) | undefined;
  /** Só quando você removeu a sua marcação no post de outra pessoa: aceitar de novo. */
  onRestoreTag?: (() => void) | undefined;
  busy: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const item = (label: string, hint: string, onClick: () => void, extra?: { danger?: boolean; icon?: boolean }) => (
    <li>
      <button type="button" className={`sharelist__item${extra?.danger ? ' sharelist__item--danger' : ''}`} onClick={onClick} disabled={busy}>
        <strong>
          {label}
          {extra?.icon ? (
            <>
              {' '}
              <span className="inlineicon">
                <CropIcon />
              </span>
            </>
          ) : null}
        </strong>
        <span>{hint}</span>
      </button>
    </li>
  );
  return (
    <Sheet title={t('Opções do post')} onClose={onClose}>
      {confirming ? (
        <Confirm danger question={t('Excluir este post? As fotos, curtidas e comentários são removidos.')} confirmLabel={t('Excluir')} busy={busy} onCancel={() => setConfirming(false)} onConfirm={onDelete} />
      ) : post.mine ? (
        <ul className="sharelist">
          {item('Editar', t('Legenda, local e dados do evento.'), onEdit)}
          {item('Ajustar', t('Recortar as fotos que você enviou.'), onAdjust, { icon: true })}
          {item(post.archived ? t('Desarquivar') : 'Arquivar', post.archived ? t('O post volta para o seu perfil e o feed.') : t('Só você vê. Sai do feed e do seu perfil.'), onArchiveToggle)}
          {item('Excluir', t('Apaga o post para sempre.'), () => setConfirming(true), { danger: true })}
        </ul>
      ) : (
        <ul className="sharelist">
          {onRemoveTag ? item(t('Remover minha marcação'), t('O post sai do seu perfil e você deixa de aparecer marcado.'), onRemoveTag) : null}
          {onRestoreTag ? item(t('Publicações marcadas'), t('Este post está oculto do seu perfil. Mostre de volta em Configurações > Publicações marcadas.'), onRestoreTag) : null}
          {item('Denunciar', t('Conteúdo que não deveria estar aqui.'), onReport, { danger: true })}
          {item(t('Não tenho interesse'), t('Deixa de mostrar este post no seu feed.'), onNotInterested)}
        </ul>
      )}
    </Sheet>
  );
}

// ---------- Denunciar ----------

const REASONS: { id: ReportReason; label: string }[] = [
  { id: 'SPAM', label: t('Spam ou propaganda') },
  { id: 'OFFENSIVE', label: t('Ofensivo ou discurso de ódio') },
  { id: 'NUDITY', label: t('Nudez ou conteúdo sexual') },
  { id: 'VIOLENCE', label: t('Violência') },
  { id: 'FALSE_INFO', label: t('Informação falsa') },
  { id: 'OTHER', label: t('Outro motivo') },
];

export function ReportSheet({ postId, onClose, onDone }: { postId: string; onClose: () => void; onDone: () => void }) {
  return (
    <ReasonSheet
      title={t('Denunciar post')}
      doneText={t('Obrigado por avisar. A equipe vai analisar, e você não verá mais este post.')}
      submit={(reason, details) => api.reportPost(postId, reason, details)}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

/** Aba de denúncia: escolhe o motivo, escreve detalhes (opcional) e envia pela função recebida. */
export function ReasonSheet({ title, doneText, extra, submit, onClose, onDone }: { title: string; doneText: string; extra?: string; submit: (reason: ReportReason, details?: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<ReportReason | undefined>();
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const [sent, setSent] = useState(false);

  async function send() {
    if (!reason) return;
    setBusy(true);
    setMessage(undefined);
    try {
      await submit(reason, details.trim() || undefined);
      setSent(true);
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Sheet title={t('Denúncia enviada')} onClose={onDone}>
        <p>{doneText}</p>
        <Button full onClick={onDone}>
          {t('Fechar')}
        </Button>
      </Sheet>
    );
  }
  return (
    <Sheet title={title} onClose={onClose}>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {extra ? <p className="muted">{extra}</p> : null}
      <div className="reasons" role="radiogroup" aria-label={t('Motivo da denúncia')}>
        {REASONS.map((r) => (
          <label key={r.id} className={`reasons__item${reason === r.id ? ' reasons__item--on' : ''}`}>
            <input type="radio" name="motivo" checked={reason === r.id} onChange={() => setReason(r.id)} />
            <span>{r.label}</span>
          </label>
        ))}
      </div>
      <Field label={t('Detalhes (opcional)')} value={details} onChange={setDetails} multiline maxLength={300} />
      <Button full disabled={!reason} loading={busy} onClick={() => send()}>
        {t('Enviar denúncia')}
      </Button>
    </Sheet>
  );
}

// ---------- Comentários ----------

function CommentRow({ comment, reply, onDelete, onLike, onReport, onReply, busy }: { comment: PostComment; reply: boolean; onDelete: () => void; onLike: () => void; onReport: () => void; onReply: () => void; busy: boolean }) {
  return (
    <li className={`comment${reply ? ' comment--reply' : ''}`}>
      {comment.venue ? (
        <Link to={`/bares/${encodeURIComponent(comment.venue.id)}`} aria-label={t('Página de {name}', { name: comment.venue.name })}>
          <VenueLogo name={comment.venue.name} logoUrl={comment.venue.logoUrl} size={32} />
        </Link>
      ) : (
        <Link to={`/u/${encodeURIComponent(comment.author.username)}`} aria-label={t('Perfil de {username}', { username: comment.author.username })}>
          <Avatar profile={comment.author} size={32} />
        </Link>
      )}
      <div className="comment__body">
        <p>
          {comment.venue ? (
            <Link to={`/bares/${encodeURIComponent(comment.venue.id)}`} className="comment__name">
              {comment.venue.name} <span className="tag tag--event">{t('Local')}</span>
            </Link>
          ) : (
            <Link to={`/u/${encodeURIComponent(comment.author.username)}`} className="comment__name">
              {comment.author.username}
            </Link>
          )}{' '}
          <span className="muted">{timeAgo(comment.createdAt, new Date())}</span>
        </p>
        {comment.body ? (
        <p className="comment__text">
          {splitMentions(comment.body, comment.mentions ?? []).map((part, index) =>
            part.mention ? (
              <Link key={index} to={`/u/${encodeURIComponent(part.mention)}`} className="comment__mention">
                {part.text}
              </Link>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
        </p>
        ) : null}
        {comment.gif ? <CommentGifView gif={comment.gif} /> : null}
        <ReplyButton name={comment.venue?.name ?? comment.author.username} onReply={onReply} />
      </div>
      <button type="button" className={`comment__like${comment.likedByMe ? ' comment__like--on' : ''}`} onClick={onLike} aria-pressed={comment.likedByMe} aria-label={comment.likedByMe ? t('Descurtir comentário') : t('Curtir comentário')}>
        <HeartIcon filled={comment.likedByMe} />
        {comment.likeCount > 0 ? <span>{comment.likeCount}</span> : null}
      </button>
      {!comment.mine ? (
        <button type="button" className="comment__report" onClick={onReport} aria-label={t('Denunciar comentário de {name}', { name: comment.venue?.name ?? comment.author.username })}>
          {t('Denunciar')}
        </button>
      ) : null}
      {comment.canDelete ? (
        <button type="button" className="comment__del" onClick={onDelete} disabled={busy} aria-label={t('Apagar comentário')}>
          <TrashIcon />
        </button>
      ) : null}
    </li>
  );
}

export function CommentsSheet({ postId, onClose, onCountChange }: { postId: string; onClose: () => void; onCountChange: (delta: number) => void }) {
  const [items, setItems] = useState<PostComment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | undefined>();
  const [reporting, setReporting] = useState<PostComment | undefined>();
  /** Comentário sendo respondido. */
  const [replyTo, setReplyTo] = useState<PostComment | undefined>();
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = mentionQueryAt(text);
  const debouncedQuery = useDebounced(query, 250);
  const [people, setPeople] = useState<PublicProfile[]>([]);
  useEffect(() => {
    if (debouncedQuery === undefined || debouncedQuery.length === 0) {
      setPeople([]);
      return;
    }
    let live = true;
    api.searchProfiles(debouncedQuery, 5).then((found) => live && setPeople(found)).catch(() => live && setPeople([]));
    return () => {
      live = false;
    };
  }, [debouncedQuery]);

  async function toggleLike(comment: PostComment) {
    const next = !comment.likedByMe;
    const patch = (liked: boolean, count: number) => setItems((current) => current.map((c) => (c.id === comment.id ? { ...c, likedByMe: liked, likeCount: count } : c)));
    patch(next, Math.max(0, comment.likeCount + (next ? 1 : -1)));
    try {
      const result = await api.likeComment(postId, comment.id, next);
      patch(result.liked, result.likeCount);
    } catch (failure) {
      patch(comment.likedByMe, comment.likeCount);
      setError(toApiError(failure).message);
    }
  }

  async function load(offset: number) {
    setError(undefined);
    try {
      const page = await api.postComments(postId, { limit: 20, offset });
      setItems((current) => (offset === 0 ? page.items : [...current, ...page.items]));
      setHasMore(page.hasMore);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setLoaded(true);
    }
  }
  useEffect(() => {
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  async function send(gif?: CommentGif) {
    const body = text.trim();
    if (!body && !gif) return;
    setBusy(true);
    setError(undefined);
    try {
      const created = await api.addComment(postId, body, gif, replyTo?.id);
      setItems((current) => [...current, created]);
      onCountChange(1);
      setText('');
      setReplyTo(undefined);
      if (!created.parentId) requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: 'nearest' }));
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  function startReply(comment: PostComment) {
    setReplyTo(comment);
    // Comentário do bar: não marca a pessoa que administra.
    setText((current) => replyPrefill(current, comment.venue ? undefined : comment.author.username, comment.mine));
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  /** Comentário esperando a confirmação para ser apagado. */
  const [askDelete, setAskDelete] = useState<PostComment | undefined>();

  async function remove(comment: PostComment) {
    setAskDelete(undefined);
    setDeleting(comment.id);
    setError(undefined);
    try {
      await api.deleteComment(postId, comment.id);
      setItems((current) => removeComment(current, comment.id));
      if (replyTo?.id === comment.id) setReplyTo(undefined);
      onCountChange(-1);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setDeleting(undefined);
    }
  }

  return (
    <Sheet title={t('Comentários')} onClose={onClose}>
      {reporting ? (
        <ReasonSheet
          title={t('Denunciar comentário')}
          doneText={t('Obrigado por avisar. A equipe vai analisar o comentário.')}
          submit={(reason, details) => api.reportComment(postId, reporting.id, reason, details)}
          onClose={() => setReporting(undefined)}
          onDone={() => setReporting(undefined)}
        />
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {askDelete ? (
        <Confirm danger question={t('Apagar este comentário? Não dá para desfazer.')} confirmLabel={t('Apagar')} busy={deleting === askDelete.id} onConfirm={() => void remove(askDelete)} onCancel={() => setAskDelete(undefined)} />
      ) : null}
      {!loaded ? <Loading /> : null}
      {loaded && items.length === 0 && !error ? <p className="comments__empty">{t('Seja o primeiro a comentar')}</p> : null}
      <ul className="comments">
        {threadComments(items).map(({ comment: c, reply }) => (
          <CommentRow key={c.id} comment={c} reply={reply} busy={deleting === c.id} onDelete={() => setAskDelete(c)} onLike={() => void toggleLike(c)} onReport={() => setReporting(c)} onReply={() => startReply(c)} />
        ))}
      </ul>
      {hasMore ? (
        <Button variant="quiet" small onClick={() => load(items.length)}>
          {t('Ver mais comentários')}
        </Button>
      ) : null}
      <div ref={endRef} />
      <form
        className="comments__form"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="visually-hidden" htmlFor="comment-input">
          {t('Escreva um comentário')}
        </label>
        {query !== undefined && query.length > 0 && people.length > 0 ? (
          <ul className="mentionlist" aria-label={t('Pessoas para marcar')}>
            {people.map((person) => (
              <li key={person.userId}>
                <button type="button" className="mentionlist__item" onClick={() => setText((current) => applyMention(current, person.username))}>
                  <Avatar profile={person} size={28} />
                  <span>
                    <strong>{person.username}</strong>
                    {person.displayName ? <span className="muted"> {person.displayName}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {replyTo ? <ReplyBanner name={replyTo.venue?.name ?? replyTo.author.username} onCancel={() => setReplyTo(undefined)} /> : null}
        <div className="commentbox">
          <input ref={inputRef} id="comment-input" className="commentbox__input" value={text} onChange={(event) => setText(event.target.value)} maxLength={520} placeholder={t('Escreva um comentário')} autoComplete="off" enterKeyHint="send" />
          {text.trim() !== '' ? (
            <button type="submit" className="commentbox__send" disabled={busy} aria-label={t('Publicar comentário')} aria-busy={busy || undefined}>
              <ArrowUpIcon />
            </button>
          ) : null}
        </div>
        <CommentTools disabled={busy} onEmoji={(emoji) => setText((current) => current + emoji)} onGif={(gif) => void send(gif)} />
      </form>
    </Sheet>
  );
}

// ---------- Editar ----------

/** `eventOnly`: aberto da página do evento; continua sendo evento (sem a troca para post comum). */
export function EditPostSheet(props: { post: PostView; onClose: () => void; onSaved: (post: PostView) => void; eventOnly?: boolean }) {
  // Evento edita na mesma tela da criação (Quando / Onde / Tipo / Quem vê); o local é opcional.
  if (props.post.event) return <EditEventSheet post={props.post} onClose={props.onClose} onSaved={props.onSaved} />;
  return <EditPlainPostSheet {...props} />;
}

function EditPlainPostSheet({ post, onClose, onSaved, eventOnly = false }: { post: PostView; onClose: () => void; onSaved: (post: PostView) => void; eventOnly?: boolean }) {
  const [caption, setCaption] = useState(post.caption ?? '');
  const [placeName, setPlaceName] = useState(post.placeName ?? '');
  const [placeAddress, setPlaceAddress] = useState(post.placeAddress ?? '');
  const [kind, setKind] = useState<'POST' | 'EVENT'>(post.event ? 'EVENT' : 'POST');
  const [title, setTitle] = useState(post.event?.title ?? '');
  const [eventKind, setEventKind] = useState<EventKind>(post.event?.kind ?? 'OTHER');
  const [starts, setStarts] = useState(post.event?.startsAt ? isoToLocalInput(post.event.startsAt) : '');
  const [ends, setEnds] = useState(post.event?.endsAt ? isoToLocalInput(post.event.endsAt) : '');
  const [extras, setExtras] = useState<EventExtrasDraft>(() => extrasDraftFrom(post.event?.extras));
  const extraOptions = useAsync(() => (kind === 'EVENT' ? api.eventExtras().then((r) => r.items) : Promise.resolve(null)), [kind === 'EVENT']);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();

  async function save() {
    setMessage(undefined);
    const place = placeName.trim() ? { name: placeName.trim(), address: placeAddress.trim() || null } : null;
    // O início só precisa estar no futuro se a pessoa mudou o horário.
    const unchanged = post.event?.startsAt && starts === isoToLocalInput(post.event.startsAt);
    // Evento cuja data ainda está em votação: sem data nova, continua esperando a votação.
    const dateByPoll = post.event !== null && post.event.startsAt === null && !starts;
    if (kind === 'EVENT') {
      const problem = eventProblem({ title, kind: eventKind, startsAt: starts, endsAt: ends, dateByPoll }, place, unchanged ? new Date(0) : new Date());
      if (problem) {
        setMessage({ tone: 'error', text: problem });
        return;
      }
    }
    setBusy(true);
    try {
      const updated = await api.editPost(post.id, {
        caption: caption.trim() || null,
        placeName: place?.name ?? null,
        placeAddress: place?.address ?? null,
        event:
          kind === 'EVENT'
            ? {
                title: title.trim(),
                kind: eventKind,
                startsAt: localToIso(starts),
                endsAt: ends ? localToIso(ends) : null,
                // Sem a lista carregada, não manda `extras` e as respostas ficam como estavam.
                ...(extraOptions.data ? { extras: extrasFromDraft(extras, extraOptions.data) } : {}),
              }
            : null,
      });
      onSaved(updated);
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
      setBusy(false);
    }
  }

  return (
    <Sheet title={eventOnly ? t('Editar evento') : t('Editar post')} onClose={onClose}>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {eventOnly ? null : (
      <div className="segmented" role="group" aria-label={t('Tipo de publicação')}>
        <button type="button" className={`segmented__tab${kind === 'POST' ? ' segmented__tab--on' : ''}`} aria-pressed={kind === 'POST'} onClick={() => setKind('POST')}>
          {t('Post')}
        </button>
        <button type="button" className={`segmented__tab${kind === 'EVENT' ? ' segmented__tab--on' : ''}`} aria-pressed={kind === 'EVENT'} onClick={() => setKind('EVENT')}>
          {t('Evento')}
        </button>
      </div>
      )}
      {kind === 'EVENT' ? (
        <>
          <Field label={t('Nome do evento')} value={title} onChange={setTitle} maxLength={120} />
          <EventKindPicker value={eventKind} onChange={setEventKind} />
          <EventDates starts={starts} ends={ends} onStarts={setStarts} onEnds={setEnds} />
          <EventExtrasFields options={extraOptions.data ?? []} value={extras} onChange={setExtras} />
        </>
      ) : null}
      <Field label={t('Descrição')} value={caption} onChange={setCaption} multiline maxLength={POST_CAPTION_MAX + 20} hint={`${Array.from(caption).length}/${POST_CAPTION_MAX}`} />
      <Field label={t('Local (opcional)')} value={placeName} onChange={setPlaceName} maxLength={120} />
      {placeName.trim() ? <Field label={t('Endereço (opcional)')} value={placeAddress} onChange={setPlaceAddress} maxLength={200} /> : null}
      <Button full loading={busy} disabled={Array.from(caption).length > POST_CAPTION_MAX} onClick={() => save()}>
        {t('Salvar')}
      </Button>
    </Sheet>
  );
}

// ---------- Ajustar (recortar as fotos já publicadas) ----------

async function toDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(t('Não foi possível abrir a foto.'));
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(t('Não foi possível abrir a foto.')));
    reader.readAsDataURL(blob);
  });
}

export function AdjustSheet({ post, onClose, onSaved }: { post: PostView; onClose: () => void; onSaved: (post: PostView) => void }) {
  const uploads = post.images.filter((i) => i.kind === 'UPLOAD' && i.path);
  const [chosen, setChosen] = useState<string | undefined>(uploads.length === 1 ? uploads[0]?.id : undefined);
  const [source, setSource] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();

  useEffect(() => {
    setSource(undefined);
    const image = uploads.find((i) => i.id === chosen);
    if (!image?.path) return;
    let cancelled = false;
    toDataUrl(api.assetUrl(image.path))
      .then((url) => {
        if (!cancelled) setSource(url);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setMessage({ tone: 'error', text: failure instanceof Error ? failure.message : t('Não foi possível abrir a foto.') });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);

  async function apply(rect: CropRect) {
    if (!source || !chosen) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const cropped = await cropPostPhoto(source, rect);
      onSaved(await api.adjustPostImage(post.id, chosen, cropped));
    } catch (failure) {
      setMessage({ tone: 'error', text: failure instanceof Error ? failure.message : toApiError(failure).message });
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('Ajustar foto')} onClose={onClose}>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {uploads.length === 0 ? <p className="muted">{t('Só fotos que você enviou podem ser ajustadas. A foto de um local não pode ser recortada.')}</p> : null}
      {uploads.length > 1 ? (
        <>
          <p className="muted">{t('Escolha a foto para recortar.')}</p>
          <ul className="composegrid" aria-label={t('Fotos do post')}>
            {uploads.map((image, i) => (
              <li key={image.id} className={`composegrid__item${image.id === chosen ? ' composegrid__item--on' : ''}`}>
                <button type="button" className="composegrid__pick" onClick={() => setChosen(image.id)} aria-label={t('Ajustar foto {i}', { i: i + 1 })} aria-pressed={image.id === chosen}>
                  {image.path ? <img src={api.assetUrl(image.path)} alt="" /> : null}
                  <span className="composegrid__n">{i + 1}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {chosen && !source && !message ? <Loading shape="block" /> : null}
      {chosen && source ? <CropEditor key={chosen} source={source} busy={busy} onApply={(rect) => void apply(rect)} onCancel={onClose} /> : null}
      {chosen ? <p className="muted">{t('O recorte parte da foto já publicada (até 720 px).')}</p> : null}
    </Sheet>
  );
}

// ---------- Compartilhar ----------

export function SharePostSheet({ post, onClose }: { post: PostView; onClose: () => void }) {
  const url = postLink(shareOrigin(), post.id);
  return <ShareLinkSheet url={url} text={postShareText(post.author.username)} card={async () => postCard(post, url)} onShared={() => trackShare('POST', post.id)} onClose={onClose} />;
}

/** Cartão do post para o Instagram/Stories: a primeira foto, o texto do post e quem postou. */
export function postCard(post: PostView, url: string): ShareCard {
  const who = post.venue?.name ?? `@${post.author.username}`;
  const photo = post.images.find((image) => image.path);
  const title = post.event?.title ?? post.caption?.trim() ?? post.placeName ?? t('{name} no AskouT', { name: who });
  const lines = [post.event ? formatWhen(post.event.startsAt, post.event.endsAt, new Date()) : '', post.placeName ?? '', who].filter((line) => line && line !== title);
  return {
    kicker: post.event ? t('Evento') : t('Post'),
    title,
    lines,
    imageUrl: photo?.path ? api.assetUrl(photo.path) : null,
    url,
    caption: cardCaption({ title, lines, url, invite: cardInvite(post.event ? 'event' : 'post'), tags: post.placeName ? [post.placeName] : [] }),
    name: `askout-${post.event?.title ?? post.author.username}`,
  };
}

/** Compartilhar um link: numa ou mais conversas do app (com mensagem opcional) ou fora dele (copiar, WhatsApp, Instagram, menu do aparelho). */
export function ShareLinkSheet({ url, text, card, send, onShared, onClose }: {
  url: string;
  text: string;
  card?: () => Promise<ShareCard>;
  /** Envio dentro do app no lugar do link em texto (ex.: o cartão de um perfil). Os atalhos de fora continuam com o link. */
  send?: (conversationId: string, message: string | undefined) => Promise<unknown>;
  onShared?: () => void;
  onClose: () => void;
}) {
  return (
    <ShareSheet
      link={{ title: t('AskouT'), text, url }}
      {...(card ? { card } : {})}
      send={send ?? ((conversationId, message) => api.sendText(conversationId, chatLinkMessage(text, url, message)))}
      onShared={onShared}
      onClose={onClose}
    />
  );
}
