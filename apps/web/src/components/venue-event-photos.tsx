import { useEffect, useState } from 'react';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import type { VenueEventPhoto } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { Button, EmptyState, ErrorState, Loading } from './ui.tsx';

const PAGE = 24;

/**
 * Aba "Dos eventos" nas fotos do local: as fotos que quem foi aos eventos deixou públicas (no feed ou no álbum do
 * evento). O normal é a foto ficar privada, como lembrança de quem foi; aqui só aparece o que a pessoa escolheu mostrar.
 * Tocar leva ao evento da foto.
 */
export function VenueEventPhotos({ venueId }: { venueId: string }) {
  const [items, setItems] = useState<VenueEventPhoto[] | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function load(offset: number) {
    setLoading(true);
    try {
      const page = await api.venueEventPhotos(venueId, { limit: PAGE, offset });
      setItems((prev) => (offset === 0 ? page.items : [...(prev ?? []), ...page.items]));
      setHasMore(page.hasMore);
      setError(undefined);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setItems(undefined);
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId]);

  if (error && !items) return <ErrorState message={error} onRetry={() => void load(0)} />;
  if (!items) return <Loading shape="grid" />;
  if (items.length === 0) {
    return <EmptyState title={t('Ainda não há fotos dos eventos')}>{t('Quem vai aos eventos daqui pode deixar as fotos públicas ao publicar. As privadas ficam só para quem foi.')}</EmptyState>;
  }
  return (
    <>
      <ul className="postgrid" aria-label={t('Fotos dos eventos')}>
        {items.map((photo) => (
          <li key={photo.id}>
            <Link to={`/eventos/${encodeURIComponent(photo.event.id)}`} className="postgrid__item" aria-label={t('Foto de @{username} em {title}', { username: photo.author.username, title: photo.event.title })}>
              <img src={api.assetUrl(photo.path)} alt="" loading="lazy" referrerPolicy="no-referrer" />
              <span className="postgrid__event postgrid__event--title">{photo.event.title}</span>
            </Link>
          </li>
        ))}
      </ul>
      {hasMore ? (
        <div className="more">
          <Button variant="secondary" loading={loading} onClick={() => void load(items.length)}>
            {t('Carregar mais')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
