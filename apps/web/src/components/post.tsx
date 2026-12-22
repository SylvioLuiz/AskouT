import { LikersSheet } from './post-likers.tsx';
import { dateByPollLabel } from '../lib/event-page.ts';
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import { CarouselIcon, CalendarIcon, CommentIcon, HeartIcon, MoreIcon, RepostIcon, SendIcon, VolumeIcon, VolumeOffIcon } from './icons.tsx';
import { SoundToggle } from './sound-toggle.tsx';
import { hasSound } from '../lib/sound.ts';
import { AdjustSheet, CommentsSheet, EditPostSheet, PostMenuSheet, ReportSheet, SharePostSheet } from './post-actions.tsx';
import type { PostGone } from './post-actions.tsx';
import { VenueLogo } from './venue-logo.tsx';
import { PosterEvent } from './poster.tsx';
import { OtherDates } from './other-dates.tsx';
import { ShareEventPostSheet } from './share-event.tsx';
import { VenueLink } from './venue-link.tsx';
import { Avatar, Button, EmptyState, ErrorState, Loading } from './ui.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import type { ApiError } from '../lib/errors.ts';
import { DOUBLE_TAP_MS, formatWhen, isDoubleTap } from '../lib/chat.ts';
import { haptic } from '../lib/haptics.ts';
import { feedRatio } from '../lib/crop.ts';
import { trackClick, useDwell } from './dwell.tsx';
import type { DwellSource } from '../lib/dwell.ts';
import { timeAgo } from '../lib/format.ts';
import type { ExploreEvent, HomeFeedItem, HomeFeedPage, PlaceEventFeedItem, PostImage, PostView, PostsPage } from '../lib/types.ts';
import { fillSlots } from '../lib/feed-fill.ts';
import { mergeByDate, publishedTime } from '../lib/feed-merge.ts';
import { readCache, refreshFirstPage, writeCache } from '../lib/screen-cache.ts';
import { replayFirst } from '../hooks.ts';
import type { CachedFirst } from '../hooks.ts';
import { Link, navigate } from '../router.tsx';
import { PostMediaViewer } from './post-media-viewer.tsx';
import { heroEventKey, heroImageKey, isPlainClick, launchHero } from '../lib/hero.ts';
import { DateRail } from './date-rail.tsx';
import { railBefore, railMonths } from '../lib/date-rail.ts';
import type { RailMonth } from '../lib/date-rail.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';

/**
 * Som dos vídeos controlado de fora (no cartaz o botão fica no rodapé, junto das ações, e não em cima do vídeo,
 * onde o botão ⋯ cobria). Sem ele, cada vídeo tem o próprio botão por cima.
 */
const PostSound = createContext<{ muted: boolean; setMuted: (muted: boolean) => void } | null>(null);

/**
 * Botão pequeno de seguir o local, ao lado do nome dele no post. Só aparece para quem ainda não segue;
 * depois de seguir vira "Seguindo" (tocar de novo desfaz). Servidor antigo (sem o campo): não mostra.
 */
function VenueFollowChip({ venueId, name, following, onDark }: { venueId: string; name: string; following: boolean | undefined; onDark?: boolean }) {
  const [state, setState] = useState<boolean | undefined>(following);
  const [shown] = useState(following === false);
  const [busy, setBusy] = useState(false);
  if (!shown) return null;
  async function toggle() {
    if (busy) return;
    const was = state === true;
    setBusy(true);
    setState(!was);
    try {
      const r = was ? await api.unfollowVenue(venueId) : await api.followVenue(venueId);
      setState(r.following);
    } catch {
      setState(was);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className={`venuefollow${state ? ' venuefollow--on' : ''}${onDark ? ' venuefollow--dark' : ''}`}
      onClick={toggle}
      disabled={busy}
      aria-pressed={state === true}
      aria-label={state ? t('Deixar de seguir {name}', { name }) : t('Seguir {name}', { name })}
    >
      {state ? t('Seguindo') : t('Seguir')}
    </button>
  );
}

function Slide({ image, index, total, onFirstLoad, onOpen, onTap }: { image: PostImage; index: number; total: number; onFirstLoad?: (w: number, h: number) => void; onOpen?: (index: number, el?: Element) => void; /** Com dois toques ligado, o Carousel cuida do toque (decide entre abrir e curtir). */ onTap?: (index: number, x: number, y: number) => void }) {
  const [failed, setFailed] = useState(false);
  // O navegador só deixa o vídeo começar sozinho sem som; quem quiser o som toca no botão.
  const shared = useContext(PostSound);
  const [ownMuted, setOwnMuted] = useState(true);
  const muted = shared ? shared.muted : ownMuted;
  const videoRef = useRef<HTMLVideoElement>(null);
  const toggleSound = () => {
    const next = !muted;
    if (videoRef.current) videoRef.current.muted = next;
    setOwnMuted(next);
  };
  // Som mudado pelo botão do rodapé.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);
  // Toca sozinho quando o vídeo aparece na tela (e é o item visível do carrossel) e pausa quando sai.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !image.videoPath) return;
    video.muted = muted;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void video.play().catch(() => undefined);
        else video.pause();
      },
      { threshold: 0.6 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [image.videoPath]);
  return (
    <figure className="pcarousel__slide" aria-label={t('{kind} {index} de {total}', { kind: image.videoPath ? t('Vídeo') : t('Foto'), index: index + 1, total })}>
      {image.videoPath ? (
        <video
          ref={videoRef}
          data-hero={heroImageKey(image.id)}
          src={api.assetUrl(image.videoPath)}
          poster={image.path ? api.assetUrl(image.path) : undefined}
          controls
          muted
          loop
          playsInline
          preload="auto"
          aria-label={t('Vídeo {index} de {total}', { index: index + 1, total })}
          onLoadedMetadata={(event) => {
            if (index === 0) onFirstLoad?.(event.currentTarget.videoWidth, event.currentTarget.videoHeight);
          }}
        />
      ) : image.path && !failed ? (
        <img
          src={api.assetUrl(image.path)}
          data-hero={heroImageKey(image.id)}
          alt=""
          loading={index === 0 ? 'lazy' : 'eager'}
          referrerPolicy="no-referrer"
          className={onOpen ? 'pcarousel__open' : undefined}
          onClick={onTap ? (event) => onTap(index, event.clientX, event.clientY) : onOpen ? (event) => onOpen(index, event.currentTarget) : undefined}
          onError={() => setFailed(true)}
          onLoad={(event) => {
            if (index === 0) onFirstLoad?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight);
          }}
        />
      ) : (
        <span className="pcarousel__missing">{t('Foto indisponível')}</span>
      )}
      {hasSound(image) && !shared ? <SoundToggle muted={muted} onToggle={toggleSound} shifted={total > 1} /> : null}
      {image.kind === 'PLACE' ? <figcaption>{t('Foto:')} {image.photoAuthor ? `${image.photoAuthor} · ` : ''}Google</figcaption> : null}
    </figure>
  );
}

