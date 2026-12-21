import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { cachedAlbumPhoto, loadAlbumPhoto, useAlbumPhoto } from '../components/album-photo.tsx';
import { useOptionalUser } from '../auth.tsx';
import { saveImages } from '../lib/save-file.ts';
import { showToast } from '../lib/toast.ts';
import { CheckCircleIcon, DownloadIcon, HeartIcon, MoreIcon, PhotoIcon, PlusIcon, TagIcon, TrashIcon, UserIcon } from '../components/icons.tsx';
import { ReasonSheet } from '../components/post-actions.tsx';
import { PhotoViewer } from '../components/photo-viewer.tsx';
import { SwipeToDelete } from '../components/swipe-delete.tsx';
import { useLongPress } from '../components/tile-press.tsx';
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Notice, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { albumName, albumPhotosText, albumWith } from '../lib/album.ts';
import { toApiError } from '../lib/errors.ts';
import { resizeAlbumPhoto } from '../lib/image.ts';
import type { AlbumDetail, AlbumPhoto, AlbumSummary, PublicProfile } from '../lib/types.ts';
import { POST_CAPTION_MAX } from '../lib/post-draft.ts';

/** Legenda da foto do álbum: até tantos caracteres (igual à API). */
const ALBUM_CAPTION_MAX = 500;
import { Link, navigate, useSearch } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { AlbumLimitControl, AlbumVisibilityIcon, AlbumVisibilitySheet, albumVisibilityLabel } from '../components/album-visibility.tsx';
import type { AlbumVisibilityChoice } from '../components/album-visibility.tsx';

/** Álbum de evento abre na página do evento, já na aba Álbum; o do NOW tem página própria. */
const albumHref = (album: Pick<AlbumSummary, 'id' | 'eventId'>) => (album.eventId ? `/eventos/${encodeURIComponent(album.eventId)}?aba=album` : `/albuns/${encodeURIComponent(album.id)}`);

const dayText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

function Thumb({ albumId, photoId, onOpen, onHold, mine = false, featured = false, withMe = false, cover = false, picked }: { albumId: string; photoId: string; onOpen?: () => void; /** Segurar a foto (ou botão direito): começa a escolher fotos já com ela marcada. */ onHold?: () => void; mine?: boolean; featured?: boolean; withMe?: boolean; /** A capa escolhida por quem organiza. */ cover?: boolean; /** Escolhendo fotos para baixar ou apagar: marcada ou não. */ picked?: boolean }) {
  const { url, failed } = useAlbumPhoto(albumId, photoId);
  const { onClick: pressClick, ...press } = useLongPress(() => onHold?.(), Boolean(onHold));
  const face = url ? <img className="albumgrid__img" src={url} alt={t('Foto do álbum')} loading="lazy" draggable={false} /> : <span className="albumgrid__img albumgrid__img--empty">{failed ? '!' : ''}</span>;
  return onOpen ? (
    <button
      type="button"
      className={`albumgrid__item${featured ? ' albumgrid__item--featured' : ''}${picked ? ' is-picked' : ''}${onHold ? ' albumgrid__item--hold' : ''}`}
      {...press}
      onClick={(event) => {
        // Soltar o dedo depois de segurar não abre a foto nem desmarca.
        pressClick?.(event);
        if (!event.defaultPrevented) onOpen();
      }}
      aria-label={picked === undefined ? (mine ? t('Ver sua foto') : t('Ver foto')) : t('Escolher foto')}
      {...(picked === undefined ? {} : { 'aria-pressed': picked })}
    >
      {face}
      {picked === undefined ? null : <span className={`albumgrid__check${picked ? ' is-on' : ''}`} aria-hidden="true" />}
      {mine ? <span className="albumgrid__mine">{t('Sua')}</span> : withMe ? <span className="albumgrid__mine">{t('Você')}</span> : null}
      {cover ? <span className="albumgrid__cover">{t('Capa')}</span> : null}
    </button>
  ) : (
    <span className="albumgrid__item">{face}</span>
  );
}

type AlbumTab = 'FLASH' | 'EVENT';

