import { useState } from 'react';
import { api } from '../client.ts';
import { useUser } from '../auth.tsx';
import { useAsync } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { minutesLeft } from '../lib/flash.ts';
import { t } from '../lib/i18n/index.ts';
import type { FlashMatch, FlashMeetPending, PublicProfile } from '../lib/types.ts';
import { Sheet } from './agenda.tsx';
import { PlusIcon } from './icons.tsx';
import { NowFace, joinNames } from './now-invite.tsx';
import { Button, EmptyState, Loading } from './ui.tsx';

type Feedback = { tone: 'ok' | 'error'; text: string };

/** Quem está no encontro: no de dois, só a outra pessoa; no grupo, todos os outros. */
export function meetMembers(match: FlashMatch): PublicProfile[] {
  return match.members && match.members.length > 0 ? match.members.map((m) => m.profile) : [match.other];
}

/** O encontro já tem mais de duas pessoas. */
export function isGroupMatch(match: FlashMatch): boolean {
  return (match.members?.length ?? 1) > 1;
}

/** "Bia", "Bia e Caio": o nome do encontro para quem está nele. */
export function meetTitle(match: FlashMatch): string {
  return joinNames(meetMembers(match).map((p) => p.username));
}

/**
 * Quem está no encontro e o botão de chamar mais amigos, logo embaixo do texto. Embaixo, quem foi chamado e ainda não
 * respondeu (ou espera aprovação) e, para quem começou o encontro, o "Pedir aprovação para entrar".
 */
