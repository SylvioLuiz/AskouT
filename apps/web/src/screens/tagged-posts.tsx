import { useEffect, useState } from 'react';
import { Button, EmptyState, ErrorState, Loading, Notice, PageHead } from '../components/ui.tsx';
import { TagIcon } from '../components/icons.tsx';
import { api } from '../client.ts';
import { useTitle } from '../hooks.ts';
import { formatWhen } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import { kindLabel } from '../lib/explore.ts';
import type { PostView } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { intlLocale, t } from '../lib/i18n/index.ts';

const PAGE = 20;

type Filter = 'ALL' | 'SHOWN' | 'HIDDEN';
const FILTERS: { id: Filter; label: () => string }[] = [
  { id: 'ALL', label: () => t('Todas') },
  { id: 'SHOWN', label: () => t('No perfil') },
  { id: 'HIDDEN', label: () => t('Ocultas') },
];

/** Miniatura da publicação: a primeira foto, ou o tipo do evento quando não tem foto. */
function Thumb({ post }: { post: PostView }) {
  const [failed, setFailed] = useState(false);
  const first = post.images[0];
  const image = first?.path && !failed ? api.assetUrl(first.path) : null;
  const kind = post.event?.kind.toLowerCase() ?? 'other';
  return (
    <span className={`tagged__thumb evcover--${kind}`} aria-hidden="true">
      {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span>{post.event ? kindLabel(post.event.kind) : t('Post')}</span>}
    </span>
  );
}

/**
 * Configurações > Publicações marcadas: tudo em que você foi marcado e já aceitou, aparecendo no perfil ou oculto.
 * O botão de cada linha mostra ou oculta do seu perfil (em evento, a presença acompanha).
 */
export function TaggedPostsScreen() {
  useTitle(t('Publicações marcadas'));
  const [items, setItems] = useState<PostView[] | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [busyId, setBusyId] = useState<string | undefined>();
  const [filter, setFilter] = useState<Filter>('ALL');

  async function load(offset: number) {
    setLoading(true);
    setError(undefined);
    try {
      const page = await api.taggedPosts({ limit: PAGE, offset });
      setItems((current) => (offset === 0 || !current ? page.items : [...current, ...page.items]));
      setHasMore(page.hasMore);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(0);
  }, []);

  async function toggle(post: PostView) {
    const show = post.myTag !== 'ACCEPTED';
    setBusyId(post.id);
    setProblem(undefined);
    try {
      const result = await api.respondTag(post.id, show ? 'accept' : 'decline');
      setItems((current) => current?.map((x) => (x.id === post.id ? { ...x, myTag: result.status } : x)));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusyId(undefined);
    }
  }

  const shown = (items ?? []).filter((post) => (filter === 'ALL' ? true : filter === 'SHOWN' ? post.myTag === 'ACCEPTED' : post.myTag === 'DECLINED'));

  return (
    <>
      <PageHead title={t('Publicações marcadas')} back="/configuracao" />
      <p className="muted">{t('Posts e eventos em que marcaram você. Escolha o que aparece no seu perfil: o que você ocultar some do perfil para todo mundo, inclusive para você.')}</p>
      <div className="segtabs" role="tablist" aria-label={t('Filtrar publicações marcadas')}>
        {FILTERS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} className="segtabs__tab" onClick={() => setFilter(item.id)}>
            {item.label()}
          </button>
        ))}
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {error && !items ? <ErrorState message={error} onRetry={() => void load(0)} /> : null}
      {!items && !error ? <Loading /> : null}
      {items && shown.length === 0 ? (
        <EmptyState icon={<TagIcon />} title={filter === 'HIDDEN' ? t('Nada oculto') : filter === 'SHOWN' ? t('Nada no perfil') : t('Nenhuma publicação marcada')}>
          {filter === 'HIDDEN' ? t('O que você ocultar do perfil fica aqui, para mostrar de volta quando quiser.') : t('Quando você aceitar uma marcação, ela aparece aqui.')}
        </EmptyState>
      ) : null}
      {shown.length > 0 ? (
        <ul className="tagged">
          {shown.map((post) => {
            const on = post.myTag === 'ACCEPTED';
            const title = post.event?.title ?? post.caption ?? post.placeName ?? t('Post');
            const when = post.event?.startsAt ? formatWhen(post.event.startsAt, post.event.endsAt, new Date()) : new Date(post.createdAt).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
            const labelId = `tagged-${post.id}`;
            return (
              <li key={post.id} className="tagged__item">
                <Link to={post.event ? `/eventos/${encodeURIComponent(post.id)}` : `/posts/${encodeURIComponent(post.id)}`} className="tagged__link">
                  <Thumb post={post} />
                  <span className="tagged__text">
                    <span className="tagged__title" id={labelId}>
                      {title}
                    </span>
                    <span className="tagged__sub">
                      {post.event ? t('Evento') : t('Post')} · @{post.author.username} · {when}
                    </span>
                    <span className={`tagged__state${on ? ' tagged__state--on' : ''}`}>{on ? t('Aparece no seu perfil') : t('Oculto do seu perfil')}</span>
                  </span>
                </Link>
                <button type="button" role="switch" aria-checked={on} aria-labelledby={labelId} aria-label={on ? t('Ocultar do perfil') : t('Mostrar no perfil')} className="switch" onClick={() => void toggle(post)} disabled={busyId === post.id}>
                  <span className="switch__thumb" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {items && hasMore ? (
        <div className="more">
          <Button variant="secondary" loading={loading} onClick={() => load(items.length)}>
            {t('Carregar mais')}
          </Button>
        </div>
      ) : null}
      {error && items ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}