/** Álbuns dos últimos 30 dias, em duas abas: encontros do NOW e eventos. Arrastar um álbum para a esquerda mostra "Excluir". */
export function AlbumsScreen() {
  useTitle(t('Álbuns'));
  const search = useSearch();
  const list = useAsync(() => api.albums(), []);
  const asked = search.get('aba');
  const [chosen, setChosen] = useState<AlbumTab | undefined>(asked === 'eventos' ? 'EVENT' : asked === 'encontros' ? 'FLASH' : undefined);
  const [openId, setOpenId] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<AlbumSummary | undefined>();
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const items = (list.data?.items ?? []).filter((a) => !gone.has(a.id));
  const counts = { FLASH: items.filter((a) => a.kind === 'FLASH').length, EVENT: items.filter((a) => a.kind === 'EVENT').length };
  // Sem escolha e sem encontros, mas com eventos: abre em Eventos.
  const shown: AlbumTab = chosen ?? (list.data && counts.FLASH === 0 && counts.EVENT > 0 ? 'EVENT' : 'FLASH');
  const rows = items.filter((a) => a.kind === shown);
  function pick(next: AlbumTab) {
    setOpenId(undefined);
    setChosen(next);
    // Guarda a aba na URL (voltar do álbum volta na mesma aba), sem rolar nem recarregar.
    window.history.replaceState(window.history.state, '', `/albuns?aba=${next === 'EVENT' ? 'eventos' : 'encontros'}`);
  }
  return (
    <>
      <PageHead title={t('Álbuns')} back="/perfil" />
      <div className="segtabs segtabs--fill albumtabs" role="tablist" aria-label={t('Álbuns')}>
        <button type="button" role="tab" aria-selected={shown === 'FLASH'} className="segtabs__tab" onClick={() => pick('FLASH')}>
          {t('Encontros')}
          {counts.FLASH > 0 ? <span className="segtabs__n">{counts.FLASH}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={shown === 'EVENT'} className="segtabs__tab" onClick={() => pick('EVENT')}>
          {t('Eventos')}
          {counts.EVENT > 0 ? <span className="segtabs__n">{counts.EVENT}</span> : null}
        </button>
      </div>
      <p className="muted">{shown === 'FLASH' ? t('Fotos dos encontros do NOW. Só vocês dois veem.') : t('Fotos dos eventos aonde você foi. Só quem foi vê.')}</p>
      {list.loading && !list.data ? <Loading shape="rows" /> : null}
      {list.error ? <ErrorState message={list.error.message} onRetry={list.reload} /> : null}
      {list.data && rows.length === 0 ? (
        shown === 'FLASH' ? (
          <EmptyState title={t('Nenhum álbum de encontro')}>{t('Ao encerrar um encontro do NOW, escolha criar o álbum e ele aparece aqui.')}</EmptyState>
        ) : (
          <EmptyState title={t('Nenhum álbum de evento')}>{t('Depois de um evento em que você confirmou presença, o álbum aparece aqui.')}</EmptyState>
        )
      ) : null}
      {rows.length > 0 ? <p className="albumlist__hint muted">{t('Arraste um álbum para a esquerda para excluir.')}</p> : null}
      <ul className="albumlist">
        {rows.map((album: AlbumSummary) => (
          <li key={album.id}>
            <SwipeToDelete open={openId === album.id} onOpenChange={(open) => setOpenId(open ? album.id : undefined)} onDelete={() => setConfirm(album)} label={album.canDelete === false ? t('Remover') : t('Excluir')}>
              <Link to={albumHref(album)} className="albumlist__item">
                <span className="albumlist__cover">{album.coverPhotoId ? <Thumb albumId={album.id} photoId={album.coverPhotoId} /> : <PhotoIcon />}</span>
                <span className="albumlist__text">
                  <span className="albumlist__title">{albumName(album)}</span>
                  <span className="albumlist__sub">
                    {album.kind === 'FLASH'
                      ? [dayText(album.startedAt), album.otherName ? album.placeName : null, albumPhotosText(album.photoCount)].filter(Boolean).join(' · ')
                      : `${dayText(album.startedAt)} · ${albumWith(album.friendCount)} · ${albumPhotosText(album.photoCount)}`}
                  </span>
                </span>
              </Link>
            </SwipeToDelete>
          </li>
        ))}
      </ul>
      {confirm ? (
        <DeleteAlbumSheet
          album={confirm}
          onClose={() => {
            setConfirm(undefined);
            setOpenId(undefined);
          }}
          onDone={(removed) => {
            setGone((all) => new Set(all).add(confirm.id));
            setConfirm(undefined);
            setOpenId(undefined);
            showToast(removed === 'ALL' ? t('Álbum excluído') : t('Álbum removido da sua lista'), 1800);
          }}
        />
      ) : null}
    </>
  );
}

/** "Excluir álbum?": quem pode escolhe entre apagar para todos ou só tirar da própria lista; os outros só tiram da lista. */
function DeleteAlbumSheet({ album, onClose, onDone }: { album: AlbumSummary; onClose: () => void; onDone: (removed: 'ALL' | 'MINE') => void }) {
  const [busy, setBusy] = useState<'ALL' | 'MINE' | undefined>();
  const [error, setError] = useState<string | undefined>();
  const forAll = album.canDelete !== false;
  async function go(onlyMine: boolean) {
    setBusy(onlyMine ? 'MINE' : 'ALL');
    setError(undefined);
    try {
      onDone((await api.deleteAlbum(album.id, onlyMine)).removed);
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(undefined);
    }
  }
  const name = albumName(album);
  return (
    <Sheet title={forAll ? t('Excluir “{name}”?', { name }) : t('Remover “{name}” da sua lista?', { name })} onClose={onClose}>
      <p className="muted">
        {forAll
          ? album.kind === 'FLASH'
            ? t('Para todos: o álbum e todas as fotos somem para vocês dois. Não dá para desfazer. Só para você: ele sai da sua lista e continua para a outra pessoa.')
            : t('Para todos: você organiza o evento, então o álbum e todas as fotos somem para todo mundo. Não dá para desfazer. Só para você: ele sai da sua lista e continua na página do evento.')
          : t('Ele sai só da sua lista. As fotos continuam na página do evento para quem foi.')}
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="albumdelete">
        {forAll ? (
          <>
            <Button full variant="danger" loading={busy === 'ALL'} disabled={busy !== undefined} onClick={() => void go(false)}>
              <TrashIcon /> {t('Excluir para todos')}
            </Button>
            <Button full variant="secondary" loading={busy === 'MINE'} disabled={busy !== undefined} onClick={() => void go(true)}>
              {t('Excluir só para mim')}
            </Button>
          </>
        ) : (
          <Button full variant="danger" loading={busy === 'MINE'} disabled={busy !== undefined} onClick={() => void go(false)}>
            <TrashIcon /> {t('Remover da lista')}
          </Button>
        )}
        <Button full variant="quiet" disabled={busy !== undefined} onClick={onClose}>
          {t('Cancelar')}
        </Button>
      </div>
    </Sheet>
  );
}

function PostSheet({ albumId, photo, onClose }: { albumId: string; photo: AlbumPhoto; onClose: () => void }) {
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState(false);
  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      await api.postAlbumPhoto(albumId, photo.id, caption);
      setDone(true);
    } catch (failure) {
      setError(toApiError(failure).message);
    }
    setBusy(false);
  }
  return (
    <Sheet title={t('Postar no meu perfil')} onClose={onClose}>
      {done ? (
        <>
          <Notice tone="ok">{t('Pronto! A foto está no seu perfil.')}</Notice>
          <Button full onClick={onClose}>
            {t('Fechar')}
          </Button>
        </>
      ) : (
        <>
          <p className="muted">{t('A foto vira um post no seu perfil, visível para quem pode ver os seus posts.')}</p>
          <Field label={t('Legenda (opcional)')} value={caption} onChange={setCaption} multiline maxLength={POST_CAPTION_MAX} />
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button full loading={busy} onClick={() => void submit()}>
            {t('Publicar')}
          </Button>
        </>
      )}
    </Sheet>
  );
}

