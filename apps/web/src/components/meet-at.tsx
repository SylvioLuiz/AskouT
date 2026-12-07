import { useState } from 'react';
import { ClockIcon } from './icons.tsx';
import { Button } from './ui.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { formatRemaining } from '../lib/flash.ts';
import type { FlashMatch } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';
import { defaultInput, meetClock, minutesUntil, timeInputToIso } from '../lib/meet-at.ts';

export { meetClock, minutesUntil };

/**
 * Hora do encontro, na página do encontro: "Consigo chegar às…". Quem recebe a proposta aceita (o encontro passa a
 * contar daquela hora) ou propõe outra; sem resposta, a hora vale do mesmo jeito.
 */
export function MeetAtCard({ match, otherName, onChanged, onFeedback }: { match: FlashMatch; otherName: string; onChanged: () => void; onFeedback: (f: { tone: 'ok' | 'error'; text: string }) => void }) {
  const meet = match.meetAt ?? null;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => defaultInput());
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await action();
      setEditing(false);
      onFeedback({ tone: 'ok', text: ok });
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  function propose() {
    const at = timeInputToIso(value);
    if (!at) return;
    void run(() => api.flashProposeMeetAt(match.inviteId, at), t('{name} foi avisado da hora: {time}.', { name: otherName, time: meetClock(at) }));
  }

  const left = meet ? minutesUntil(meet.at) : 0;
  return (
    <section className="meetat" aria-labelledby="meetat-titulo">
      <h2 id="meetat-titulo" className="meetat__h">
        <ClockIcon /> {t('Hora do encontro')}
      </h2>
      {meet ? (
        <div className="meetat__now">
          <strong className="meetat__time">{meetClock(meet.at)}</strong>
          <span className="meetat__sub">
            {left > 0 ? t('em {left}', { left: formatRemaining(left) }) : t('é agora')}
            {' · '}
            {meet.confirmed ? t('combinado') : meet.byMe ? t('esperando {name} topar', { name: otherName }) : t('{name} consegue chegar nessa hora', { name: otherName })}
          </span>
          {!meet.confirmed && !meet.byMe ? <p className="muted meetat__hint">{t('Se você não responder, o encontro fica marcado para essa hora.')}</p> : null}
        </div>
      ) : (
        <p className="muted">{t('Diga a que horas você consegue chegar. O encontro começa a contar dessa hora.')}</p>
      )}

      {editing ? (
        <div className="meetat__edit">
          <label className="meetat__label">
            <span>{t('Consigo chegar às')}</span>
            <input className="field__input meetat__input" type="time" value={value} onChange={(e) => setValue(e.target.value)} disabled={busy} />
          </label>
          <div className="meetat__acts">
            <Button small loading={busy} disabled={!timeInputToIso(value)} onClick={propose}>
              {t('Mandar para {name}', { name: otherName })}
            </Button>
            <Button small variant="secondary" disabled={busy} onClick={() => setEditing(false)}>
              {t('Cancelar')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="meetat__acts">
          {meet && !meet.confirmed && !meet.byMe ? (
            <Button small loading={busy} onClick={() => void run(() => api.flashConfirmMeetAt(match.inviteId), t('Combinado: {time}.', { time: meetClock(meet.at) }))}>
              {t('Topar {time}', { time: meetClock(meet.at) })}
            </Button>
          ) : null}
          <Button small variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
            {meet ? t('Propor outra hora') : t('Marcar a hora')}
          </Button>
          {meet && meet.byMe ? (
            <Button small variant="secondary" disabled={busy} onClick={() => void run(() => api.flashProposeMeetAt(match.inviteId, null), t('Hora tirada: o encontro é agora.'))}>
              {t('Tirar a hora')}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}
