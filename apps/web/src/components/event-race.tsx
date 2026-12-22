import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { haptic } from '../lib/haptics.ts';
import { api } from '../client.ts';
import { useAsync, usePolling } from '../hooks.ts';
import { freshFix, raceSummary, runnerLine, RACE_UNAVAILABLE, type RaceBoardView, type RaceFix, type RaceView } from '../lib/event-race.ts';
import { toApiError } from '../lib/errors.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { Sheet } from './agenda.tsx';
import { FlagIcon, TrophyIcon } from './icons.tsx';
import { onRaceTracker, startRaceTracking, stopRaceTracking, trackingRaceId } from './race-tracker.ts';
import { Avatar, Button, ConfirmDialog, Notice } from './ui.tsx';
import './event-race.css';

/**
 * Corrida até o evento, no topo da conversa do grupo de um evento particular: cada corrida fica fixada como um cartão
 * (com o que a pessoa tem a fazer: entrar, iniciar, ver) e, quando dá, aparece "Propor corrida". Tocar abre a folha
 * com a barrinha de cada um até o evento e, no fim, o ranking.
 */
export function RaceLine({ conversationId }: { conversationId: string }) {
  const board = useAsync(() => api.raceBoard(conversationId), [conversationId]);
  const data = board.data;
  const live = data?.races.some((r) => r.status === 'RUNNING' || r.status === 'PROPOSED') ?? false;
  usePolling(board.reload, live ? 5_000 : 30_000);
  const [openId, setOpenId] = useState<string | undefined>();
  const [proposing, setProposing] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  // Corrida em que estou correndo: manda a posição (também ao sair da conversa e, no app, com a tela bloqueada).
  const tracking = data?.races.find((r) => r.tracking);
  useEffect(() => {
    if (tracking && data?.event) startRaceTracking(tracking.id, data.event.title, board.reload);
    else if (data && trackingRaceId() && !data.races.some((r) => r.id === trackingRaceId() && r.tracking)) {
      // A corrida que estava mandando acabou (ou saí dela) e é deste grupo: para.
      const id = trackingRaceId();
      if (id && data.races.some((r) => r.id === id)) stopRaceTracking(id);
    }
  }, [tracking?.id, data]);

  if (!data || (!data.available && data.races.length === 0)) return null;
  const open = data.races.find((r) => r.id === openId);
  const now = new Date();

  async function propose() {
    setProblem(undefined);
    setProposing(true);
    try {
      const got = await freshFix();
      if (got.status !== 'ok') {
        setProblem(got.status === 'denied' ? t('Libere a localização para correr: é ela que mede quanto falta até o evento.') : t('Não conseguimos sua localização. Tente de novo ao ar livre.'));
        return;
      }
      const next = await api.proposeRace(conversationId, got.fix);
      board.setData(next);
      setOpenId(next.races.find((r) => r.isCreator && r.status === 'PROPOSED')?.id);
    } catch (error) {
      setProblem(toApiError(error).message);
    } finally {
      setProposing(false);
    }
  }

  return (
    <div className="raceline">
      {data.races.map((race) => {
        const s = raceSummary(race, now);
        const todo = race.canStart || race.canJoin || (race.tracking && race.status === 'RUNNING');
        return (
          <button key={race.id} type="button" className={`pollpin racepin${todo ? ' is-todo' : ''}`} onClick={() => setOpenId(race.id)} aria-haspopup="dialog">
            <span className="pollpin__icon" aria-hidden="true">
              {race.status === 'FINISHED' ? <TrophyIcon /> : <FlagIcon />}
            </span>
            <span className="pollpin__text">
              <span className="pollpin__name">{s.title}</span>
              <span className="pollpin__status">{s.status}</span>
            </span>
            {s.action ? <span className="pollpin__action">{s.action}</span> : null}
          </button>
        );
      })}
      {data.canPropose ? (
        <button type="button" className="raceline__propose" onClick={() => void propose()} disabled={proposing}>
          <FlagIcon />
          <span>{proposing ? t('Pegando sua localização…') : t('Propor corrida até o evento')}</span>
        </button>
      ) : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {open ? <RaceSheet race={open} board={data} onClose={() => setOpenId(undefined)} onChanged={(next) => board.setData(next)} /> : null}
    </div>
  );
}

function RaceSheet({ race, board, onClose, onChanged }: { race: RaceView; board: RaceBoardView; onClose: () => void; onChanged: (next: RaceBoardView) => void }) {
  const [busy, setBusy] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [confirm, setConfirm] = useState<'giveUp' | 'end' | 'leave' | undefined>();
  const [denied, setDenied] = useState(false);
  // Alguém chegou com a folha aberta: a linha ganha a bandeirinha e um punhado de confete, uma vez.
  const lastStatus = useRef(new Map(race.runners.map((r) => [r.user.userId, r.status])));
  const arrivedNow = race.runners.filter((r) => r.status === 'ARRIVED' && lastStatus.current.get(r.user.userId) !== undefined && lastStatus.current.get(r.user.userId) !== 'ARRIVED').map((r) => r.user.userId);
  const [cheer, setCheer] = useState<ReadonlySet<string>>(() => new Set());
  const arrivedKey = arrivedNow.join(',');
  useEffect(() => {
    lastStatus.current = new Map(race.runners.map((r) => [r.user.userId, r.status]));
    if (!arrivedKey) return;
    setCheer(new Set(arrivedKey.split(',')));
    haptic('success');
  }, [race.runners, arrivedKey]);
  useEffect(() => {
    if (cheer.size === 0) return;
    const done = window.setTimeout(() => setCheer(new Set()), 1600);
    return () => window.clearTimeout(done);
  }, [cheer]);
  useEffect(() => onRaceTracker((s) => setDenied(s.raceId === race.id && s.problem === 'denied')), [race.id]);

  async function act(name: string, run: () => Promise<RaceBoardView>) {
    setError(undefined);
    setBusy(name);
    try {
      const next = await run();
      onChanged(next);
      setConfirm(undefined);
      const after = next.races.find((r) => r.id === race.id);
      if (!after?.tracking) stopRaceTracking(race.id);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(undefined);
    }
  }

  async function withFix(name: string, run: (fix: RaceFix) => Promise<RaceBoardView>) {
    setError(undefined);
    setBusy(name);
    const got = await freshFix();
    setBusy(undefined);
    if (got.status !== 'ok') {
      setError(got.status === 'denied' ? t('Libere a localização para entrar na corrida: é ela que mede quanto falta até o evento.') : t('Não conseguimos sua localização. Tente de novo ao ar livre.'));
      return;
    }
    await act(name, () => run(got.fix));
  }

  const title = race.isCreator ? t('Sua corrida até o evento') : t('Corrida de {name}', { name: race.createdBy.displayName });
  const finished = race.status === 'FINISHED';
  const running = race.status === 'RUNNING';
  const placeName = board.event?.placeName;
  return (
    <Sheet title={finished ? t('Ranking da corrida') : title} onClose={onClose}>
      <div className="racesheet">
        <p className="racesheet__lead">
          {finished
            ? race.endedBy
              ? t('Encerrada por {name}. Quem não tinha chegado ficou desclassificado (não conta como derrota).', { name: race.endedBy.displayName })
              : t('Todo mundo chegou. Parabéns a quem chegou primeiro!')
            : race.status === 'PROPOSED'
              ? race.isCreator
                ? t('Espere a galera entrar e toque em Iniciar. Com uma pessoa a mais já dá para largar.')
                : t('Entre para correr até {place}. Ganha quem chegar primeiro.', { place: placeName || board.event?.title || t('o evento') })
              : t('Valendo! A barra mostra quanto falta para cada um chegar a {place}.', { place: placeName || board.event?.title || t('o evento') })}
        </p>

        {finished ? <RacePodium race={race} /> : null}

        <ol className="racesheet__list">
          {(finished ? race.runners.filter((r) => !onPodium(r)) : race.runners).map((r) => (
            <li key={r.user.userId} className={`racerow racerow--${r.status.toLowerCase()}${r.isMe ? ' racerow--me' : ''}${running ? ' racerow--run' : ''}${cheer.has(r.user.userId) ? ' racerow--arrived' : ''}`}>
              {cheer.has(r.user.userId) ? (
                <span className="racerow__confetti" aria-hidden="true">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}
                </span>
              ) : null}
              <span className="racerow__place" aria-label={r.place ? t('{place}º lugar', { place: r.place }) : undefined}>
                {r.place && (finished || r.status === 'ARRIVED') ? `${r.place}º` : ''}
              </span>
              {running ? (
                <span className="racerow__side">
                  <span className="racerow__name">{r.isMe ? t('Você') : r.user.displayName}</span>
                  <span className="racerow__status">{runnerLine(r, race.status)}</span>
                </span>
              ) : <Avatar profile={r.user} size={36} />}
              <span className="racerow__body">
                {running ? null : <span className="racerow__name">{r.isMe ? t('Você') : r.user.displayName}</span>}
                {running ? (
                  <span className="racebar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.progress}>
                    <span className="racebar__fill" style={{ width: `${r.progress}%` }} />
                    {/* A carinha de quem corre anda pela barra até a chegada. */}
                    <span className={`racebar__face${r.stale ? ' is-stale' : ''}`} style={{ left: `${r.progress}%` }}>
                      <Avatar profile={r.user} size={30} />
                    </span>
                  </span>
                ) : null}
                {running ? null : <span className="racerow__status">{runnerLine(r, race.status)}</span>}
              </span>
            </li>
          ))}
        </ol>

        {denied ? <Notice tone="error">{t('Sem a localização sua barra não anda. Libere a localização do AskouT nos ajustes do celular.')}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}

        <div className="racesheet__actions">
          {race.canJoin ? (
            <Button full loading={busy === 'join'} onClick={() => void withFix('join', (fix) => api.joinRace(race.id, fix))}>
              {t('Entrar na corrida')}
            </Button>
          ) : null}
          {race.canStart ? (
            <Button full loading={busy === 'start'} onClick={() => void act('start', () => api.startRace(race.id))}>
              {t('Iniciar corrida')}
            </Button>
          ) : null}
          {race.isCreator && race.status === 'PROPOSED' && !race.canStart ? <p className="muted racesheet__hint">{t('O botão Iniciar aparece quando mais alguém entrar.')}</p> : null}
          {race.canEnd ? (
            <Button full variant="secondary" loading={busy === 'end'} onClick={() => setConfirm('end')}>
              {t('Encerrar corrida')}
            </Button>
          ) : race.status === 'RUNNING' && race.endableAt && race.runners.find((r) => r.isMe)?.status === 'ARRIVED' ? (
            <p className="muted racesheet__hint">{t('Se alguém não chegar, dá para encerrar a partir das {time}.', { time: new Date(race.endableAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })}</p>
          ) : null}
          {race.canLeave ? (
            <Button full variant="quiet" loading={busy === 'leave'} onClick={() => (race.isCreator ? setConfirm('leave') : void act('leave', () => api.leaveRace(race.id)))}>
              {race.isCreator ? t('Cancelar corrida') : t('Sair da corrida')}
            </Button>
          ) : null}
          {race.canGiveUp ? (
            <Button full variant="quiet" loading={busy === 'giveUp'} onClick={() => setConfirm('giveUp')}>
              {t('Desistir')}
            </Button>
          ) : null}
        </div>

        {!finished ? (
          <p className="racesheet__safety">
            {t('Vale chegar primeiro, não correr no trânsito: nada de celular dirigindo nem atravessar fora da faixa. Os outros veem só a sua distância até o evento, nunca onde você está.')}
          </p>
        ) : null}
        {!board.available && board.reason && race.status === 'PROPOSED' ? <p className="muted">{t(RACE_UNAVAILABLE[board.reason])}</p> : null}
      </div>

      {confirm === 'giveUp' ? (
        <ConfirmDialog title={t('Desistir da corrida?')} message={t('Desistir conta como último lugar. Sua localização para de ser enviada.')} confirmLabel={t('Desistir')} danger busy={busy === 'giveUp'} onCancel={() => setConfirm(undefined)} onConfirm={() => void act('giveUp', () => api.giveUpRace(race.id))} />
      ) : null}
      {confirm === 'end' ? (
        <ConfirmDialog title={t('Encerrar a corrida?')} message={t('Quem ainda não chegou fica desclassificado (não conta como derrota) e o ranking sai agora.')} confirmLabel={t('Encerrar')} busy={busy === 'end'} onCancel={() => setConfirm(undefined)} onConfirm={() => void act('end', () => api.endRace(race.id))} />
      ) : null}
      {confirm === 'leave' ? (
        <ConfirmDialog title={t('Cancelar a corrida?')} message={t('Quem entrou fica livre para outra corrida hoje.')} confirmLabel={t('Cancelar corrida')} cancelLabel={t('Voltar')} busy={busy === 'leave'} onCancel={() => setConfirm(undefined)} onConfirm={() => void act('leave', () => api.leaveRace(race.id))} />
      ) : null}
    </Sheet>
  );
}

/** No pódio: quem chegou entre os três primeiros. */
function onPodium(r: RaceView['runners'][number]): boolean {
  return r.status === 'ARRIVED' && r.place !== null && r.place <= 3;
}

/** Ranking do fim: pódio com 2º, 1º e 3º (o 1º mais alto, no meio), como num pódio de verdade. */
function RacePodium({ race }: { race: RaceView }) {
  const top = race.runners.filter(onPodium).sort((a, b) => (a.place ?? 9) - (b.place ?? 9));
  if (top.length === 0) return null;
  // Ordem na tela: 2º, 1º, 3º.
  const order = [top[1], top[0], top[2]].filter((r): r is NonNullable<typeof r> => r !== undefined);
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) : '');
  return (
    <ol className="podium" aria-label={t('Pódio')}>
      {order.map((r) => (
        <li key={r.user.userId} className={`podium__spot podium__spot--${r.place}${r.isMe ? ' is-me' : ''}`}>
          {r.place === 1 ? (
            <span className="podium__crown" aria-hidden="true">
              <TrophyIcon />
            </span>
          ) : null}
          <span className="podium__face">
            <Avatar profile={r.user} size={r.place === 1 ? 64 : 52} />
          </span>
          <span className="podium__name">{r.isMe ? t('Você') : r.user.displayName}</span>
          <span className="podium__time">{time(r.arrivedAt)}</span>
          <span className="podium__block" aria-label={t('{place}º lugar', { place: r.place ?? '' })}>
            {r.place}º
          </span>
        </li>
      ))}
    </ol>
  );
}
