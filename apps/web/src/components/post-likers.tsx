import { useEffect, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { PeopleSearch } from './people-search.tsx';
import { Avatar, Button, Confirm, ErrorState, Loading, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { FOLLOW_HINT, safeStorage, takeFirstFollowHint } from '../lib/hints.ts';
import type { PostLiker, RelationState } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

const PAGE = 30;

/** Busca local na lista já carregada: @ começando com o termo ou nome contendo o termo. */
export function filterLikers(items: PostLiker[], query: string): PostLiker[] {
  const q = query.trim().replace(/^@/, '').toLocaleLowerCase('pt-BR');
  if (!q) return items;
  return items.filter((p) => p.username.toLocaleLowerCase('pt-BR').startsWith(q) || p.displayName.toLocaleLowerCase('pt-BR').includes(q));
}

/** Quem curtiu o post, como no Instagram: busca, foto, @, nome e o botão Seguir / Seguindo / Solicitado. */
export function LikersSheet({ postId, onClose }: { postId: string; onClose: () => void }) {
  const [items, setItems] = useState<PostLiker[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | undefined>();
  /** Pessoa esperando a confirmação para deixar de seguir. */
  const [askUnfollow, setAskUnfollow] = useState<PostLiker | undefined>();

  async function load(offset: number) {
    setError(undefined);
    if (offset > 0) setLoadingMore(true);
    try {
      const page = await api.postLikes(postId, { limit: PAGE, offset });
      setItems((current) => (offset === 0 ? page.items : [...current, ...page.items.filter((p) => !current.some((c) => c.userId === p.userId))]));
      setHasMore(page.hasMore);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setLoaded(true);
      setLoadingMore(false);
    }
  }
  useEffect(() => {
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);

  const patch = (userId: string, following: RelationState) => setItems((current) => current.map((p) => (p.userId === userId ? { ...p, following } : p)));

  async function follow(person: PostLiker) {
    setBusy(person.userId);
    setNotice(undefined);
    try {
      const result = await api.follow(person.userId);
      patch(person.userId, result.status);
      if (!result.isFriend && takeFirstFollowHint(safeStorage())) setNotice({ tone: 'ok', text: FOLLOW_HINT });
    } catch (failure) {
      setNotice({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  async function unfollow(person: PostLiker) {
    setAskUnfollow(undefined);
    setBusy(person.userId);
    setNotice(undefined);
    try {
      await api.unfollow(person.userId);
      patch(person.userId, 'NONE');
    } catch (failure) {
      setNotice({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  const shown = filterLikers(items, query);

  return (
    <Sheet title={t('Curtidas')} onClose={onClose}>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {items.length > 0 ? <PeopleSearch value={query} onChange={setQuery} label={t('Pesquisar')} /> : null}
      {askUnfollow ? (
        <Confirm
          question={askUnfollow.following === 'PENDING' ? t('Cancelar o pedido para seguir @{username}?', { username: askUnfollow.username }) : t('Deixar de seguir @{username}?', { username: askUnfollow.username })}
          confirmLabel={askUnfollow.following === 'PENDING' ? t('Cancelar pedido') : t('Deixar de seguir')}
          cancelLabel={t('Voltar')}
          danger
          busy={busy === askUnfollow.userId}
          onConfirm={() => void unfollow(askUnfollow)}
          onCancel={() => setAskUnfollow(undefined)}
        />
      ) : null}
      {!loaded ? <Loading shape="rows" /> : null}
      {error ? <ErrorState message={error} onRetry={() => void load(0)} /> : null}
      {loaded && !error && items.length === 0 ? <p className="muted likers__empty">{t('Ninguém curtiu ainda.')}</p> : null}
      {loaded && items.length > 0 && shown.length === 0 ? <p className="muted likers__empty">{t('Ninguém com esse nome.')}</p> : null}
      <ul className="likers" aria-label={t('Quem curtiu')}>
        {shown.map((person) => (
          <li key={person.userId} className="likers__row">
            <Link to={`/u/${encodeURIComponent(person.username)}`} className="likers__who">
              <Avatar profile={person} size={44} />
              <span className="likers__names">
                <strong className="likers__user">{person.username}</strong>
                {person.displayName ? <span className="likers__name">{person.displayName}</span> : null}
              </span>
            </Link>
            {person.isSelf ? null : person.following === 'NONE' ? (
              <Button small loading={busy === person.userId} onClick={() => follow(person)} aria-label={t('Seguir @{username}', { username: person.username })}>
                {t('Seguir')}
              </Button>
            ) : (
              <Button small variant="secondary" disabled={busy === person.userId} onClick={() => setAskUnfollow(person)} aria-label={person.following === 'PENDING' ? t('Pedido enviado para @{username}', { username: person.username }) : t('Seguindo @{username}', { username: person.username })}>
                {person.following === 'PENDING' ? t('Solicitado') : t('Seguindo')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {hasMore && !query.trim() ? (
        <Button variant="quiet" small loading={loadingMore} onClick={() => load(items.length)}>
          {t('Ver mais')}
        </Button>
      ) : null}
    </Sheet>
  );
}
