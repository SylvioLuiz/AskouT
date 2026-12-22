import { ClockIcon, FlagIcon, TrophyIcon } from '../components/icons.tsx';
import { EmptyState, ErrorState, Loading, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import type { RaceHistoryItem } from '../lib/event-race.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { Link } from '../router.tsx';
import '../components/event-race.css';

function myLine(item: RaceHistoryItem): string {
  if (item.status === 'RUNNING' || item.status === 'PROPOSED') return t('Corrida em andamento');
  if (item.myStatus === 'DISQUALIFIED') return t('Desclassificado (não conta como derrota)');
  if (item.myStatus === 'GAVE_UP') return t('Desistiu');
  const total = item.runners.filter((r) => r.place !== null).length;
  return item.myPlace === 1 ? t('Chegou em 1º de {n}', { n: total }) : t('Chegou em {place}º de {n}', { place: item.myPlace ?? '-', n: total });
}

function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1, 12)).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Perfil › menu › Histórico de corridas: só a própria pessoa vê, com quanto falta para os troféus. */
export function RacesScreen() {
  useTitle(t('Histórico de corridas'));
  const history = useAsync(() => api.raceHistory(), []);
  const data = history.data;
  return (
    <>
      <PageHead title={t('Histórico de corridas')} back="/perfil" subtitle={t('Só você vê esta página')} />
      {history.error && !data ? <ErrorState message={history.error.message} onRetry={history.reload} /> : null}
      {!data && !history.error ? <Loading /> : null}
      {data ? (
        <div className="racehistory">
          <div className="racetrophies">
            <div className={`racetrophy${data.trophies.wins >= data.trophies.winsGoal ? ' is-won' : ''}`}>
              <span className="racetrophy__name">
                <TrophyIcon />
                {t('Foguete')}
              </span>
              <span className="racetrophy__count">{t('{n} de {goal} vitórias', { n: Math.min(data.trophies.wins, data.trophies.winsGoal), goal: data.trophies.winsGoal })}</span>
            </div>
            <div className={`racetrophy${data.trophies.lastEvents >= data.trophies.lastGoal ? ' is-won' : ''}`}>
              <span className="racetrophy__name">
                <ClockIcon />
                {t('Atrasadinho')}
              </span>
              <span className="racetrophy__count">{t('Último em {n} de {goal} eventos', { n: Math.min(data.trophies.lastEvents, data.trophies.lastGoal), goal: data.trophies.lastGoal })}</span>
            </div>
          </div>
          {data.items.length === 0 ? (
            <EmptyState icon={<FlagIcon />} title={t('Nenhuma corrida ainda')}>
              {t('No chat de um evento particular, quando ele estiver para começar, proponha uma corrida até o lugar do evento. Ganha quem chegar primeiro.')}
            </EmptyState>
          ) : (
            data.items.map((item) => (
              <article key={item.id} className="racecard">
                <div className="racecard__head">
                  <Link to={`/eventos/${encodeURIComponent(item.event.id)}`} className="racecard__title">
                    {item.event.title}
                  </Link>
                  <span className="racecard__date">{dayLabel(item.day)}</span>
                </div>
                <span className="racecard__me">{myLine(item)}</span>
                <ol className="racecard__ranking" aria-label={t('Ranking')}>
                  {item.runners.map((r) => (
                    <li key={r.user.userId} className={r.isMe ? 'is-me' : undefined}>
                      {r.place !== null ? `${r.place}º ` : ''}
                      {r.isMe ? t('Você') : r.user.displayName}
                      {r.status === 'DISQUALIFIED' ? ` (${t('desclassificado')})` : r.status === 'GAVE_UP' ? ` (${t('desistiu')})` : ''}
                    </li>
                  ))}
                </ol>
              </article>
            ))
          )}
        </div>
      ) : null}
    </>
  );
}