/** Fotos lado a lado, que se arrastam com o dedo; mostra "2/5" quando há mais de uma. */
/** `onOpen`: tocar numa foto abre o destino do post (a foto em tela cheia, o evento ou o local). */
/** `onDoubleTap`: dois toques na foto curtem (como no Instagram); um toque só abre depois de esperar o segundo. */
export function Carousel({ images, onOpen, onDoubleTap }: { images: PostImage[]; onOpen?: (index: number, el?: Element) => void; onDoubleTap?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [ratio, setRatio] = useState(4 / 5);
  const lastTap = useRef<{ at: number; x: number; y: number } | undefined>(undefined);
  const openTimer = useRef<number | undefined>(undefined);
  const [burst, setBurst] = useState(0);
  useEffect(() => () => window.clearTimeout(openTimer.current), []);
  function tap(slide: number, x: number, y: number) {
    const now = Date.now();
    if (isDoubleTap(lastTap.current, { at: now, x, y })) {
      lastTap.current = undefined;
      window.clearTimeout(openTimer.current);
      setBurst((n) => n + 1);
      haptic('tick');
      onDoubleTap?.();
      return;
    }
    lastTap.current = { at: now, x, y };
    window.clearTimeout(openTimer.current);
    if (onOpen) openTimer.current = window.setTimeout(() => onOpen(slide, ref.current?.children[slide]?.querySelector('img, video') ?? undefined), DOUBLE_TAP_MS);
  }
  function onScroll() {
    const el = ref.current;
    if (!el || el.clientWidth === 0) return;
    setIndex(Math.min(images.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
  }
  function go(to: number) {
    const el = ref.current;
    if (el) el.scrollTo({ left: to * el.clientWidth, behavior: 'smooth' });
  }
  return (
    <div className="pcarousel" style={{ '--carousel-ratio': String(ratio) } as CSSProperties}>
      <div className="pcarousel__track" ref={ref} onScroll={onScroll} role="group" aria-label={t('Fotos e vídeo do post')} tabIndex={images.length > 1 ? 0 : undefined}>
        {images.map((image, i) => (
          <Slide key={image.id} image={image} index={i} total={images.length} onFirstLoad={(w, h) => setRatio(feedRatio(w, h))} onOpen={onOpen} onTap={onDoubleTap ? tap : undefined} />
        ))}
      </div>
      {burst > 0 ? (
        <span key={burst} className="pcarousel__burst" aria-hidden="true" onAnimationEnd={() => setBurst(0)}>
          <HeartIcon filled />
        </span>
      ) : null}
      {images.length > 1 ? (
        <>
          <span className="pcarousel__count" aria-hidden="true">
            {index + 1}/{images.length}
          </span>
          <div className="pcarousel__dots">
            {images.map((image, i) => (
              <button key={image.id} type="button" className={`pcarousel__dot${i === index ? ' pcarousel__dot--on' : ''}`} onClick={() => go(i)} aria-label={t('Ir para a foto {i}', { i: i + 1 })} aria-current={i === index ? 'true' : undefined} />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Evento publicado como post, em formato de cartaz: foto, nome, lugar, horário e "Eu vou". */
function EventPostCard({ post, event, onShare }: { post: PostView; event: NonNullable<PostView['event']>; onShare?: () => void }) {
  const first = post.images[0];
  return (
    <PosterEvent
      eventId={post.id}
      title={event.title}
      startsAt={event.startsAt}
      endsAt={event.endsAt}
      whenText={event.startsAt ? formatWhen(event.startsAt, event.endsAt, new Date()) : dateByPollLabel()}
      venue={<VenueLink venueId={post.placeVenueId} name={post.placeName ?? t('Evento')} />}
      image={first?.path ? api.assetUrl(first.path) : null}
      fallback={<span className="poster__kind" aria-hidden="true">{t('Evento')}</span>}
      hideGoing={post.mine}
      otherDates={post.otherDates}
      {...(onShare ? { onShare } : {})}
    />
  );
}

export function PostCard({ post: initial, onGone, asEvent, poster, track, openComments, openLikes, eventInTitle }: { post: PostView; onGone?: (id: string, why: PostGone) => void; asEvent?: boolean; poster?: boolean; track?: DwellSource; /** Abre já com os comentários à vista (veio de um aviso de comentário). */ openComments?: boolean; /** Abre já com quem curtiu por cima (veio de um aviso de curtida). */ openLikes?: boolean; /** O nome do evento já está no título da página: não repete a linha "Evento". */ eventInTitle?: boolean }) {
  const dwellRef = useDwell<HTMLElement>('POST', initial.id, track ?? false);
  const [post, setPost] = useState(initial);
  const [sheet, setSheet] = useState<'menu' | 'edit' | 'adjust' | 'report' | 'comments' | 'share' | 'likes' | undefined>(openComments ? 'comments' : openLikes ? 'likes' : undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [myTag, setMyTag] = useState(initial.myTag);
  const [tagBusy, setTagBusy] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);

  async function answerTag(action: 'accept' | 'decline') {
    setTagBusy(true);
    setProblem(undefined);
    try {
      const result = await api.respondTag(post.id, action);
      setMyTag(result.status);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setTagBusy(false);
    }
  }

  async function run(action: () => Promise<unknown>, why: PostGone) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
      setSheet(undefined);
      onGone?.(post.id, why);
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setSheet(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!post.archived) return run(() => api.archivePost(post.id), 'archived');
    setBusy(true);
    try {
      await api.unarchivePost(post.id);
      setPost({ ...post, archived: false });
      setSheet(undefined);
      onGone?.(post.id, 'archived');
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setSheet(undefined);
    } finally {
      setBusy(false);
    }
  }

  /** Dois toques na foto: só curte (se já curtiu, fica como está), como no Instagram. */
  function likeFromDoubleTap() {
    if (!post.likedByMe) void toggleLike();
  }

  async function toggleLike() {
    if (likeBusy) return;
    const was = post.likedByMe;
    setPost({ ...post, likedByMe: !was, likeCount: Math.max(0, post.likeCount + (was ? -1 : 1)) });
    setLikeBusy(true);
    setProblem(undefined);
    try {
      const result = was ? await api.unlikePost(post.id) : await api.likePost(post.id);
      setPost((current) => ({ ...current, likedByMe: result.liked, likeCount: result.likeCount }));
    } catch (failure) {
      setPost((current) => ({ ...current, likedByMe: was, likeCount: Math.max(0, current.likeCount + (was ? 1 : -1)) }));
      setProblem(toApiError(failure).message);
    } finally {
      setLikeBusy(false);
    }
  }

  const eventCard = post.event && asEvent;
  // Post só de texto não tem foto para o cartaz: mostra no formato comum, com o texto em destaque.
  const textOnly = post.images.length === 0;
  const cartaz = poster === true && !eventCard && !textOnly;
  const [viewing, setViewing] = useState<number | undefined>();
  // Tocar na foto: post de evento abre o evento; post de um local abre a página do local; os outros abrem a foto em tela cheia.
  // A foto tocada cresce até o lugar dela na tela que abre (como no Instagram): a capa do evento ou a foto em tela cheia.
  function openMedia(index: number, el?: Element) {
    if (post.event) {
      launchHero(el, heroEventKey(post.id), { page: true });
      navigate(`/eventos/${encodeURIComponent(post.id)}`);
    } else if (post.venue) navigate(`/bares/${encodeURIComponent(post.venue.id)}`);
    else {
      const image = post.images[index];
      if (image && !image.videoPath) launchHero(el, heroImageKey(image.id));
      setViewing(index);
    }
  }
  const hasVideo = post.images.some((i) => i.videoPath);
  const [muted, setMuted] = useState(true);
  const sound = useMemo(() => ({ muted, setMuted }), [muted]);
  const withSound = post.images.some(hasSound);
  return (
    <article className="post" ref={dwellRef} onClickCapture={track ? (ev) => { if ((ev.target as Element).closest('a')) trackClick('POST', initial.id, track); } : undefined}>
      {post.repostedBy ? (
        <p className="post__repost">
          <RepostIcon />
          <span>
            <Link to={`/u/${encodeURIComponent(post.repostedBy.username)}`}>{post.repostedBy.username}</Link> {t('repostou')}
            {post.repostedAt ? <span className="post__repostwhen"> · {timeAgo(post.repostedAt, new Date())}</span> : null}
          </span>
        </p>
      ) : null}
      {cartaz ? null : (
      <header className="post__head">
        {post.venue ? (
          <Link to={`/bares/${encodeURIComponent(post.venue.id)}`} className="post__author">
            <VenueLogo name={post.venue.name} logoUrl={post.venue.logoUrl} size={36} />
            <strong>{post.venue.name}</strong>
          </Link>
        ) : (
          <Link to={`/u/${encodeURIComponent(post.author.username)}`} className="post__author">
            <Avatar profile={post.author} size={36} />
            <strong>{post.author.username}</strong>
          </Link>
        )}
        {post.venue && !post.mine ? <VenueFollowChip venueId={post.venue.id} name={post.venue.name} following={post.venue.following} /> : null}
        <Link to={`/posts/${encodeURIComponent(post.id)}`} className="post__when">
          {timeAgo(post.createdAt, new Date())}
          {post.edited ? ' · editado' : ''}
        </Link>
        <button type="button" className="iconbtn post__more" onClick={() => setSheet('menu')} aria-label={t('Mais opções do post')} aria-haspopup="dialog">
          <MoreIcon />
        </button>
      </header>
      )}
      {post.archived ? <p className="muted">{t('Arquivado: só você vê este post.')}</p> : null}
      {problem ? <p className="field__error">{problem}</p> : null}
      {myTag === 'PENDING' ? (
        <div className="callout">
          <p className="callout__text">
            <strong>{post.author.username}</strong> {t('marcou você neste post. Se aceitar, ele aparece no seu perfil e no seu feed.')}
          </p>
          <div className="row-actions">
            <Button small loading={tagBusy} onClick={() => answerTag('accept')}>
              {t('Aceitar')}
            </Button>
            <Button small variant="secondary" disabled={tagBusy} onClick={() => answerTag('decline')}>
              {t('Recusar')}
            </Button>
          </div>
        </div>
      ) : null}
      {post.event && eventCard ? <EventPostCard post={post} event={post.event} onShare={() => setSheet('share')} /> : null}
      {post.event && !eventCard && !eventInTitle ? (
        <p className="post__event">
          <span className="post__eventbadge">{t('Evento')}</span> <strong>{post.event.title}</strong>
          <span className="muted"> · {eventWhen(post.event.startsAt)}</span>
        </p>
      ) : null}
      {cartaz ? (
        <div className={`poster poster--post${hasVideo ? ' poster--video' : ''}${post.images.length > 1 ? ' poster--multi' : ''}`}>
          <div className="poster__stage">
          <div className="poster__media">
            <PostSound.Provider value={sound}>
              <Carousel key={post.images.map((i) => i.id).join()} images={post.images} onOpen={openMedia} onDoubleTap={likeFromDoubleTap} />
            </PostSound.Provider>
          </div>
          <div className="poster__scrim poster__scrim--post" aria-hidden="true" />
          <div className="poster__top">
            <div className="poster__who">
              {post.venue ? (
                <Link to={`/bares/${encodeURIComponent(post.venue.id)}`} aria-label={t('Página de {name}', { name: post.venue.name })} className="poster__avatar">
                  <VenueLogo name={post.venue.name} logoUrl={post.venue.logoUrl} size={32} />
                </Link>
              ) : (
                <Link to={`/u/${encodeURIComponent(post.author.username)}`} aria-label={t('Perfil de {username}', { username: post.author.username })} className="poster__avatar">
                  <Avatar profile={post.author} size={32} />
                </Link>
              )}
              <span className="poster__whotext">
                {post.venue ? (
                  <span className="poster__namerow">
                    <Link to={`/bares/${encodeURIComponent(post.venue.id)}`} className="poster__name">{post.venue.name}</Link>
                    {!post.mine ? <VenueFollowChip venueId={post.venue.id} name={post.venue.name} following={post.venue.following} onDark /> : null}
                  </span>
                ) : (
                  <Link to={`/u/${encodeURIComponent(post.author.username)}`} className="poster__name">{post.author.username}</Link>
                )}
                {(post.placeName || post.linkedEvent) && !post.venue ? (
                  <span className="poster__sub">
                    {post.linkedEvent ? <Link to={`/eventos/${encodeURIComponent(post.linkedEvent.id)}`}>{post.linkedEvent.title}</Link> : <VenueLink venueId={post.placeVenueId} name={post.placeName ?? ''} />}
                    {' · '}
                    <Link to={`/posts/${encodeURIComponent(post.id)}`}>{timeAgo(post.createdAt, new Date())}{post.edited ? ' · editado' : ''}</Link>
                  </span>
                ) : (
                <Link to={`/posts/${encodeURIComponent(post.id)}`} className="poster__sub">
                  {timeAgo(post.createdAt, new Date())}
                  {post.edited ? ' · editado' : ''}
                </Link>
                )}
              </span>
            </div>
            <button type="button" className="poster__round" onClick={() => setSheet('menu')} aria-label={t('Mais opções do post')} aria-haspopup="dialog">
              <MoreIcon />
            </button>
          </div>
          <div className="poster__bottom">
            {post.caption || post.tags.length > 0 ? (
              <div className="poster__caption">
                {post.caption ? (
                  <p className="poster__text">
                    <strong>{post.venue ? post.venue.name : post.author.username}</strong> {post.caption}
                  </p>
                ) : null}
                {post.tags.length > 0 ? (
                  <p className="poster__with">
                    Com{' '}
                    {post.tags.map((t, i) => (
                      <span key={t.user.userId}>
                        {i > 0 ? ', ' : ''}
                        <Link to={`/u/${encodeURIComponent(t.user.username)}`}>{t.user.username}</Link>
                        {t.status === 'PENDING' ? ' (aguardando)' : ''}
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          </div>
          <div className="poster__foot">
            <div className="poster__row" role="group" aria-label={t('Ações do post')}>
      <div className="poster__glass poster__glass--actions">
          <span className="likepair">
            <button type="button" className={`poster__act likepair__heart${post.likedByMe ? ' poster__act--on' : ''}`} onClick={() => void toggleLike()} aria-pressed={post.likedByMe} aria-label={post.likedByMe ? t('Descurtir') : t('Curtir')}>
              <HeartIcon filled={post.likedByMe} />
            </button>
            {post.likeCount > 0 ? (
              <button type="button" className="poster__act likepair__count" onClick={() => setSheet('likes')} aria-label={t('Ver quem curtiu ({count})', { count: post.likeCount })} aria-haspopup="dialog">
                {post.likeCount}
              </button>
            ) : null}
          </span>
          <button type="button" className="poster__act" onClick={() => setSheet('comments')} aria-label={post.commentCount > 0 ? t('Comentários ({count})', { count: post.commentCount }) : t('Comentar')}>
            <CommentIcon />
            <span>{post.commentCount > 0 ? post.commentCount : ''}</span>
          </button>
        </div>
        <span className="poster__end">
          {withSound ? (
            <button type="button" className="poster__act poster__sound" onClick={() => setMuted(!muted)} aria-pressed={muted} aria-label={muted ? t('Ligar o som') : t('Tirar o som')}>
              {muted ? <VolumeOffIcon /> : <VolumeIcon />}
            </button>
          ) : null}
          <button type="button" className="poster__act poster__share" onClick={() => setSheet('share')} aria-label={t('Compartilhar')}>
            <SendIcon />
          </button>
        </span>
      </div>
          </div>
        </div>
      ) : null}
      {eventCard || cartaz ? null : textOnly ? (post.caption ? <p className="post__textonly">{post.caption}</p> : null) : <Carousel key={post.images.map((i) => i.id).join()} images={post.images} onOpen={openMedia} onDoubleTap={likeFromDoubleTap} />}
      {viewing !== undefined ? (
        // Mesmos gestos e menu ⋯ da foto do álbum: toque mostra os marcados, ⋯ marca pessoas no ponto da foto.
        <PostMediaViewer
          post={post}
          start={viewing}
          myTag={myTag}
          onClose={() => setViewing(undefined)}
          onChanged={setPost}
          onLike={() => void toggleLike()}
          onRemoveMyTag={() => answerTag('decline')}
          onReport={() => setSheet('report')}
          onPostMenu={() => setSheet('menu')}
        />
      ) : null}
      {cartaz ? null : (
      <div className="post__actions" role="group" aria-label={t('Ações do post')}>
        <span className="likepair">
          <button type="button" className={`post__action likepair__heart${post.likedByMe ? ' post__action--on' : ''}`} onClick={() => void toggleLike()} aria-pressed={post.likedByMe} aria-label={post.likedByMe ? t('Descurtir') : t('Curtir')}>
            <HeartIcon filled={post.likedByMe} />
          </button>
          {post.likeCount > 0 ? (
            <button type="button" className="post__action likepair__count" onClick={() => setSheet('likes')} aria-label={t('Ver quem curtiu ({count})', { count: post.likeCount })} aria-haspopup="dialog">
              {post.likeCount}
            </button>
          ) : null}
        </span>
        <button type="button" className="post__action" onClick={() => setSheet('comments')} aria-label={post.commentCount > 0 ? t('Comentários ({count})', { count: post.commentCount }) : t('Comentar')}>
          <CommentIcon />
          <span>{post.commentCount > 0 ? post.commentCount : ''}</span>
        </button>
        <button type="button" className="post__action" onClick={() => setSheet('share')} aria-label={t('Compartilhar')}>
          <SendIcon />
        </button>
      </div>
      )}
      {post.linkedEvent && !cartaz ? (
        <p className="post__linkedevent">
          <CalendarIcon />
          <strong><Link to={`/eventos/${encodeURIComponent(post.linkedEvent.id)}`}>{post.linkedEvent.title}</Link></strong>
          <span className="muted">· {eventWhen(post.linkedEvent.startsAt)}</span>
        </p>
      ) : null}
      {post.placeName && !eventCard && !cartaz ? (
        <p className="post__place">
          <strong><VenueLink venueId={post.placeVenueId} name={post.placeName} /></strong>
          {post.placeAddress ? <span> · {post.placeAddress}</span> : null}
        </p>
      ) : null}
      {post.tags.length > 0 && !cartaz ? (
        <p className="post__tags">
          Com{' '}
          {post.tags.map((t, i) => (
            <span key={t.user.userId}>
              {i > 0 ? ', ' : ''}
              <Link to={`/u/${encodeURIComponent(t.user.username)}`}>{t.user.username}</Link>
              {t.status === 'PENDING' ? <span className="muted"> (aguardando)</span> : null}
            </span>
          ))}
        </p>
      ) : null}
      {post.caption && !cartaz && !textOnly ? <p className="post__caption">{post.caption}</p> : null}

      {sheet === 'likes' ? <LikersSheet postId={post.id} onClose={() => setSheet(undefined)} /> : null}
      {sheet === 'menu' ? (
        <PostMenuSheet
          post={post}
          busy={busy || tagBusy}
          onClose={() => setSheet(undefined)}
          onEdit={() => setSheet('edit')}
          onAdjust={() => setSheet('adjust')}
          onReport={() => setSheet('report')}
          onArchiveToggle={() => void toggleArchive()}
          onNotInterested={() => void run(() => api.notInterested(post.id), 'hidden')}
          onDelete={() => void run(() => api.deletePost(post.id), 'deleted')}
          onRemoveTag={myTag === 'ACCEPTED' && !post.mine ? () => void answerTag('decline').then(() => setSheet(undefined)) : undefined}
          onRestoreTag={myTag === 'DECLINED' && !post.mine ? () => navigate('/configuracao/publicacoes-marcadas') : undefined}
        />
      ) : null}
      {sheet === 'edit' ? (
        <EditPostSheet
          post={post}
          onClose={() => setSheet(undefined)}
          onSaved={(updated) => {
            setPost(updated);
            setSheet(undefined);
          }}
        />
      ) : null}
      {sheet === 'adjust' ? (
        <AdjustSheet
          post={post}
          onClose={() => setSheet(undefined)}
          onSaved={(updated) => {
            setPost(updated);
            setSheet(undefined);
          }}
        />
      ) : null}
      {sheet === 'report' ? <ReportSheet postId={post.id} onClose={() => setSheet(undefined)} onDone={() => { setSheet(undefined); onGone?.(post.id, 'hidden'); }} /> : null}
      {sheet === 'comments' ? <CommentsSheet postId={post.id} onClose={() => setSheet(undefined)} onCountChange={(delta) => setPost((current) => ({ ...current, commentCount: Math.max(0, current.commentCount + delta) }))} /> : null}
      {sheet === 'share' ? (post.event ? <ShareEventPostSheet eventId={post.id} title={post.event.title} mine={post.mine} onClose={() => setSheet(undefined)} /> : <SharePostSheet post={post} onClose={() => setSheet(undefined)} />) : null}
    </article>
  );
}

/** Evento de bar que alguém que você segue repostou, no Início. */
function PlaceEventFeedCard({ item }: { item: PlaceEventFeedItem }) {
  const e = item.event;
  return (
    <article className="post post--placeevent">
      <p className="post__repost">
        <RepostIcon />
        <span>
          <Link to={`/u/${encodeURIComponent(item.repostedBy.username)}`}>{item.repostedBy.username}</Link> {t('repostou')}
          <span className="post__repostwhen"> · {timeAgo(item.repostedAt, new Date())}</span>
        </span>
      </p>
      <Link
        to={`/eventos/${encodeURIComponent(e.id)}`}
        className="evcard__link"
        onClick={(event) => {
          if (isPlainClick(event)) launchHero(event.currentTarget.querySelector('img'), heroEventKey(e.id), { page: true });
        }}
      >
        {e.imageUrl ? <img className="post__placeimg" data-hero-card={heroEventKey(e.id)} src={e.imageUrl} alt="" loading="lazy" /> : null}
        <div className="evcard__body">
          <h3 className="evcard__title">{e.title}</h3>
          <p className="evcard__venue">{e.venueName}</p>
          <p className="evcard__when">{eventWhen(e.startsAt)}</p>
        </div>
      </Link>
      <OtherDates dates={item.otherDates} className="evcard__dates evcard__dates--post" />
    </article>
  );
}

/** Lista de posts com "Carregar mais". `load` busca uma página a partir de um deslocamento. */
/** `inject`: bloco que entra depois de `after` posts (ou no fim, se houver menos). */
/** Data em que o item entrou no feed (o repost conta pela data do repost). */
function feedAt(item: HomeFeedItem): string {
  if (item.feedAt) return item.feedAt;
  if ('type' in item) return item.repostedAt;
  return item.repostedAt ?? item.createdAt;
}

/** `poster`: posts com foto em formato de cartaz (nome e ações por cima da foto). Desligado, ficam como os eventos: nome em cima e ações embaixo. */
/** Eventos que entram no meio dos posts pela data de publicação (o "Veja mais" da Home), carregados em páginas por fora. */
export interface FeedExtras {
  events: ExploreEvent[];
  hasMore: boolean;
  loading: boolean;
  ready: boolean;
  loadMore: () => void;
  render: (event: ExploreEvent) => ReactNode;
}

/** O que o feed guarda no cache do aparelho para aparecer na hora ao voltar. */
interface CachedPostList {
  items: HomeFeedItem[];
  hasMore: boolean;
  oldest?: string | null;
}
/** No aparelho fica só o começo do feed; na memória, tudo o que já foi carregado (para a rolagem voltar ao lugar). */
const PERSISTED_FEED_ITEMS = 18;

/**
 * `cacheKey`: guarda o feed no cache do aparelho. Ao voltar para a tela, ele aparece na hora com o que tinha; a
 * busca nova corre por trás e só troca a lista quando chega (sem tela de carregamento). Uma falha nessa hora não
 * aparece: a lista antiga continua.
 */
export function PostList({ load, emptyTitle, emptyHint, emptyIcon, intro, reloadKey, inject, dateRail, enter, poster = true, extras: extraFeed, cacheKey, fill }: { /** Posts automáticos do AskouT, já em ordem: entram espaçados e, se o feed acabar antes, no fim. */ fill?: ReactNode[];  load: (offset: number, before?: string) => Promise<PostsPage | HomeFeedPage>; emptyTitle: string; emptyHint?: string; emptyIcon?: ReactNode; intro?: ReactNode; reloadKey?: string; inject?: { after: number; node: ReactNode } | { after: number; node: ReactNode }[]; dateRail?: boolean; enter?: boolean; poster?: boolean; extras?: FeedExtras; cacheKey?: string }) {
  const [cached] = useState(() => (cacheKey ? readCache<CachedPostList>(cacheKey) : undefined));
  const [page, setPage] = useState<{ hasMore: boolean } | undefined>(cached ? { hasMore: cached.hasMore } : undefined);
  const [items, setItems] = useState<HomeFeedItem[]>(cached?.items ?? []);
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);
  // Régua de datas: até onde o feed vai e, depois de um pulo, o mês escolhido (o feed mostra dali para trás).
  const [oldest, setOldest] = useState<string | null | undefined>(cached?.oldest);
  const [jump, setJump] = useState<RailMonth | undefined>();
  const sentinel = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  // Com `enter`, cada item entra com fade curto ao aparecer pela primeira vez. O escalonamento conta a partir
  // do início do lote que acabou de chegar, então a próxima página não herda atraso e quem já está na tela não reanima.
  const batchStart = useRef(0);
  const injected = jump || inject === undefined ? [] : Array.isArray(inject) ? inject : [inject];
  const fills = jump ? [] : (fill ?? []);
  const before = jump ? railBefore(jump) : undefined;
  const months = useMemo(() => (dateRail ? railMonths(new Date(), oldest) : []), [dateRail, oldest]);
  // Depois de um pulo na régua de datas, só os posts (os eventos são do agora).
  const extras = jump ? undefined : extraFeed;
  const openedAt = useRef(Date.now());
  const merged = useMemo(() => {
    const postIds = new Set(items.flatMap((p) => ('type' in p ? [] : [p.id, ...(p.otherDates ?? []).map((d) => d.id)])));
    return mergeByDate(
      { items, hasMore: page?.hasMore === true, at: (p: HomeFeedItem) => publishedTime(feedAt(p), openedAt.current) },
      {
        // Evento de pessoa que já veio como post não aparece duas vezes, nem em outra data.
        items: extras ? extras.events.filter((e) => !postIds.has(e.id) && !e.otherDates?.some((d) => postIds.has(d.id))) : [],
        hasMore: extras ? extras.hasMore || !extras.ready : false,
        at: (e: ExploreEvent) => publishedTime(e.publishedAt, openedAt.current),
      },
    );
  }, [items, page, extras]);
  const shown = useRef(0);
  shown.current = merged.items.length;
  const freshRound = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const sameItem = (a: HomeFeedItem, b: HomeFeedItem) => a.id === b.id && 'type' in a === 'type' in b;
  /** `quiet`: atualização com a lista já na tela. Não mostra carregando nem erro; a lista só troca quando a resposta chega. */
  async function more(offset: number, from = before, quiet = false) {
    if (!quiet) {
      setLoading(true);
      setError(undefined);
    }
    try {
      const next = await load(offset, from);
      // A resposta da rede chegou: um cache que ainda viesse depois não passa por cima dela.
      freshRound.current += 1;
      const fresh = next.items as HomeFeedItem[];
      // Quem já desceu além da primeira página continua vendo o que carregou embaixo (a tela não pula).
      const keepTail = quiet && window.scrollY > 300;
      const tail = keepTail ? itemsRef.current.filter((c) => !fresh.some((f) => sameItem(f, c))) : [];
      setPage(tail.length > 0 ? { hasMore: page?.hasMore ?? next.hasMore } : next);
      batchStart.current = offset === 0 ? (quiet ? shown.current : 0) : shown.current;
      if (offset === 0 && !from && 'oldestAt' in next && next.oldestAt !== undefined) setOldest(next.oldestAt);
      setItems((current) => (offset === 0 ? refreshFirstPage(current, fresh, keepTail, sameItem) : [...current, ...fresh.filter((p) => !current.some((c) => sameItem(c, p)))]));
      if (quiet) setError(undefined);
    } catch (failure) {
      if (!quiet || itemsRef.current.length === 0) setError(toApiError(failure));
    } finally {
      if (!quiet) setLoading(false);
    }
  }
  // Guarda o feed (fora de um pulo na régua de datas, que é só uma consulta).
  useEffect(() => {
    if (!cacheKey || jump || !page) return;
    const value: CachedPostList = { items, hasMore: page.hasMore, oldest };
    writeCache(cacheKey, value, { ...value, items: items.slice(0, PERSISTED_FEED_ITEMS), hasMore: page.hasMore || items.length > PERSISTED_FEED_ITEMS });
  }, [cacheKey, jump, page, items, oldest]);
  function jumpTo(month: RailMonth | undefined) {
    setJump(month);
    setPage(undefined);
    setItems([]);
    void more(0, month ? railBefore(month) : undefined);
    const node = top.current;
    if (node) window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().top + window.scrollY - 72), behavior: 'auto' });
  }
  useLayoutEffect(() => {
    // Com a lista na tela (do cache ou de antes), atualiza por trás, sem esvaziar nem mostrar carregando.
    if (cacheKey && !jump && itemsRef.current.length > 0) {
      void more(0, undefined, true);
      return;
    }
    // Primeira abertura desta lista aqui: se a primeira página já veio antes neste aparelho, ela aparece na hora
    // (antes de a tela ser desenhada) e a nova troca quando chega.
    if (!jump && itemsRef.current.length === 0) {
      const replay = api.replayFromCache(() => load(0, undefined));
      if (replay) {
        const round = ++freshRound.current;
        replay.then(
          (next) => {
            if (round !== freshRound.current) return;
            flushSync(() => {
              setPage(next);
              if ('oldestAt' in next && next.oldestAt !== undefined) setOldest(next.oldestAt);
              setItems(next.items as HomeFeedItem[]);
            });
          },
          () => undefined,
        );
        void more(0, undefined, true);
        return;
      }
    }
    setJump(undefined);
    setPage(undefined);
    setItems([]);
    void more(0, undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);
  // Rolar até perto do fim carrega a próxima página sozinho. Depois de um erro, só o "Tentar de novo" continua.
  // Com eventos no meio, carrega a lista que está segurando o feed (a que parou mais no alto).
  const next = merged.next;
  const busy = loading || extras?.loading === true;
  function loadNext() {
    if (next === 'posts') void more(items.length);
    else if (next === 'extras' && extras) {
      batchStart.current = shown.current;
      extras.loadMore();
    }
  }
  const extraCount = extras?.events.length ?? 0;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !next || busy || error || typeof IntersectionObserver === 'undefined') return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadNext();
      },
      { rootMargin: '400px 0px' },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, busy, error, items.length, extraCount]);
  const rail = months.length > 0 ? <DateRail months={months} onJump={(i) => jumpTo(i === 0 ? undefined : months[i])} /> : null;
  const banner = jump ? (
    <div className="feedjump">
      <span>{t('Mostrando desde {month}', { month: jumpLabel.format(new Date(jump.year, jump.month, 15)) })}</span>
      <button type="button" className="btn btn--ghost btn--small" onClick={() => jumpTo(undefined)}>{t('Voltar ao mais recente')}</button>
    </div>
  ) : null;
  if (error && items.length === 0) return <div ref={top}>{banner}<ErrorState message={error.message} onRetry={() => void more(0)} />{rail}</div>;
  if (!page || (extras && !extras.ready) || (merged.items.length === 0 && next)) return <div ref={top}>{banner}<Loading shape="posts" />{rail}</div>;
  if (merged.items.length === 0) {
    return (
      <div ref={top}>
        {banner}
        <EmptyState title={jump ? t('Nada publicado até aqui') : emptyTitle} icon={jump ? undefined : emptyIcon}>{jump ? null : emptyHint}</EmptyState>
        {injected.map((i) => (<Fragment key={i.after}>{i.node}</Fragment>))}
        {fills.length > 0 ? <div className="postlist postlist--fill">{fills.slice(0, fillSlots(0, fills.length, false).length)}</div> : null}
        {rail}
      </div>
    );
  }
  const slots = fillSlots(merged.items.length, fills.length, next !== null);
  return (
    <div className="postlist" ref={top}>
      {intro}
      {banner}
      {merged.items.map((entry, index) => {
        return (
          <div
            className={enter ? 'postlist__item enter' : 'postlist__item'}
            style={enter ? ({ '--enter-i': Math.min(Math.max(index - batchStart.current, 0), 5) } as CSSProperties) : undefined}
            data-feed-at={dateRail ? new Date(entry.at).toISOString() : undefined}
            key={entry.kind === 'extra' ? `ev:${entry.item.id}` : 'type' in entry.item ? `place:${entry.item.id}` : entry.item.id}
          >
            {entry.kind === 'extra' ? (
              extras?.render(entry.item)
            ) : 'type' in entry.item ? (
              <PlaceEventFeedCard item={entry.item} />
            ) : (
              <PostCard post={entry.item} asEvent poster={poster} track="FEED" onGone={(id) => setItems((current) => current.filter((p) => 'type' in p || p.id !== id))} />
            )}
            {/* Com mais por vir, o bloco espera a lista chegar à posição dele (não fica no fim e depois pula). */}
            {injected.filter((i) => index === (next ? i.after : Math.min(i.after, merged.items.length)) - 1).map((i) => (<Fragment key={i.after}>{i.node}</Fragment>))}
            {slots.flatMap((after, i) => (after === index + 1 ? [fills[i]] : []))}
          </div>
        );
      })}
      {error ? <ErrorState message={error.message} onRetry={() => void more(items.length)} /> : null}
      {next ? (
        <div className="more" ref={sentinel}>
          {busy ? <Loading shape="posts" rows={1} /> : typeof IntersectionObserver === 'undefined' ? <Button variant="secondary" onClick={loadNext}>{t('Carregar mais')}</Button> : null}
        </div>
      ) : null}
      {rail}
    </div>
  );
}

const jumpLabel = new Intl.DateTimeFormat(intlLocale(), { month: 'long', year: 'numeric' });

/** Grade de quadrados do perfil: toque abre o post. */
const eventFmt = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
function eventWhen(iso: string | null): string {
  return iso ? eventFmt.format(new Date(iso)) : dateByPollLabel();
}

/** Grade de posts de uma pessoa. `kind` separa eventos de posts comuns; `quiet` não mostra o aviso de lista vazia. */
export function PostGrid({ username, kind, quiet, onCount }: { username: string; kind?: 'event' | 'post'; quiet?: boolean; onCount?: (total: number) => void }) {
  const [page, setPage] = useState<PostsPage | undefined>();
  const [items, setItems] = useState<PostView[]>([]);
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);
  /** `cached`: a grade já está na tela vinda do cache; a busca corre por trás, sem carregando e sem erro. */
  async function more(offset: number, cached?: CachedFirst) {
    if (!cached) {
      setLoading(true);
      setError(undefined);
    }
    try {
      const next = await api.userPosts(username, { limit: 18, offset }, kind);
      cached?.stop();
      setPage(next);
      if (next.total !== null) onCount?.(next.total);
      setItems((current) => (offset === 0 ? next.items : [...current, ...next.items]));
    } catch (failure) {
      if (!cached) setError(toApiError(failure));
    } finally {
      setLoading(false);
    }
  }
  useLayoutEffect(() => {
    // Já aberta antes neste aparelho: aparece na hora com o cache e troca quando a busca nova chega.
    const cached = replayFirst(() => api.userPosts(username, { limit: 18, offset: 0 }, kind), (next) => {
      setPage(next);
      if (next.total !== null) onCount?.(next.total);
      setItems(next.items);
    });
    if (!cached) {
      setPage(undefined);
      setItems([]);
    }
    void more(0, cached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, kind]);
  if (error && items.length === 0) return <ErrorState message={error.message} onRetry={() => void more(0)} />;
  if (!page) return <Loading shape="grid" />;
  if (items.length === 0) return quiet ? null : <EmptyState title={t('Nenhum post ainda')}>{t('Posts com fotos, vídeos e textos aparecem aqui.')}</EmptyState>;
  return (
    <>
      <ul className="postgrid" aria-label={t('Posts')}>
        {items.map((post) => {
          const first = post.images[0];
          return (
            <li key={post.id}>
              <Link to={`/posts/${encodeURIComponent(post.id)}`} onClick={(event) => { if (first && isPlainClick(event)) launchHero(event.currentTarget.querySelector('img'), heroImageKey(first.id), { page: true }); }} className="postgrid__item" aria-label={post.caption ? t('Post: {caption}', { caption: post.caption }) : t('Abrir post')}>
                {first?.path ? <img src={api.assetUrl(first.path)} alt="" loading="lazy" referrerPolicy="no-referrer" /> : !first && (post.event?.title || post.caption) ? <span className="postgrid__text"><span className="postgrid__clamp">{post.event?.title ?? post.caption}</span></span> : <span className="postgrid__none" />}
                {post.event ? <span className="postgrid__event">{t('Evento')}</span> : null}
                {post.images.length > 1 ? (
                  <span className="postgrid__multi" aria-label={`${post.images.length} fotos`}>
                    <CarouselIcon />
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
      {page.hasMore ? (
        <div className="more">
          <Button variant="secondary" loading={loading} onClick={() => more(items.length)}>
            {t('Carregar mais')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
