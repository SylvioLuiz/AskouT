import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { Link } from '../router.tsx';
import { formatWhen } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import { mergePastFlashes, pastFlashFileName, postedOn, videoExtension } from '../lib/past-flashes.ts';
import type { PastFlashGroup, PastFlashItem } from '../lib/past-flashes.ts';
import { openDocument, saveImages } from '../lib/save-file.ts';
import { showToast } from '../lib/toast.ts';
import { DownloadIcon, PlayIcon, XIcon } from './icons.tsx';
import { PhotoViewer, useCloseOnBack } from './photo-viewer.tsx';
import { Button, EmptyState, ErrorState, Loading, Notice } from './ui.tsx';

// Aba "Flashes" de Suas interações: os seus flashes que já saíram do ar, por evento. Só você vê; dá para abrir e baixar.

// Fotos já baixadas (a rota exige o token, então não dá para usar <img src> direto). Vídeo só baixa ao tocar.
const cache = new Map<string, string>();
const CACHE_MAX = 80;

function remember(id: string, url: string) {
  cache.set(id, url);
  if (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      URL.revokeObjectURL(cache.get(oldest) as string);
      cache.delete(oldest);
    }
  }
}

async function blobOf(id: string): Promise<Blob> {
  return api.pastFlashMedia(id);
}

/** Endereço local da foto, baixada quando o quadro chega perto da tela. */
function useThumb(item: PastFlashItem, box: React.RefObject<HTMLElement | null>): { url: string | undefined; failed: boolean } {
  const [url, setUrl] = useState<string | undefined>(() => cache.get(item.id));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (item.kind !== 'IMAGE' || cache.has(item.id)) return;
    let alive = true;
    const load = () => {
      blobOf(item.id)
        .then((blob) => {
          const made = URL.createObjectURL(blob);
          remember(item.id, made);
          if (alive) setUrl(made);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    };
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        alive = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          seen.disconnect();
          load();
        }
      },
      { rootMargin: '300px' },
    );
    seen.observe(el);
    return () => {
      alive = false;
      seen.disconnect();
    };
  }, [item.id, item.kind, box]);
  return { url, failed };
}

function Tile({ item, label, onOpen }: { item: PastFlashItem; label: string; onOpen: (url: string | undefined) => void }) {
  const box = useRef<HTMLButtonElement>(null);
  const { url, failed } = useThumb(item, box);
  return (
    <li className="pastflash__item">
      <button ref={box} type="button" className="pastflash__tile" onClick={() => onOpen(url)} aria-label={label}>
        {item.kind === 'IMAGE' && url ? <img src={url} alt="" loading="lazy" /> : null}
        {item.kind === 'VIDEO' ? (
          <span className="pastflash__video" aria-hidden="true">
            <PlayIcon />
          </span>
        ) : null}
        {item.kind === 'IMAGE' && failed ? <span className="pastflash__fail">{t('Não carregou')}</span> : null}
        {item.caption ? <span className="pastflash__caption">{item.caption}</span> : null}
      </button>
    </li>
  );
}

/** Vídeo do histórico em tela cheia, com baixar e fechar. */
function VideoViewer({ item, name, onClose }: { item: PastFlashItem; name: string; onClose: () => void }) {
  useCloseOnBack(onClose);
  const [blob, setBlob] = useState<Blob | undefined>();
  const [url, setUrl] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    let made: string | undefined;
    blobOf(item.id)
      .then((b) => {
        made = URL.createObjectURL(b);
        if (alive) {
          setBlob(b);
          setUrl(made);
        } else URL.revokeObjectURL(made);
      })
      .catch((failure) => {
        if (alive) setError(toApiError(failure).message);
      });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [item.id]);

  async function download() {
    if (!blob || saving) return;
    setSaving(true);
    try {
      await openDocument(blob, `${name}.${videoExtension(blob.type)}`);
    } catch {
      showToast(t('Não foi possível baixar o vídeo.'), 2000);
    }
    setSaving(false);
  }

  return createPortal(
    <div className="photoview" role="dialog" aria-modal="true" aria-label={t('Vídeo do flash')}>
      <div className="photoview__track">
        <figure className="photoview__slide">
          {url ? <video className="pastflash__player" src={url} controls autoPlay playsInline /> : error ? <p>{error}</p> : <p>{t('Carregando…')}</p>}
        </figure>
      </div>
      <header className="photoview__head">
        <span />
        <span className="photoview__actions">
          <button type="button" className="photoview__btn" onClick={() => void download()} disabled={!blob || saving} aria-label={t('Baixar vídeo')}>
            <DownloadIcon />
          </button>
          <button type="button" className="photoview__btn" onClick={onClose} aria-label={t('Fechar')}>
            <XIcon />
          </button>
        </span>
      </header>
    </div>,
    document.body,
  );
}