export function MeetGroupCard({ match, onChanged, onFeedback }: { match: FlashMatch; onChanged: () => void; onFeedback: (f: Feedback) => void }) {
  const viewer = useUser();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | undefined>();
  const members = meetMembers(match);
  const pending = match.pending ?? [];
  const group = members.length > 1;
  const canInvite = match.canInvite !== false;
  const names = group ? t('Você, {names}', { names: joinNames(members.map((p) => p.username)) }) : t('Você e {name}', { name: members[0]?.username ?? '' });
  const waiting = pending.filter((p) => !p.awaitingApproval).map((p) => p.profile.username);
  const sub =
    waiting.length > 0
      ? t('Convite enviado para {names}', { names: joinNames(waiting) })
      : group
        ? t('{count} pessoas no encontro', { count: members.length + 1 })
        : t('Chame mais amigos com o NOW ligado');

  async function review(item: FlashMeetPending, approve: boolean) {
    setBusy(item.inviteId);
    try {
      const done = await api.flashMeetReview(item.inviteId, approve);
      onFeedback({
        tone: 'ok',
        text: done.status === 'SENT' ? t('Todos aprovaram. O convite foi para {name}.', { name: item.profile.username }) : done.status === 'WAITING' ? t('Aprovado. Falta o resto do encontro aprovar.') : t('A entrada de {name} foi recusada.', { name: item.profile.username }),
      });
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  async function cancel(item: FlashMeetPending) {
    setBusy(item.inviteId);
    try {
      await api.flashEnd(item.inviteId);
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  async function setApproval(on: boolean) {
    setBusy('approval');
    try {
      await api.flashMeetApproval(match.inviteId, on);
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="meetgroup" aria-label={t('Quem está no encontro')}>
      <div className="meetgroup__who">
        <span className="meetgroup__faces" aria-hidden="true">
          <NowFace profile={viewer.profile} size={34} />
          {members.slice(0, 6).map((p) => (
            <NowFace key={p.userId} profile={p} size={34} />
          ))}
        </span>
        <span className="meetgroup__text">
          <strong>{names}</strong>
          <span className="muted">{sub}</span>
        </span>
      </div>
      {canInvite ? (
        <button type="button" className="btn btn--primary btn--full meetgroup__add" onClick={() => setPicking(true)}>
          <PlusIcon /> {t('Chamar mais')}
        </button>
      ) : (
        <p className="muted meetgroup__full">{t('O encontro chegou ao limite de 8 pessoas.')}</p>
      )}

      {pending.length > 0 ? (
        <ul className="meetgroup__pending">
          {pending.map((p) => (
            <li key={p.inviteId}>
              <NowFace profile={p.profile} size={30} />
              <span className="meetgroup__ptext">
                <strong>{p.profile.username}</strong>
                <span className="muted">{pendingLine(p, match.now)}</span>
              </span>
              {p.needsMyApproval ? (
                <span className="meetgroup__acts">
                  <Button small variant="secondary" disabled={busy !== undefined} onClick={() => void review(p, false)}>
                    {t('Recusar')}
                  </Button>
                  <Button small disabled={busy !== undefined} onClick={() => void review(p, true)}>
                    {t('Aprovar')}
                  </Button>
                </span>
              ) : p.invitedByMe ? (
                <Button small variant="quiet" disabled={busy !== undefined} onClick={() => void cancel(p)}>
                  {t('Cancelar')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {match.startedByMe ? (
        <div className="seerow meetgroup__approval">
          <span className="seerow__text">
            <strong id={`aprovar-${match.inviteId}`}>{t('Pedir aprovação para entrar')}</strong>
            <span className="muted">{match.requireApproval ? t('O convite só sai quando todos do encontro aprovarem.') : t('Desligado: quem está no encontro só é avisado.')}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={match.requireApproval === true}
            aria-labelledby={`aprovar-${match.inviteId}`}
            className="switch switch--small"
            disabled={busy !== undefined}
            onClick={() => void setApproval(!match.requireApproval)}
          >
            <span className="switch__thumb" />
          </button>
        </div>
      ) : null}

      {picking ? (
        <Sheet title={t('Chamar para o encontro')} onClose={() => setPicking(false)}>
          <InviteMorePicker
            match={match}
            onDone={(f) => {
              setPicking(false);
              onFeedback(f);
              onChanged();
            }}
          />
        </Sheet>
      ) : null}
    </section>
  );
}

function pendingLine(p: FlashMeetPending, now: string): string {
  if (p.awaitingApproval) return p.needsMyApproval ? t('{name} quer chamar. Você aprova?', { name: p.invitedByName }) : t('Esperando a aprovação do encontro');
  const left = minutesLeft(p.expiresAt, Date.parse(now));
  return p.invitedByMe ? t('Você chamou · responde em {left} min', { left }) : t('{name} chamou · responde em {left} min', { name: p.invitedByName, left });
}

/** Lista dos amigos com o NOW ligado que ainda não estão no encontro, para marcar e chamar de uma vez. */
function InviteMorePicker({ match, onDone }: { match: FlashMatch; onDone: (f: Feedback) => void }) {
  const available = useAsync(() => api.flashAvailable(), []);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const inMeet = new Set([...meetMembers(match).map((p) => p.userId), ...(match.pending ?? []).map((p) => p.profile.userId)]);
  const friends = (available.data?.items ?? []).filter((f) => !inMeet.has(f.profile.userId));
  const room = Math.max(0, 8 - (meetMembers(match).length + 1) - (match.pending?.length ?? 0));

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < room) next.add(id);
      return next;
    });
  }

  async function send() {
    setBusy(true);
    setError(undefined);
    try {
      const done = await api.flashMeetInvite(match.inviteId, [...picked]);
      const names = friends.filter((f) => done.invited.includes(f.profile.userId)).map((f) => f.profile.username);
      if (done.invited.length === 0) {
        setError(t('Não deu para chamar ninguém agora. A pessoa pode ter desligado o NOW.'));
        return;
      }
      const base = done.awaitingApproval
        ? t('O convite para {names} sai assim que todos do encontro aprovarem.', { names: joinNames(names) })
        : t('Chamamos {names}. O convite vale por 15 minutos.', { names: joinNames(names) });
      onDone({ tone: 'ok', text: done.skipped.length > 0 ? `${base} ${t('Alguns amigos não puderam ser chamados.')}` : base });
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  if (available.loading && !available.data) return <Loading shape="lines" rows={3} />;
  if (friends.length === 0) {
    return <EmptyState title={t('Ninguém livre agora')}>{t('Só dá para chamar amigos que estão com o NOW ligado. Quando alguém ligar, aparece aqui.')}</EmptyState>;
  }
  return (
    <div className="meetpick">
      <p className="muted">{t('Amigos com o NOW ligado. Quem já está no encontro fica sabendo quem você chamou.')}</p>
      <ul className="meetpick__list">
        {friends.map((f) => {
          const on = picked.has(f.profile.userId);
          return (
            <li key={f.profile.userId}>
              <button type="button" className={`meetpick__row${on ? ' meetpick__row--on' : ''}`} aria-pressed={on} onClick={() => toggle(f.profile.userId)} disabled={!on && picked.size >= room}>
                <NowFace profile={f.profile} size={38} />
                <span className="meetpick__text">
                  <strong>{f.profile.username}</strong>
                  {f.note ? <span className="muted">{f.note}</span> : null}
                </span>
                <span className="meetpick__check" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p className="nowinv__error" role="alert">
          {error}
        </p>
      ) : null}
      <Button full loading={busy} disabled={picked.size === 0} onClick={() => void send()}>
        {picked.size <= 1 ? t('Chamar') : t('Chamar {count} amigos', { count: picked.size })}
      </Button>
    </div>
  );
}
