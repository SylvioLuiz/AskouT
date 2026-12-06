import { useMemo, useState } from 'react';
import type { EventInvite, PublicProfile } from '../lib/types.ts';
import { Sheet } from './agenda.tsx';
import { CheckIcon, SearchIcon } from './icons.tsx';
import { Avatar, Button, ErrorState, Loading, Notice } from './ui.tsx';
import { filterTargets } from '../lib/share-targets.ts';
import type { ShareTarget } from '../lib/share-targets.ts';
import './share-sheet.css';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { toggleId } from '../lib/meetup.ts';
import { t } from '../lib/i18n/index.ts';

/**
 * Folha "Convidar pessoas" de um evento já criado, no mesmo formato da folha de compartilhar: busca + grade de amigos.
 * Quem já tem convite aparece marcado ("Convidado"); desmarcar um convite pendente cancela esse convite ao concluir.
 * Quem já aceitou fica marcado e travado ("Vai"). Quem recusou aparece desmarcado e pode ser convidado de novo.
 * Com `onInvite`, convida e cancela na hora (página do evento); sem ele, cancela na hora e só devolve os novos em
 * `onDone` (a edição manda ao salvar). Com `groupId` (o grupo do evento): pergunta se quem foi convidado entra no grupo e
 * se quem teve o convite cancelado sai dele. Entrar ou sair do grupo também põe ou tira a pessoa da votação da data.
 */
