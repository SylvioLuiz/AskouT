import { useRef, useState } from 'react';
import { api } from '../client.ts';
import { useCachedAsync } from '../hooks.ts';
import { albumName } from '../lib/album.ts';
import { toApiError } from '../lib/errors.ts';
import { resizeAlbumPhoto } from '../lib/image.ts';
import { showSuccessToast, showToast } from '../lib/toast.ts';
import type { AlbumDetail, AlbumRecap } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';
import { Link, navigate } from '../router.tsx';
import { useAlbumPhoto } from './album-photo.tsx';
import { AlbumVisibilitySheet } from './album-visibility.tsx';
import type { AlbumVisibilityChoice } from './album-visibility.tsx';
import { CalendarIcon, ChevronDownIcon, PhotoIcon, PlusIcon, XIcon } from './icons.tsx';

const HIDDEN_KEY = 'askout:recap-hidden';
/** Quem fechou o cartão não vê de novo; depois de uma semana o rolê já saiu da Home de qualquer jeito. */
const HIDDEN_KEEP_MS = 7 * 24 * 3_600_000;

function readHidden(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object') return {};
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && now - e[1] < HIDDEN_KEEP_MS));
  } catch {
    return {};
  }
}

function hide(albumId: string): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify({ ...readHidden(), [albumId]: Date.now() }));
  } catch {
    // Sem armazenamento (aba anônima): fecha só agora.
  }
}

