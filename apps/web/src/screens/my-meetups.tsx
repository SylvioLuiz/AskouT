import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog, EmptyState, ErrorState, Loading, PageHead } from '../components/ui.tsx';
import { CalendarIcon, ChatIcon, TrashIcon } from '../components/icons.tsx';
import { api } from '../client.ts';
import { useTitle } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { goingLabel } from '../lib/meetup.ts';
import { extraMeetupCount, groupMeetupsByEvent } from '../lib/meetup-list.ts';
import type { MeetupView } from '../lib/types.ts';
import { showSuccessToast } from '../lib/toast.ts';
import { Link } from '../router.tsx';

function when(iso: string): string {
  return new Date(iso).toLocaleString(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function stateLabel(m: MeetupView, now: number): string | null {
  if (m.status === 'CANCELLED') return t('Cancelado');
  if (new Date(m.endsAt).getTime() <= now) return t('Já aconteceu');
  return null;
}

function roleLabel(m: MeetupView): string {
  switch (m.myStatus) {
    case 'ORGANIZER':
      return t('Você criou');
    case 'CONFIRMED':
      return t('Você vai');
    case 'DECLINED':
      return t('Você recusou');
    case 'INVITED':
      return t('Convite de @{username}', { username: m.organizer.username });
    default:
      return '';
  }
}

/**
 * Configurações > Seus encontros: todos os encontros juntos por evento, para achar e apagar os repetidos.
 * Só quem criou o encontro pode apagar; quem foi convidado só vê.
 */
export function MyMeetupsScreen() {
  useTitle(t('Seus encontros'));
  const [items, setItems] = useState<MeetupView[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [onlyRepeated, setOnlyRepeated] = useState<boolean | undefined>();
  const [asking, setAsking] = useState<MeetupView | undefined>();
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();

  async function load() {
    setError(undefined);
    try {
      setItems((await api.myMeetups()).items);
    } catch (failure) {
      setError(toApiError(failure).message);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const groups = useMemo(() => groupMeetupsByEvent(items ?? []), [items]);
  const extra = extraMeetupCount(groups);
  const repeatedCount = groups.filter((g) => g.repeated).length;
  // Abre nos repetidos quando há algum; a escolha da pessoa vale depois.
  const showRepeated = (onlyRepeated ?? extra > 0) && repeatedCount > 0;
  const visible = showRepeated ? groups.filter((g) => g.repeated) : groups;
  const now = Date.now();

  async function remove() {
    if (!asking) return;
    setBusy(true);
    setDeleteError(undefined);
    try {
      await api.deleteMeetup(asking.id);
      setItems((list) => list?.filter((m) => m.id !== asking.id));
      showSuccessToast(t('Encontro apagado'));
      setAsking(undefined);
    } catch (failure) {
      setDeleteError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title={t('Seus encontros')} back="/configuracao" />
      {error && !items ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!items && !error ? <Loading /> : null}
      {items && items.length === 0 ? (
        <EmptyState title={t('Nenhum encontro')} icon={<CalendarIcon />}>
          {t('Os encontros que você criar ou para os quais for convidado aparecem aqui.')}
        </EmptyState>
      ) : null}
      {items && items.length > 0 ? (
        <>
          <p className="muted">
            {extra > 0
              ? extra === 1
                ? t('Há 1 encontro repetido. Fique com um encontro por evento e apague o que sobrou.')
                : t('Há {count} encontros repetidos. Fique com um encontro por evento e apague os que sobraram.', { count: extra })
              : t('Nenhum encontro repetido. Seus encontros, juntos por evento.')}
          </p>
          {repeatedCount > 0 ? (
            <div className="chips mymeetups__filter" role="group" aria-label={t('Mostrar')}>
              <button type="button" className="chip" aria-pressed={showRepeated} onClick={() => setOnlyRepeated(true)}>
                {t('Repetidos ({count})', { count: repeatedCount })}
              </button>
              <button type="button" className="chip" aria-pressed={!showRepeated} onClick={() => setOnlyRepeated(false)}>
                {t('Todos ({count})', { count: groups.length })}
              </button>
            </div>
          ) : null}
          <ul className="mymeetups">
            {visible.map((g) => (
              <li key={g.key} className={`mymeetups__event${g.repeated ? ' mymeetups__event--repeated' : ''}`}>
                <div className="mymeetups__eventhead">
                  <span className="mymeetups__eventtitle">{g.title}</span>
                  {g.repeated ? <span className="mymeetups__badge">{t('{count} encontros', { count: g.meetups.length })}</span> : null}
                </div>
                <span className="mymeetups__eventsub">
                  {when(g.startsAt)}
                  {g.venueName ? ` · ${g.venueName}` : ''}
                </span>
                <ul className="mymeetups__list">
                  {g.meetups.map((m, i) => {
                    const state = stateLabel(m, now);
                    return (
                      <li key={m.id} className="mymeetups__item">
                        <div className="mymeetups__main">
                          <span className="mymeetups__name">
                            <span className="mymeetups__nametext">{m.isGroup ? (m.groupName ?? t('Grupo')) : t('Conversa 1 a 1')}</span>
                            {g.repeated && i === 0 && m.status === 'ACTIVE' && m.confirmedCount > (g.meetups[1]?.confirmedCount ?? 0) ? <span className="mymeetups__keep">{t('mais confirmados')}</span> : null}
                          </span>
                          <span className="mymeetups__meta">
                            {roleLabel(m)} · {goingLabel(m)}
                            {state ? ` · ${state}` : ''}
                          </span>
                        </div>
                        <div className="mymeetups__actions">
                          <Link to={`/conversas/${m.conversationId}`} className="mymeetups__icon" aria-label={t('Abrir conversa do encontro')}>
                            <ChatIcon />
                          </Link>
                          {m.myStatus === 'ORGANIZER' ? (
                            <button type="button" className="mymeetups__icon mymeetups__icon--danger" aria-label={t('Apagar encontro')} onClick={() => { setDeleteError(undefined); setAsking(m); }}>
                              <TrashIcon />
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {asking ? (
        <ConfirmDialog
          title={t('Apagar encontro')}
          message={
            stateLabel(asking, now)
              ? t('Apagar este encontro de vez? Ele some da sua lista e da conversa. O evento continua no ar.')
              : t('Apagar este encontro de vez? Quem foi convidado recebe um aviso e o cartão some da conversa. O evento continua no ar.')
          }
          confirmLabel={t('Apagar encontro')}
          cancelLabel={t('Voltar')}
          danger
          busy={busy}
          error={deleteError}
          onConfirm={() => void remove()}
          onCancel={() => setAsking(undefined)}
        />
      ) : null}
    </>
  );
}
