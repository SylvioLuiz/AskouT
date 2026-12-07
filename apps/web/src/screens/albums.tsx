import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { cachedAlbumPhoto, loadAlbumPhoto, useAlbumPhoto } from '../components/album-photo.tsx';
import { useOptionalUser } from '../auth.tsx';
import { saveImages } from '../lib/save-file.ts';
import { showToast } from '../lib/toast.ts';
import { DownloadIcon, HeartIcon, MoreIcon, PhotoIcon, PlusIcon, TagIcon } from '../components/icons.tsx';
import { ReasonSheet } from '../components/post-actions.tsx';
import { PhotoViewer } from '../components/photo-viewer.tsx';
import { Avatar, Button, Confirm, EmptyState, ErrorState, Field, Loading, Notice, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { albumName, albumPhotosText, albumWith } from '../lib/album.ts';
import { toApiError } from '../lib/errors.ts';
import { resizePostPhoto } from '../lib/image.ts';
import type { AlbumDetail, AlbumPhoto, AlbumSummary, PublicProfile } from '../lib/types.ts';
import { POST_CAPTION_MAX } from '../lib/post-draft.ts';
import { Link, navigate, useSearch } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { PhotoPrivacy } from '../components/photo-privacy.tsx';

/** Álbum de evento abre na página do evento, já na aba Álbum; o do NOW tem página própria. */
const albumHref = (album: Pick<AlbumSummary, 'id' | 'eventId'>) => (album.eventId ? `/eventos/${encodeURIComponent(album.eventId)}?aba=album` : `/albuns/${encodeURIComponent(album.id)}`);

const dayText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

function Thumb({ albumId, photoId, onOpen, mine = false, featured = false, withMe = false, picked }: { albumId: string; photoId: string; onOpen?: () => void; mine?: boolean; featured?: boolean; withMe?: boolean; /** Escolhendo fotos para baixar: marcada ou não. */ picked?: boolean }) {
  const { url, failed } = useAlbumPhoto(albumId, photoId);
  const face = url ? <img className="albumgrid__img" src={url} alt={t('Foto do álbum')} loading="lazy" /> : <span className="albumgrid__img albumgrid__img--empty">{failed ? '!' : ''}</span>;
  return onOpen ? (
    <button
      type="button"
      className={`albumgrid__item${featured ? ' albumgrid__item--featured' : ''}${picked ? ' is-picked' : ''}`}
      onClick={onOpen}
      aria-label={picked === undefined ? (mine ? t('Ver sua foto') : t('Ver foto')) : t('Escolher foto')}
      {...(picked === undefined ? {} : { 'aria-pressed': picked })}
    >
      {face}
      {picked === undefined ? null : <span className={`albumgrid__check${picked ? ' is-on' : ''}`} aria-hidden="true" />}
      {mine ? <span className="albumgrid__mine">{t('Sua')}</span> : withMe ? <span className="albumgrid__mine">{t('Você')}</span> : null}
    </button>
  ) : (
    <span className="albumgrid__item">{face}</span>
  );
}

/** Álbuns dos encontros de que a pessoa fez parte nos últimos 30 dias. */
export function AlbumsScreen() {
  useTitle(t('Álbuns dos encontros'));
  const list = useAsync(() => api.albums(), []);
  return (
    <>
      <PageHead title={t('Álbuns dos encontros')} back="/perfil" />
      <p className="muted">{t('Fotos do NOW e dos eventos aonde você foi. Só quem foi vê.')}</p>
      {list.loading && !list.data ? <Loading shape="rows" /> : null}
      {list.error ? <ErrorState message={list.error.message} onRetry={list.reload} /> : null}
      {list.data && list.data.items.length === 0 ? (
        <EmptyState title={t('Nenhum álbum ainda')}>{t('Depois de um encontro do NOW ou de um evento em que você confirmou presença, o álbum aparece aqui.')}</EmptyState>
      ) : null}
      <ul className="albumlist">
        {(list.data?.items ?? []).map((album: AlbumSummary) => (
          <li key={album.id}>
            <Link to={albumHref(album)} className="albumlist__item">
              <span className="albumlist__cover">{album.coverPhotoId ? <Thumb albumId={album.id} photoId={album.coverPhotoId} /> : <PhotoIcon />}</span>
              <span className="albumlist__text">
                <span className="albumlist__title">{albumName(album)}</span>
                <span className="albumlist__sub">
                  {dayText(album.startedAt)} · {albumWith(album.friendCount)} · {albumPhotosText(album.photoCount)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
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

/** Quem curtiu a foto. */
function LikersSheet({ albumId, photoId, onClose }: { albumId: string; photoId: string; onClose: () => void }) {
  const likers = useAsync(() => api.albumPhotoLikes(albumId, photoId), [albumId, photoId]);
  return (
    <Sheet title={t('Curtidas')} onClose={onClose}>
      {likers.loading && !likers.data ? <Loading shape="rows" /> : null}
      {likers.error ? <ErrorState message={likers.error.message} onRetry={likers.reload} /> : null}
      {likers.data && likers.data.items.length === 0 ? <p className="muted">{t('Ninguém curtiu ainda.')}</p> : null}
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

/** Quem postou marca quem foi: toque para marcar ou desmarcar. */
function TagPicker({ album, photo, onChanged, onClose }: { album: AlbumDetail; photo: AlbumPhoto; onChanged: (p: AlbumPhoto) => void; onClose: () => void }) {
  const [busy, setBusy] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const tagged = new Set((photo.tags ?? []).map((p) => p.userId));
  async function toggle(person: PublicProfile) {
    setBusy(person.userId);
    setError(undefined);
    try {
      onChanged(tagged.has(person.userId) ? await api.untagAlbumPhoto(album.id, photo.id, person.userId) : await api.tagAlbumPhoto(album.id, photo.id, person.userId));
    } catch (failure) {
      setError(toApiError(failure).message);
    }
    setBusy(undefined);
  }
  return (
    <Sheet title={t('Marcar pessoas')} onClose={onClose}>
      <p className="muted">{t('Só quem foi pode ser marcado. A marcação fica só no álbum, não vai para o perfil de ninguém.')}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ul className="albumpeoplelist">
        {album.members.map((m) => (
          <li key={m.userId}>
            <button type="button" className="albumpick" role="checkbox" aria-checked={tagged.has(m.userId)} disabled={busy !== undefined} onClick={() => void toggle(m)}>
              <Avatar profile={m} size={36} />
              <span className="albumperson__name">{m.displayName || `@${m.username}`}</span>
              <span className={`albumpick__box${tagged.has(m.userId) ? ' is-on' : ''}`} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <Button full onClick={onClose}>
        {t('Pronto')}
      </Button>
    </Sheet>
  );
}

/**
 * Foto aberta: quem postou, curtidas (toque no número para ver quem curtiu), quem está marcado (cada um leva ao perfil),
 * pedidos de marcação (só nas suas) e as ações. Denunciar fica nas fotos dos outros.
 */
function PhotoCard({ album, photo, meId, start, onClose, onDeleted, onChanged }: { album: AlbumDetail; photo: AlbumPhoto; meId: string | undefined; /** Abre direto numa parte (curtidas, marcar). */ start?: 'tags' | 'likes'; onClose: () => void; onDeleted: () => void; onChanged: (p: AlbumPhoto) => void }) {
  const [sub, setSub] = useState<'post' | 'tags' | 'likes' | 'report' | undefined>(start);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (sub === 'post') return <PostSheet albumId={album.id} photo={photo} onClose={onClose} />;
  if (sub === 'tags') return <TagPicker album={album} photo={photo} onChanged={onChanged} onClose={start ? onClose : () => setSub(undefined)} />;
  if (sub === 'likes') return <LikersSheet albumId={album.id} photoId={photo.id} onClose={start ? onClose : () => setSub(undefined)} />;
  if (sub === 'report') {
    return (
      <ReasonSheet
        title={t('Denunciar foto')}
        doneText={t('Obrigado por avisar. A equipe vai analisar.')}
        submit={(reason, details) => api.reportAlbumPhoto(album.id, photo.id, reason, details)}
        onClose={() => setSub(undefined)}
        onDone={onClose}
      />
    );
  }

  async function act(job: () => Promise<AlbumPhoto | void>) {
    setBusy(true);
    setError(undefined);
    try {
      const next = await job();
      if (next) onChanged(next);
    } catch (failure) {
      setError(toApiError(failure).message);
    }
    setBusy(false);
  }
  async function remove() {
    setBusy(true);
    try {
      await api.deleteAlbumPhoto(album.id, photo.id);
      onDeleted();
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
      setAsking(false);
    }
  }
  const likes = photo.likeCount ?? 0;
  const tags = photo.tags ?? [];
  const requests = photo.tagRequests ?? [];
  return (
    <Sheet title={photo.mine ? t('Sua foto') : t('Foto de {name}', { name: photo.author.displayName || `@${photo.author.username}` })} onClose={onClose}>
      {tags.length > 0 ? (
        <div className="albumcard__tags" aria-label={t('Marcados')}>
          <TagIcon />
          {tags.map((p) => (
            <Link key={p.userId} to={`/u/${encodeURIComponent(p.username)}`} className="albumcard__tag">
              <Avatar profile={p} size={22} />
              {p.displayName || `@${p.username}`}
            </Link>
          ))}
        </div>
      ) : null}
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
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ul className="menulist">
        {photo.mine ? (
          <>
            <li>
              <button type="button" className="menulist__item" onClick={() => setSub('tags')}>
                <span>{tags.length > 0 ? t('Marcar pessoas ({n})', { n: tags.length }) : t('Marcar pessoas')}</span>
              </button>
            </li>
            <li>
              <button type="button" className="menulist__item" onClick={() => setSub('post')}>
                <span>{t('Postar no meu perfil')}</span>
              </button>
            </li>
            {album.photosCanBePublic && photo.isPublic !== undefined ? (
              <li>
                <button type="button" className="menulist__item" disabled={busy} onClick={() => void act(async () => { await api.setAlbumPhotoPublic(album.id, photo.id, photo.isPublic !== true); return { ...photo, isPublic: photo.isPublic !== true }; })}>
                  <span>{photo.isPublic ? t('Deixar privada (só para quem foi)') : t('Deixar pública (aparece nas fotos do local)')}</span>
                </button>
              </li>
            ) : null}
            <li>
              <button type="button" className="menulist__item menulist__item--danger" onClick={() => setAsking(true)}>
                <span>{t('Apagar do álbum')}</span>
              </button>
            </li>
          </>
        ) : (
          <>
            <li>
              {photo.myTag === 'TAGGED' || photo.myTag === 'REQUESTED' ? (
                <button type="button" className="menulist__item" disabled={busy || !meId} onClick={() => meId && void act(() => api.untagAlbumPhoto(album.id, photo.id, meId))}>
                  <span>{photo.myTag === 'TAGGED' ? t('Tirar minha marcação') : t('Pedido de marcação enviado · Cancelar')}</span>
                </button>
              ) : (
                <button type="button" className="menulist__item" disabled={busy} onClick={() => void act(() => api.requestAlbumTag(album.id, photo.id))}>
                  <span>{t('Estou nesta foto: pedir para me marcar')}</span>
                </button>
              )}
            </li>
            <li>
              <button type="button" className="menulist__item menulist__item--danger" onClick={() => setSub('report')}>
                <span>{t('Denunciar foto')}</span>
              </button>
            </li>
          </>
        )}
      </ul>
      {asking ? <Confirm danger question={t('Apagar esta foto do álbum? Ela some para todos que veem o álbum e não dá para desfazer.')} confirmLabel={t('Apagar')} busy={busy} onConfirm={() => void remove()} onCancel={() => setAsking(false)} /> : null}
    </Sheet>
  );
}

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Foto do álbum em tela cheia (abre ao tocar): desliza para as do lado, puxa para baixo para fechar, pinça para dar zoom.
 * Embaixo: quem postou, curtir (o número mostra quem curtiu), quem está marcado e o menu.
 */
function AlbumViewer({ album, startId, meId, onClose, onChanged, onDeleted }: { album: AlbumDetail; startId: string; meId: string | undefined; onClose: () => void; onChanged: (p: AlbumPhoto) => void; onDeleted: () => void }) {
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(album.photos.flatMap((p) => { const u = cachedAlbumPhoto(album.id, p.id); return u ? [[p.id, u]] : []; })));
  const [index, setIndex] = useState(() => Math.max(0, album.photos.findIndex((p) => p.id === startId)));
  const [sheet, setSheet] = useState<'menu' | 'tags' | 'likes' | undefined>();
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
  if (!photo) return null;
  const startIndex = Math.max(0, album.photos.findIndex((p) => p.id === startId));
  const images = album.photos.map((p) => ({ id: p.id, kind: 'UPLOAD' as const, path: urls[p.id] ?? BLANK, photoAuthor: null }));
  const likes = photo.likeCount ?? 0;
  const tags = photo.tags ?? [];
  async function like() {
    if (!photo || busy) return;
    setBusy(true);
    try {
      onChanged(await api.likeAlbumPhoto(album.id, photo.id, !photo.liked));
    } catch (failure) {
      showToast(toApiError(failure).message, 2500);
    }
    setBusy(false);
  }
  const footer = (
    <div className="albumfoot">
      <div className="albumfoot__row">
        <Link to={`/u/${encodeURIComponent(photo.author.username)}`} className="albumfoot__author">
          <Avatar profile={photo.author} size={32} />
          <span>{photo.mine ? t('Você') : photo.author.displayName || `@${photo.author.username}`}</span>
        </Link>
        <button type="button" className={`albumfoot__btn${photo.liked ? ' is-on' : ''}`} aria-pressed={photo.liked === true} aria-label={photo.liked ? t('Descurtir') : t('Curtir')} disabled={busy} onClick={() => void like()}>
          <HeartIcon filled={photo.liked === true} />
        </button>
        <button type="button" className="albumfoot__count" disabled={likes === 0} onClick={() => setSheet('likes')} aria-label={likes === 1 ? t('1 curtida') : t('{n} curtidas', { n: likes })}>
          {likes}
        </button>
        {photo.mine ? (
          <button type="button" className="albumfoot__btn" aria-label={t('Marcar pessoas')} onClick={() => setSheet('tags')}>
            <TagIcon />
          </button>
        ) : null}
        <button type="button" className="albumfoot__btn" aria-label={t('Mais opções')} onClick={() => setSheet('menu')}>
          <MoreIcon />
        </button>
      </div>
      {tags.length > 0 ? (
        <div className="albumfoot__tags" aria-label={t('Marcados')}>
          {tags.map((p) => (
            <Link key={p.userId} to={`/u/${encodeURIComponent(p.username)}`} className="albumfoot__tag">
              <Avatar profile={p} size={22} />
              {p.displayName || `@${p.username}`}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
  return (
    <>
      <PhotoViewer images={images} start={startIndex} onClose={onClose} downloadName={`askout-${albumName(album)}`} onIndex={setIndex} footer={footer} brand />
      {sheet ? (
        <PhotoCard
          key={`${photo.id}-${sheet}`}
          album={album}
          photo={photo}
          meId={meId}
          start={sheet === 'menu' ? undefined : sheet}
          onClose={() => setSheet(undefined)}
          onDeleted={onDeleted}
          onChanged={onChanged}
        />
      ) : null}
    </>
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
                  <span>{t('Só as que não fui eu que subi ({n})', { n: others.length })}</span>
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
  /** Escolhendo fotos para baixar. */
  const [picking, setPicking] = useState<Set<string> | undefined>();
  const [downloading, setDownloading] = useState(false);
  /** Foto aberta (o cartão com curtidas, marcações e ações). */
  const [openId, setOpenId] = useState<string | undefined>();
  /** Fotos que mudaram (curtida, marcação) desde a última leitura do álbum. */
  const [patched, setPatched] = useState<Record<string, AlbumPhoto>>({});
  const search = useSearch();
  const fotoParam = search.get('foto');
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !fotoParam || !album.data) return;
    opened.current = true;
    if (album.data.photos.some((p) => p.id === fotoParam)) setOpenId(fotoParam);
  }, [fotoParam, album.data]);
  // Privada é o padrão: o álbum é lembrança de quem foi. Pública aparece também nas fotos do local.
  const [uploadPublic, setUploadPublic] = useState(false);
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
  const data: AlbumDetail = { ...loaded, photos: loaded.photos.map((p) => patched[p.id] ?? p) };
  const openPhoto = openId ? data.photos.find((p) => p.id === openId) : undefined;

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    setError(undefined);
    try {
      for (const file of files) await api.addAlbumPhoto(albumId, await resizePostPhoto(file), data?.photosCanBePublic === true && uploadPublic);
      album.reload();
    } catch (failure) {
      setError(failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message);
    }
    setBusy(false);
  }

  return (
    <>
      {embedded ? <p className="muted">{data.photosCanBePublic ? t('Fotos de quem foi. Só quem confirmou presença vê, menos as que alguém deixar públicas.') : t('Fotos de quem foi. Só quem confirmou presença vê.')} {albumWith(data.friendCount)} · {albumPhotosText(data.photos.length)}</p> : <PageHead title={albumName(data)} subtitle={`${dayText(data.startedAt)} · ${albumWith(data.friendCount)}`} back="/albuns" />}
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
          {data.photos.length > 0 ? <DownloadAll album={data} onPick={() => setPicking(new Set())} /> : null}
          <button type="button" className="albumadd" disabled={busy} aria-busy={busy || undefined} aria-label={busy ? t('Enviando fotos…') : t('Adicionar fotos')} title={t('Adicionar fotos')} onClick={() => fileRef.current?.click()}>
            <PlusIcon />
          </button>
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="visually-hidden" aria-label={t('Adicionar fotos')} tabIndex={-1} onChange={(e) => void pick(e)} />
      {data.photosCanBePublic ? <PhotoPrivacy isPublic={uploadPublic} onChange={setUploadPublic} disabled={busy} /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {picking ? (
        <div className="albumpickbar" role="toolbar" aria-label={t('Escolher fotos para baixar')}>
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
          </span>
        </div>
      ) : null}
      {data.photos.length === 0 ? (
        <EmptyState title={t('Nenhuma foto ainda')}>{t('Seja o primeiro a adicionar uma foto do encontro.')}</EmptyState>
      ) : (
        <div className={`albumgrid${data.photos.length >= 3 ? ' albumgrid--mosaic' : ''}`}>
          {data.photos.map((photo, i) => (
            <Thumb key={photo.id} albumId={data.id} photoId={photo.id} mine={photo.mine} featured={i === 0 && data.photos.length >= 3} withMe={photo.myTag === 'TAGGED'}
              picked={picking ? picking.has(photo.id) : undefined}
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
        />
      ) : null}
    </>
  );
}