/** "Hoje", "Ontem" ou o dia da semana ("Sábado"). */
export function recapDayLabel(iso: string, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(new Date(iso))) / 86_400_000);
  if (diff <= 0) return t('Hoje');
  if (diff === 1) return t('Ontem');
  const name = new Date(iso).toLocaleDateString(undefined, { weekday: 'long' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** O que falta fazer, numa linha. */
export function recapHint(r: Pick<AlbumRecap, 'myPhotoCount' | 'othersPhotoCount' | 'toLikeCount' | 'canAdd'>): string {
  if (r.toLikeCount > 0 && r.myPhotoCount === 0 && r.canAdd) return r.toLikeCount === 1 ? t('1 foto nova. Suba as suas também.') : t('{n} fotos novas. Suba as suas também.', { n: r.toLikeCount });
  if (r.toLikeCount > 0) return r.toLikeCount === 1 ? t('1 foto nova para ver e curtir') : t('{n} fotos novas para ver e curtir', { n: r.toLikeCount });
  if (r.othersPhotoCount > 0) return t('Você ainda não subiu suas fotos');
  return t('Ninguém subiu fotos ainda. Seja a primeira pessoa.');
}

const albumHref = (r: AlbumRecap, photoId?: string | null) => {
  const foto = photoId ? `foto=${encodeURIComponent(photoId)}` : '';
  return r.eventId ? `/eventos/${encodeURIComponent(r.eventId)}?aba=album${foto ? `&${foto}` : ''}` : `/albuns/${encodeURIComponent(r.id)}${foto ? `?${foto}` : ''}`;
};

function Preview({ albumId, photoId }: { albumId: string; photoId: string }) {
  const { url } = useAlbumPhoto(albumId, photoId);
  return url ? <img className="recap__img" src={url} alt="" loading="lazy" /> : <span className="recap__img recap__img--empty" />;
}

/**
 * Home: rolês dos últimos dias em que a pessoa foi e que ainda têm o que fazer (pôr as fotos dela, ver e curtir as dos
 * outros). Fica no topo, logo depois dos stories, como os lembretes "compartilhe as fotos de ontem" das redes sociais.
 */
export function RecentRecap({ reloadKey }: { reloadKey: string }) {
  const list = useCachedAsync('home.recentAlbums', () => api.recentAlbums(), [reloadKey]);
  const [hidden, setHidden] = useState<Record<string, number>>(readHidden);
  /** Abertos agora, antes de a lista recarregar. */
  const [openedNow, setOpenedNow] = useState<ReadonlySet<string>>(() => new Set());
  /** Com tudo já visto, a seção fica recolhida até a pessoa tocar no título. */
  const [expanded, setExpanded] = useState(false);
  const items = (list.data?.items ?? []).filter((r) => !hidden[r.id]);
  if (items.length === 0) return null;
  const now = new Date();
  const seen = items.every((r) => r.opened === true || openedNow.has(r.id));
  const collapsed = seen && !expanded;
  const markOpened = (albumId: string) => {
    if (openedNow.has(albumId)) return;
    setOpenedNow((s) => new Set(s).add(albumId));
    // Só para recolher a seção depois: se falhar, o cartão aparece aberto de novo e nada se perde.
    api.markRecapOpened(albumId).catch(() => undefined);
  };
  return (
    <section className={`section enter recap${seen ? ' recap--seen' : ''}${collapsed ? ' recap--collapsed' : ''}`} aria-labelledby="recap-titulo">
      {seen ? (
        <button type="button" className="recap__head" aria-expanded={!collapsed} aria-controls="recap-lista" onClick={() => setExpanded((v) => !v)}>
          <span className="recap__head-text">
            <span id="recap-titulo" className="section__title">
              {t('Seus últimos rolês')}
            </span>
            {collapsed ? <span className="recap__head-sub">{items.length === 1 ? t('1 rolê já visto') : t('{n} rolês já vistos', { n: items.length })}</span> : null}
          </span>
          <span className="recap__chev" aria-hidden="true">
            <ChevronDownIcon />
          </span>
        </button>
      ) : (
        <div className="section__head">
          <h2 id="recap-titulo" className="section__title">
            {t('Seus últimos rolês')}
          </h2>
        </div>
      )}
      {/* Aberta pelo título: a lista desce suave em vez de empurrar a Home de uma vez. */}
      <ul id="recap-lista" hidden={collapsed} className={`recap__list${items.length > 1 ? ' recap__list--many' : ''}${expanded ? ' recap__list--open' : ''}`}>
        {items.map((r) => (
          <RecapCard
            key={r.id}
            recap={r}
            now={now}
            onOpen={() => markOpened(r.id)}
            onDone={list.reload}
            onHide={() => {
              hide(r.id);
              setHidden(readHidden());
            }}
          />
        ))}
      </ul>
    </section>
  );
}

function RecapCard({ recap: r, now, onOpen, onDone, onHide }: { recap: AlbumRecap; now: Date; onOpen: () => void; onDone: () => void; onHide: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  // Dispensado: o cartão sai de lado e só depois some da lista (os de baixo sobem para o lugar).
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    if (leaving) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return onHide();
    setLeaving(true);
    window.setTimeout(onHide, 260);
  };
  const [upload, setUpload] = useState<{ files: File[]; album: AlbumDetail } | undefined>();
  const name = albumName(r);

  async function pick(files: File[]) {
    if (files.length === 0) return;
    try {
      setUpload({ files, album: await api.album(r.id) });
    } catch (failure) {
      showToast(toApiError(failure).message, 3000);
    }
  }

  async function send(files: File[], choice: AlbumVisibilityChoice) {
    setUpload(undefined);
    showToast(t('Enviando fotos…'), 1500);
    try {
      for (const file of files) {
        const { image, hd, look } = await resizeAlbumPhoto(file);
        await api.addAlbumPhoto(r.id, image, choice, hd, look);
      }
      showSuccessToast(files.length === 1 ? t('Foto adicionada ao álbum') : t('{n} fotos adicionadas ao álbum', { n: files.length }));
    } catch (failure) {
      showToast(failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message, 3000);
    }
    onDone();
  }

  // Tocar no cartão (fora dos botões) abre o evento; só o "Ver fotos" leva às fotos. Rolê sem evento: abre o álbum.
  const openHref = r.eventId ? `/eventos/${encodeURIComponent(r.eventId)}` : albumHref(r);
  return (
    <li
      className={`recap__card recap__card--tap${leaving ? ' recap__card--leaving' : ''}`}
      onClick={(ev) => {
        // Só o que está no próprio cartão: a aba de enviar fotos (aberta por cima) também repassa o clique para cá.
        if (!(ev.target instanceof Element) || !ev.currentTarget.contains(ev.target) || ev.target.closest('a, button, input, label')) return;
        onOpen();
        navigate(openHref);
      }}
    >
      <Link to={openHref} onClick={onOpen} className="recap__top" aria-label={r.eventId ? t('Abrir o evento {title}', { title: name }) : t('Abrir o álbum de {name}', { name })}>
        <span className="recap__cover" aria-hidden="true">
          {r.previewPhotoIds[0] ? <Preview albumId={r.id} photoId={r.previewPhotoIds[0]} /> : <PhotoIcon />}
          {r.othersPhotoCount > 1 ? <span className="recap__more">+{r.othersPhotoCount - 1}</span> : null}
        </span>
        <span className="recap__text">
          <span className="recap__when">{recapDayLabel(r.startedAt, now)}</span>
          <span className="recap__title">{name}</span>
          <span className="recap__hint">{recapHint(r)}</span>
        </span>
      </Link>
      <button type="button" className="recap__close" onClick={leave} aria-label={t('Não mostrar mais {name}', { name })}>
        <XIcon />
      </button>
      <div className="recap__actions">
        {r.eventId ? (
          <Link to={`/eventos/${encodeURIComponent(r.eventId)}`} onClick={onOpen} className="btn btn--small btn--secondary">
            <CalendarIcon /> {t('Ver evento')}
          </Link>
        ) : null}
        {r.myPhotoCount + r.othersPhotoCount > 0 ? (
          <Link to={albumHref(r, r.toLikePhotoId)} onClick={onOpen} className="btn btn--small btn--primary">
            <PhotoIcon /> {t('Ver fotos')}
          </Link>
        ) : r.canAdd ? (
          <button type="button" className="btn btn--small btn--primary" onClick={() => input.current?.click()}>
            <PlusIcon /> {t('Subir fotos')}
          </button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="visually-hidden"
        tabIndex={-1}
        aria-label={t('Adicionar fotos')}
        onChange={(ev) => {
          const files = Array.from(ev.target.files ?? []);
          ev.target.value = '';
          void pick(files);
        }}
      />
      {upload ? <AlbumVisibilitySheet count={upload.files.length} limit={upload.album.limit} groups={upload.album.groups ?? []} photosCanBePublic={upload.album.photosCanBePublic === true} onClose={() => setUpload(undefined)} onPick={(choice) => void send(upload.files, choice)} /> : null}
    </li>
  );
}
