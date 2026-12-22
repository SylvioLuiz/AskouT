import { useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { heroEventKey, isPlainClick, launchHero } from '../lib/hero.ts';
import { confirmedLabel, dateTile } from '../lib/poster.ts';
import { Link } from '../router.tsx';
import { GoingChoiceSheet, UngoingFlashSheet, myFlashCount } from './going-choice.tsx';
import { t } from '../lib/i18n/index.ts';
import { useIsVisitor } from '../auth.tsx';
import { askLogin } from './visitor.tsx';
import { ShareIcon } from './icons.tsx';
import { OtherDates } from './other-dates.tsx';
import type { EventDateRef } from '../lib/types.ts';

/** Termina em outro dia do calendário (e passa de 12 h: festa das 22h às 4h segue com um dia só). */
function isMultiDay(startsAt: string, endsAt: string): boolean {
  const a = new Date(startsAt);
  const b = new Date(endsAt);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false;
  const otherDay = a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate();
  return otherDay && b.getTime() - a.getTime() > 12 * 3_600_000;
}

/** Selo com o dia do evento ("SÁB 25 OUT"), em vidro sobre a foto. */
export function DateBadge({ startsAt, endsAt = null, mini = false }: { startsAt: string; endsAt?: string | null; mini?: boolean }) {
  const tile = dateTile(startsAt);
  if (!tile) return null;
  // Começa num dia e termina em outro: o selo se divide em dois, início | fim ("SÁB 25 OUT | DOM 26 OUT").
  const end = endsAt && isMultiDay(startsAt, endsAt) ? dateTile(endsAt) : null;
  if (end) {
    return (
      <div className={`poster__date poster__date--range${mini ? ' poster__date--mini' : ''}`} aria-hidden="true">
        {[tile, end].map((part, i) => (
          <span className="poster__date-part" key={i}>
            <span className="poster__date-w">{part.weekday}</span>
            <span className="poster__date-d">{part.day}</span>
            <span className="poster__date-m">{part.month}</span>
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className={`poster__date${mini ? ' poster__date--mini' : ''}`} aria-hidden="true">
      <span className="poster__date-w">{tile.weekday}</span>
      <span className="poster__date-d">{tile.day}</span>
      <span className="poster__date-m">{tile.month}</span>
    </div>
  );
}

/**
 * Evento em formato de cartaz: foto inteira, título grande, "Eu vou" e quantos confirmaram.
 * O cartão todo abre a página do evento; o botão e o link do local ficam por cima.
 */
export function PosterEvent({
  eventId,
  title,
  startsAt,
  endsAt,
  whenText,
  venue,
  image,
  fallback,
  count,
  tags,
  className,
  hideGoing = false,
  onShare,
  otherDates,
}: {
  eventId: string;
  title: string;
  /** Nulo: data ainda em votação (sem selo de data e sem "acabou"). */
  startsAt: string | null;
  /** Fim do evento: depois dele não há mais "Eu vou". Sem fim, vale o começo. */
  endsAt?: string | null;
  whenText: string;
  venue: ReactNode;
  image: string | null;
  fallback?: ReactNode;
  count?: number;
  tags?: ReactNode;
  className?: string;
  /** Quem criou o evento já participa dele: sem o botão "Eu vou". */
  hideGoing?: boolean;
  /** Botão de compartilhar ao lado do "Eu vou" (manda o evento sem abrir a página). */
  onShare?: () => void;
  /** Evento que se repete: as outras datas, no botão "+3 datas". */
  otherDates?: readonly EventDateRef[] | undefined;
}) {
  const [failed, setFailed] = useState(false);
  const [going, setGoing] = useState(false);
  const [confirmed, setConfirmed] = useState<number | undefined>(count);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  const [choosing, setChoosing] = useState(false);
  /** Desmarcando com flash postado: quantos flashes serão apagados se a pessoa confirmar. */
  const [ungoingFlashes, setUngoingFlashes] = useState<number | undefined>();

  const visitor = useIsVisitor();

  async function toggle(onProfile?: boolean, deleteStories = false) {
    if (busy) return;
    // Sem conta: o "Eu vou" pede para entrar, como o resto do modo visitante.
    if (visitor) {
      askLogin(t('Entre para dizer "Eu vou" e receber um lembrete antes de começar.'));
      return;
    }
    // Confirmar pergunta antes se o evento aparece na aba Eventos do perfil.
    if (!going && onProfile === undefined) {
      setChoosing(true);
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      // Desmarcando com flash postado no evento: pergunta antes, porque os flashes são apagados junto.
      if (going && !deleteStories) {
        const flashes = await myFlashCount(eventId);
        if (flashes > 0) {
          setUngoingFlashes(flashes);
          return;
        }
      }
      const page = going ? await api.eventCancel(eventId, deleteStories) : await api.eventGo(eventId, onProfile);
      setGoing(page.going);
      setConfirmed(page.confirmedCount);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
      setChoosing(false);
      if (deleteStories) setUngoingFlashes(undefined);
    }
  }

  // A foto do cartaz cresce até a capa do evento (e volta para cá no "voltar").
  const bg = useRef<HTMLDivElement>(null);
  function openEvent(event: MouseEvent) {
    if (isPlainClick(event)) launchHero(bg.current?.querySelector('img'), heroEventKey(eventId), { page: true });
  }

  const over = startsAt !== null && Date.parse(endsAt ?? startsAt) <= Date.now();
  const label = confirmedLabel(confirmed);
  return (
    <article className={`poster poster--event${className ? ` ${className}` : ''}`}>
      <div className="poster__bg" aria-hidden="true" ref={bg}>
        {image && !failed ? <img src={image} data-hero-card={heroEventKey(eventId)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : fallback}
      </div>
      <div className="poster__scrim" aria-hidden="true" />
      {/* O cartaz inteiro abre o evento; o título continua sendo o link para teclado e leitor de tela. */}
      <Link to={`/eventos/${encodeURIComponent(eventId)}`} onClick={openEvent} className="poster__hit" tabIndex={-1} aria-hidden="true">{null}</Link>
      {startsAt ? <DateBadge startsAt={startsAt} endsAt={endsAt} /> : null}
      {tags ? <div className="poster__tags">{tags}</div> : null}
      <div className="poster__info">
        <div className="poster__meta">
          <span className="poster__venue">{venue}</span>
          <span> · {whenText}</span>
        </div>
        <h3 className="poster__title">
          <Link to={`/eventos/${encodeURIComponent(eventId)}`} onClick={openEvent} className="poster__link">
            {title}
          </Link>
        </h3>
        {problem ? <p className="poster__problem" role="alert">{problem}</p> : null}
        <div className="poster__row">
          <span className="poster__acts">
            {label ? <span className="poster__glass">{label}</span> : null}
            <OtherDates dates={otherDates} className="poster__glass poster__dates" />
          </span>
          <span className="poster__acts">
            {over || hideGoing ? null : (
              <button type="button" className="poster__cta" onClick={() => void toggle()} aria-pressed={going} disabled={busy}>
                {going ? t('Confirmado') : t('Eu vou')}
              </button>
            )}
            {onShare ? (
              <button type="button" className="poster__round" onClick={onShare} aria-label={t('Compartilhar evento')}>
                <ShareIcon />
              </button>
            ) : null}
          </span>
        </div>
      </div>
      {choosing ? <GoingChoiceSheet {...(startsAt ? { event: { id: eventId, startsAt, ...(endsAt ? { endsAt } : {}) } } : {})} busy={busy} onChoose={(onProfile) => void toggle(onProfile)} onClose={() => setChoosing(false)} /> : null}
      {ungoingFlashes !== undefined ? <UngoingFlashSheet count={ungoingFlashes} busy={busy} onConfirm={() => void toggle(undefined, true)} onClose={() => setUngoingFlashes(undefined)} /> : null}
    </article>
  );
}
