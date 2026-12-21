import { useEffect, useLayoutEffect, useState } from 'react';
import { Button, EmptyState, ErrorState, Loading, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { replayFirst, useAsync } from '../hooks.ts';
import type { CachedFirst } from '../hooks.ts';
import { formatWhen } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import type { ApiError } from '../lib/errors.ts';
import { kindLabel, safeImage } from '../lib/explore.ts';
import type { AttendedEvent, AttendedEventsPage, EventOrigin } from '../lib/types.ts';
import { Link } from '../router.tsx';
import { ChevronDownIcon, InfoIcon } from './icons.tsx';
import { TileMenu, useTileMenu } from './tile-press.tsx';
import { t } from '../lib/i18n/index.ts';
import { splitColumns, useProfileColumns } from '../lib/use-desktop.ts';

const PAGE = 12;

const ORIGIN: Record<EventOrigin, { label: string; hint: string }> = {
  CREATED: { label: 'Criado', hint: 'Evento criado por quem é dono deste perfil' },
  ADMIN: { label: 'Admin', hint: 'Evento de outra pessoa em que quem é dono deste perfil é admin' },
  INVITED: { label: 'Convite', hint: 'Foi a convite: marcação, cartão numa conversa ou evento privado' },
  PUBLIC: { label: 'Público', hint: 'Evento aberto, sem convite' },
};

/** Marcador do cartão do perfil: evento que a pessoa criou, que administra, para o qual foi convidada ou público. */
export function OriginTag({ origin }: { origin?: EventOrigin }) {
  if (!origin) return null;
  const info = ORIGIN[origin];
  return (
    <span className={`tag tag--origin tag--origin-${origin.toLowerCase()}`} title={t(info.hint)}>
      {t(info.label)}
    </span>
  );
}

/** Cartão de um evento em que a pessoa confirmou presença. `action` é a opção da dona (tirar ou mostrar no perfil), que aparece ao segurar o cartão. */
export function GoingTile({ event, action, note, badge, past = false }: { event: Pick<AttendedEvent, 'id' | 'title' | 'kind' | 'startsAt' | 'endsAt' | 'imageUrl'> & Partial<Pick<AttendedEvent, 'origin' | 'private'>>; note?: string; /** Destaque rosa no canto: "É hoje", "Rolando agora". */ badge?: string; /** Já aconteceu: cartão apagado. */ past?: boolean; action?: { label: string; aria: string; busy: boolean; run: () => void } }) {
  const [failed, setFailed] = useState(false);
  const image = failed ? null : safeImage(event.imageUrl);
  const menu = useTileMenu(action !== undefined);
  return (
    <li className={`ptile${action ? ' ptile--press' : ''}${past ? ' ptile--past' : ''}`}>
      {badge ? <span className="ptile__badge">{badge}</span> : null}
      <Link {...menu.press} to={`/eventos/${encodeURIComponent(event.id)}`} className={`ptile__link evcover--${event.kind.toLowerCase()}${image ? '' : ' ptile__link--plain'}`}>
        {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span className="ptile__kind" aria-hidden="true">{kindLabel(event.kind)}</span>}
        <span className="ptile__info">
          <span className="ptile__title">{event.title}</span>
          <span className="ptile__when">{formatWhen(event.startsAt, event.endsAt, new Date())}</span>
          <span className="ptile__tags">
            <OriginTag origin={event.origin} />
            {event.private ? <span className="tag">{t('Privado')}</span> : null}
            {note ? <span className="tag">{note}</span> : null}
          </span>
        </span>
      </Link>
      {action ? (
        // Teclado e leitor de tela: o mesmo menu de segurar o cartão.
        <button type="button" className="visually-hidden" onClick={() => menu.setOpen(true)}>
          {t('Opções de {title}', { title: event.title })}
        </button>
      ) : null}
      {action && menu.open ? <TileMenu title={event.title} actions={[{ label: action.label, busy: action.busy, run: action.run }]} onClose={() => menu.setOpen(false)} /> : null}
    </li>
  );
}

type AttendedFilter = 'went' | 'missed';

/** Aba "Participa" (só a dona do perfil vê). Um filtro no topo separa "Eu fui" (padrão: eventos em que ela disse "Eu vou" sem mostrar no perfil) de "Não fui". */
export function AttendedEvents({ username }: { username: string }) {
  const [filter, setFilter] = useState<AttendedFilter>('went');
  const [infoOpen, setInfoOpen] = useState(false);
  // O filtro e a explicação ficam no topo, à direita; a explicação só abre quando a pessoa toca no ícone.
  const intro = (
    <div className="attinfo">
      <div className="attinfo__bar">
        {/* Dropdown sem borda: só o texto e o chevron (na cor do texto); a lista nativa abre ao tocar. */}
        <span className="attinfo__filter">
          <select value={filter} onChange={(e) => setFilter(e.target.value as AttendedFilter)} aria-label={t('Filtrar eventos')}>
            <option value="went">{t('Eu fui')}</option>
            <option value="missed">{t('Não fui')}</option>
          </select>
          <ChevronDownIcon />
        </span>
        <button type="button" className="attinfo__btn" onClick={() => setInfoOpen((v) => !v)} aria-expanded={infoOpen} aria-controls="attinfo-texto" aria-label={t('Sobre esta aba')}>
          <InfoIcon />
        </button>
      </div>
      {infoOpen ? (
        <p className="attinfo__text" id="attinfo-texto" role="note">
          {filter === 'went' ? (
            <>
              {t('Só você vê esta aba. Aqui ficam os eventos em que você disse Eu vou sem mostrar no perfil.')}{' '}
              {t('Segure um evento para tirar ou mostrar no perfil.')}
            </>
          ) : (
            t('Só você vê. Segure um evento para mudar para Eu fui.')
          )}
        </p>
      ) : null}
    </div>
  );
  return (
    <>
      {intro}
      {filter === 'went' ? <WentEvents username={username} /> : <MissedEvents />}
    </>
  );
}

/** Eventos em que a pessoa disse "Eu vou" e escolheu não mostrar na aba Eventos. */
function WentEvents({ username }: { username: string }) {
  const [page, setPage] = useState<AttendedEventsPage | undefined>();
  const columns = useProfileColumns();
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | undefined>();

  /** `cached`: a lista já está na tela vinda do cache; a busca corre por trás, sem carregando e sem erro. */
  async function load(offset: number, cached?: CachedFirst) {
    if (!cached) {
      setLoading(true);
      setError(undefined);
    }
    try {
      const next = await api.attendedEvents(username, { limit: PAGE, offset });
      cached?.stop();
      setPage((current) => (offset === 0 || !current ? next : { ...next, items: [...current.items, ...next.items] }));
    } catch (failure) {
      if (!cached) setError(toApiError(failure));
    } finally {
      setLoading(false);
    }
  }

  useLayoutEffect(() => {
    // Já aberta antes neste aparelho: aparece na hora com o cache e troca quando a busca nova chega.
    const cached = replayFirst(() => api.attendedEvents(username, { limit: PAGE, offset: 0 }), setPage);
    if (!cached) setPage(undefined);
    void load(0, cached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  async function show(event: AttendedEvent) {
    setBusyId(event.id);
    try {
      await api.setGoingOnProfile(event.id, true);
      setPage((current) => (current ? { ...current, total: current.total - 1, items: current.items.filter((x) => x.id !== event.id) } : current));
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  if (error && !page) return <ErrorState message={error.message} onRetry={() => void load(0)} />;
  if (!page) return <Loading shape="tiles" />;
  if (page.items.length === 0) {
    return <EmptyState title={t('Nenhum evento aqui')}>{t('Ao tocar em Eu vou, escolha Só para mim para o evento ficar nesta aba.')}</EmptyState>;
  }

  const tiles = page.items.map((event) => (
    <GoingTile key={event.id} event={event} action={{ label: t('Mostrar no perfil'), aria: t('Mostrar {title} no perfil', { title: event.title }), busy: busyId === event.id, run: () => void show(event) }} />
  ));
  return (
    <>
      {error ? <ErrorState message={error.message} onRetry={() => void load(page.items.length)} /> : null}
      <div className="pgrid" style={columns === 2 ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} aria-label={t('Eventos que participou')}>
        {splitColumns(tiles, columns).map((column, index) => (
          <ul className="pgrid__col" key={index}>
            {column}
          </ul>
        ))}
      </div>
      {page.items.length < page.total ? (
        <div className="more">
          <Button variant="secondary" loading={loading} onClick={() => load(page.items.length)}>
            {t('Carregar mais')}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** Filtro "Não fui" (só você vê): eventos em que você disse "Não fui". Segure para voltar para "Eu fui". */
function MissedEvents() {
  const missed = useAsync(() => api.myMissedEvents(), []);
  const columns = useProfileColumns();
  const [busyId, setBusyId] = useState<string | undefined>();
  const [error, setError] = useState<ApiError | undefined>();
  const items = missed.data?.items ?? [];

  async function went(event: AttendedEvent) {
    setBusyId(event.id);
    setError(undefined);
    try {
      await api.eventAttended(event.id, true);
      if (missed.data) missed.setData({ items: missed.data.items.filter((x) => x.id !== event.id) });
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  if (missed.error && !missed.data) return <ErrorState message={missed.error.message} onRetry={missed.reload} />;
  if (!missed.data) return <Loading shape="tiles" />;
  if (items.length === 0) return <EmptyState title={t('Nenhum evento aqui')}>{t('Eventos em que você disser Não fui aparecem aqui.')}</EmptyState>;

  const tiles = items.map((event) => (
    <GoingTile key={event.id} event={event} past action={{ label: t('Eu fui'), aria: t('Marcar que foi em {title}', { title: event.title }), busy: busyId === event.id, run: () => void went(event) }} />
  ));
  return (
    <section aria-label={t('Não fui')}>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <div className="pgrid" style={columns === 2 ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {splitColumns(tiles, columns).map((column, index) => (
          <ul className="pgrid__col" key={index}>
            {column}
          </ul>
        ))}
      </div>
    </section>
  );
}