export function EventInviteSheet({ eventId, groupId, picked: initial = [], onDone, onInvite, onClose }: { eventId: string; groupId?: string; picked?: readonly string[]; onDone?: (userIds: string[]) => void; onInvite?: (invited: number, cancelled: number) => void; onClose: () => void }) {
  const invites = useAsync(() => api.eventInvites(eventId).then((r) => r.invites), [eventId]);
  const friends = useAsync(() => api.friends(), []);
  const status = useMemo(() => new Map((invites.data ?? []).map((i) => [i.user.userId, i.status] as const)), [invites.data]);
  const [picked, setPicked] = useState<string[]>([...initial]);
  const [cancelling, setCancelling] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const group = useAsync(() => (groupId ? api.group(groupId).then((g) => g.members.map((m) => m.profile.userId)) : Promise.resolve([] as string[])), [groupId]);
  const inGroup = group.data ?? [];
  // Quem for convidado entra também no grupo do evento (e na votação dele): ligado por padrão, dá para desligar.
  const [alsoGroup, setAlsoGroup] = useState(true);
  // Quem teve o convite cancelado sai do grupo só se a pessoa pedir.
  const [leaveGroup, setLeaveGroup] = useState(false);

  // Convidados (mesmo quem não é mais amigo) primeiro, depois os amigos. Cada pessoa aparece uma vez.
  const targets = useMemo<ShareTarget[]>(() => {
    const seen = new Set<string>();
    const out: ShareTarget[] = [];
    const add = (p: PublicProfile) => {
      if (seen.has(p.userId)) return;
      seen.add(p.userId);
      out.push({ key: `u:${p.userId}`, name: p.username, subtitle: p.displayName, userId: p.userId, profile: p });
    };
    for (const i of invites.data ?? []) if (i.status !== 'DECLINED') add(i.user);
    for (const f of friends.data ?? []) add(f);
    return out;
  }, [invites.data, friends.data]);
  const visible = useMemo(() => filterTargets(targets, query), [targets, query]);

  const chosen = picked.filter((id) => { const s = status.get(id); return s === undefined || s === 'DECLINED'; });
  const toCancel = cancelling.filter((id) => status.get(id) === 'PENDING');
  const toGroup = groupId && alsoGroup ? chosen.filter((id) => !inGroup.includes(id)) : [];
  const cancelInGroup = groupId ? toCancel.filter((id) => inGroup.includes(id)) : [];
  const invitedCount = targets.filter((tg) => { const s = status.get(tg.userId!); return s === 'ACCEPTED' || (s === 'PENDING' && !toCancel.includes(tg.userId!)); }).length;

  function toggle(userId: string) {
    setMessage(undefined);
    const s = status.get(userId);
    if (s === 'ACCEPTED') {
      setMessage(t('Essa pessoa já aceitou o convite. Para tirar, use a lista de quem vai.'));
      return;
    }
    if (s === 'PENDING') setCancelling((c) => toggleId(c, userId));
    else setPicked((c) => toggleId(c, userId));
  }

  async function done() {
    if (chosen.length === 0 && toCancel.length === 0) {
      if (onInvite) onClose();
      else onDone?.([]);
      return;
    }
    setMessage(undefined);
    setBusy(true);
    try {
      // Cancela primeiro: se algo falhar no meio, recarrega e mostra o que ficou.
      for (const userId of toCancel) await api.cancelEventInvite(eventId, userId);
      if (groupId && leaveGroup) for (const userId of cancelInGroup) await api.removeMember(groupId, userId);
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setBusy(false);
      setCancelling([]);
      invites.reload();
      group.reload();
      return;
    }
    if (!onInvite) {
      onDone?.(chosen);
      return;
    }
    if (chosen.length === 0) {
      onInvite(0, toCancel.length);
      return;
    }
    try {
      const result = await api.inviteToEvent(eventId, chosen);
      if (groupId && toGroup.length > 0) {
        try {
          await api.addGroupMembers(groupId, toGroup);
        } catch (failure) {
          // O convite já saiu; só o grupo falhou (por exemplo, grupo cheio).
          setMessage(t('Convite enviado, mas não deu para colocar no grupo: {reason}', { reason: toApiError(failure).message }));
          setBusy(false);
          setPicked([]);
          setCancelling([]);
          invites.reload();
          return;
        }
      }
      onInvite(result.invited.length, toCancel.length);
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setBusy(false);
      setCancelling([]);
      invites.reload();
    }
  }

  const loading = (invites.loading && !invites.data) || (friends.loading && !friends.data);
  const error = friends.error ?? invites.error;
  const label = chosen.length > 0 && toCancel.length > 0
    ? t('Convidar {n} e cancelar {m}', { n: chosen.length, m: toCancel.length })
    : chosen.length > 0
      ? (chosen.length === 1 ? t('Convidar 1 pessoa') : t('Convidar {n} pessoas', { n: chosen.length }))
      : toCancel.length > 0
        ? (toCancel.length === 1 ? t('Cancelar 1 convite') : t('Cancelar {n} convites', { n: toCancel.length }))
        : t('Concluir');

  return (
    <Sheet title={t('Convidar pessoas')} onClose={onClose}>
      <div className="sharesheet">
        {targets.length > 0 ? (
          <label className="sharesheet__search">
            <SearchIcon />
            <span className="visually-hidden">{t('Buscar amigo')}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Buscar')} autoComplete="off" enterKeyHint="search" />
          </label>
        ) : null}
        {loading ? <Loading /> : null}
        {!loading && error ? <ErrorState message={error.message} onRetry={() => { friends.reload(); invites.reload(); }} /> : null}
        {!loading && !error && targets.length === 0 ? (
          <div className="sharesheet__empty">
            <strong>{t('Você ainda não tem amigos no AskouT')}</strong>
            <span>{t('Amigos são quem você segue e que segue você de volta. Encontre pessoas no Explorar.')}</span>
          </div>
        ) : null}
        {!loading && targets.length > 0 && visible.length === 0 ? <p className="sharesheet__none">{t('Ninguém encontrado com esse nome.')}</p> : null}

        {!loading && visible.length > 0 ? (
          <ul className="sharesheet__grid" aria-label={t('Amigos')}>
            {visible.map((target) => {
              const userId = target.userId!;
              const s = status.get(userId);
              const accepted = s === 'ACCEPTED';
              const pending = s === 'PENDING';
              const cancel = pending && toCancel.includes(userId);
              const on = accepted || (pending && !cancel) || chosen.includes(userId);
              const badge = accepted ? t('Vai') : cancel ? t('Cancelar convite') : pending ? t('Convidado') : s === 'DECLINED' && !on ? t('Recusou') : undefined;
              return (
                <li key={target.key}>
                  <button
                    type="button"
                    className={`sharesheet__person${on ? ' sharesheet__person--on' : ''}${accepted ? ' sharesheet__person--locked' : ''}`}
                    aria-pressed={on}
                    aria-label={pending ? (cancel ? t('{name}: convite será cancelado. Toque para manter.', { name: target.name }) : t('{name}: convidado. Toque para cancelar o convite.', { name: target.name })) : undefined}
                    onClick={() => toggle(userId)}
                    disabled={busy}
                  >
                    <span className="sharesheet__face">
                      {target.profile ? <Avatar profile={target.profile} size={56} /> : null}
                      {on ? (
                        <span className="sharesheet__check" aria-hidden="true">
                          <CheckIcon />
                        </span>
                      ) : null}
                    </span>
                    <span className="sharesheet__name">{target.name}</span>
                    {badge ? <span className={`sharesheet__sent${cancel ? ' sharesheet__sent--cancel' : ''}`}>{badge}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        <p className="muted sharesheet__note">
          {[
            invitedCount > 0 ? (invitedCount === 1 ? t('1 pessoa já está convidada.') : t('{n} pessoas já estão convidadas.', { n: invitedCount })) : undefined,
            t('Desmarque um convidado para cancelar o convite. Cada pessoa recebe o convite e aceita para o evento ir para o perfil dela.'),
          ].filter(Boolean).join(' ')}
        </p>
        <div className="sharesheet__foot">
          {message ? <Notice tone="error">{message}</Notice> : null}
          {groupId && onInvite && chosen.some((id) => !inGroup.includes(id)) ? (
            <label className="evinvites__group">
              <input type="checkbox" checked={alsoGroup} onChange={(ev) => setAlsoGroup(ev.target.checked)} />
              <span>{t('Colocar também no grupo do evento (entra na votação da data, se tiver)')}</span>
            </label>
          ) : null}
          {cancelInGroup.length > 0 ? (
            <label className="evinvites__group">
              <input type="checkbox" checked={leaveGroup} onChange={(ev) => setLeaveGroup(ev.target.checked)} />
              <span>{t('Tirar também do grupo do evento quem teve o convite cancelado (sai da votação da data)')}</span>
            </label>
          ) : null}
          <Button full loading={busy} variant={chosen.length === 0 && toCancel.length > 0 ? 'danger' : 'primary'} onClick={() => void done()}>
            {label}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Convites ainda sem resposta, com "Cancelar" em cada um. Quem organiza vê todos; quem não organiza vê só os que mandou
 * (a API já filtra). Cancelar tira o convite, a marcação e o aviso de quem foi convidado. Com `groupId` (só quem organiza),
 * se a pessoa está no grupo do evento, pergunta se ela sai dele também. `ownerId` esconde
 * "convidado por" nos convites que a própria pessoa que organiza mandou.
 */
export function PendingInvites({ invites, eventId, groupId, ownerId, onCancelled }: { invites: readonly EventInvite[] | undefined; eventId: string; groupId?: string; ownerId?: string; onCancelled: (userId: string) => void }) {
  const pending = (invites ?? []).filter((i) => i.status === 'PENDING');
  const group = useAsync(() => (groupId ? api.group(groupId).then((g) => g.members.map((m) => m.profile.userId)) : Promise.resolve([] as string[])), [groupId]);
  const inGroup = group.data ?? [];
  const [cancelling, setCancelling] = useState<string | undefined>();
  const [askRemove, setAskRemove] = useState<string | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  async function cancel(userId: string, leaveGroup = false) {
    setMessage(undefined);
    setAskRemove(undefined);
    setCancelling(userId);
    try {
      await api.cancelEventInvite(eventId, userId);
      if (leaveGroup && groupId) {
        await api.removeMember(groupId, userId);
        group.reload();
      }
      onCancelled(userId);
    } catch (failure) {
      setMessage(toApiError(failure).message);
    } finally {
      setCancelling(undefined);
    }
  }

  if (pending.length === 0) return message ? <Notice tone="error">{message}</Notice> : null;
  return (
    <section className="evinvites" aria-labelledby={`evinvites-title-${eventId}`}>
      <h3 id={`evinvites-title-${eventId}`} className="results__h">
        {t('Convites pendentes')} <span className="evwho__count">{pending.length}</span>
      </h3>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <ul className="evwho__list">
        {pending.map((i) => (
          <li key={i.user.userId} className="evwho__item">
            <Avatar profile={i.user} size={40} />
            <span className="evwho__who">
              <strong>{i.user.displayName}</strong>
              <span>{ownerId && i.invitedBy && i.invitedBy.userId !== ownerId ? t('@{user} · convidado por {name}', { user: i.user.username, name: i.invitedBy.displayName || i.invitedBy.username }) : `@${i.user.username}`}</span>
            </span>
            {askRemove === i.user.userId ? null : (
              <Button
                small
                variant="quiet"
                loading={cancelling === i.user.userId}
                disabled={cancelling !== undefined}
                onClick={() => (inGroup.includes(i.user.userId) ? setAskRemove(i.user.userId) : void cancel(i.user.userId))}
                aria-label={t('Cancelar o convite de {name}', { name: i.user.displayName })}
              >
                {t('Cancelar')}
              </Button>
            )}
            {askRemove === i.user.userId ? (
              <div className="evinvites__ask" role="group" aria-label={t('Tirar {name} do grupo do evento também?', { name: i.user.displayName })}>
                <p>{t('Tirar {name} do grupo do evento também? Sai da votação da data junto.', { name: i.user.displayName })}</p>
                <div className="evinvites__askbtns">
                  <Button small variant="danger" onClick={() => void cancel(i.user.userId, true)}>
                    {t('Tirar do grupo')}
                  </Button>
                  <Button small variant="secondary" onClick={() => void cancel(i.user.userId)}>
                    {t('Só o convite')}
                  </Button>
                  <Button small variant="quiet" onClick={() => setAskRemove(undefined)}>
                    {t('Voltar')}
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
