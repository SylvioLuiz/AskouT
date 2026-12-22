import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Sheet } from './agenda.tsx';
import './date-poll-times.css';
import { Button, EmptyState, Field, Notice, PageHead } from './ui.tsx';
import { ChevronLeftIcon, ChevronRightIcon, MoonIcon, PlusIcon, SunIcon, SunriseIcon } from './icons.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced, useTitle } from '../hooks.ts';
import { formatWhen } from '../lib/chat.ts';
import type { ExploreEvent } from '../lib/types.ts';
import { POLL_MAX_TIMES, SLOT_TIME, SUGGESTED_TIMES, addTime, chipDay, dayInZone, eventDays, longDay, modeFor, monthTitle, monthWeeks, shiftMonth } from '../lib/date-poll.ts';
import type { DaySlot, Policy } from '../lib/date-poll.ts';
import { toApiError } from '../lib/errors.ts';
import { isoToLocalInput } from '../lib/post-draft.ts';
import { navigate, useSearch } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';

const WEEK_HEAD = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const SLOTS: readonly { id: DaySlot; label: string; icon: ReactNode; tone: string }[] = [
  { id: 'MORNING', label: t('Manhã'), icon: <SunriseIcon />, tone: 'sunrise' },
  { id: 'AFTERNOON', label: t('Tarde'), icon: <SunIcon />, tone: 'sun' },
  { id: 'NIGHT', label: t('Noite'), icon: <MoonIcon />, tone: 'moon' },
];
export const POLICY_TEXT: Record<Policy, string> = {
  MAJORITY: t('A data será aprovada quando mais da metade confirmar.'),
  MANUAL: t('Você escolhe a data entre as mais votadas.'),
  UNANIMITY: t('A data só fecha quando todos confirmam.'),
};

/** "Combinar uma data": nome, período e pronto. O resto é opcional. */
/**
 * Com `conversationId`, a votação abre naquela conversa. Com `eventPostId` (evento sem data), abre num grupo com todos os
 * convidados do evento e o dia escolhido vira a data dele.
 */
