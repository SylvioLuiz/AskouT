import { useEffect, useState } from 'react';
import { Sheet } from './agenda.tsx';
import { Avatar, Button, Confirm, Loading, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { FOLLOW_HINT, safeStorage, takeFirstFollowHint } from '../lib/hints.ts';
import type { NotificationItem, RelationState } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

type Actor = NonNullable<NotificationItem['actor']>;

/** O que a pessoa da lista é para quem vê: nulo enquanto carrega (ou se o perfil não abriu). */
export interface FollowerState {
  following: RelationState;
  followsYou: RelationState;
}

/** Botão de cada pessoa: Seguindo/Solicitado se já segue; Seguir de volta se ela ainda segue você; Seguir se ela parou. */
export function followerButtonLabel(state: FollowerState): string {
  if (state.following === 'PENDING') return t('Solicitado');
  if (state.following === 'ACCEPTED') return t('Seguindo');
  return state.followsYou === 'ACCEPTED' ? t('Seguir de volta') : t('Seguir');
}

/** Quem começou a seguir você: "Seguiu você" no topo e só os perfis, cada um com o botão de seguir. */
export function NewFollowersSheet({ actors, onClose }: { actors: Actor[]; onClose: () => void }) {
  const [states, setStates] = useState<Record<string, FollowerState | null>>({});
  const [busy, setBusy] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const [askUnfollow, setAskUnfollow] = useState<Actor | undefined>();
  const ids = actors.map((a) => a.userId).join(',');

  useEffect(() => {
    let alive = true;
    for (const actor of actors) {
      api
        .getProfile(actor.username)
        .then((view) => ({ following: view.relationship.following, followsYou: view.relationship.followsYou }))
        .catch(() => null)
        .then((state) => {
          if (alive) setStates((current) => ({ ...current, [actor.userId]: state }));
        });
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const patch = (userId: string, following: RelationState) =>
    setStates((current) => {
      const state = current[userId];
      return state ? { ...current, [userId]: { ...state, following } } : current;
    });

  async function follow(actor: Actor) {
    setBusy(actor.userId);
    setNotice(undefined);
    try {
      const result = await api.follow(actor.userId);
      patch(actor.userId, result.status);
      if (!result.isFriend && takeFirstFollowHint(safeStorage())) setNotice({ tone: 'ok', text: FOLLOW_HINT });
    } catch (failure) {
      setNotice({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  async function unfollow(actor: Actor) {
    setAskUnfollow(undefined);
    setBusy(actor.userId);
    setNotice(undefined);
    try {
      await api.unfollow(actor.userId);
      patch(actor.userId, 'NONE');
    } catch (failure) {
      setNotice({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  const loaded = actors.every((a) => a.userId in states);
  const asking = askUnfollow ? states[askUnfollow.userId] : undefined;

  return (
    <Sheet title={t('Seguiu você')} onClose={onClose}>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {askUnfollow ? (
        <Confirm
          question={asking?.following === 'PENDING' ? t('Cancelar o pedido para seguir @{username}?', { username: askUnfollow.username }) : t('Deixar de seguir @{username}?', { username: askUnfollow.username })}
          confirmLabel={asking?.following === 'PENDING' ? t('Cancelar pedido') : t('Deixar de seguir')}
          cancelLabel={t('Voltar')}
          danger
          busy={busy === askUnfollow.userId}
          onConfirm={() => void unfollow(askUnfollow)}
          onCancel={() => setAskUnfollow(undefined)}
        />
      ) : null}
      {!loaded ? <Loading shape="rows" /> : null}
      <ul className="likers" aria-label={t('Seguiu você')} hidden={!loaded}>
        {actors.map((actor) => {
          const state = states[actor.userId];
          return (
            <li key={actor.userId} className="likers__row">
              <Link to={`/u/${encodeURIComponent(actor.username)}`} className="likers__who" onClick={onClose}>
                <Avatar profile={{ ...actor, displayName: actor.username }} size={44} />
                <span className="likers__names">
                  <strong className="likers__user">{actor.username}</strong>
                </span>
              </Link>
              {!state ? null : state.following === 'NONE' ? (
                <Button small loading={busy === actor.userId} onClick={() => follow(actor)}>
                  {followerButtonLabel(state)}
                </Button>
              ) : (
                <Button small variant="secondary" disabled={busy === actor.userId} onClick={() => setAskUnfollow(actor)}>
                  {followerButtonLabel(state)}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