function Group({ group, now }: { group: PastFlashGroup; now: Date }) {
  const [open, setOpen] = useState<{ item: PastFlashItem; index: number; url?: string } | undefined>();
  const [saving, setSaving] = useState(false);
  const photos = group.items.filter((i) => i.kind === 'IMAGE');
  const videos = group.items.length - photos.length;
  const title = group.event?.title ?? t('Evento indisponível');
  const when = group.event ? formatWhen(group.event.startsAt, group.event.endsAt, now) : '';

  async function saveAll() {
    if (saving || photos.length === 0) return;
    setSaving(true);
    try {
      const images = await Promise.all(photos.map(async (item) => ({ blob: await blobOf(item.id), name: pastFlashFileName(group, item, group.items.indexOf(item)) })));
      if (await saveImages(images)) showToast(images.length === 1 ? t('Foto salva') : t('Fotos salvas'), 1400);
    } catch {
      showToast(t('Não foi possível baixar as fotos.'), 2000);
    }
    setSaving(false);
  }

  return (
    <section className="pastflash__group" aria-label={title}>
      <header className="pastflash__head">
        <div className="pastflash__info">
          {group.event ? (
            <Link to={`/eventos/${encodeURIComponent(group.event.id)}`} className="inter__title">
              {title}
            </Link>
          ) : (
            <span className="inter__title">{title}</span>
          )}
          <span className="inter__sub">{[when, group.event?.place].filter(Boolean).join(' · ')}</span>
        </div>
        {photos.length > 0 ? (
          <Button variant="secondary" small loading={saving} onClick={() => void saveAll()}>
            <DownloadIcon /> {photos.length === 1 ? t('Baixar foto') : t('Baixar fotos')}
          </Button>
        ) : null}
      </header>
      <ul className="pastflash__grid">
        {group.items.map((item, index) => (
          <Tile
            key={item.id}
            item={item}
            label={`${item.kind === 'VIDEO' ? t('Vídeo') : t('Foto')}, ${postedOn(item.createdAt, now)}`}
            onOpen={(url) => {
              if (item.kind === 'IMAGE' && !url) return;
              setOpen({ item, index, url });
            }}
          />
        ))}
      </ul>
      {videos > 0 && photos.length > 0 ? <p className="inter__sub">{t('Para baixar um vídeo, abra e toque em baixar.')}</p> : null}
      {open?.item.kind === 'IMAGE' && open.url ? (
        <PhotoViewer images={[{ id: open.item.id, kind: 'UPLOAD', path: open.url, photoAuthor: null }]} start={0} brand onClose={() => setOpen(undefined)} downloadName={pastFlashFileName(group, open.item, open.index)} />
      ) : null}
      {open?.item.kind === 'VIDEO' ? <VideoViewer item={open.item} name={pastFlashFileName(group, open.item, open.index)} onClose={() => setOpen(undefined)} /> : null}
    </section>
  );
}

export function PastFlashes() {
  const first = useAsync(() => api.pastFlashes(), []);
  const [more, setMore] = useState<{ groups: PastFlashGroup[]; cursor: string | null } | undefined>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | undefined>();
  const now = new Date();

  const groups = first.data ? mergePastFlashes(first.data.groups, more?.groups ?? []) : [];
  const cursor = more ? more.cursor : (first.data?.nextCursor ?? null);

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    setMoreError(undefined);
    try {
      const page = await api.pastFlashes(cursor);
      setMore({ groups: mergePastFlashes(more?.groups ?? [], page.groups), cursor: page.nextCursor });
    } catch (failure) {
      setMoreError(toApiError(failure).message);
    }
    setLoadingMore(false);
  }

  return (
    <div className="pastflash">
      <p className="muted">{t('Os flashes que você postou em eventos, depois que saíram do ar. Só você vê. Toque para abrir e baixar.')}</p>
      {first.loading && !first.data ? <Loading /> : null}
      {first.error ? <ErrorState message={first.error.message} onRetry={first.reload} /> : null}
      {first.data && groups.length === 0 ? (
        <EmptyState title={t('Nenhum flash passado')}>{t('Quando um flash seu sair do ar, ele fica guardado aqui com o evento em que você postou.')}</EmptyState>
      ) : null}
      {groups.map((group) => (
        <Group key={group.eventId} group={group} now={now} />
      ))}
      {moreError ? <Notice tone="error">{moreError}</Notice> : null}
      {cursor ? (
        <Button variant="secondary" full loading={loadingMore} onClick={() => void loadMore()}>
          {t('Carregar mais')}
        </Button>
      ) : null}
    </div>
  );
}
