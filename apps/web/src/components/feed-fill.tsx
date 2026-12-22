import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../client.ts';
import { Link } from '../router.tsx';
import { Notice } from './ui.tsx';
import { CalendarIcon, LocationIcon } from './icons.tsx';
import { PeopleTrack } from './suggested-people.tsx';
import type { AgendaEvent } from '../lib/agenda.ts';
import { toApiError } from '../lib/errors.ts';
import { safeImage } from '../lib/explore.ts';
import { inviteDay, newEventPath } from '../lib/feed-fill.ts';
import { formatDistance } from '../lib/flash.ts';
import { positionWithin } from '../lib/position.ts';
import type { FeedFillItem, FeedPollView } from '../lib/types.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';

/** Moldura dos posts automáticos: sempre assinados pelo AskouT, nunca como se fossem de uma pessoa. */
function FillCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <article className="fillcard enter">
      <header className="fillcard__head">
        <img src="/apple-touch-icon.png" alt="" width={36} height={36} />
        <span>
          <strong>{t('AskouT')}</strong>
          <span className="fillcard__kind">{label}</span>
        </span>
      </header>
      {children}
    </article>
  );
}

function InviteCard({ day, area }: { day: { label: string; start: string }; area: { name: string; address: string | null } | null }) {
  const when = new Date(day.start).toLocaleString(intlLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <FillCard label={t('Convite')}>
      <h3 className="fillcard__title">{t('{day} sem planos? Chama a galera', { day: day.label })}</h3>
      <p className="fillcard__chips">
        <span><CalendarIcon /> {when}</span>
        {area ? <span><LocationIcon /> {area.name}</span> : null}
      </p>
      <Link to={newEventPath({ start: day.start, place: area })} className="btn btn--primary btn--full">
        {t('Criar um rolê')}
      </Link>
    </FillCard>
  );
}

function VenueFillCard({ venue }: { venue: Extract<FeedFillItem, { type: 'VENUE' }>['venue'] }) {
  const image = safeImage(venue.imageUrl);
  const meta = [venue.category, venue.distanceM !== null ? t('a {distance}', { distance: formatDistance(venue.distanceM) }) : null].filter(Boolean).join(' · ');
  return (
    <FillCard label={t('Lugar para conhecer')}>
      <Link to={`/bares/${encodeURIComponent(venue.id)}`} className="fillcard__place">
        {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
        <strong className="fillcard__title">{venue.name}</strong>
        {meta ? <span className="muted">{meta}</span> : null}
      </Link>
      <Link to={newEventPath({ place: { name: venue.name, address: venue.address, venueId: venue.id } })} className="btn btn--primary btn--full">
        {t('Marcar um rolê aqui')}
      </Link>
    </FillCard>
  );
}

function NewsCard({ news }: { news: Extract<FeedFillItem, { type: 'NEWS' }>['news'] }) {
  return (
    <FillCard label={t('Notícia do blog')}>
      <h3 className="fillcard__title">{news.title}</h3>
      <p className="fillcard__text">{news.summary}</p>
      <a href={news.url} target="_blank" rel="noopener noreferrer" className="btn btn--secondary btn--full">
        {t('Ler no blog')}
      </a>
    </FillCard>
  );
}

/** Uma das enquetes do dia. Votar igual, na mesma região, só rende sugestão de amizade. */
function PollCard({ poll: initial }: { poll: FeedPollView }) {
  const [poll, setPoll] = useState(initial);
  const [busy, setBusy] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  useEffect(() => setPoll(initial), [initial]);

  async function vote(option: string) {
    if (busy || option === poll.mine) return;
    setBusy(option);
    setProblem(undefined);
    try {
      setPoll(await api.voteFeedPoll(poll.id, option, await positionWithin(3000)));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <FillCard label={t('Enquete do dia')}>
      <h3 className="fillcard__title" id={`enquete-${poll.id}`}>{poll.question}</h3>
      <div className="fillpoll" role="group" aria-labelledby={`enquete-${poll.id}`}>
        {poll.options.map((o) => {
          const mine = (busy ?? poll.mine) === o.id;
          return (
            <button key={o.id} type="button" className={`fillpoll__option${mine ? ' fillpoll__option--mine' : ''}`} aria-pressed={mine} disabled={busy !== undefined} onClick={() => void vote(o.id)}>
              {o.percent !== null ? <span className="fillpoll__bar" style={{ width: `${o.percent}%` }} aria-hidden="true" /> : null}
              <span>{o.label}</span>
              {o.percent !== null ? <span>{o.percent}%</span> : null}
            </button>
          );
        })}
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {poll.mine === null ? (
        <p className="fillcard__note">{t('Quem votar igual e estiver na sua região pode aparecer para você como sugestão de amizade, e você para essa pessoa.')}</p>
      ) : poll.people.length > 0 ? (
        <>
          <p className="fillcard__sub">{t('Votaram como você e são da sua região')}</p>
          <PeopleTrack items={poll.people} reason={() => t('Votou igual a você')} />
        </>
      ) : (
        <p className="fillcard__note">
          {poll.located ? t('Voto registrado. Quando alguém da sua região votar igual, aparece aqui.') : t('Voto registrado. Com a localização ligada, você também vê quem votou igual na sua região.')}
        </p>
      )}
    </FillCard>
  );
}

/** Os posts automáticos na ordem em que entram no feed. O convite some se a pessoa já tem planos no fim de semana. */
export function feedFillNodes(items: readonly FeedFillItem[], events: readonly AgendaEvent[], now: Date): ReactNode[] {
  return items.flatMap((item): ReactNode[] => {
    if (item.type === 'POLL') return [<PollCard key={`poll-${item.poll.id}`} poll={item.poll} />];
    if (item.type === 'VENUE') return [<VenueFillCard key="venue" venue={item.venue} />];
    if (item.type === 'NEWS') return [<NewsCard key="news" news={item.news} />];
    const day = inviteDay(now, events);
    return day ? [<InviteCard key="invite" day={day} area={item.area} />] : [];
  });
}
