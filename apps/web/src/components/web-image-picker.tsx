import { useEffect, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { api } from '../client.ts';
import { useDebounced } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { getLocale, t } from '../lib/i18n/index.ts';
import type { WebImageItem } from '../lib/types.ts';
import { SearchIcon } from './icons.tsx';
import { Button, EmptyState } from './ui.tsx';

let webImagesEnabled: Promise<boolean> | undefined;

/** O servidor diz se a busca de fotos na web está ligada (tem a chave do Pexels). Perguntado uma vez só; em dúvida, sem o botão. */
export function useWebImagesEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    webImagesEnabled ??= api.webImageStatus().then((r) => r.enabled, () => false);
    void webImagesEnabled.then((value) => live && setEnabled(value));
    return () => {
      live = false;
    };
  }, []);
  return enabled;
}

function lang(): string {
  const locale = getLocale();
  return locale === 'pt-BR' ? 'pt' : locale;
}

/** Botão "Buscar na web" que abre a busca; só aparece quando o servidor tem a chave. */
export function WebImageButton({ onPick, disabled, label = t('Buscar na web'), chip = false }: { onPick: (file: File) => void; disabled?: boolean; label?: string; /** Estilo dos botões sobre a capa (Ajustar / Trocar capa). */ chip?: boolean }) {
  const enabled = useWebImagesEnabled();
  const [open, setOpen] = useState(false);
  if (!enabled) return null;
  return (
    <>
      {chip ? (
        <button type="button" className="evcover__change" onClick={() => setOpen(true)} disabled={disabled}>
          <SearchIcon /> {label}
        </button>
      ) : (
        <Button small variant="secondary" onClick={() => setOpen(true)} disabled={disabled}>
          <SearchIcon /> {label}
        </Button>
      )}
      {open ? (
        <WebImageSheet
          onClose={() => setOpen(false)}
          onPick={(file) => {
            setOpen(false);
            onPick(file);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Busca de fotos na web (fotos livres do Pexels) para a capa. Ao escolher, a foto é baixada pelo servidor e entregue como
 * arquivo: segue para a tela de ajuste e é enviada como qualquer foto da galeria, ficando guardada no AskouT.
 */
export function WebImageSheet({ onPick, onClose }: { onPick: (file: File) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q, 400);
  const [items, setItems] = useState<WebImageItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  async function load(page: number) {
    if (query.trim().length < 2) {
      setItems([]);
      setNext(null);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const found = await api.webImages(query, page, lang());
      setItems((current) => (page === 1 ? found.items : [...current, ...found.items.filter((i) => !current.some((c) => c.id === i.id))]));
      setNext(found.nextPage);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function choose(item: WebImageItem) {
    setBusyId(item.id);
    setError(undefined);
    try {
      const blob = await api.webImageFile(item.id);
      onPick(new File([blob], `web-${item.id}.jpg`, { type: blob.type || 'image/jpeg' }));
    } catch (failure) {
      setError(toApiError(failure).message || t('Não foi possível usar essa foto.'));
      setBusyId(undefined);
    }
  }

  const searched = query.trim().length >= 2;
  return (
    <Sheet title={t('Buscar foto na web')} onClose={onClose}>
      <input className="gifpicker__search" type="search" value={q} onChange={(event) => setQ(event.target.value)} maxLength={60} placeholder={t('Ex.: festa, show, praia, aniversário')} aria-label={t('Buscar foto na web')} autoComplete="off" autoFocus />
      {error ? (
        <p className="muted" role="alert">
          {error}
        </p>
      ) : null}
      {!searched ? <p className="muted">{t('Digite o que procura para ver fotos livres para usar de capa.')}</p> : null}
      {searched && !loading && !error && items.length === 0 ? <EmptyState compact title={t('Nenhuma foto encontrada. Tente outra palavra (em inglês costuma ter mais).')} /> : null}
      {loading && items.length === 0 ? (
        <p className="gifpicker__loading muted" role="status">
          <span className="gifpicker__spinner" aria-hidden="true" />
          {t('Buscando fotos…')}
        </p>
      ) : null}
      <ul className="placegrid webimages" aria-label={t('Fotos da web')}>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="placegrid__item" disabled={busyId !== undefined} aria-busy={busyId === item.id} aria-label={item.alt ? t('Usar como capa: {alt}', { alt: item.alt }) : t('Usar esta foto como capa')} onClick={() => void choose(item)}>
              <img src={item.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
              {busyId === item.id ? <span className="webimages__busy gifpicker__spinner" aria-hidden="true" /> : null}
              {item.author ? <span className="placegrid__name">{item.author}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {next !== null && items.length > 0 ? (
        <button type="button" className="linkbtn" disabled={loading} onClick={() => void load(next)}>
          {t('Ver mais')}
        </button>
      ) : null}
      <p className="gifpicker__credit muted">
        <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer">
          {t('Fotos do Pexels')}
        </a>
      </p>
    </Sheet>
  );
}
