import { useEffect, useLayoutEffect, useState } from 'react';
import { replayFirst } from '../hooks.ts';
import type { CachedFirst } from '../hooks.ts';
import type { ReactNode } from 'react';
import { Button, Confirm, EmptyState, ErrorState, Loading } from './ui.tsx';
import { api } from '../client.ts';
import { formatWhen } from '../lib/chat.ts';
import { toApiError } from '../lib/errors.ts';
import type { ApiError } from '../lib/errors.ts';
import { kindLabel, safeImage } from '../lib/explore.ts';
import type { AttendedEvent, PostedEvent, PostedEventsPage, PostView } from '../lib/types.ts';
import { GoingTile, OriginTag } from './profile-attended.tsx';
import { TileMenu, useTileMenu } from './tile-press.tsx';
import { Link } from '../router.tsx';
import { t } from '../lib/i18n/index.ts';
import { splitColumns, useProfileColumns } from '../lib/use-desktop.ts';

const PAGE = 12;
/** Presenças mostradas no perfil que a grade traz de uma vez. */
const GOING_MAX = 60;

function Tile({ event, mine, onRemove, busy }: { event: PostedEvent; mine: boolean; onRemove: () => void; busy: boolean }) {
  const [failed, setFailed] = useState(false);
  const image = failed ? null : safeImage(event.imageUrl);
  // A dona tira o evento do perfil segurando o cartão.
  const menu = useTileMenu(mine);
  return (
    <li className={`ptile${mine ? ' ptile--press' : ''}`}>
      <Link {...menu.press} to={`/eventos/${encodeURIComponent(event.id)}`} className={`ptile__link evcover--${event.kind.toLowerCase()}${image ? '' : ' ptile__link--plain'}`}>
        {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span className="ptile__kind" aria-hidden="true">{kindLabel(event.kind)}</span>}
        <span className="ptile__info">
          <span className="ptile__title">{event.title}</span>
          <span className="ptile__when">{formatWhen(event.startsAt, event.endsAt, new Date())}</span>
          <span className="ptile__tags">
            <OriginTag origin={event.origin} />
            {event.sample ? <span className="tag tag--sample">{t('Exemplo de teste')}</span> : null}
          </span>
        </span>
      </Link>
      {mine ? (
        <button type="button" className="visually-hidden" onClick={() => menu.setOpen(true)}>
          {t('Opções de {title}', { title: event.title })}
        </button>
      ) : null}
      {mine && menu.open ? <TileMenu title={event.title} actions={[{ label: t('Tirar da aba Eventos'), busy, run: onRemove }]} onClose={() => menu.setOpen(false)} /> : null}
    </li>
  );
}

/** Evento que a pessoa publicou como post: mesmo desenho do evento postado, com a foto do post de capa. */
function PostTile({ post, username, mine, onRemove, onHide, busy }: { post: PostView; username: string; mine: boolean; onRemove: () => void; onHide: () => void; busy: boolean }) {
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  // Segurar o cartão: deixar só no Participa (some da aba Eventos) ou apagar.
  const menu = useTileMenu(mine);
  const first = post.images[0];
  const image = first?.path && !failed ? api.assetUrl(first.path) : null;
  const event = post.event;
  if (!event) return null;
  return (
    <li className={`ptile${mine ? ' ptile--press' : ''}`}>
      <Link {...menu.press} to={`/eventos/${encodeURIComponent(post.id)}`} className={`ptile__link evcover--other${image ? '' : ' ptile__link--plain'}`}>
        {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span className="ptile__kind" aria-hidden="true">{t('Evento')}</span>}
        <span className="ptile__info">
          <span className="ptile__title">{event.title}</span>
          <span className="ptile__when">{formatWhen(event.startsAt, event.endsAt, new Date())}</span>
          {/* Evento de outra pessoa em que a dona do perfil aceitou a marcação: foi convidada (ou é admin dele). */}
          <span className="ptile__tags">
            <OriginTag origin={post.author.username === username ? 'CREATED' : event.admins?.includes(username) ? 'ADMIN' : 'INVITED'} />
          </span>
        </span>
      </Link>
      {mine ? (
        <button type="button" className="visually-hidden" onClick={() => menu.setOpen(true)}>
          {t('Opções de {title}', { title: event.title })}
        </button>
      ) : null}
      {mine && menu.open ? (
        <TileMenu
          title={event.title}
          actions={post.author.username === username
            // Evento de outra pessoa em que marcaram você: não dá para apagá-lo; ocultar some do perfil (inclusive para você).
            ? [{ label: t('Ocultar do perfil'), busy, run: onHide }]
            : [
                { label: t('Deixar só no Participa'), busy, run: onHide },
                { label: t('Apagar evento'), busy, danger: true, run: () => setAsking(true) },
              ]}
          onClose={() => menu.setOpen(false)}
        />
      ) : null}
      {mine && asking ? (
        <Confirm danger question={t('Apagar o evento {title}? Quem confirmou presença deixa de vê-lo e não dá para desfazer.', { title: event.title })} confirmLabel={t('Apagar')} busy={busy} onConfirm={() => { setAsking(false); onRemove(); }} onCancel={() => setAsking(false)} />
      ) : null}
    </li>
  );
}

