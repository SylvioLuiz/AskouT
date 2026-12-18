import { useEffect, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { HeartIcon, MoreIcon, TagIcon, UserIcon } from './icons.tsx';
import { PhotoViewer } from './photo-viewer.tsx';
import { Avatar, Button, Field, Loading, EmptyState } from './ui.tsx';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { showToast } from '../lib/toast.ts';
import type { PostView, PublicProfile } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

const who = (p: PublicProfile) => p.displayName || `@${p.username}`;

/**
 * Fotos do post em tela cheia, com os mesmos gestos e o mesmo menu ⋯ da foto do álbum:
 * toque rápido mostra (ou esconde) quem está marcado naquela foto; embaixo, quem postou, curtir e os marcados;
 * no ⋯, quem postou marca pessoas tocando no ponto da foto e tira marcações; quem foi marcado se tira; os outros denunciam.
 */
export function PostMediaViewer({
  post,
  start,
  myTag,
  onClose,
  onChanged,
  onLike,
  onRemoveMyTag,
  onReport,
  onPostMenu,
}: {
  post: PostView;
  start: number;
  /** A sua marcação neste post (a do cartão, que muda quando você responde). */
  myTag: PostView['myTag'];
  onClose: () => void;
  onChanged: (post: PostView) => void;
  onLike: () => void;
  onRemoveMyTag: () => Promise<void>;
  onReport: () => void;
  /** Abre as opções do post (editar, arquivar, excluir...) por cima da foto. */
  onPostMenu: () => void;
}) {
  const [index, setIndex] = useState(start);
  const [sheet, setSheet] = useState<'menu' | undefined>();
  const [showTags, setShowTags] = useState(false);
  /** Marcando: esperando o toque no ponto; depois, o ponto escolhido (abre a lista de pessoas). */
  const [tagging, setTagging] = useState(false);
  const [spot, setSpot] = useState<{ x: number; y: number } | undefined>();
  const [busy, setBusy] = useState(false);
  const image = post.images[index];
  const credit = image?.uploadedBy ?? post.author;
  // Trocou de foto: sai do modo de marcar e esconde as marcações (igual ao álbum).
  useEffect(() => {
    setTagging(false);
    setSpot(undefined);
    setShowTags(false);
  }, [index]);
  if (!image) return null;

  async function run(job: () => Promise<PostView>, done?: string) {
    setBusy(true);
    try {
      onChanged(await job());
      if (done) showToast(done, 1800);
    } catch (failure) {
      showToast(toApiError(failure).message, 2500);
    }
    setBusy(false);
  }

  function tapped(i: number, point: { x: number; y: number } | null) {
    if (i !== index) return;
    if (tagging) {
      if (point) setSpot(point);
      return;
    }
    setShowTags((v) => !v);
  }

  const overlay = (i: number) => {
    const img = post.images[i];
    if (!img || i !== index) return null;
    const spots = post.tags.filter((tag) => tag.spot?.imageId === img.id);
    return (
      <span className="tagspots">
        {(showTags || tagging) &&
          spots.map(({ user, spot: s }) => (
            <Link key={user.userId} to={`/u/${encodeURIComponent(user.username)}`} className={`tagspot${s!.y > 0.8 ? ' tagspot--up' : ''}`} style={{ left: `${s!.x * 100}%`, top: `${s!.y * 100}%` }}>
              {who(user)}
            </Link>
          ))}
        {spot && tagging ? <span className="tagspot tagspot--new" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }} aria-hidden="true">?</span> : null}
        {!showTags && !tagging && spots.length > 0 ? (
          <button type="button" className="tagspots__hint" aria-label={t('Ver quem está marcado')} onClick={() => setShowTags(true)}>
            <UserIcon />
          </button>
        ) : null}
      </span>
    );
  };

  const footer = tagging ? (
    <div className="albumfoot albumfoot--tagging">
      <p className="albumfoot__hint">{t('Toque onde a pessoa está na foto')}</p>
      <Button small variant="secondary" onClick={() => { setTagging(false); setSpot(undefined); }}>
        {t('Concluir')}
      </Button>
    </div>
  ) : (
    <div className="albumfoot">
      <div className="albumfoot__row">
        {/* A foto foi enviada por outra pessoa (ex.: outro organizador trocou a capa): o crédito é de quem enviou. */}
        <Link to={`/u/${encodeURIComponent(credit.username)}`} className="albumfoot__author">
          <Avatar profile={credit} size={32} />
          <span>{credit === post.author ? (post.mine ? t('Você') : who(credit)) : who(credit)}</span>
        </Link>
        <button type="button" className={`albumfoot__btn${post.likedByMe ? ' is-on' : ''}`} aria-pressed={post.likedByMe} aria-label={post.likedByMe ? t('Descurtir') : t('Curtir')} onClick={onLike}>
          <HeartIcon filled={post.likedByMe} />
        </button>
        <button type="button" className="albumfoot__count" disabled aria-label={post.likeCount === 1 ? t('1 curtida') : t('{n} curtidas', { n: post.likeCount })}>
          {post.likeCount}
        </button>
      </div>
      {post.tags.length > 0 ? (
        <div className="albumfoot__tags" aria-label={t('Marcados')}>
          <TagIcon />
          {post.tags.map(({ user, status }) => (
            <Link key={user.userId} to={`/u/${encodeURIComponent(user.username)}`} className="albumfoot__tag">
              <Avatar profile={user} size={22} />
              {who(user)}
              {status === 'PENDING' ? <span className="albumfoot__vissrc">{t('aguardando')}</span> : null}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <PhotoViewer
        images={post.images}
        start={start}
        onClose={onClose}
        downloadName={`askout-${post.author.username}`}
        onIndex={setIndex}
        onTap={tapped}
        overlay={overlay}
        footer={footer}
        actions={
          <button type="button" className="photoview__btn" aria-label={t('Mais opções')} onClick={() => setSheet('menu')}>
            <MoreIcon />
          </button>
        }
      />
      {sheet === 'menu' ? (
        <MediaMenu
          post={post}
          myTag={myTag}
          busy={busy}
          onClose={() => setSheet(undefined)}
          onTagMode={() => {
            setSheet(undefined);
            setTagging(true);
            setShowTags(true);
          }}
          onUntag={(userId) => void run(() => api.untagPost(post.id, userId), t('Marcação removida'))}
          onRemoveMyTag={() => {
            setSheet(undefined);
            void onRemoveMyTag();
          }}
          onReport={() => {
            setSheet(undefined);
            onReport();
          }}
          onPostMenu={() => {
            setSheet(undefined);
            onPostMenu();
          }}
        />
      ) : null}
      {spot && tagging ? (
        <PeoplePicker
          post={post}
          imageId={image.id}
          onClose={() => setSpot(undefined)}
          onPick={(person) => {
            const at = spot;
            setSpot(undefined);
            void run(() => api.tagPostPhoto(post.id, person.userId, image.id, at));
          }}
        />
      ) : null}
    </>
  );
}

/** Menu ⋯ da foto do post, no formato do da foto do álbum. */
function MediaMenu({ post, myTag, busy, onClose, onTagMode, onUntag, onRemoveMyTag, onReport, onPostMenu }: { post: PostView; myTag: PostView['myTag']; busy: boolean; onClose: () => void; onTagMode: () => void; onUntag: (userId: string) => void; onRemoveMyTag: () => void; onReport: () => void; onPostMenu: () => void }) {
  // Evento: marcar é convidar, e isso é feito pelos convites da página do evento.
  const canTag = post.mine && !post.event;
  return (
    <Sheet title={post.mine ? t('Sua foto') : t('Foto de {name}', { name: who(post.author) })} onClose={onClose}>
      {canTag && post.tags.length > 0 ? (
        <div className="albumcard__requests">
          <h3 className="albumcard__subtitle">{t('Marcados')}</h3>
          <ul className="albumpeoplelist">
            {post.tags.map(({ user, status }) => (
              <li key={user.userId} className="albumcard__request">
                <Link to={`/u/${encodeURIComponent(user.username)}`} className="albumperson">
                  <Avatar profile={user} size={36} />
                  <span className="albumperson__name">
                    {who(user)}
                    {status === 'PENDING' ? <span className="muted"> ({t('aguardando')})</span> : null}
                  </span>
                </Link>
                <Button small variant="quiet" disabled={busy} onClick={() => onUntag(user.userId)}>
                  {t('Tirar')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ul className="menulist">
        {canTag ? (
          <li>
            <button type="button" className="menulist__item" onClick={onTagMode}>
              <span>{t('Marcar pessoas')}</span>
            </button>
          </li>
        ) : null}
        {!post.mine && (myTag === 'ACCEPTED' || myTag === 'PENDING') ? (
          <li>
            <button type="button" className="menulist__item" disabled={busy} onClick={onRemoveMyTag}>
              <span>{t('Remover minha marcação')}</span>
            </button>
          </li>
        ) : null}
        <li>
          <button type="button" className="menulist__item" onClick={onPostMenu}>
            <span>{t('Opções do post')}</span>
          </button>
        </li>
        {!post.mine ? (
          <li>
            <button type="button" className="menulist__item menulist__item--danger" onClick={onReport}>
              <span>{t('Denunciar')}</span>
            </button>
          </li>
        ) : null}
      </ul>
    </Sheet>
  );
}

/** Quem marcar no ponto tocado: digita o nome ou escolhe entre os amigos (você não entra: na sua foto não se marca). */
function PeoplePicker({ post, imageId, onPick, onClose }: { post: PostView; imageId: string; onPick: (person: PublicProfile) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const friends = useAsync(() => api.friends(), []);
  const here = new Set(post.tags.filter((tag) => tag.spot?.imageId === imageId).map((tag) => tag.user.userId));
  const elsewhere = new Set(post.tags.filter((tag) => tag.spot && tag.spot.imageId !== imageId).map((tag) => tag.user.userId));
  const q = query.trim().toLowerCase().replace(/^@/, '');
  // Marcados no post que não são amigos (perfil público) também aparecem, para mudar o lugar.
  const pool = [...(friends.data ?? [])];
  for (const tag of post.tags) if (!pool.some((p) => p.userId === tag.user.userId)) pool.push(tag.user);
  const people = pool.filter((m) => q === '' || m.username.toLowerCase().includes(q) || (m.displayName ?? '').toLowerCase().includes(q));
  return (
    <Sheet title={t('Quem está aqui?')} onClose={onClose}>
      <Field label={t('Buscar amigos')} value={query} onChange={setQuery} placeholder={t('Nome ou @usuário')} />
      {friends.loading && !friends.data ? <Loading shape="rows" /> : null}
      {friends.data && people.length === 0 ? <EmptyState compact title={t('Ninguém com esse nome entre os seus amigos.')} /> : null}
      <ul className="albumpeoplelist">
        {people.map((m) => (
          <li key={m.userId}>
            <button type="button" className="albumpick" onClick={() => onPick(m)}>
              <Avatar profile={m} size={40} />
              <span className="albumpick__text">
                <span className="albumperson__name">{who(m)}</span>
                <span className="muted">@{m.username}</span>
              </span>
              {here.has(m.userId) || elsewhere.has(m.userId) ? <span className="albumpick__note">{t('Mudar o lugar')}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">{t('A pessoa precisa aceitar a marcação para o post aparecer no perfil dela.')}</p>
    </Sheet>
  );
}