/** Legenda da foto (só quem postou): escreve, troca ou apaga deixando vazio. */
function CaptionSheet({ albumId, photo, onClose, onChanged }: { albumId: string; photo: AlbumPhoto; onClose: () => void; onChanged: (p: AlbumPhoto) => void }) {
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      onChanged(await api.setAlbumPhotoCaption(albumId, photo.id, caption));
      showToast(caption.trim() === '' ? t('Legenda removida') : t('Legenda salva'), 1600);
      onClose();
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
    }
  }
  return (
    <Sheet title={photo.caption ? t('Editar legenda') : t('Adicionar legenda')} onClose={onClose}>
      <Field label={t('Legenda')} value={caption} onChange={setCaption} multiline maxLength={ALBUM_CAPTION_MAX} placeholder={t('Conte algo sobre a foto')} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button full loading={busy} onClick={() => void submit()}>
        {t('Salvar')}
      </Button>
    </Sheet>
  );
}

/** Quem curtiu a foto. */
function LikersSheet({ albumId, photoId, onClose }: { albumId: string; photoId: string; onClose: () => void }) {
  const likers = useAsync(() => api.albumPhotoLikes(albumId, photoId), [albumId, photoId]);
  return (
    <Sheet title={t('Curtidas')} onClose={onClose}>
      {likers.loading && !likers.data ? <Loading shape="rows" /> : null}
      {likers.error ? <ErrorState message={likers.error.message} onRetry={likers.reload} /> : null}
      {likers.data && likers.data.items.length === 0 ? <EmptyState compact title={t('Ninguém curtiu ainda.')} /> : null}
      <ul className="albumpeoplelist">
        {(likers.data?.items ?? []).map((p) => (
          <li key={p.userId}>
            <PersonLink profile={p} />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function PersonLink({ profile, size = 36 }: { profile: PublicProfile; size?: number }) {
  return (
    <Link to={`/u/${encodeURIComponent(profile.username)}`} className="albumperson">
      <Avatar profile={profile} size={size} />
      <span className="albumperson__name">{profile.displayName || `@${profile.username}`}</span>
    </Link>
  );
}

/** Quem marcar no ponto tocado: digita o nome ou escolhe da lista de quem foi (você não entra: na sua foto não se marca). */
function PeoplePicker({ album, photo, meId, onPick, onClose }: { album: AlbumDetail; photo: AlbumPhoto; meId: string | undefined; onPick: (person: PublicProfile) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const tagged = new Set((photo.tags ?? []).filter((p) => (photo.tagSpots ?? []).some((s) => s.userId === p.userId)).map((p) => p.userId));
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const people = album.members.filter((m) => m.userId !== meId && (q === '' || m.username.toLowerCase().includes(q) || (m.displayName ?? '').toLowerCase().includes(q)));
  return (
    <Sheet title={t('Quem está aqui?')} onClose={onClose}>
      <Field label={t('Buscar quem foi')} value={query} onChange={setQuery} placeholder={t('Nome ou @usuário')} />
      {people.length === 0 ? <EmptyState compact title={t('Ninguém com esse nome entre quem foi.')} /> : null}
      <ul className="albumpeoplelist">
        {people.map((m) => (
          <li key={m.userId}>
            <button type="button" className="albumpick" onClick={() => onPick(m)}>
              <Avatar profile={m} size={40} />
              <span className="albumpick__text">
                <span className="albumperson__name">{m.displayName || `@${m.username}`}</span>
                <span className="muted">@{m.username}</span>
              </span>
              {tagged.has(m.userId) ? <span className="albumpick__note">{t('Mudar o lugar')}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">{t('Só dá para marcar quem também foi. A marcação fica só no álbum.')}</p>
    </Sheet>
  );
}

/**
 * Menu ⋯ da foto: nas suas, marcar pessoas, postar no perfil, pública/privada e apagar, mais os pedidos de marcação
 * para aprovar; nas dos outros, marcar você (vira pedido para quem postou) e denunciar.
 */
function PhotoMenu({ album, photo, meId, onClose, onChanged, onTagMode, onLikes, onCover }: { album: AlbumDetail; photo: AlbumPhoto; meId: string | undefined; onClose: () => void; onChanged: (p: AlbumPhoto) => void; onTagMode: () => void; onLikes: () => void; onCover: (cover: { coverPhotoId: string | null; coverChosen: boolean }) => void }) {
  const [sub, setSub] = useState<'post' | 'report' | 'visibility' | 'caption' | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (sub === 'post') return <PostSheet albumId={album.id} photo={photo} onClose={onClose} />;
  if (sub === 'caption') return <CaptionSheet albumId={album.id} photo={photo} onClose={onClose} onChanged={onChanged} />;
  if (sub === 'visibility') {
    return (
      <AlbumVisibilitySheet
        groups={album.groups ?? []}
        photosCanBePublic={album.photosCanBePublic === true}
        limit={album.limit}
        current={{ visibility: photo.chosenVisibility ?? photo.visibility ?? 'FRIENDS', ...(photo.group ? { groupId: photo.group.id } : {}) }}
        onClose={() => setSub(undefined)}
        onPick={(choice) => {
          setSub(undefined);
          void act(() => api.setAlbumPhotoVisibility(album.id, photo.id, choice));
        }}
      />
    );
  }
  if (sub === 'report') {
    return <ReasonSheet title={t('Denunciar foto')} doneText={t('Obrigado por avisar. A equipe vai analisar.')} submit={(reason, details) => api.reportAlbumPhoto(album.id, photo.id, reason, details)} onClose={() => setSub(undefined)} onDone={onClose} />;
  }
  async function act(job: () => Promise<AlbumPhoto>) {
    setBusy(true);
    setError(undefined);
    try {
      onChanged(await job());
    } catch (failure) {
      setError(toApiError(failure).message);
    }
    setBusy(false);
  }
  const isCover = album.coverChosen === true && album.coverPhotoId === photo.id;
  async function setCover() {
    setBusy(true);
    setError(undefined);
    try {
      const next = await api.setAlbumCover(album.id, isCover ? null : photo.id);
      onCover({ coverPhotoId: next.coverPhotoId, coverChosen: next.coverChosen === true });
      showToast(isCover ? t('Capa removida') : t('Pronto, é a capa do álbum'), 1600);
      onClose();
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
    }
  }
  const tags = photo.tags ?? [];
  const requests = photo.tagRequests ?? [];
  const likes = photo.likeCount ?? 0;
  return (
    <Sheet title={photo.mine ? t('Sua foto') : t('Foto de {name}', { name: photo.author.displayName || `@${photo.author.username}` })} onClose={onClose}>
      {requests.length > 0 ? (
        <div className="albumcard__requests">
          <h3 className="albumcard__subtitle">{t('Pediram para ser marcados')}</h3>
          <ul className="albumpeoplelist">
            {requests.map((p) => (
              <li key={p.userId} className="albumcard__request">
                <PersonLink profile={p} />
                <span className="albumcard__reqacts">
                  <Button small disabled={busy} onClick={() => void act(() => api.tagAlbumPhoto(album.id, photo.id, p.userId))}>
                    {t('Aprovar')}
                  </Button>
                  <Button small variant="quiet" disabled={busy} onClick={() => void act(() => api.untagAlbumPhoto(album.id, photo.id, p.userId))}>
                    {t('Recusar')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {tags.length > 0 ? (
        <div className="albumcard__requests">
          <h3 className="albumcard__subtitle">{t('Marcados')}</h3>
          <ul className="albumpeoplelist">
            {tags.map((p) => (
              <li key={p.userId} className="albumcard__request">
                <PersonLink profile={p} />
                {photo.mine || p.userId === meId ? (
                  <Button small variant="quiet" disabled={busy} onClick={() => void act(() => api.untagAlbumPhoto(album.id, photo.id, p.userId))}>
                    {t('Tirar')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ul className="menulist">
        {photo.mine ? (
          <>
            <li>
              <button type="button" className="menulist__item" onClick={onTagMode}>
                <span>{t('Marcar pessoas')}</span>
              </button>
            </li>
            <li>
              <button type="button" className="menulist__item" onClick={() => setSub('caption')}>
                <span>{photo.caption ? t('Editar legenda') : t('Adicionar legenda')}</span>
              </button>
            </li>
            <li>
              <button type="button" className="menulist__item" onClick={() => setSub('post')}>
                <span>{t('Postar no meu perfil')}</span>
              </button>
            </li>
            <li>
              <button type="button" className="menulist__item" disabled={busy} onClick={() => setSub('visibility')}>
                <span>{t('Quem vê')}</span>
                <span className="muted">{albumVisibilityLabel(photo.visibility, photo.group?.name)}{photo.limitedByEvent ? ` · ${t('limite do evento')}` : ''}</span>
              </button>
            </li>
          </>
        ) : album.canAdd === false ? null : (
          <li>
            {photo.myTag === 'REQUESTED' ? (
              <button type="button" className="menulist__item" disabled={busy || !meId} onClick={() => meId && void act(() => api.untagAlbumPhoto(album.id, photo.id, meId))}>
                <span>{t('Pedido de marcação enviado · Cancelar')}</span>
              </button>
            ) : photo.myTag === 'TAGGED' ? null : (
              <button type="button" className="menulist__item" onClick={onTagMode}>
                <span>{t('Me marcar nesta foto')}</span>
              </button>
            )}
          </li>
        )}
        {album.canSetCover ? (
          <li>
            <button type="button" className="menulist__item" disabled={busy} onClick={() => void setCover()}>
              <span>{isCover ? t('Tirar da capa do álbum') : t('Usar como capa do álbum')}</span>
            </button>
          </li>
        ) : null}
        {likes > 0 ? (
          <li>
            <button type="button" className="menulist__item" onClick={onLikes}>
              <span>{likes === 1 ? t('Ver quem curtiu (1)') : t('Ver quem curtiu ({n})', { n: likes })}</span>
            </button>
          </li>
        ) : null}
        {/* Apagar a sua foto fica na lixeira do topo da tela cheia. */}
        {photo.mine ? null : (
          <li>
            <button type="button" className="menulist__item menulist__item--danger" onClick={() => setSub('report')}>
              <span>{t('Denunciar foto')}</span>
            </button>
          </li>
        )}
      </ul>
    </Sheet>
  );
}

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Foto do álbum em tela cheia (abre ao tocar): desliza para as do lado, puxa para baixo para fechar, pinça para dar zoom.
 * Toque rápido mostra (ou esconde) quem está marcado, como no Instagram. No topo, o menu ⋯; embaixo, quem postou e curtir.
 * Marcar: toca no ponto da foto e escolhe a pessoa (nas fotos dos outros, você se marca e quem postou aprova).
 */
function AlbumViewer({ album, startId, meId, onClose, onChanged, onDeleted, onCover }: { album: AlbumDetail; startId: string; meId: string | undefined; onClose: () => void; onChanged: (p: AlbumPhoto) => void; onDeleted: () => void; onCover: (cover: { coverPhotoId: string | null; coverChosen: boolean }) => void }) {
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(album.photos.flatMap((p) => { const u = cachedAlbumPhoto(album.id, p.id); return u ? [[p.id, u]] : []; })));
  /** Versão em HD já baixada (a aberta e as vizinhas). Enquanto não chega, fica a leve. */
  const [hdUrls, setHdUrls] = useState<Record<string, string>>(() => Object.fromEntries(album.photos.flatMap((p) => { const u = p.hd ? cachedAlbumPhoto(album.id, p.id, true) : undefined; return u ? [[p.id, u]] : []; })));
  const [startIndex] = useState(() => Math.max(0, album.photos.findIndex((p) => p.id === startId)));
  const [index, setIndex] = useState(startIndex);
  const [sheet, setSheet] = useState<'menu' | 'likes' | 'visibility' | 'delete' | 'caption' | undefined>();
  const [showTags, setShowTags] = useState(false);
  /** Marcando: esperando o toque no ponto; depois, o ponto escolhido (abre a lista de pessoas). */
  const [tagging, setTagging] = useState(false);
  const [spot, setSpot] = useState<{ x: number; y: number } | undefined>();
  const [busy, setBusy] = useState(false);
  const photo = album.photos[index];
  // Baixa a foto aberta e as vizinhas primeiro, depois o resto.
  useEffect(() => {
    let alive = true;
    const order = album.photos.map((p, i) => ({ p, d: Math.abs(i - index) })).sort((a, b) => a.d - b.d).map((x) => x.p);
    void (async () => {
      for (const p of order) {
        if (!alive) return;
        if (urls[p.id]) continue;
        try {
          const u = await loadAlbumPhoto(album.id, p.id);
          if (alive) setUrls((all) => ({ ...all, [p.id]: u }));
        } catch {
          // Fica em branco; as outras continuam.
        }
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [album.id, index]);
  // HD só da foto aberta e das vizinhas (o resto fica na leve até ser aberto): economiza dados e é rápido de abrir.
  useEffect(() => {
    let alive = true;
    const near = [index, index + 1, index - 1].map((i) => album.photos[i]).filter((p): p is AlbumPhoto => !!p && p.hd === true);
    void (async () => {
      for (const p of near) {
        if (!alive) return;
        if (hdUrls[p.id]) continue;
        try {
          const u = await loadAlbumPhoto(album.id, p.id, true);
          if (alive) setHdUrls((all) => ({ ...all, [p.id]: u }));
        } catch {
          // Fica a leve.
        }
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [album.id, index]);
  // Trocou de foto: sai do modo de marcar e esconde as marcações.
  useEffect(() => {
    setTagging(false);
    setSpot(undefined);
    setShowTags(false);
  }, [index]);
  if (!photo) return null;
  const images = album.photos.map((p) => ({ id: p.id, kind: 'UPLOAD' as const, path: hdUrls[p.id] ?? urls[p.id] ?? BLANK, photoAuthor: null }));
  const likes = photo.likeCount ?? 0;
  const byId = new Map((photo.tags ?? []).map((p) => [p.userId, p]));

  async function run(job: () => Promise<AlbumPhoto>, done?: string) {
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
      if (!point) return;
      if (photo!.mine) setSpot(point);
      else {
        // Na foto de outra pessoa você só marca você: vira pedido para quem postou aprovar.
        setTagging(false);
        void run(() => api.requestAlbumTag(album.id, photo!.id, point), t('Pedido enviado para {name}', { name: photo!.author.displayName || `@${photo!.author.username}` }));
      }
      return;
    }
    setShowTags((v) => !v);
  }

  const overlay = (i: number) => {
    const p = album.photos[i];
    if (!p || i !== index) return null;
    const spots = p.tagSpots ?? [];
    return (
      <span className="tagspots">
        {(showTags || tagging) &&
          spots.map((s) => {
            const who = byId.get(s.userId);
            if (!who) return null;
            return (
              <Link key={s.userId} to={`/u/${encodeURIComponent(who.username)}`} className={`tagspot${s.y > 0.8 ? ' tagspot--up' : ''}`} style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}>
                {who.displayName || `@${who.username}`}
              </Link>
            );
          })}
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
      <p className="albumfoot__hint">{photo.mine ? t('Toque onde a pessoa está na foto') : t('Toque onde você está na foto')}</p>
      <Button small variant="secondary" onClick={() => { setTagging(false); setSpot(undefined); }}>
        {t('Concluir')}
      </Button>
    </div>
  ) : (
    <div className="albumfoot">
      <div className="albumfoot__row">
        <Link to={`/u/${encodeURIComponent(photo.author.username)}`} className="albumfoot__author">
          <Avatar profile={photo.author} size={32} />
          <span>{photo.mine ? t('Você') : photo.author.displayName || `@${photo.author.username}`}</span>
        </Link>
        <button type="button" className={`albumfoot__btn${photo.liked ? ' is-on' : ''}`} aria-pressed={photo.liked === true} aria-label={photo.liked ? t('Descurtir') : t('Curtir')} disabled={busy} onClick={() => void run(() => api.likeAlbumPhoto(album.id, photo.id, !photo.liked))}>
          <HeartIcon filled={photo.liked === true} />
        </button>
        <button type="button" className="albumfoot__count" disabled={likes === 0} onClick={() => setSheet('likes')} aria-label={likes === 1 ? t('1 curtida') : t('{n} curtidas', { n: likes })}>
          {likes}
        </button>
      </div>
      {photo.caption ? (
        <p className="albumfoot__caption">{photo.caption}</p>
      ) : photo.mine ? (
        <button type="button" className="albumfoot__addcap" onClick={() => setSheet('caption')}>
          {t('Adicionar legenda')}
        </button>
      ) : null}
      {photo.mine ? (
        // Só quem postou vê o nível da foto aberta; tocar troca.
        <button type="button" className="albumfoot__vis" aria-label={t('Quem vê: {who}. Toque para mudar', { who: albumVisibilityLabel(photo.visibility, photo.group?.name) + (photo.limitedByEvent ? ` (${t('limite do evento')})` : '') })} disabled={busy} onClick={() => setSheet('visibility')}>
          <AlbumVisibilityIcon visibility={photo.visibility} />
          <span>{albumVisibilityLabel(photo.visibility, photo.group?.name)}</span>
          {photo.limitedByEvent ? <span className="albumfoot__vissrc">{t('limite do evento')}</span> : null}
          <span className="albumfoot__vischange">{t('Mudar')}</span>
        </button>
      ) : null}
      {(photo.tags ?? []).length > 0 ? (
        <div className="albumfoot__tags" aria-label={t('Marcados')}>
          <TagIcon />
          {(photo.tags ?? []).map((p) => (
            <Link key={p.userId} to={`/u/${encodeURIComponent(p.username)}`} className="albumfoot__tag">
              <Avatar profile={p} size={22} />
              {p.displayName || `@${p.username}`}
            </Link>
          ))}
        </div>
      ) : null}
      {photo.mine && (photo.tagRequests ?? []).length > 0 ? (
        <button type="button" className="albumfoot__req" onClick={() => setSheet('menu')}>
          {(photo.tagRequests ?? []).length === 1 ? t('1 pedido de marcação') : t('{n} pedidos de marcação', { n: (photo.tagRequests ?? []).length })}
        </button>
      ) : null}
    </div>
  );

  return (
    <>
      <PhotoViewer
        images={images}
        start={startIndex}
        onClose={onClose}
        downloadName={`askout-${albumName(album)}`}
        onIndex={setIndex}
        onTap={tapped}
        overlay={overlay}
        footer={footer}
        brand
        actions={
          <>
            {photo.mine ? (
              // Apagar a própria foto direto da tela cheia, sem passar pelo menu.
              <button type="button" className="photoview__btn" aria-label={t('Apagar foto')} onClick={() => setSheet('delete')}>
                <TrashIcon />
              </button>
            ) : null}
            <button type="button" className="photoview__btn" aria-label={t('Mais opções')} onClick={() => setSheet('menu')}>
              <MoreIcon />
            </button>
          </>
        }
      />
      {sheet === 'delete' ? (
        <DeleteSheet
          count={1}
          onClose={() => setSheet(undefined)}
          onConfirm={async () => {
            await api.deleteAlbumPhoto(album.id, photo.id);
            showToast(t('Foto apagada'), 1600);
            onDeleted();
          }}
        />
      ) : null}
      {sheet === 'visibility' ? (
        <AlbumVisibilitySheet
          groups={album.groups ?? []}
          photosCanBePublic={album.photosCanBePublic === true}
          limit={album.limit}
          current={{ visibility: photo.chosenVisibility ?? photo.visibility ?? 'FRIENDS', ...(photo.group ? { groupId: photo.group.id } : {}) }}
          onClose={() => setSheet(undefined)}
          onPick={(choice) => {
            setSheet(undefined);
            void run(() => api.setAlbumPhotoVisibility(album.id, photo.id, choice), t('Pronto, quem vê mudou'));
          }}
        />
      ) : null}
      {sheet === 'caption' ? <CaptionSheet albumId={album.id} photo={photo} onClose={() => setSheet(undefined)} onChanged={onChanged} /> : null}
      {sheet === 'likes' ? <LikersSheet albumId={album.id} photoId={photo.id} onClose={() => setSheet(undefined)} /> : null}
      {sheet === 'menu' ? (
        <PhotoMenu
          key={photo.id}
          album={album}
          photo={photo}
          meId={meId}
          onClose={() => setSheet(undefined)}
          onChanged={onChanged}
          onLikes={() => setSheet('likes')}
          onCover={onCover}
          onTagMode={() => {
            setSheet(undefined);
            setTagging(true);
            setShowTags(true);
          }}
        />
      ) : null}
      {spot && tagging ? (
        <PeoplePicker
          album={album}
          photo={photo}
          meId={meId}
          onClose={() => setSpot(undefined)}
          onPick={(person) => {
            const at = spot;
            setSpot(undefined);
            void run(() => api.tagAlbumPhoto(album.id, photo.id, person.userId, at));
          }}
        />
      ) : null}
    </>
  );
}

/** "Apagar?" numa folha (cabe por cima da tela cheia): some para todos e não dá para desfazer. */
function DeleteSheet({ count, onConfirm, onClose }: { count: number; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function go() {
    setBusy(true);
    setError(undefined);
    try {
      await onConfirm();
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
    }
  }
  return (
    <Sheet title={count === 1 ? t('Apagar esta foto?') : t('Apagar {n} fotos?', { n: count })} onClose={onClose}>
      <p className="muted">{count === 1 ? t('Ela some do álbum para todo mundo. Não dá para desfazer.') : t('Elas somem do álbum para todo mundo. Não dá para desfazer.')}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="albumdelete">
        <Button full variant="danger" loading={busy} onClick={() => void go()}>
          <TrashIcon /> {count === 1 ? t('Apagar foto') : t('Apagar {n} fotos', { n: count })}
        </Button>
        <Button full variant="quiet" disabled={busy} onClick={onClose}>
          {t('Cancelar')}
        </Button>
      </div>
    </Sheet>
  );
}

/** Baixa as fotos escolhidas de uma vez (no celular, um só menu com "Salvar imagens"). */
async function downloadPhotos(album: AlbumDetail, photos: AlbumPhoto[]): Promise<void> {
  const base = `askout-${albumName(album)}`;
  const images = await Promise.all(photos.map(async (photo) => ({ blob: await api.albumPhoto(album.id, photo.id), name: `${base}-${album.photos.findIndex((p) => p.id === photo.id) + 1}` })));
  if (await saveImages(images)) showToast(photos.length === 1 ? t('Foto salva') : t('Fotos salvas'), 1400);
}

/** "Baixar": todas, só as dos outros (as suas você já tem) ou escolher quais. */
function DownloadAll({ album, onPick }: { album: AlbumDetail; onPick: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const others = album.photos.filter((p) => !p.mine);
  async function run(list: AlbumPhoto[]) {
    setOpen(false);
    setBusy(true);
    setError(undefined);
    try {
      await downloadPhotos(album, list);
    } catch (failure) {
      setError(failure instanceof Error && !('code' in failure) ? t('Não foi possível baixar as fotos.') : toApiError(failure).message);
    }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="albumdl" disabled={busy} aria-busy={busy || undefined} onClick={() => (album.photos.length === 1 ? void run(album.photos) : setOpen(true))}>
        <DownloadIcon />
        {busy ? t('Baixando…') : t('Baixar')}
      </button>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {open ? (
        <Sheet title={t('Baixar fotos')} onClose={() => setOpen(false)}>
          <ul className="menulist">
            <li>
              <button type="button" className="menulist__item" onClick={() => void run(album.photos)}>
                <span>{t('Todas ({n})', { n: album.photos.length })}</span>
              </button>
            </li>
            {others.length > 0 && others.length < album.photos.length ? (
              <li>
                <button type="button" className="menulist__item" onClick={() => void run(others)}>
                  <span>{t('Só as fotos dos outros ({n})', { n: others.length })}</span>
                </button>
              </li>
            ) : null}
            <li>
              <button
                type="button"
                className="menulist__item"
                onClick={() => {
                  setOpen(false);
                  onPick();
                }}
              >
                <span>{t('Escolher fotos')}</span>
              </button>
            </li>
          </ul>
        </Sheet>
      ) : null}
    </>
  );
}

export function AlbumScreen({ albumId }: { albumId: string }) {
  return <AlbumContent albumId={albumId} />;
}

/** Fotos do álbum, com o botão de adicionar. `embedded`: dentro da página do evento (sem cabeçalho nem título da aba). */
export function AlbumContent({ albumId, embedded = false }: { albumId: string; embedded?: boolean }) {
  const album = useAsync(() => api.album(albumId), [albumId]);
  useTitle(embedded ? undefined : album.data ? albumName(album.data) : t('Álbum'));
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const me = useOptionalUser();
  /** Escolhendo fotos para baixar ou apagar (segurar uma foto já começa com ela marcada). */
  const [picking, setPicking] = useState<Set<string> | undefined>();
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Foto aberta (o cartão com curtidas, marcações e ações). */
  const [openId, setOpenId] = useState<string | undefined>();
  /** Fotos que mudaram (curtida, marcação) desde a última leitura do álbum. */
  const [patched, setPatched] = useState<Record<string, AlbumPhoto>>({});
  /** Capa trocada agora há pouco (sem recarregar o álbum). */
  const [cover, setCover] = useState<{ coverPhotoId: string | null; coverChosen: boolean } | undefined>();
  const search = useSearch();
  const fotoParam = search.get('foto');
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !fotoParam || !album.data) return;
    opened.current = true;
    if (album.data.photos.some((p) => p.id === fotoParam)) setOpenId(fotoParam);
  }, [fotoParam, album.data]);
  /** Fotos escolhidas na galeria, esperando a pessoa dizer quem vê. */
  const [pending, setPending] = useState<File[] | undefined>();
  // Link antigo (notificação, lista) de um álbum de evento: mostra a página do evento na aba Álbum, igual à do evento.
  const eventId = embedded ? null : (album.data?.eventId ?? null);
  useEffect(() => {
    if (eventId) navigate(`/eventos/${encodeURIComponent(eventId)}?aba=album`, { replace: true });
  }, [eventId]);

  if (eventId) return <Loading shape="page" />;
  if (album.loading && !album.data) return <Loading shape="grid" />;
  if (album.error) {
    return album.error.code === 'NOT_FOUND' ? (
      <EmptyState
        title={t('Álbum não encontrado')}
        action={
          <Link to="/albuns" className="btn btn--secondary">
            {t('Ver meus álbuns')}
          </Link>
        }
      >
        {t('Só quem foi ao encontro vê o álbum.')}
      </EmptyState>
    ) : (
      <ErrorState message={album.error.message} onRetry={album.reload} />
    );
  }
  const loaded = album.data;
  if (!loaded) return null;
  const data: AlbumDetail = { ...loaded, ...(cover ?? {}), photos: loaded.photos.map((p) => patched[p.id] ?? p) };
  /** No mosaico, a capa escolhida vem primeiro (em destaque). */
  const coverId = data.coverChosen ? data.coverPhotoId : null;
  const gridPhotos = coverId ? [...data.photos.filter((p) => p.id === coverId), ...data.photos.filter((p) => p.id !== coverId)] : data.photos;
  const openPhoto = openId ? data.photos.find((p) => p.id === openId) : undefined;
  /** Das escolhidas, as suas (só essas dá para apagar). */
  const pickedMine = picking ? data.photos.filter((p) => p.mine && picking.has(p.id)) : [];

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) setPending(files);
  }

  /** Envia as fotos escolhidas com quem vê. */
  async function upload(files: File[], choice: AlbumVisibilityChoice) {
    setPending(undefined);
    setBusy(true);
    setError(undefined);
    try {
      for (const file of files) {
        const { image, hd, look } = await resizeAlbumPhoto(file);
        await api.addAlbumPhoto(albumId, image, choice, hd, look);
      }
      album.reload();
    } catch (failure) {
      setError(failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message);
    }
    setBusy(false);
  }

  return (
    <>
      {embedded ? <p className="muted">{data.canAdd === false ? t('Fotos de quem foi. Você vê as que quem postou deixou ver.') : t('Fotos de quem foi. Cada um escolhe quem vê as suas.')} {albumWith(data.friendCount)} · {albumPhotosText(data.photos.length)}</p> : <PageHead title={albumName(data)} subtitle={`${dayText(data.startedAt)} · ${albumWith(data.friendCount)}`} back="/albuns" />}
      <div className="albumbar">
        <div className="albumpeople albumpeople--stack">
          {data.members.slice(0, 6).map((m) => (
            <Link key={m.userId} to={`/u/${encodeURIComponent(m.username)}`} aria-label={m.username}>
              <Avatar profile={m} size={32} />
            </Link>
          ))}
          {data.members.length > 6 ? <span className="albumpeople__more">+{data.members.length - 6}</span> : null}
        </div>
        <div className="albumbar__acts">
          {data.canSetLimit && data.eventId ? <AlbumLimitControl eventId={data.eventId} limit={data.limit ?? 'ANY'} onChanged={() => { setPatched({}); album.reload(); }} /> : null}
          {data.photos.some((p) => p.mine) && !picking ? (
            <button type="button" className="albumdl" onClick={() => setPicking(new Set())}>
              <CheckCircleIcon />
              {t('Selecionar')}
            </button>
          ) : null}
          {data.photos.length > 0 ? <DownloadAll album={data} onPick={() => setPicking(new Set())} /> : null}
          {data.canAdd === false ? null : (
            <button type="button" className="albumadd" disabled={busy} aria-busy={busy || undefined} aria-label={busy ? t('Enviando fotos…') : t('Adicionar fotos')} title={t('Adicionar fotos')} onClick={() => fileRef.current?.click()}>
              <PlusIcon />
            </button>
          )}
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="visually-hidden" aria-label={t('Adicionar fotos')} tabIndex={-1} onChange={pick} />
      {pending ? <AlbumVisibilitySheet count={pending.length} limit={data.limit} groups={data.groups ?? []} photosCanBePublic={data.photosCanBePublic === true} onClose={() => setPending(undefined)} onPick={(choice) => void upload(pending, choice)} /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {picking ? (
        <div className="albumpickbar" role="toolbar" aria-label={t('Escolher fotos')}>
          <span className="albumpickbar__text">{picking.size === 0 ? t('Toque nas fotos') : picking.size === 1 ? t('1 foto') : t('{n} fotos', { n: picking.size })}</span>
          <span className="albumpickbar__acts">
            <Button small variant="quiet" onClick={() => setPicking(undefined)}>
              {t('Cancelar')}
            </Button>
            <Button
              small
              loading={downloading}
              disabled={picking.size === 0}
              onClick={async () => {
                setDownloading(true);
                try {
                  await downloadPhotos(data, data.photos.filter((p) => picking.has(p.id)));
                  setPicking(undefined);
                } catch (failure) {
                  setError(failure instanceof Error && !('code' in failure) ? t('Não foi possível baixar as fotos.') : toApiError(failure).message);
                }
                setDownloading(false);
              }}
            >
              <DownloadIcon /> {t('Baixar')}
            </Button>
            {data.photos.some((p) => p.mine) ? (
              <Button small variant="danger" disabled={pickedMine.length === 0} aria-label={t('Apagar as suas fotos escolhidas')} onClick={() => setDeleting(true)}>
                <TrashIcon />
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
      {picking && pickedMine.length > 0 && pickedMine.length < picking.size ? <p className="muted">{t('Só as suas fotos são apagadas; as dos outros ficam.')}</p> : null}
      {deleting && pickedMine.length > 0 ? (
        <DeleteSheet
          count={pickedMine.length}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            for (const p of pickedMine) await api.deleteAlbumPhoto(albumId, p.id);
            showToast(pickedMine.length === 1 ? t('Foto apagada') : t('{n} fotos apagadas', { n: pickedMine.length }), 1600);
            setDeleting(false);
            setPicking(undefined);
            setPatched({});
            album.reload();
          }}
        />
      ) : null}
      {data.photos.length === 0 ? (
        <EmptyState title={t('Nenhuma foto ainda')}>{data.canAdd === false ? t('Quando quem foi postar fotos que você pode ver, elas aparecem aqui.') : t('Seja o primeiro a adicionar uma foto do encontro.')}</EmptyState>
      ) : (
        <div className={`albumgrid${data.photos.length >= 3 ? ' albumgrid--mosaic' : ''}`}>
          {gridPhotos.map((photo, i) => (
            <Thumb key={photo.id} albumId={data.id} photoId={photo.id} mine={photo.mine} featured={i === 0 && data.photos.length >= 3} withMe={photo.myTag === 'TAGGED'} cover={photo.id === coverId}
              picked={picking ? picking.has(photo.id) : undefined}
              onHold={() => setPicking((now) => new Set(now ?? []).add(photo.id))}
              onOpen={() => {
                if (!picking) return setOpenId(photo.id);
                const next = new Set(picking);
                if (next.has(photo.id)) next.delete(photo.id);
                else next.add(photo.id);
                setPicking(next);
              }}
            />
          ))}
        </div>
      )}
      {openPhoto ? (
        <AlbumViewer
          album={data}
          startId={openPhoto.id}
          meId={me?.id}
          onClose={() => setOpenId(undefined)}
          onDeleted={() => {
            setOpenId(undefined);
            setPatched({});
            album.reload();
          }}
          onChanged={(p) => setPatched((all) => ({ ...all, [p.id]: p }))}
          onCover={setCover}
        />
      ) : null}
    </>
  );
}