/** Data do evento, do mais recente ao mais antigo; sem data primeiro. Estável para datas iguais. */
export function byStartDesc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return Date.parse(b) - Date.parse(a);
}

/** Grade de duas colunas com os eventos que a pessoa postou. */
export function PostedEvents({ username, mine, onCount, quietEmpty }: { username: string; mine: boolean; onCount?: (total: number) => void; quietEmpty?: boolean }) {
  const [page, setPage] = useState<PostedEventsPage | undefined>();
  const columns = useProfileColumns();
  const [error, setError] = useState<ApiError | undefined>();
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | undefined>();
  const [eventPosts, setEventPosts] = useState<PostView[]>([]);
  const [going, setGoing] = useState<AttendedEvent[]>([]);

  /** As três listas da aba de uma vez (a primeira página). */
  const firstPage = () =>
    Promise.all([
      api.profileEvents(username, { limit: PAGE, offset: 0 }),
      api.userPosts(username, { limit: 30, offset: 0 }, 'event').then((p) => p.items),
      // Eventos em que a pessoa disse "Eu vou" e escolheu mostrar no perfil.
      api.shownGoingEvents(username, { limit: GOING_MAX, offset: 0 }).then((p) => p.items),
    ] as const);
  function showFirst([next, mine, shown]: Awaited<ReturnType<typeof firstPage>>) {
    setEventPosts(mine);
    setGoing(shown);
    setPage(next);
    onCount?.(next.total + mine.length + shown.length);
  }

  /** `cached`: a aba já está na tela vinda do cache; a busca corre por trás, sem carregando e sem erro. */
  async function load(offset: number, cached?: CachedFirst) {
    if (!cached) {
      setLoading(true);
      setError(undefined);
    }
    try {
      if (offset === 0) {
        const first = await firstPage();
        cached?.stop();
        showFirst(first);
        return;
      }
      const next = await api.profileEvents(username, { limit: PAGE, offset });
      setPage((current) => (!current ? next : { ...next, items: [...current.items, ...next.items] }));
      onCount?.(next.total + eventPosts.length + going.length);
    } catch (failure) {
      if (!cached) setError(toApiError(failure));
    } finally {
      setLoading(false);
    }
  }

  useLayoutEffect(() => {
    // Já aberta antes neste aparelho: aparece na hora com o cache e troca quando a busca nova chega.
    const cached = replayFirst(firstPage, showFirst);
    if (!cached) setPage(undefined);
    void load(0, cached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  async function remove(event: PostedEvent) {
    setBusyId(event.id);
    try {
      await api.unpostEvent(event.id);
      await api.setGoingOnProfile(event.id, false).catch(() => undefined); // não foi ("Eu vou"): só sai do perfil
      setPage((current) => (current ? { ...current, total: current.total - 1, items: current.items.filter((x) => x.id !== event.id) } : current));
      onCount?.((page?.total ?? 1) - 1 + eventPosts.length + going.length);
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  async function removePost(post: PostView) {
    setBusyId(post.id);
    try {
      await api.deletePost(post.id);
      const rest = eventPosts.filter((x) => x.id !== post.id);
      setEventPosts(rest);
      onCount?.((page?.total ?? 0) + rest.length + going.length);
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  /** Evento criado pela pessoa: sai da aba Eventos e fica só no Participa. */
  async function hidePost(post: PostView) {
    setBusyId(post.id);
    try {
      // Evento de outra pessoa que aparece por causa da marcação: oculta a marcação (a presença sai do perfil junto).
      // Para mostrar de volta: Configurações > Publicações marcadas.
      if (post.author.username !== username) {
        await api.respondTag(post.id, 'decline');
      } else {
        await api.setGoingOnProfile(post.id, false);
      }
      const rest = eventPosts.filter((x) => x.id !== post.id);
      setEventPosts(rest);
      onCount?.((page?.total ?? 0) + rest.length + going.length);
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  async function hideGoing(event: AttendedEvent) {
    setBusyId(event.id);
    try {
      await api.setGoingOnProfile(event.id, false);
      const rest = going.filter((x) => x.id !== event.id);
      setGoing(rest);
      onCount?.((page?.total ?? 0) + eventPosts.length + rest.length);
    } catch (failure) {
      setError(toApiError(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  if (error && !page) return <ErrorState message={error.message} onRetry={() => void load(0)} />;
  if (!page) return <Loading shape="tiles" />;
  if (page.items.length === 0 && eventPosts.length === 0 && going.length === 0) {
    if (quietEmpty) return null;
    return mine ? (
      <EmptyState
        title={t('Você ainda não postou eventos')}
        action={
          <Link to="/explorar" className="btn btn--primary">
            {t('Explorar eventos')}
          </Link>
        }
      >
        {t('Abra um evento e use Compartilhar para postar no seu perfil.')}
      </EmptyState>
    ) : (
      <EmptyState title={t('Nenhum evento postado')}>{t('Quando essa pessoa postar um evento, ele aparece aqui.')}</EmptyState>
    );
  }

  // Todos os eventos do perfil (publicados como post, postados do Explorar e presenças mostradas)
  // juntos, em ordem cronológica decrescente pela data do evento. Sem data (votação em aberto) fica no topo.
  const entries: { at: string | null; node: ReactNode }[] = [
    ...eventPosts.map((post) => ({ at: post.event?.startsAt ?? null, node: <PostTile key={`p-${post.id}`} post={post} username={username} mine={mine} busy={busyId === post.id} onRemove={() => void removePost(post)} onHide={() => void hidePost(post)} /> })),
    ...page.items.map((event) => ({ at: event.startsAt, node: <Tile key={event.id} event={event} mine={mine} busy={busyId === event.id} onRemove={() => void remove(event)} /> })),
    // Presenças mostradas no perfil, sem repetir o que já está postado. Tirar daqui leva o evento para a aba Participa.
    ...going
      .filter((event) => !page.items.some((x) => x.id === event.id) && !eventPosts.some((x) => x.id === event.id))
      .map((event) => ({
        at: event.startsAt,
        node: <GoingTile
          key={`g-${event.id}`}
          event={event}
          action={mine ? { label: t('Tirar do perfil'), aria: t('Tirar {title} do perfil', { title: event.title }), busy: busyId === event.id, run: () => void hideGoing(event) } : undefined}
        />,
      })),
  ];
  const tiles = entries.sort((a, b) => byStartDesc(a.at, b.at)).map((entry) => entry.node);
  return (
    <>
      {error ? <ErrorState message={error.message} onRetry={() => void load(page.items.length)} /> : null}
      <div className="pgrid" style={columns === 2 ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} aria-label={t('Eventos')}>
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