export function DatePollCreateScreen({ conversationId, eventPostId }: { conversationId?: string; eventPostId?: string }) {
  useTitle(t('Combinar uma data'));
  const search = useSearch();
  // Compatibilidade: `/planejar/nova/<conversa>?evento=...` também liga a votação a um evento sem data.
  const undatedEventId = eventPostId || (search.get('evento') ?? undefined);
  const [title, setTitle] = useState(() => (search.get('titulo') ?? '').slice(0, 120));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [slot, setSlot] = useState<DaySlot | undefined>();
  // As duas votações já vêm ligadas: a data e o horário. Dá para desligar uma (nunca as duas).
  const [votesDate, setVotesDate] = useState(true);
  const [votesTime, setVotesTime] = useState(true);
  const [times, setTimes] = useState<string[]>(() => SUGGESTED_TIMES.slice(0, 2));
  const [newTime, setNewTime] = useState('');
  const [deadline, setDeadline] = useState('');
  const [policy, setPolicy] = useState<Policy>('MAJORITY');
  const [event, setEvent] = useState<ExploreEvent | undefined>();
  const [picking, setPicking] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  const today = dayInZone(new Date().toISOString());
  // Com um evento escolhido, só dá para votar nos dias dele: o período fica travado.
  const eventRange = event?.startsAt ? eventDays(event.startsAt, event.endsAt, today) : undefined;
  const deadlineMax = event?.startsAt ? isoToLocalInput(event.startsAt) : undefined;

  async function submit(form: FormEvent) {
    form.preventDefault();
    setProblem(undefined);
    if (title.trim() === '') return setProblem(t('Dê um nome ao encontro.'));
    if (start === '' || end === '') return setProblem(votesDate ? t('Escolha o período de datas.') : t('Escolha o dia.'));
    if (!votesDate && start !== end) return setProblem(t('Votando só o horário, escolha um dia só.'));
    if (votesDate && eventRange && (start !== eventRange.start || end !== eventRange.end)) return setProblem(t('Com um evento, só dá para votar nos dias dele.'));
    if (votesTime && (times.length < 2 || times.length > POLL_MAX_TIMES)) return setProblem(t('Escolha de 2 a {max} horários.', { max: POLL_MAX_TIMES }));
    if (deadlineMax && deadline > deadlineMax) return setProblem(t('O prazo para votar não pode ser depois do início do evento.'));
    setBusy(true);
    try {
      const poll = await api.createPoll({
        ...(conversationId ? { conversationId } : {}),
        title: title.trim(),
        rangeStart: start,
        rangeEnd: end,
        mode: modeFor(votesDate, votesTime),
        ...(votesTime ? { candidateTimes: times } : {}),
        ...(!votesTime && slot ? { preferredTimeStart: SLOT_TIME[slot] } : {}),
        ...(deadline ? { votingDeadline: new Date(deadline).toISOString() } : {}),
        confirmationPolicy: policy,
        ...(undatedEventId ? { eventPostId: undatedEventId } : {}),
      });
      navigate(`/planejar/${poll.id}`, { replace: true });
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setBusy(false);
    }
  }

  return (
    <div className="pollform">
      <PageHead title={t('Combinar uma data')} back={conversationId ? `/conversas/${conversationId}` : `/eventos/${encodeURIComponent(undatedEventId ?? '')}`} subtitle={t('Crie uma votação e encontre o melhor dia para reunir a galera.')} />
      <form className="pollform__form" onSubmit={(e) => void submit(e)} noValidate>
        {problem ? <Notice tone="error">{problem}</Notice> : null}

        <section className="pollcard">
          <div className="pollcard__body">
            <Field
              label={t('Nome do encontro')}
              value={title}
              onChange={setTitle}
              maxLength={120}
              placeholder={t('Ex.: Churrasco de aniversário')}
              autoComplete="off"
              trailing={
                undatedEventId ? undefined : (
                  <button type="button" className="iconbtn" aria-label={t('Usar um evento que já existe')} onClick={() => setPicking(true)}>
                    <PlusIcon />
                  </button>
                )
              }
            />
            {undatedEventId ? <p className="muted">{t('O dia escolhido nesta votação vira a data do seu evento.')}</p> : null}
          </div>
        </section>

        <section className="pollcard">
          <div className="pollcard__body">
            <p className="pollcard__label">{t('O que votar?')}</p>
          </div>
          <div className="pollpolicy pollpolicy--even" role="group" aria-label={t('O que votar')}>
            <button
              type="button"
              className="pollpolicy__opt"
              aria-pressed={votesDate}
              onClick={() => {
                if (votesDate && !votesTime) return;
                if (votesDate) {
                  // Só o horário: o dia é um só (o primeiro do período ou do evento).
                  setEnd(start);
                }
                setVotesDate(!votesDate);
              }}
            >
              {votesDate ? '✓ ' : ''}
              {t('Data')}
            </button>
            <button type="button" className="pollpolicy__opt" aria-pressed={votesTime} onClick={() => { if (votesTime && !votesDate) return; setVotesTime(!votesTime); }}>
              {votesTime ? '✓ ' : ''}
              {t('Horário')}
            </button>
          </div>
          <p className="pollcard__hint pollcard__hint--wide">
            {votesDate && votesTime ? t('O grupo vota nos dias e nos horários. Toque em um para tirar.') : votesDate ? t('O grupo vota só nos dias.') : t('O dia já está definido: o grupo vota só no horário.')}
          </p>
        </section>

        <section className="pollcard">
          <div className="pollcard__body">
            <p className="pollcard__label">{votesDate ? t('Período de datas') : t('Dia')}</p>
            <button type="button" className="pollrange" disabled={votesDate && eventRange !== undefined} onClick={() => setCalendar(true)} aria-label={eventRange ? (end !== start ? t('Período do evento: {from} a {to}', { from: longDay(start), to: longDay(end) }) : t('Período do evento: {from}', { from: longDay(start) })) : start && end ? t('Período: {from} a {to}. Alterar', { from: longDay(start), to: longDay(end) }) : t('Escolher o período de datas')}>
              {start && end && !votesDate ? (
                <span className="pollrange__value">{chipDay(start)}</span>
              ) : start && end ? (
                <span className="pollrange__value">
                  {chipDay(start)}
                  {end !== start ? (
                    <>
                      <span className="pollrange__arrow" aria-hidden="true">
                        →
                      </span>
                      {chipDay(end)}
                    </>
                  ) : null}
                </span>
              ) : (
                <span className="pollrange__empty">{votesDate ? t('Escolha as datas') : t('Escolha o dia')}</span>
              )}
            </button>
            {event && eventRange ? (
              <p className="pollcard__hint">
                {eventRange.start === eventRange.end ? t('Só no dia do evento “{title}”.', { title: event.title }) : t('Só nos dias do evento “{title}”.', { title: event.title })}{' '}
                <button type="button" className="pollcard__unlink" onClick={() => setEvent(undefined)}>
                  {t('Não usar este evento')}
                </button>
              </p>
            ) : null}
          </div>
        </section>

        {votesTime ? (
          <section className="pollcard">
            <div className="pollcard__body">
              <p className="pollcard__label">{t('Horários para votar')}</p>
              <div className="chips" role="group" aria-label={t('Horários para votar')}>
                {[...new Set([...SUGGESTED_TIMES, ...times])].sort().map((time) => (
                  <button key={time} type="button" className="chip" aria-pressed={times.includes(time)} onClick={() => setTimes(times.includes(time) ? times.filter((x) => x !== time) : addTime(times, time))}>
                    {time}
                  </button>
                ))}
              </div>
              <div className="polltimes__add">
                <Field label={t('Outro horário')} type="time" value={newTime} onChange={setNewTime} />
                <Button
                  small
                  variant="secondary"
                  disabled={newTime === '' || times.length >= POLL_MAX_TIMES}
                  onClick={() => {
                    setTimes(addTime(times, newTime.slice(0, 5)));
                    setNewTime('');
                  }}
                >
                  {t('Adicionar')}
                </Button>
              </div>
              <p className="pollcard__hint">{t('{n} escolhidos · de 2 a {max} horários.', { n: times.length, max: POLL_MAX_TIMES })}</p>
            </div>
          </section>
        ) : (
          <section className="pollcard">
            <div className="pollcard__body">
              <p className="pollcard__label">
                {t('Melhor horário')} <span className="pollcard__opt">{t('(opcional)')}</span>
              </p>
            </div>
            <div className="pollslots" role="group" aria-label={t('Melhor horário')}>
              {SLOTS.map((o) => (
                <button key={o.id} type="button" className={`pollslot pollslot--${o.tone}`} aria-pressed={slot === o.id} onClick={() => setSlot(slot === o.id ? undefined : o.id)}>
                  {o.icon}
                  {o.label}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="pollcard">
          <div className="pollcard__body">
            <p className="pollcard__label">{t('Como escolher a data?')}</p>
          </div>
          <div className="pollpolicy" role="group" aria-label={t('Como escolher a data')}>
            <button type="button" className="pollpolicy__opt" aria-pressed={policy !== 'MANUAL'} onClick={() => setPolicy('MAJORITY')}>
              {t('Maioria')}
            </button>
            <button type="button" className="pollpolicy__opt" aria-pressed={policy === 'MANUAL'} onClick={() => setPolicy('MANUAL')}>
              {t('Eu decido')}
            </button>
          </div>
          <p className="pollcard__hint pollcard__hint--wide">{POLICY_TEXT[policy]}</p>
        </section>

        <details className="pollmore">
          <summary>{t('Mais opções')}</summary>
          <div className="pollmore__body">
            <Field label={t('Prazo para votar')} type="datetime-local" value={deadline} max={deadlineMax} onChange={setDeadline} hint={deadlineMax ? t('Não pode passar do início do evento.') : t('Sem prazo, a votação fica aberta até alguém encerrar.')} />
            <button type="button" className="chip pollmore__chip" aria-pressed={policy === 'UNANIMITY'} onClick={() => setPolicy(policy === 'UNANIMITY' ? 'MAJORITY' : 'UNANIMITY')}>
              {t('Exigir que todos confirmem')}
            </button>
          </div>
        </details>

        <Button type="submit" full loading={busy}>
          {t('Criar votação')}
        </Button>
        <p className="pollform__note">{t('Quem está na conversa vota. A melhor data é só uma sugestão: ela vale depois que as pessoas confirmam.')}</p>
      </form>

      {calendar ? (
        <Sheet title={votesDate ? t('Período de datas') : t('Dia')} onClose={() => setCalendar(false)}>
          <RangeCalendar
            start={start}
            end={end}
            min={!votesDate && eventRange ? eventRange.start : today}
            max={!votesDate && eventRange ? eventRange.end : undefined}
            single={!votesDate}
            onPick={(a, b) => {
              setStart(a);
              setEnd(b);
              setCalendar(false);
            }}
          />
        </Sheet>
      ) : null}
      {picking ? (
        <Sheet title={t('Escolher um evento')} onClose={() => setPicking(false)}>
          <EventPick
            onPick={(picked) => {
              setTitle(picked.title.slice(0, 120));
              setEvent(picked);
              if (picked.startsAt) {
                const range = eventDays(picked.startsAt, picked.endsAt, today);
                setStart(range.start);
                setEnd(votesDate ? range.end : range.start);
                if (deadline > isoToLocalInput(picked.startsAt)) setDeadline('');
              }
              setPicking(false);
            }}
            onBack={() => setPicking(false)}
          />
        </Sheet>
      ) : null}
    </div>
  );
}

/** Toque no primeiro dia e depois no último (o mesmo dia duas vezes vale um dia só). */
export function RangeCalendar({ start, end, min, max, single, onPick }: { start: string; end: string; min: string; max?: string; single?: boolean; onPick: (start: string, end: string) => void }) {
  const base = start || min;
  const [view, setView] = useState({ year: Number(base.slice(0, 4)), month: Number(base.slice(5, 7)) });
  const [anchor, setAnchor] = useState<string | undefined>();
  const first = `${view.year}-${String(view.month).padStart(2, '0')}-01`;
  const minView = { year: Number(min.slice(0, 4)), month: Number(min.slice(5, 7)) };
  const canBack = view.year * 12 + view.month > minView.year * 12 + minView.month;
  const canNext = !max || view.year * 12 + view.month < Number(max.slice(0, 4)) * 12 + Number(max.slice(5, 7));
  const from = anchor ?? start;
  const to = anchor ?? end;

  function tap(day: string) {
    // Um dia só: o primeiro toque já escolhe.
    if (single) return onPick(day, day);
    if (!anchor) {
      setAnchor(day);
      return;
    }
    onPick(day < anchor ? day : anchor, day < anchor ? anchor : day);
  }

  return (
    <div className="pollcal">
      <div className="pollcal__nav">
        <button type="button" className="pollcal__arrow" aria-label={t('Mês anterior')} disabled={!canBack} onClick={() => setView(shiftMonth(view.year, view.month, -1))}>
          <ChevronLeftIcon />
        </button>
        <strong aria-live="polite">{monthTitle(first)}</strong>
        <button type="button" className="pollcal__arrow" aria-label={t('Próximo mês')} disabled={!canNext} onClick={() => setView(shiftMonth(view.year, view.month, 1))}>
          <ChevronRightIcon />
        </button>
      </div>
      <div className="pollcal__grid" role="grid">
        {WEEK_HEAD.map((d, i) => (
          <span key={i} className="pollcal__head" aria-hidden="true">
            {d}
          </span>
        ))}
        {monthWeeks(view.year, view.month).flat().map((day, i) => {
          if (!day) return <span key={i} />;
          const off = day < min || (max !== undefined && day > max);
          const edge = day === from || day === to;
          const inside = from !== '' && to !== '' && day > from && day < to;
          return (
            <button key={day} type="button" className={`pollcal__day${edge ? ' is-edge' : ''}${inside ? ' is-inside' : ''}`} disabled={off} aria-pressed={edge || inside} aria-label={longDay(day)} onClick={() => tap(day)}>
              {Number(day.slice(8, 10))}
            </button>
          );
        })}
      </div>
      <p className="pollcal__hint" role="status">
        {single ? t('Toque no dia.') : anchor ? t('Agora toque no último dia.') : t('Toque no primeiro e no último dia.')}
      </p>
    </div>
  );
}

/** Eventos de quem você segue; digitando, busca em todos. Escolher um só preenche o nome. */
function EventPick({ onPick, onBack }: { onPick: (event: ExploreEvent) => void; onBack: () => void }) {
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim(), 350);
  const list = useAsync(async () => (q.length >= 2 ? (await api.explore({ q })).events : (await api.followedEvents()).events), [q]);
  // Aqui se escolhe o dia: as datas do evento que se repete voltam a ser uma linha cada.
  const events = (list.data ?? []).flatMap((e) => [e, ...(e.otherDates ?? []).map((d): ExploreEvent => ({ ...e, ...d }))]);
  return (
    <>
      <Field label={t('Buscar evento')} value={query} onChange={setQuery} placeholder={t('Nome do evento')} autoFocus />
      {list.error ? <Notice tone="error">{list.error.message}</Notice> : null}
      {list.data && events.length === 0 ? <EmptyState title={t('Nenhum evento')}>{q.length >= 2 ? t('Tente outro nome.') : t('Digite o nome de um evento para buscar.')}</EmptyState> : null}
      <ul className="sharelist">
        {events.slice(0, 20).map((e) => (
          <li key={e.id}>
            <button type="button" className="sharelist__item" onClick={() => onPick(e)}>
              <strong>{e.title}</strong>
              <span>
                {formatWhen(e.startsAt, e.endsAt, new Date())} · {e.venue.name}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Button variant="quiet" small onClick={onBack}>
        {t('Voltar')}
      </Button>
    </>
  );
}
