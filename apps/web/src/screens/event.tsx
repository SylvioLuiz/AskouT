import { entryUntilTime } from '../lib/post-draft.ts';
import { CloakroomCard } from '../components/cloakroom-card.tsx';
import { OpenInMaps } from '../components/open-in-maps.tsx';
import { shareOrigin } from '../lib/public-origin.ts';
import { haptic } from '../lib/haptics.ts';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lazyWithReload } from '../lib/chunk-reload.ts';
import type { ChangeEvent, PointerEvent, TouchEvent } from 'react';
import { useHoldPreview } from '../components/hold-preview.ts';
import { PhotoViewer } from '../components/photo-viewer.tsx';
import { CreateMeetupSheet } from '../components/meetup.tsx';
import { StoryViewer } from '../components/event-story.tsx';
import { StoryCreator } from '../components/story-creator.tsx';
import { Sheet } from '../components/agenda.tsx';
import { EditPostSheet } from '../components/post-actions.tsx';
import { EventInviteSheet, PendingInvites } from '../components/event-invite-picker.tsx';
import { EventExtrasList } from '../components/event-extras.tsx';
import { EventPlaylistPlayer } from '../components/event-playlist.tsx';
import { PostponeChoice } from '../components/event-dates.tsx';
import { CheckinButton, VenueDetailsLink, WhoWasThereSection } from './discovery.tsx';
import { CalendarIcon, CalendarPlusIcon, ChatIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, EditIcon, EventKindIcon, LocationIcon, LockIcon, MapIcon, MoreIcon, PlusIcon, RefreshIcon, RouteIcon, ShareIcon, TicketIcon, TrashIcon, UsersIcon, XIcon } from '../components/icons.tsx';
import { ShareEventSheet } from '../components/share-event.tsx';
import { SampleBadge } from '../components/suggestions.tsx';
import { Avatar, Button, ConfirmDialog, EmptyState, ErrorState, Field, Loading, Notice } from '../components/ui.tsx';
import { AlbumContent } from './albums.tsx';
import { AlbumLimitControl, AlbumVisibilitySheet } from '../components/album-visibility.tsx';
import type { AlbumVisibilityChoice } from '../components/album-visibility.tsx';
import { api, session } from '../client.ts';
import { useIsVisitor, useOptionalUser } from '../auth.tsx';
import { askLogin } from '../components/visitor.tsx';
import { useAsync, useTitle } from '../hooks.ts';
import type { StoryPos } from '../lib/stories.ts';
import { eventLink } from '../lib/share.ts';
import { attendeeStrip, eventDateLabel, eventLongDate, eventTimeLabel, venueShort } from '../lib/event-page.ts';
import { eventTone, kindLabel, safeImage } from '../lib/explore.ts';
import { formatDistance } from '../lib/flash.ts';
import { ticketHost } from '../lib/venue.ts';
import { EventWeatherCard } from '../components/event-weather.tsx';
import { toApiError } from '../lib/errors.ts';
import { addToCalendar } from '../lib/ics.ts';
import { resizeAlbumPhoto } from '../lib/image.ts';
import { showSuccessToast, showToast } from '../lib/toast.ts';
import { MEETUP_ACTION_LABEL } from '../lib/meetup.ts';
import { timeAgo } from '../lib/format.ts';
import type { AlbumDetail, EventPage, FeedSettings, PostView } from '../lib/types.ts';
import { Feed } from '../components/feed.tsx';
import { GuestListCard } from '../components/guest-list.tsx';
import { EventShoppingCard } from '../components/event-shopping.tsx';
import { policyNote } from '../lib/feed.ts';
import { Link, navigate, useSearch, goBack as routerGoBack } from '../router.tsx';
import { useCurrentPosition } from './explore.tsx';
import { t } from '../lib/i18n/index.ts';
import { useSwipeTabs } from '../components/swipe-tabs.ts';

const EVENT_TABS = ['info', 'feed', 'album'] as const;
import { trackTicketClick } from '../components/sponsored-view.tsx';
import { splitEventTitle } from '../lib/event-title.ts';
import { LiveTag } from '../components/live-tag.tsx';
import { GoingChoiceSheet, UngoingFlashSheet, myFlashCount } from '../components/going-choice.tsx';
import { EventReminderSheet } from '../components/event-reminders.tsx';
import { EventSkeleton } from '../components/skeletons.tsx';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { dailySession } from '../lib/daily-session.ts';
import { heroEventKey } from '../lib/hero.ts';

const MiniPlaceMap = lazyWithReload(() => import('../components/mini-place-map.tsx'));

/** Acontecendo agora; no evento diário, só dentro do horário do dia. */
function isLiveNow(startsAt: string, endsAt: string): boolean {
  const now = new Date();
  const s = dailySession(new Date(startsAt), new Date(endsAt), now);
  return s.startsAt.getTime() <= now.getTime() && now.getTime() < s.endsAt.getTime();
}

/** O mesmo texto máximo que a API aceita num post de evento. */
const EVENT_POST_CAPTION_MAX = 500;
/** Avatares na fileira; o resto vira "+N". */
const STRIP_MAX = 7;
/** Quantos rostos sobrepostos aparecem antes do "+N". */
const WHO_STACK = 6;
/** Descrição maior que isso começa recolhida, com "Ver mais". */
const ABOUT_CLAMP_CHARS = 220;

/** Capa: endereço https (evento do local) ou caminho da própria API (foto enviada / foto assinada do Google). */
/** Vídeo da capa, enquanto a pessoa segura: tenta com som (o toque libera) e, se o navegador recusar, toca sem. */
function HeroVideo({ src, poster }: { src: string; poster: string | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = false;
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  }, []);
  return <video ref={ref} className="evhero__img evhero__video" src={src} poster={poster ?? undefined} playsInline loop preload="auto" aria-label={t('Vídeo da capa')} />;
}

function coverSrc(path: string | null): string | null {
  if (!path) return null;
  return path.startsWith('/') ? api.assetUrl(path) : safeImage(path);
}

/** Cria o arquivo de agenda do evento e abre na agenda (ou baixa, no navegador). */
async function addEventToCalendar(page: EventPage): Promise<void> {
  if (!page.startsAt || !page.endsAt) throw new Error(t('A data ainda está em votação.'));
  await addToCalendar({ id: page.id, title: page.title, description: page.description, startsAt: page.startsAt, endsAt: page.endsAt, venue: page.venue.name ? { name: page.venue.name, address: page.venue.address } : null, url: eventLink(shareOrigin(), page.id) });
}

function goBack() {
  // Visitante não tem Explorar: volta para a Home.
  routerGoBack(session.get() === undefined ? '/' : '/explorar');
}

/** Menu ⋯ do evento: editar e adiar (quem criou o evento ou é admin dele), cancelar e excluir (só quem criou), cancelar o encontro que a pessoa criou a partir do evento, compartilhar e adicionar à agenda. */
function EventMenuSheet({ page, onShare, onEdit, onChanged, onDeleted, onClose }: { page: EventPage; onShare: () => void; onEdit: (post: PostView) => void; onChanged: () => void; onDeleted: () => void; onClose: () => void }) {
  const [message, setMessage] = useState<string | undefined>();
  const [opening, setOpening] = useState(false);
  const [askPostpone, setAskPostpone] = useState(false);
  const [postponing, setPostponing] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancelled = page.cancelled === true;
  const [askCancelMeetup, setAskCancelMeetup] = useState(false);
  const [cancellingMeetup, setCancellingMeetup] = useState(false);
  // Encontro que a pessoa criou a partir deste evento (ex.: em cima de um evento público): cancela por aqui também.
  const myMeetup = page.myMeetup ?? null;

  async function cancelMeetup() {
    if (!myMeetup) return;
    setMessage(undefined);
    setCancellingMeetup(true);
    try {
      await api.cancelMeetup(myMeetup.id);
      showSuccessToast(t('Encontro cancelado'));
      onChanged();
      onClose();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setCancellingMeetup(false);
    }
  }
  // O evento criado por uma pessoa é um post: edita pelo mesmo formulário de "Editar" do post.
  const canEdit = (page.isOwner || page.isAdmin === true) && page.source === 'USER';
  // Adiar só vale para evento com data (o que está em votação já está sem data).
  const canPostpone = canEdit && page.startsAt !== null && !cancelled;
  // Excluir é só de quem criou o evento (admin edita, mas não apaga). O evento é um post: apaga pelo mesmo caminho do post.
  const canDelete = page.isOwner && page.source === 'USER';

  async function remove() {
    setMessage(undefined);
    setDeleting(true);
    try {
      await api.deletePost(page.id);
      onDeleted();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setDeleting(false);
    }
  }

  // Cancelar não exclui: a página continua no ar, marcada como cancelada, e quem vai recebe um aviso.
  async function setCancelled(next: boolean) {
    setMessage(undefined);
    setCancelling(true);
    try {
      await api.setEventCancelled(page.id, next);
      onChanged();
      onClose();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setCancelling(false);
    }
  }

  async function setPostponed(postponed: boolean, dateSet?: boolean) {
    setMessage(undefined);
    setPostponing(true);
    try {
      await api.setEventPostponed(page.id, postponed, dateSet);
      onChanged();
      onClose();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setPostponing(false);
    }
  }

  async function edit() {
    setMessage(undefined);
    setOpening(true);
    try {
      onEdit(await api.post(page.id));
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setOpening(false);
    }
  }

  return (
    <Sheet title={t('Opções do evento')} onClose={onClose}>
      {/* Erro ao excluir ou cancelar aparece no popup de confirmação, não aqui. */}
      {message && !askDelete && !askCancel && !askCancelMeetup ? <Notice tone="error">{message}</Notice> : null}
      <div className="sheetactions">
      {canEdit ? (
        <Button full variant="secondary" loading={opening} onClick={() => edit()}>
          <EditIcon /> {t('Editar evento')}
        </Button>
      ) : null}
      {/* Adiado sem nova data: a data atual pode já ser a nova. */}
      {canPostpone && page.postponed && !page.postponedFrom ? (
        <Button full variant="secondary" loading={postponing} onClick={() => void setPostponed(true, true)}>
          <CalendarIcon /> {t('A nova data já é a atual ({date})', { date: eventLongDate(page.startsAt, null) })}
        </Button>
      ) : null}
      {canPostpone && page.postponed ? (
        <Button full variant="secondary" loading={postponing} onClick={() => void setPostponed(false)}>
          <CalendarIcon /> {t('Tirar o adiado (manter a data)')}
        </Button>
      ) : null}
      {canPostpone && !page.postponed ? (
        askPostpone ? (
          <PostponeChoice
            dateLabel={eventLongDate(page.startsAt, null)}
            busy={postponing}
            onChoose={(dateSet) => void setPostponed(true, dateSet)}
            onPickDate={() => void edit()}
            onCancel={() => setAskPostpone(false)}
          />
        ) : (
          <Button full variant="secondary" onClick={() => setAskPostpone(true)}>
            <CalendarIcon /> {t('Marcar como adiado')}
          </Button>
        )
      ) : null}
      <Button full variant="secondary" onClick={onShare}>
        <ShareIcon /> {t('Compartilhar')}
      </Button>
      <Button
        full
        variant="secondary"
        onClick={() => {
          setMessage(undefined);
          addEventToCalendar(page).then(onClose, (failure: unknown) => setMessage(failure instanceof Error ? failure.message : t('Não foi possível adicionar à agenda.')));
        }}
      >
        <CalendarIcon /> {t('Adicionar à agenda')}
      </Button>
      {myMeetup ? (
        <Button full variant="secondary" onClick={() => { setMessage(undefined); setAskCancelMeetup(true); }}>
          <XIcon /> {t('Cancelar encontro')}
        </Button>
      ) : null}
      {canDelete && cancelled ? (
        <Button full variant="secondary" loading={cancelling} onClick={() => void setCancelled(false)}>
          <RefreshIcon /> {t('Desfazer cancelamento')}
        </Button>
      ) : null}
      {canDelete && !cancelled ? (
        <Button full variant="secondary" onClick={() => { setMessage(undefined); setAskCancel(true); }}>
          <XIcon /> {t('Cancelar evento')}
        </Button>
      ) : null}
      {canDelete ? (
        <Button full variant="secondary" onClick={() => { setMessage(undefined); setAskDelete(true); }}>
          <TrashIcon /> {t('Excluir evento')}
        </Button>
      ) : null}
      </div>
      {askCancelMeetup ? (
        <ConfirmDialog
          title={t('Cancelar encontro')}
          message={t('Cancelar o encontro que você criou para este evento? Todos os convidados são avisados de que o encontro foi cancelado. O evento continua no ar.')}
          confirmLabel={t('Cancelar encontro')}
          cancelLabel={t('Voltar')}
          danger
          busy={cancellingMeetup}
          error={message}
          onConfirm={() => void cancelMeetup()}
          onCancel={() => { setMessage(undefined); setAskCancelMeetup(false); }}
        />
      ) : null}
      {askCancel ? (
        <ConfirmDialog
          title={t('Cancelar evento')}
          message={t('Cancelar o evento? Ele continua no ar, marcado como cancelado, e quem vai recebe um aviso. Ninguém mais confirma presença. Dá para desfazer depois.')}
          confirmLabel={t('Cancelar evento')}
          cancelLabel={t('Voltar')}
          danger
          busy={cancelling}
          error={message}
          onConfirm={() => void setCancelled(true)}
          onCancel={() => { setMessage(undefined); setAskCancel(false); }}
        />
      ) : null}
      {askDelete ? (
        <ConfirmDialog
          title={t('Excluir evento')}
          message={t('Excluir o evento? Ele some para todo mundo, junto com as confirmações, os comentários, os flashes e o álbum. Não dá para desfazer.')}
          confirmLabel={<><TrashIcon /> {t('Excluir evento')}</>}
          danger
          busy={deleting}
          error={message}
          onConfirm={() => void remove()}
          onCancel={() => { setMessage(undefined); setAskDelete(false); }}
        />
      ) : null}
    </Sheet>
  );
}

// ---------- Álbum ----------

/** Aba Álbum: fotos de quem foi. Abre quando o evento começa; cada foto aparece só para quem quem postou deixou ver. */
function EventAlbumTab({ eventId }: { eventId: string }) {
  const album = useAsync(() => api.eventAlbum(eventId), [eventId]);
  if (album.loading && !album.data) return <Loading shape="grid" />;
  if (album.error) return <ErrorState message={album.error.message} onRetry={album.reload} />;
  const data = album.data;
  if (!data) return null;
  if (data.state === 'OPEN') return <section className="evalbum" aria-label={t('Álbum do evento')}><AlbumContent albumId={data.album.id} embedded /></section>;
  if (data.state === 'DELETED') return <EmptyState title={t('O álbum foi excluído')}>{t('Quem organiza o evento excluiu o álbum e as fotos.')}</EmptyState>;
  return (
    <>
      <EmptyState title={t('O álbum abre quando o evento começar')}>
        {t('A partir de {when}, quem confirmou presença coloca as fotos do rolê aqui.', { when: eventLongDate(data.startsAt, data.startsAt) })}
      </EmptyState>
      {data.canSetLimit ? <AlbumLimitControl eventId={eventId} limit={data.limit ?? 'ANY'} onChanged={() => album.reload()} /> : null}
    </>
  );
}

// ---------- Página ----------

export function EventScreen({ eventId }: { eventId: string }) {
  const visitor = useIsVisitor();
  const meId = useOptionalUser()?.id;
  const where = useCurrentPosition();
  const waiting = where.status === 'asking';
  const loaded = useAsync<EventPage | null>(async () => (waiting ? null : api.eventPage(eventId, where.position)), [eventId, waiting, where.position?.lat, where.position?.lng]);
  const [fresh, setFresh] = useState<EventPage | undefined>();
  useEffect(() => setFresh(undefined), [loaded.data]);
  const e = fresh ?? loaded.data ?? undefined;
  useTitle(e?.title ?? t('Evento'));

  const [coverFailed, setCoverFailed] = useState(false);
  const [planning, setPlanning] = useState(false);
  // O encontro vive na conversa (grupo ou 1 a 1) de quem participa: "Ver encontro" abre ela.
  const openMeetup = (conversationId: string) => navigate(`/conversas/${encodeURIComponent(conversationId)}`);
  const [sharing, setSharing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<PostView | undefined>();
  const [inviting, setInviting] = useState(false);
  const [calMessage, setCalMessage] = useState<string | undefined>();
  /** Lista completa de quem vai (abre ao tocar nos rostos). */
  const [whoOpen, setWhoOpen] = useState(false);
  /** Dono convidando mais amigos a partir de "Quem vai" (o convite sai na hora) e o aviso de quantos foram. */
  const [invitingFriends, setInvitingFriends] = useState(false);
  const [inviteNote, setInviteNote] = useState<string | undefined>();
  /** Tornando ou tirando admin do evento (o id de quem) e o erro, se houver. */
  const [adminBusy, setAdminBusy] = useState<string | undefined>();
  const [adminProblem, setAdminProblem] = useState<string | undefined>();
  const [creatingStory, setCreatingStory] = useState(false);
  /** Tocou em "Seu flash" sem ter marcado que vai: aviso de que só quem vai posta. */
  const [storyNeedsGoing, setStoryNeedsGoing] = useState(false);
  /** Marcou que vai a partir desse aviso: abre a criação do flash assim que confirmar. */
  const storyAfterGoing = useRef(false);
  /** Flash aberto: a fila (começando em quem foi tocado) e a posição nela. */
  const [viewing, setViewing] = useState<{ groups: import('../lib/types.ts').EventStoryGroup[]; start: StoryPos } | undefined>();
  const [storyGroups, setStoryGroups] = useState<import('../lib/types.ts').EventStoryGroup[]>([]);
  const [storiesKey, setStoriesKey] = useState(0);
  const storyIds = (fresh ?? loaded.data ?? undefined)?.storyUserIds.join(',') ?? '';
  useEffect(() => {
    if (!eventId || (!storyIds && storiesKey === 0)) return;
    let live = true;
    api.eventStories(eventId).then((r) => live && setStoryGroups(r.groups)).catch(() => live && setStoryGroups([]));
    return () => {
      live = false;
    };
  }, [eventId, storyIds, storiesKey]);
  /** Convites ainda sem resposta (quem organiza vê todos; quem convidou, os seus), para cancelar direto na página. */
  const invitesFor = !visitor && (fresh ?? loaded.data ?? undefined)?.source === 'USER';
  const pendingInvites = useAsync(() => (invitesFor ? api.eventInvites(eventId).then((r) => r.invites) : Promise.resolve([])), [eventId, invitesFor]);
  const [posted, setPosted] = useState<boolean | undefined>();
  const [goBusy, setGoBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  /** Conta as confirmações feitas nesta visita: anima o "Você vai" e o número de confirmados (só depois do toque, nunca ao abrir). */
  const [wentPulse, setWentPulse] = useState(0);
  const [editingReminders, setEditingReminders] = useState(false);
  // Cancelou a presença estando no grupo do evento: pergunta se sai do grupo também (e da votação da data dele).
  const [askLeaveGroup, setAskLeaveGroup] = useState(false);
  /** Desmarcando com flash postado: quantos flashes serão apagados se a pessoa confirmar. */
  const [ungoingFlashes, setUngoingFlashes] = useState<number | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupProblem, setGroupProblem] = useState<string | undefined>();
  const search = useSearch();
  // Abre nas informações (o que quem recebeu o evento quer ver primeiro); link de publicação abre direto no feed.
  const [tab, setTab] = useState<'feed' | 'info' | 'album'>(() => (search.get('post') || search.get('pendentes') === '1' ? 'feed' : search.get('aba') === 'album' ? 'album' : 'info'));
  const [aboutOpen, setAboutOpen] = useState(false);
  /** Abas já abertas ficam montadas (escondidas): voltar a elas é na hora, sem carregar de novo. */
  const [seen, setSeen] = useState<{ feed: boolean; album: boolean }>({ feed: false, album: false });
  useEffect(() => {
    if (tab !== 'info') setSeen((v) => (v[tab] ? v : { ...v, [tab]: true }));
  }, [tab]);
  const tabsRef = useRef<HTMLDivElement>(null);
  // Deslizar o conteúdo para o lado troca entre Informações, Publicações e Álbum.
  const swipeTabs = useSwipeTabs(visitor ? (['info'] as const) : EVENT_TABS, tab, setTab);
  /** Do link no fim das informações: troca a aba e sobe até ela (a página não recarrega). */
  function showTab(next: 'feed' | 'album') {
    setTab(next);
    const top = tabsRef.current?.getBoundingClientRect().top;
    if (top !== undefined && (top < 0 || top > window.innerHeight * 0.6)) tabsRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  /** "Adicionar fotos" (depois do "Fui"): abre a galeria na hora, envia para o álbum do evento e mostra o álbum. */
  const photoInput = useRef<HTMLInputElement>(null);
  const [albumKey, setAlbumKey] = useState(0);
  const [feedKey, setFeedKey] = useState(0);
  // Puxar para baixo: busca o evento de novo sem o esqueleto (a página fica como está até chegar) e recarrega a aba aberta.
  async function pullRefresh() {
    if (waiting) return;
    const fresh = await api.eventPage(eventId, where.position).catch(() => undefined);
    if (fresh) loaded.setData(fresh);
    pendingInvites.reload();
    setAlbumKey((k) => k + 1);
    setFeedKey((k) => k + 1);
  }
  /** Fotos escolhidas pelo "Adicionar fotos", esperando a pessoa dizer quem vê. */
  const [albumUpload, setAlbumUpload] = useState<{ files: File[]; album: AlbumDetail } | undefined>();
  // Capa nova: pergunta se a foto vai também para o álbum (só quando o álbum já está aberto).
  const [coverForAlbum, setCoverForAlbum] = useState<File | undefined>();
  async function offerCoverToAlbum(file: File) {
    if (!e) return;
    try {
      if ((await api.eventAlbum(e.id)).state === 'OPEN') setCoverForAlbum(file);
    } catch {
      // sem álbum agora: não pergunta
    }
  }
  async function uploadToAlbum(files: File[]) {
    if (!e || files.length === 0) return;
    showTab('album');
    try {
      const album = await api.eventAlbum(e.id);
      if (album.state !== 'OPEN') return;
      setAlbumUpload({ files, album: album.album });
    } catch (failure) {
      showToast(toApiError(failure).message, 3000);
    }
  }
  async function sendToAlbum(files: File[], album: AlbumDetail, choice: AlbumVisibilityChoice) {
    setAlbumUpload(undefined);
    showToast(t('Enviando fotos…'), 1500);
    try {
      for (const file of files) {
        const { image, hd, look } = await resizeAlbumPhoto(file);
        await api.addAlbumPhoto(album.id, image, choice, hd, look);
      }
      setAlbumKey((k) => k + 1);
      showSuccessToast(files.length === 1 ? t('Foto adicionada ao álbum') : t('{n} fotos adicionadas ao álbum', { n: files.length }));
    } catch (failure) {
      setAlbumKey((k) => k + 1);
      showToast(failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message, 3000);
    }
  }
  const openPost = search.get('post');
  useEffect(() => {
    if (openPost) setTab('feed');
  }, [openPost]);
  const [feedSettings, setFeedSettings] = useState<FeedSettings | undefined>();

  /** O dono torna (ou tira) alguém admin do evento; o próprio admin também pode sair do papel. */
  async function setAdmin(userId: string, make: boolean) {
    if (!e) return;
    setAdminBusy(userId);
    setAdminProblem(undefined);
    try {
      const { admins } = make ? await api.addEventAdmin(e.id, userId) : await api.removeEventAdmin(e.id, userId);
      const me = meId;
      setFresh({ ...e, admins, isAdmin: e.isAdmin === true && admins.some((a) => a.userId === me) });
      if (!make && userId === me) pendingInvites.reload();
    } catch (failure) {
      setAdminProblem(toApiError(failure).message);
    } finally {
      setAdminBusy(undefined);
    }
  }

  async function toggleGoing(deleteStories = false) {
    if (!e) return;
    if (visitor) {
      askLogin(t('Entre para dizer “Eu vou”, ver quem vai e receber os avisos do evento.'));
      return;
    }
    // Confirmar pergunta antes se o evento aparece na aba Eventos do perfil.
    if (!e.going) {
      setChoosing(true);
      return;
    }
    setGoBusy(true);
    setProblem(undefined);
    try {
      // Com flash postado no evento: pergunta antes, porque os flashes são apagados junto.
      if (!deleteStories && meId && e.storyUserIds.includes(meId)) {
        const flashes = await myFlashCount(e.id);
        if (flashes > 0) {
          setUngoingFlashes(flashes);
          return;
        }
      }
      setFresh(await api.eventCancel(e.id, deleteStories));
      if (deleteStories) setStoryGroups((groups) => groups.filter((g) => !g.mine));
      if (e.group && !e.isOwner) setAskLeaveGroup(true);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setGoBusy(false);
      if (deleteStories) setUngoingFlashes(undefined);
    }
  }

  async function leaveEventGroup() {
    if (!e?.group) return;
    setGoBusy(true);
    setProblem(undefined);
    try {
      await api.leaveGroup(e.group.conversationId);
      setAskLeaveGroup(false);
      loaded.reload();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setGoBusy(false);
    }
  }

  /** Quem criou o evento cria o grupo dele (ou cai no que já existe) e vai para a conversa. */
  async function createGroup() {
    if (!e) return;
    setGroupBusy(true);
    setGroupProblem(undefined);
    try {
      const { id: conversationId } = await api.createEventGroup(e.id);
      navigate(`/conversas/${encodeURIComponent(conversationId)}`);
    } catch (failure) {
      setGroupProblem(toApiError(failure).message);
    } finally {
      setGroupBusy(false);
    }
  }

  async function confirmGoing(onProfile: boolean) {
    if (!e) return;
    setGoBusy(true);
    setProblem(undefined);
    try {
      const updated = await api.eventGo(e.id, onProfile);
      setFresh(updated);
      setWentPulse((n) => n + 1);
      haptic('success');
      setChoosing(false);
      if (storyAfterGoing.current && updated.canStory) setCreatingStory(true);
      storyAfterGoing.current = false;
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setChoosing(false);
      storyAfterGoing.current = false;
    } finally {
      setGoBusy(false);
    }
  }

  async function switchProfile() {
    if (!e) return;
    setGoBusy(true);
    setProblem(undefined);
    try {
      setFresh(await api.setGoingOnProfile(e.id, !e.goingOnProfile));
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setGoBusy(false);
    }
  }

  function addToAgenda() {
    if (!e) return;
    setCalMessage(undefined);
    addEventToCalendar(e).catch((failure: unknown) => setCalMessage(failure instanceof Error ? failure.message : t('Não foi possível adicionar à agenda.')));
  }

  const cover = e && !coverFailed ? coverSrc(e.coverPath) : null;
  // Capa em vídeo: segurar a capa toca o vídeo; soltar volta para a foto.
  const coverVideo = e?.coverVideoPath ? api.assetUrl(e.coverVideoPath) : null;
  const [playingCover, setPlayingCover] = useState(false);
  // Capa só com foto: segurar abre a foto em tela cheia (fica aberta depois de soltar; fecha no X, arrastando ou no voltar).
  const [viewingCover, setViewingCover] = useState(false);
  const holdCover = useHoldPreview(
    () => (coverVideo ? setPlayingCover(true) : setViewingCover(true)),
    () => setPlayingCover(false),
  );
  // Segurar os botões da capa (voltar, ⋯) e os links não toca o vídeo nem abre a foto.
  const onControl = (target: EventTarget) => target instanceof Element && target.closest('button, a') !== null;
  const coverPress = coverVideo || cover
    ? {
        ...holdCover,
        onTouchStart: (event: TouchEvent<HTMLElement>) => {
          if (!onControl(event.target)) holdCover.onTouchStart(event);
        },
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
          if (!onControl(event.target)) holdCover.onPointerDown(event);
        },
      }
    : {};
  // Adiado com nova data mostra a data nova (e a de antes riscada); sem nova data, a guardada é a antiga e não aparece como certa.
  const postponed = e?.postponed === true;
  const dateTbd = postponed && !e?.postponedFrom;
  const date = e ? (dateTbd ? { main: t('Adiado'), sub: t('nova data a definir') } : eventDateLabel(e.startsAt, e.endsAt)) : null;
  const time = e ? (dateTbd ? { main: t('A definir'), sub: null } : eventTimeLabel(e.startsAt, e.endsAt)) : null;
  const strip = e ? attendeeStrip(e.attendees, e.confirmedCount, STRIP_MAX) : null;
  // Evento adiado sem nova data não "acaba" pela data antiga: continua aberto esperando a nova.
  const ended = e?.endsAt && !dateTbd ? Date.parse(e.endsAt) <= Date.now() : false;
  // Evento que já acabou abre no Álbum (as fotos são o que importa depois); link com aba/publicação definida manda.
  const autoTabFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!e || autoTabFor.current === e.id) return;
    autoTabFor.current = e.id;
    if (ended && !visitor && !search.get('post') && search.get('pendentes') !== '1' && !search.get('aba')) setTab('album');
  }, [e, ended, visitor, search]);
  const canStory = e ? e.canStory : false;
  // O botão de postar flash fica sempre à vista enquanto o evento não acabou; quem ainda não marcou que vai vê um aviso.
  const titleParts = splitEventTitle(e?.title ?? '');
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Barra compacta: quando a capa sai da tela, o voltar e o título ficam fixos no topo (antes a seta sumia com a capa).
  const heroEnd = useRef<HTMLSpanElement>(null);
  const [heroGone, setHeroGone] = useState(false);
  const hasPage = Boolean(e && date && time && strip);
  useEffect(() => {
    const mark = heroEnd.current;
    if (!mark || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) => setHeroGone(entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.top < 0));
    watch.observe(mark);
    return () => watch.disconnect();
  }, [hasPage]);
  // Título que ocupa 3 linhas ou mais ganha fonte um pouco menor.
  useLayoutEffect(() => {
    const h = titleRef.current;
    if (!h) return;
    h.classList.remove('evhero__title--small');
    const lh = parseFloat(getComputedStyle(h).lineHeight) || 1;
    if (h.getBoundingClientRect().height / lh >= 2.8) h.classList.add('evhero__title--small');
  }, [e?.title]);
  const showStoryButton = e ? canStory || !ended : false;
  const isPosted = posted ?? e?.postedByMe ?? false;
  // Quem criou o evento (ou é admin dele) chama mais amigos direto da lista de quem vai (o mesmo seletor da criação).
  // Depois que o evento acabou, só com "Entrar depois que acabar" ligado: quem foi e não tinha marcado recebe o convite e marca Eu fui.
  const canInviteFriends = !visitor && (e?.isOwner === true || e?.isAdmin === true) && e.source === 'USER' && e.cancelled !== true && (!ended || e.lateJoin === true);
  const adminIds = new Set((e?.admins ?? []).map((a) => a.userId));

  return (
    <>
      {waiting || loaded.loading ? <EventSkeleton onBack={goBack} /> : null}
      {!waiting && loaded.error ? (
        <>
          <header className="pagehead evpage__errorhead">
            <button type="button" className="pagehead__back" onClick={goBack} aria-label={t('Voltar')}>
              <ChevronLeftIcon />
            </button>
          </header>
          <ErrorState message={loaded.error.message} onRetry={loaded.reload} />
        </>
      ) : null}
      {e && date && time && strip ? (
        <PullRefresh onRefresh={pullRefresh}>
        <article className="evpage">
          <section {...coverPress} className={`evhero evhero--${e.kind.toLowerCase()} evtone evtone-${eventTone(e.id)}${coverVideo ? ' evhero--video' : ''}${cover ? ' evhero--hold' : ''}`} aria-label={t('Capa do evento')}>
            {/* Fundo desfocado da capa: só aparece no computador (no celular fica display: none). */}
            {cover ? <img className="evhero__backdrop" src={cover} alt="" aria-hidden="true" referrerPolicy="no-referrer" /> : null}
            {cover ? <img className="evhero__img" data-hero={heroEventKey(e.id)} src={cover} alt="" referrerPolicy="no-referrer" onError={() => setCoverFailed(true)} /> : null}
            {coverVideo && playingCover ? <HeroVideo src={coverVideo} poster={cover} /> : null}
            {coverVideo && !playingCover ? (
              <span className="evhero__videohint" aria-hidden="true">
                ▶ {t('Segure para ver o vídeo')}
              </span>
            ) : null}
            <div className="evhero__shade" aria-hidden="true" />
            <button type="button" className="evhero__btn evhero__btn--back" onClick={goBack} aria-label={t('Voltar')}>
              <ChevronLeftIcon />
            </button>
            <button type="button" className="evhero__btn evhero__btn--share" onClick={() => setMenu(true)} aria-label={t('Mais opções do evento')} aria-haspopup="dialog">
              <MoreIcon />
            </button>
            <div className="evhero__body">
              <span className="evhero__badge" title={kindLabel(e.kind)}>
                <EventKindIcon kind={e.kind} />
                <span className="visually-hidden">{kindLabel(e.kind)}</span>
              </span>
              <div className="evhero__pills">
                {!dateTbd && !e.cancelled && e.startsAt && e.endsAt && isLiveNow(e.startsAt, e.endsAt) ? <LiveTag /> : null}
                {e.cancelled ? <span className="evhero__pill evhero__pill--cancelled">{t('Cancelado')}</span> : null}
                {postponed && !e.cancelled ? <span className="evhero__pill evhero__pill--postponed">{t('Adiado')}</span> : null}
                <span className="evhero__pill">{kindLabel(e.kind)}</span>
                {e.isFree ? <span className="evhero__pill">{t('Grátis')}</span> : null}
                {e.isPrivate ? (
                  <span className="evhero__pill evhero__pill--private">
                    <LockIcon /> {t('Evento privado')}
                  </span>
                ) : null}
              </div>
              <h1 className="evhero__title" ref={titleRef}>
                {titleParts.lead ? <span className="evhero__lead">{titleParts.lead}</span> : null}
                {titleParts.rest}
              </h1>
              {e.venue.name || e.venue.address ? (
              <p className="evhero__place">
                {e.venue.id ? (
                  <Link to={`/bares/${encodeURIComponent(e.venue.id)}`} className="evhero__placelink">
                    <LocationIcon />
                    <span className="evhero__placetext">{venueShort(e.venue)}</span>
                  </Link>
                ) : (
                  <span className="evhero__placelink evhero__placelink--plain">
                    <LocationIcon />
                    <span className="evhero__placetext">{venueShort(e.venue)}</span>
                  </span>
                )}
              </p>
              ) : null}
            </div>
          </section>
          <span ref={heroEnd} className="evhero__end" aria-hidden="true" />
          <div className={`evbar${heroGone ? ' evbar--on' : ''}`} aria-hidden={!heroGone} inert={!heroGone}>
            <button type="button" className="evbar__btn" onClick={goBack} aria-label={t('Voltar')}>
              <ChevronLeftIcon />
            </button>
            <span className="evbar__title">{e.title}</span>
            <button type="button" className="evbar__btn" onClick={() => setMenu(true)} aria-label={t('Mais opções do evento')} aria-haspopup="dialog">
              <MoreIcon />
            </button>
          </div>
          {viewingCover && cover ? (
            <PhotoViewer images={[{ id: `cover-${e.id}`, kind: 'UPLOAD', path: cover, photoAuthor: null }]} start={0} onClose={() => setViewingCover(false)} />
          ) : null}

          {/* No celular estes invólucros são transparentes (display: contents); no computador viram as colunas embaixo da capa:
              à esquerda quem organiza, grupo, abas e informações; à direita (presa ao rolar) números, presença, ações e quem vai. */}
          <div className="evpage__main">
          <div className="evpage__intro">

          {!visitor && (showStoryButton || storyGroups.length > 0) ? (
            <section className="homestories evflashes" aria-label={t('Flashes do evento')}>
              <ul className="homestories__list">
                {showStoryButton ? (
                  <li>
                    <button type="button" className="homestories__item" onClick={() => (canStory ? setCreatingStory(true) : e.isOwner ? setProblem(t('Esse evento já terminou: não dá mais para postar flash.')) : setStoryNeedsGoing(true))} aria-label={t('Criar flash neste evento')}>
                      <span className="evflashes__add">
                        <PlusIcon />
                      </span>
                      <span className="homestories__name">{t('Seu flash')}</span>
                    </button>
                  </li>
                ) : null}
                {storyGroups.map((group, index) => (
                  <li key={group.author.userId}>
                    <button type="button" className="homestories__item" onClick={() => setViewing({ groups: storyGroups, start: { group: index, item: 0 } })} aria-label={group.mine ? t('Ver o seu flash') : t('Ver o flash de {username}', { username: group.author.username })}>
                      <span className="homestories__ring">
                        <Avatar profile={group.author} size={60} />
                      </span>
                      <span className="homestories__name">{group.mine ? t('Você') : group.author.username}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {e.owner ? (
            (() => {
              const host = (
                <>
                  <Avatar profile={e.owner} size={44} />
                  <span className="evhost__text">
                    <span className="evhost__label">{t('Organizado por')}</span>
                    <strong className="evhost__name">{e.owner.displayName || e.owner.username}</strong>
                    {e.owner.displayName && e.owner.displayName !== e.owner.username ? <span className="evhost__user">@{e.owner.username}</span> : null}
                  </span>
                  <ChevronRightIcon />
                </>
              );
              // Sem conta o perfil não abre (só chega aqui evento de quem tem perfil público): pede para entrar.
              return visitor ? (
                <button type="button" className="evhost" onClick={() => askLogin(t('Entre para ver o perfil de quem organiza o evento.'))}>
                  {host}
                </button>
              ) : (
                <Link to={`/u/${encodeURIComponent(e.owner.username)}`} className="evhost">
                  {host}
                </Link>
              );
            })()
          ) : null}
          {/* Grupo de amigos onde o evento foi criado: só quem está no grupo vê (para os outros, mesmo com o evento público, ele não existe). */}
          {!visitor && e.originGroup ? (
            <Link to={`/conversas/${encodeURIComponent(e.originGroup.conversationId)}/grupo`} className="evhost evgroup">
              <span className="evgroup__icon" aria-hidden="true">
                <UsersIcon />
              </span>
              <span className="evhost__text">
                <span className="evhost__label">{t('Criado no grupo')}</span>
                <strong className="evhost__name">{e.originGroup.name || t('Abrir o grupo')}</strong>
              </span>
              <ChevronRightIcon />
            </Link>
          ) : null}
          {/* Grupo do evento: aparece só para quem está nele; quem criou o evento e ainda não tem grupo pode criar. */}
          {!visitor && e.group ? (
            <Link to={`/conversas/${encodeURIComponent(e.group.conversationId)}`} className="evhost evgroup">
              <span className="evgroup__icon" aria-hidden="true">
                <ChatIcon />
              </span>
              <span className="evhost__text">
                <span className="evhost__label">{t('Grupo do evento')}</span>
                <strong className="evhost__name">{e.group.name || t('Abrir o grupo')}</strong>
              </span>
              <ChevronRightIcon />
            </Link>
          ) : !visitor && e.canCreateGroup && !ended ? (
            <div className="evgroup__create">
              <Button full variant="secondary" loading={groupBusy} onClick={() => void createGroup()}>
                <ChatIcon /> {t('Criar grupo do evento')}
              </Button>
              <p className="evgo__hint">{t('Entram seus amigos que foram convidados ou confirmaram. Depois dá para adicionar mais gente pelo grupo.')}</p>
              {groupProblem ? <Notice tone="error">{groupProblem}</Notice> : null}
            </div>
          ) : null}
          {e.isPrivate && !e.isOwner ? <p className="evprivate"><LockIcon /> {t('Só quem recebeu o convite vê este evento.')}</p> : null}
          </div>

          <div className="evpage__side">
          <dl className="evstats">
            <div className="evstats__cell">
              <dt>{t('Confirmados')}</dt>
              <dd key={wentPulse ? `${wentPulse}-${e.confirmedCount}` : undefined} className={`evstats__main${wentPulse && e.going ? ' evstats__main--bump' : ''}`}>{e.confirmedCount}</dd>
              <dd className="evstats__sub">{e.confirmedCount === 1 ? t('pessoa') : t('pessoas')}</dd>
            </div>
            <div className="evstats__cell">
              <dt>{t('Data')}</dt>
              <dd className="evstats__main">{date.main}</dd>
              {date.sub ? <dd className="evstats__sub">{date.sub}</dd> : null}
            </div>
            <div className="evstats__cell">
              <dt>{t('Hora')}</dt>
              <dd className="evstats__main">{time.main}</dd>
              {time.sub ? <dd className="evstats__sub">{time.sub}</dd> : null}
              {e.entryUntil ? <dd className="evstats__sub evstats__entry">{t('entrada até {time}', { time: entryUntilTime(e.entryUntil) })}</dd> : null}
            </div>
          </dl>

          <section className="evgoing" aria-label={t('Presença')}>
            {e.cancelled ? (
              // Cancelado: a página continua no ar, mas ninguém confirma presença nem convida.
              <div className="evcancelled" role="status">
                <strong>{t('Evento cancelado')}</strong>
                <p>{e.isOwner ? t('Você cancelou este evento. Para desfazer, use o menu ⋯.') : t('Quem organiza cancelou este evento.')}</p>
              </div>
            ) : e.isOwner ? (
              ended ? (
                // Acabou: o dono ainda chama quem foi e não estava na lista (a pessoa recebe "Você foi?" e marca Eu fui).
                canInviteFriends ? (
                  <div className="evgo">
                    <Button full variant="secondary" onClick={() => setInvitingFriends(true)}>
                      <UsersIcon /> {t('Convidar quem foi')}
                    </Button>
                  </div>
                ) : null
              ) : (
                // Quem criou chama mais gente: o evento chega na conversa e a pessoa vira convidada (e vota na data, se houver votação).
                <div className="evgo">
                  <Button full onClick={() => (canInviteFriends ? setInvitingFriends(true) : setInviting(true))}>
                    <UsersIcon /> {t('Convidar')}
                  </Button>
                  {/* Evento sem data: abrir a votação (se ainda não tem) ou ir para ela, onde o lápis edita. */}
                  {e.startsAt === null ? (
                    <Button
                      full
                      variant="secondary"
                      onClick={() =>
                        navigate(e.datePollId ? `/planejar/${encodeURIComponent(e.datePollId)}` : `/planejar/evento/${encodeURIComponent(e.id)}?${new URLSearchParams({ titulo: e.title }).toString()}`)
                      }
                    >
                      <CalendarIcon /> {e.datePollId ? t('Ver e editar a votação') : t('Abrir a votação da data')}
                    </Button>
                  ) : null}
                </div>
              )
            ) : e.datePollId && !ended ? (
              // Convidado de um evento sem data: vota na data.
              <div className="evgo">
                <Button full onClick={() => navigate(`/planejar/${encodeURIComponent(e.datePollId ?? '')}`)}>
                  <CalendarIcon /> {t('Votar na data')}
                </Button>
              </div>
            ) : ended ? (
              <>
              <AttendedBlock event={e} ask={search.get('foi') === '1'} onChange={setFresh} onPhotos={() => photoInput.current?.click()} {...(visitor ? { onNeedLogin: () => askLogin(t('Entre para marcar que você foi.')) } : {})} />
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                multiple
                className="visually-hidden"
                tabIndex={-1}
                aria-label={t('Adicionar fotos')}
                onChange={(ev) => {
                  const files = Array.from(ev.target.files ?? []);
                  ev.target.value = '';
                  void uploadToAlbum(files);
                }}
              />
              </>
            ) : (
              <>
                {/* "Eu vou" e "Criar encontro" lado a lado quando os dois existem. Ao confirmar, o check se desenha e uma onda sai do botão. */}
                <div key={wentPulse} className={`evgo${wentPulse && e.going ? ' evgo--went' : ''}`}>
                  <Button full variant={e.going ? 'secondary' : 'primary'} loading={goBusy} onClick={() => toggleGoing()} aria-pressed={e.going}>
                    {e.going ? (
                      <>
                        <CheckIcon /> {t('Você vai')}
                      </>
                    ) : (
                      t('Eu vou')
                    )}
                  </Button>
                  {e.source === 'PLACE' && e.meetup ? (
                    <Button full variant="secondary" onClick={() => openMeetup(e.meetup!.conversationId)}>
                      {t('Ver encontro')}
                    </Button>
                  ) : e.source === 'PLACE' ? (
                    <Button full variant="secondary" onClick={() => (visitor ? askLogin(t('Entre para combinar um encontro com seus amigos.')) : setPlanning(true))}>
                      {MEETUP_ACTION_LABEL}
                    </Button>
                  ) : null}
                </div>
                {e.going ? <p className="evgo__hint">{t('Mudou de ideia? Toque em “Você vai” para cancelar.')}</p> : null}
                {e.going ? (
                  <p className="evgo__hint">
                    {e.goingOnProfile ? t('Aparece na aba Eventos do seu perfil.') : t('Fica na aba Participa do seu perfil, que só você vê.')}{' '}
                    <button type="button" className="linkbtn" onClick={() => void switchProfile()} disabled={goBusy}>
                      {e.goingOnProfile ? t('Tirar do perfil') : t('Mostrar no perfil')}
                    </button>
                  </p>
                ) : null}
                {e.myTag === 'DECLINED' ? (
                  <p className="evgo__hint">
                    {t('Você ocultou este evento do seu perfil.')}{' '}
                    <Link to="/configuracao/publicacoes-marcadas" className="linkbtn">
                      {t('Mostrar de volta em Publicações marcadas')}
                    </Link>
                  </p>
                ) : null}
                {choosing ? <GoingChoiceSheet {...(e.startsAt && e.endsAt ? { event: { id: e.id, startsAt: e.startsAt, endsAt: e.endsAt } } : {})} busy={goBusy} onChoose={(onProfile) => void confirmGoing(onProfile)} onClose={() => { setChoosing(false); storyAfterGoing.current = false; }} /> : null}
                {ungoingFlashes !== undefined ? <UngoingFlashSheet count={ungoingFlashes} busy={goBusy} onConfirm={() => void toggleGoing(true)} onClose={() => setUngoingFlashes(undefined)} /> : null}
              </>
            )}
            {/* Admin do evento: convida gente (também em evento privado) e edita pelo menu ⋯. */}
            {e.isAdmin && !ended ? (
              <>
                <div className="evgo">
                  <Button full variant="secondary" onClick={() => setInvitingFriends(true)}>
                    <UsersIcon /> {t('Convidar')}
                  </Button>
                </div>
                <p className="evgo__hint">
                  {t('Você é admin deste evento: pode convidar pessoas e editar o evento.')}{' '}
                  <button type="button" className="linkbtn" disabled={adminBusy !== undefined} onClick={() => void setAdmin(meId ?? '', false)}>
                    {t('Deixar de ser admin')}
                  </button>
                </p>
              </>
            ) : null}
            {/* Quem vai (ou criou) escolhe os lembretes só deste evento; sem mexer, vale a escolha de Configuração > Notificações. */}
            {!visitor && e.going && !ended && e.startsAt !== null && !dateTbd ? (
              <p className="evgo__hint">
                {t('Você recebe lembretes antes de começar.')}{' '}
                <button type="button" className="linkbtn" onClick={() => setEditingReminders(true)}>
                  {t('Mudar lembretes')}
                </button>
              </p>
            ) : null}
            {editingReminders ? <EventReminderSheet eventId={e.id} onClose={() => setEditingReminders(false)} /> : null}
            {askLeaveGroup && e.group ? (
              <div className="evinvites__ask" role="group" aria-label={t('Sair também do grupo do evento?')}>
                <p>{t('Sair também do grupo “{name}”? Você sai da votação da data junto.', { name: e.group.name })}</p>
                <div className="evinvites__askbtns">
                  <Button small variant="danger" loading={goBusy} onClick={() => void leaveEventGroup()}>
                    {t('Sair do grupo')}
                  </Button>
                  <Button small variant="quiet" disabled={goBusy} onClick={() => setAskLeaveGroup(false)}>
                    {t('Ficar no grupo')}
                  </Button>
                </div>
              </div>
            ) : null}
            {problem ? <Notice tone="error">{problem}</Notice> : null}
            {e.ticketUrl && !ended ? (
              <div className="evticket">
                <a className="btn btn--secondary btn--full evticket__link" href={e.ticketUrl} target="_blank" rel="noopener noreferrer nofollow sponsored" onClick={() => { if (e.source === 'PLACE') trackTicketClick(e.id); }}>
                  <TicketIcon />
                  {t('Comprar ingresso')}
                </a>
                <p className="evticket__note">{t('Abre {host}. A venda é feita lá: o AskouT não cobra nem entrega o ingresso.', { host: ticketHost(e.ticketUrl) || t('o site de venda') })}</p>
              </div>
            ) : null}
          </section>

          <nav className="quickacts" aria-label={t('Ações rápidas do evento')}>
            {e.venue.lat !== null && e.venue.lng !== null ? (
              <OpenInMaps className="quickacts__btn" mode="route" lat={e.venue.lat} lng={e.venue.lng} label={e.venue.name}>
                <span className="quickacts__icon" aria-hidden="true"><RouteIcon /></span>
                <span className="quickacts__label">{t('Rota')}</span>
              </OpenInMaps>
            ) : null}
            {e.venue.name || e.venue.address || e.venue.lat !== null ? (
              <OpenInMaps className="quickacts__btn" lat={e.venue.lat} lng={e.venue.lng} label={e.venue.name} address={e.venue.address}>
                <span className="quickacts__icon" aria-hidden="true"><MapIcon /></span>
                <span className="quickacts__label">{t('Mapa')}</span>
              </OpenInMaps>
            ) : null}
            <button type="button" className="quickacts__btn" onClick={addToAgenda}>
              <span className="quickacts__icon" aria-hidden="true"><CalendarPlusIcon /></span>
              <span className="quickacts__label">{t('Agenda')}</span>
            </button>
            {visitor ? (
              <button type="button" className="quickacts__btn" aria-label={t('Publicar sobre o evento')} onClick={() => askLogin(t('Entre para publicar fotos e comentários sobre o evento.'))}>
                <span className="quickacts__icon" aria-hidden="true"><PlusIcon /></span>
                <span className="quickacts__label">{t('Publicar')}</span>
              </button>
            ) : (
              <Link to={`/criar?tipo=post&evento=${encodeURIComponent(e.id)}&eventoNome=${encodeURIComponent(e.title)}`} className="quickacts__btn" aria-label={t('Publicar sobre o evento')}>
                <span className="quickacts__icon" aria-hidden="true"><PlusIcon /></span>
                <span className="quickacts__label">{t('Publicar')}</span>
              </Link>
            )}
            <button type="button" className="quickacts__btn" onClick={() => (visitor ? askLogin(t('Entre para mandar o evento para seus amigos.')) : setSharing(true))}>
              <span className="quickacts__icon" aria-hidden="true"><ShareIcon /></span>
              <span className="quickacts__label">{t('Compartilhar')}</span>
            </button>
          </nav>
          {calMessage ? <Notice tone="error">{calMessage}</Notice> : null}

          {visitor ? null : e.confirmedCount > 0 ? (
            <section className="evwho" aria-label={ended ? t('Confirmados') : t('Quem vai')}>
              <h2 className="evwho__title">
                {ended ? t('Confirmados') : t('Quem vai')} <span className="evwho__count">{e.confirmedCount}</span>
              </h2>
              {(() => {
                const faces = strip.shown.slice(0, WHO_STACK);
                const rest = e.confirmedCount - faces.length;
                return (
                  <button type="button" className="evwho__stack" onClick={() => setWhoOpen(true)} aria-label={t('Ver as {n} pessoas que vão', { n: e.confirmedCount })}>
                    <span className="evwho__faces" aria-hidden="true">
                      {faces.map((p) => (
                        <Avatar key={p.userId} profile={p} size={40} />
                      ))}
                      {rest > 0 ? <span className="evwho__rest">+{rest}</span> : null}
                    </span>
                    <span className="evwho__see">{t('Ver todos')}</span>
                  </button>
                );
              })()}
            </section>
          ) : !ended ? (
            <p className="evwho__empty">{e.isOwner ? t('Ninguém confirmou ainda.') : t('Ninguém confirmou ainda. Seja o primeiro.')}</p>
          ) : null}
          {inviteNote ? <Notice tone="ok">{inviteNote}</Notice> : null}
          {!visitor && e.source === 'USER' && (!ended || e.lateJoin === true) ? (
            <PendingInvites
              invites={pendingInvites.data}
              eventId={e.id}
              {...(e.isOwner && e.group ? { groupId: e.group.conversationId } : {})}
              {...(e.isOwner && e.owner ? { ownerId: e.owner.userId } : {})}
              onCancelled={() => {
                setInviteNote(undefined);
                pendingInvites.reload();
              }}
            />
          ) : null}

          {whoOpen ? (
            <Sheet title={ended ? t('Confirmados ({n})', { n: e.confirmedCount }) : t('Quem vai ({n})', { n: e.confirmedCount })} onClose={() => { setWhoOpen(false); setAdminProblem(undefined); }}>
              {e.isOwner && e.source === 'USER' && !ended ? <p className="muted evwho__adminhint">{t('Admins convidam pessoas (também em evento privado) e editam o evento. Você continua sendo o dono.')}</p> : null}
              {adminProblem ? <Notice tone="error">{adminProblem}</Notice> : null}
              <ul className="evwho__list">
                {e.attendees.map((p) => {
                  const isOwnerRow = p.userId === e.owner?.userId;
                  const isAdminRow = adminIds.has(p.userId);
                  return (
                    <li key={p.userId} className="evwho__item">
                      <Avatar profile={p} size={44} />
                      <Link to={`/u/${encodeURIComponent(p.username)}`} className="evwho__who" onClick={() => setWhoOpen(false)}>
                        <strong>{p.displayName}</strong>
                        <span>{isOwnerRow ? t('@{user} · organiza', { user: p.username }) : isAdminRow ? t('@{user} · admin', { user: p.username }) : `@${p.username}`}</span>
                      </Link>
                      {e.isOwner && e.source === 'USER' && !isOwnerRow ? (
                        <Button small variant={isAdminRow ? 'quiet' : 'secondary'} loading={adminBusy === p.userId} disabled={adminBusy !== undefined && adminBusy !== p.userId} onClick={() => void setAdmin(p.userId, !isAdminRow)}>
                          {isAdminRow ? t('Tirar admin') : t('Tornar admin')}
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {e.confirmedCount > e.attendees.length ? <p className="muted evwho__more">{e.confirmedCount - e.attendees.length === 1 ? t('e mais 1 pessoa') : t('e mais {n} pessoas', { n: e.confirmedCount - e.attendees.length })}</p> : null}
              {canInviteFriends ? (
                <div className="evwho__invite">
                  <Button full variant="secondary" onClick={() => { setWhoOpen(false); setInvitingFriends(true); }}>
                    <PlusIcon /> {t('Convidar mais pessoas')}
                  </Button>
                </div>
              ) : null}
            </Sheet>
          ) : null}
          {invitingFriends ? (
            <EventInviteSheet
              eventId={e.id}
              {...(e.isOwner && e.group ? { groupId: e.group.conversationId } : {})}
              onInvite={(n, cancelled) => {
                setInvitingFriends(false);
                const invitedText = n === 0 ? undefined : n === 1 ? t('1 pessoa convidada.') : t('{n} pessoas convidadas.', { n });
                const cancelledText = cancelled === 0 ? undefined : cancelled === 1 ? t('1 convite cancelado.') : t('{n} convites cancelados.', { n: cancelled });
                setInviteNote([invitedText, cancelledText].filter(Boolean).join(' ') || t('Essas pessoas já estavam convidadas.'));
                loaded.reload();
                pendingInvites.reload();
              }}
              onClose={() => setInvitingFriends(false)}
            />
          ) : null}

          </div>

          <div className="evpage__body">
          {e.source === 'PLACE' && !visitor ? <GuestListCard eventId={e.id} ended={ended} /> : null}
          {/* Lista de compras e divisão: só em evento de pessoa, para quem está no grupo do evento. */}
          {e.source === 'USER' && !visitor ? <EventShoppingCard eventId={e.id} ended={ended} /> : null}
          {/* Lugares bons para todos: sugestões que atendem a localização de quem vai (só quem participa, antes de acabar). */}
          {e.source === 'USER' && !visitor && !ended && (e.going || e.isOwner) ? (
            <Link to={`/eventos/${encodeURIComponent(e.id)}/lugares`} className="evplaces-entry">
              <span className="evplaces-entry__icon" aria-hidden="true"><LocationIcon /></span>
              <span className="evplaces-entry__text">
                <strong>{t('Lugares bons para todos')}</strong>
                <span className="muted">{t('Sugestões que ficam bem para a localização de quem vai, com filtro de vibe e tipo de rolê.')}</span>
              </span>
              <ChevronRightIcon />
            </Link>
          ) : null}

          {visitor ? null : (
          <div ref={tabsRef} className="segtabs segtabs--fill evtabs" role="tablist" aria-label={t('Seções do evento')}>
            <button type="button" role="tab" aria-selected={tab === 'info'} className="segtabs__tab" onClick={() => setTab('info')}>
              {t('Informações')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'feed'} className="segtabs__tab" onClick={() => setTab('feed')}>
              {t('Publicações')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'album'} className="segtabs__tab" onClick={() => setTab('album')}>
              {t('Álbum')}
            </button>
          </div>
          )}

          <div className="evtabs__panel" {...swipeTabs}>
          {!visitor && (tab === 'album' || seen.album) ? (
            <div hidden={tab !== 'album'}>
              <EventAlbumTab key={`${String(e.going)}-${albumKey}`} eventId={e.id} />
              {albumUpload ? <AlbumVisibilitySheet count={albumUpload.files.length} limit={albumUpload.album.limit} groups={albumUpload.album.groups ?? []} photosCanBePublic={albumUpload.album.photosCanBePublic === true} onClose={() => setAlbumUpload(undefined)} onPick={(choice) => void sendToAlbum(albumUpload.files, albumUpload.album, choice)} /> : null}
            </div>
          ) : null}
          {!visitor && (tab === 'feed' || seen.feed) ? (
            <div hidden={tab !== 'feed'}>
              <Feed key={feedKey} where="events" targetId={e.id} openPostId={search.get('post')} openPending={search.get('pendentes') === '1'} onSettings={setFeedSettings} />
            </div>
          ) : null}
          {(tab === 'album' || tab === 'feed') && !visitor ? null : (
            <section className="evinfo" aria-label={t('Informações do evento')}>
              {e.description ? (
                <div className="evinfo__block">
                  <h2 className="evinfo__title">{t('Sobre')}</h2>
                  <p className={`eventpage__text evinfo__about${aboutOpen ? '' : ' evinfo__about--clamp'}`}>{e.description}</p>
                  {e.description.length > ABOUT_CLAMP_CHARS || e.description.split('\n').length > 4 ? (
                    <button type="button" className="evinfo__more" onClick={() => setAboutOpen((v) => !v)} aria-expanded={aboutOpen}>
                      {aboutOpen ? t('Ver menos') : t('Ver mais')}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className="evinfo__block evinfo__row">
                <span className="evinfo__icon" aria-hidden="true"><CalendarIcon /></span>
                <div className="evinfo__main">
                  <h2 className="evinfo__title">{t('Quando')}</h2>
                  {dateTbd ? (
                    <>
                      <p className="evinfo__strong">{t('Adiado: nova data a definir')}</p>
                      <p className="evinfo__sub evinfo__old">{t('Data anterior: {date}', { date: eventLongDate(e.startsAt, e.endsAt) })}</p>
                    </>
                  ) : (
                    <>
                      {postponed ? <p className="evinfo__postponed">{t('Adiado para')}</p> : null}
                      <p className="evinfo__strong">{eventLongDate(e.startsAt, e.endsAt)}</p>
                      <p className="evinfo__sub">
                        {time.main}
                        {time.sub ? ` ${time.sub}` : ''}
                      </p>
                      {postponed && e.postponedFrom && e.postponedFrom !== e.startsAt ? <p className="evinfo__sub evinfo__old">{t('Data anterior: {date}', { date: eventLongDate(e.postponedFrom, null) })}</p> : null}
                      <button type="button" className="evinfo__more" onClick={addToAgenda}>
                        {t('Adicionar à agenda')}
                      </button>
                    </>
                  )}
                </div>
              </div>
              {!visitor && !dateTbd && !ended && !e.cancelled && e.startsAt && (e.venue.name || e.venue.address || e.venue.lat !== null) ? <EventWeatherCard eventId={e.id} /> : null}
              {e.venue.name || e.venue.address ? (
                <div className="evinfo__block evwhere">
                <div className="evinfo__row evwhere__head">
                  <span className="evinfo__icon" aria-hidden="true"><LocationIcon /></span>
                  <div className="evinfo__main">
                    <h2 className="evinfo__title">{t('Onde')}</h2>
                    {e.venue.name ? (
                      e.venue.id ? (
                        <Link to={`/bares/${encodeURIComponent(e.venue.id)}`} className="evinfo__strong evinfo__link">
                          {e.venue.name}
                        </Link>
                      ) : (
                        <p className="evinfo__strong">{e.venue.name}</p>
                      )
                    ) : null}
                    {e.venue.address ? <p className="evinfo__sub">{e.venue.address}</p> : null}
                    {e.distanceM !== null && !visitor ? <p className="evinfo__sub">{t('a {distance} de você', { distance: formatDistance(e.distanceM) })}</p> : null}
                    {e.venue.lat === null || e.venue.lng === null ? (
                      // Sem coordenadas não há mapa embaixo: o botão segue para abrir pelo endereço.
                      <OpenInMaps className="evinfo__more" lat={e.venue.lat} lng={e.venue.lng} label={e.venue.name} address={e.venue.address}>
                        {t('Abrir no mapa')}
                      </OpenInMaps>
                    ) : null}
                    {e.venue.id && !visitor ? <VenueDetailsLink venueId={e.venue.id} venueName={e.venue.name ?? ''} /> : null}
                    {e.venue.id && !visitor && !dateTbd && e.startsAt && e.endsAt && isLiveNow(e.startsAt, e.endsAt) ? (
                      <div className="evinfo__checkin"><CheckinButton variant="secondary" /></div>
                    ) : null}
                  </div>
                </div>
                {e.venue.lat !== null && e.venue.lng !== null ? (
                  // Mapa já aberto com o pin do local; tocar nele abre o mesmo "Abrir no mapa" (Google Maps, Waze…).
                  <OpenInMaps className="evwhere__map" lat={e.venue.lat} lng={e.venue.lng} label={e.venue.name} address={e.venue.address}>
                    <Suspense fallback={<div className="minimap evwhere__canvas" aria-hidden="true" />}>
                      <MiniPlaceMap lat={e.venue.lat} lng={e.venue.lng} name={e.venue.name || e.venue.address || t('Local do evento')} pin="drop" zoom={16} className="evwhere__canvas" />
                    </Suspense>
                  </OpenInMaps>
                ) : null}
                </div>
              ) : null}
              {e.extras && e.extras.length > 0 ? (
                <div className="evinfo__block">
                  <h2 className="evinfo__title">{t('Detalhes')}</h2>
                  <EventExtrasList extras={e.extras} />
                </div>
              ) : null}
              {e.playlist ? (
                <div className="evinfo__block">
                  <h2 className="evinfo__title">{t('Playlist')}</h2>
                  <EventPlaylistPlayer playlist={e.playlist} />
                </div>
              ) : null}
              {e.tags.length > 0 || e.sample ? (
                <ul className="tagchips">
                  {e.sample ? (
                    <li>
                      <SampleBadge />
                    </li>
                  ) : null}
                  {e.tags.map((tag) => (
                    <li key={tag}>
                      <button type="button" className="fchip" onClick={() => navigate(`/explorar?q=${encodeURIComponent(`#${tag}`)}`)}>
                        #{tag}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {e.source === 'PLACE' && !ended && e.isOwner ? (
                <div className="evactions">
                  {e.meetup ? (
                    <Button full variant="secondary" onClick={() => openMeetup(e.meetup!.conversationId)}>
                      {t('Ver encontro')}
                    </Button>
                  ) : (
                    <Button full variant="secondary" onClick={() => setPlanning(true)}>
                      {MEETUP_ACTION_LABEL}
                    </Button>
                  )}
                </div>
              ) : null}
              {e.source === 'PLACE' && !ended && !visitor ? <CloakroomCard eventId={e.id} /> : null}
              {ended && !visitor ? <WhoWasThereSection eventId={e.id} /> : null}
              {visitor ? null : (
              <button type="button" className="evinfo__block evinfo__feedlink" onClick={() => showTab('feed')}>
                <span className="evinfo__title">{t('Publicações')}</span>
                <span className="muted">{feedSettings ? policyNote(feedSettings) : t('Avisos, fotos e comentários de quem vai.')}</span>
                <span className="evinfo__more">{t('Ver publicações')}</span>
              </button>
              )}
            </section>
          )}
          </div>
          </div>
          </div>
        </article>
        </PullRefresh>
      ) : null}
      {inviting && e ? (
        <ShareEventSheet
          eventId={e.id}
          source={e.source}
          title={e.title}
          posted={isPosted}
          onPostedChange={setPosted}
          profile={e.source === 'PLACE' ? 'toggle' : e.isPrivate ? 'private' : 'owner'}
          outside={!e.isPrivate}
          sheetTitle={t('Convidar pessoas')}
          invite
          onClose={() => {
            setInviting(false);
            pendingInvites.reload();
          }}
        />
      ) : null}
      {sharing && e ? (
        <ShareEventSheet
          eventId={e.id}
          source={e.source}
          title={e.title}
          posted={isPosted}
          onPostedChange={setPosted}
          profile={e.source === 'PLACE' ? 'toggle' : e.isPrivate ? 'private' : e.isOwner ? 'owner' : 'toggle'}
          outside={!e.isPrivate}
          onClose={() => {
            setSharing(false);
            pendingInvites.reload();
          }}
        />
      ) : null}
      {menu && e ? (
        <EventMenuSheet
          page={e}
          onShare={() => { setMenu(false); if (visitor) askLogin(t('Entre para mandar o evento para seus amigos.')); else setSharing(true); }}
          onEdit={(post) => { setMenu(false); setEditing(post); }}
          onChanged={() => loaded.reload()}
          onDeleted={() => { setMenu(false); showSuccessToast(t('Evento excluído.')); goBack(); }}
          onClose={() => setMenu(false)}
        />
      ) : null}
      {editing ? (
        <EditPostSheet
          post={editing}
          eventOnly
          onClose={() => setEditing(undefined)}
          onSaved={(_post, newCover) => {
            setEditing(undefined);
            setCoverFailed(false);
            loaded.reload();
            if (newCover) void offerCoverToAlbum(newCover);
          }}
        />
      ) : null}
      {coverForAlbum ? (
        <Sheet title={t('Colocar a capa no álbum?')} onClose={() => setCoverForAlbum(undefined)}>
          <p>{t('A nova capa também pode ficar no álbum do evento, junto com as fotos de quem foi.')}</p>
          <div className="stack">
            <Button
              full
              onClick={() => {
                const file = coverForAlbum;
                setCoverForAlbum(undefined);
                void uploadToAlbum([file]);
              }}
            >
              {t('Colocar no álbum')}
            </Button>
            <Button full variant="secondary" onClick={() => setCoverForAlbum(undefined)}>
              {t('Agora não')}
            </Button>
          </div>
        </Sheet>
      ) : null}
      {storyNeedsGoing && e ? (
        <Sheet title={t('Só quem vai pode postar')} onClose={() => setStoryNeedsGoing(false)}>
          <p>{t('Os flashes deste evento são de quem vai. Marque que você vai para postar o seu.')}</p>
          <Button
            full
            onClick={() => {
              setStoryNeedsGoing(false);
              storyAfterGoing.current = true;
              void toggleGoing();
            }}
          >
            {t('Eu vou')}
          </Button>
        </Sheet>
      ) : null}
      {creatingStory && e ? (
        <StoryCreator
          eventId={e.id}
          onClose={() => setCreatingStory(false)}
          onCreated={() => {
            setCreatingStory(false);
            setStoriesKey((k) => k + 1);
            loaded.reload();
          }}
        />
      ) : null}
      {viewing && e ? (
        <StoryViewer
          eventId={e.id}
          groups={viewing.groups}
          start={viewing.start}
          onClose={() => setViewing(undefined)}
          onChanged={() => {
            setViewing(undefined);
            setStoriesKey((k) => k + 1);
            loaded.reload();
          }}
        />
      ) : null}
      {planning && e ? <CreateMeetupSheet event={{ id: e.id, title: e.title }} onClose={() => setPlanning(false)} /> : null}
    </>
  );
}

/**
 * Evento que já acabou: quem tinha confirmado responde se foi. "Fui" chama para pôr fotos e vídeos no álbum; "Não fui"
 * lamenta e pergunta se tira o evento do perfil (vai para a lista "Não fui", onde dá para voltar para "Eu fui").
 * `ask`: veio do aviso do dia seguinte, a pergunta aparece aberta.
 */
function AttendedBlock({ event, ask, onChange, onPhotos, onNeedLogin }: { event: EventPage; ask: boolean; onChange: (next: EventPage) => void; onPhotos: () => void; onNeedLogin?: () => void }) {
  // Quem não tinha marcado Eu vou (convidado depois, ou recebeu o evento) também pode dizer que foi.
  const canSayWent = !event.isOwner && !event.going && event.lateJoin === true;
  const [step, setStep] = useState<'ask' | 'went' | 'sorry' | 'idle'>(ask && !event.isOwner && !onNeedLogin && (event.going || (canSayWent && !event.missed)) ? 'ask' : 'idle');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const others = Math.max(0, event.confirmedCount - 1);

  async function answer(went: boolean) {
    if (onNeedLogin) {
      onNeedLogin();
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      onChange(await api.eventAttended(event.id, went));
      setStep(went ? 'went' : 'idle');
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  const error = problem ? <Notice tone="error">{problem}</Notice> : null;
  if (step === 'ask') {
    return (
      <div className="evattend">
        <p className="evattend__q">{t('Você foi?')}</p>
        <div className="evgo">
          <Button full loading={busy} onClick={() => (event.going ? setStep('went') : void answer(true))}>{t('Fui')}</Button>
          <Button full variant="secondary" disabled={busy} onClick={() => (event.going ? setStep('sorry') : setStep('idle'))}>{t('Não fui')}</Button>
        </div>
        {error}
      </div>
    );
  }
  if (step === 'went') {
    return (
      <div className="evattend">
        <p className="evattend__q">{t('Que bom! 🎉')}</p>
        <p className="muted">{others > 0 ? t('Tirou fotos? Coloque no álbum para os amigos que foram verem.') : t('Tirou fotos? Guarde no álbum do evento de lembrança.')}</p>
        <div className="evgo">
          <Button full onClick={onPhotos}>{t('Adicionar fotos')}</Button>
        </div>
      </div>
    );
  }
  if (step === 'sorry') {
    return (
      <div className="evattend">
        <p className="evattend__q">{t('Que pena! Fica para a próxima 💜')}</p>
        <p className="muted">{t('Quer tirar este evento dos eventos que você foi, no seu perfil? Dá para mudar depois.')}</p>
        <div className="evgo">
          <Button full loading={busy} onClick={() => void answer(false)}>{t('Tirar do perfil')}</Button>
          <Button full variant="secondary" disabled={busy} onClick={() => setStep('idle')}>{t('Deixar como está')}</Button>
        </div>
        {error}
      </div>
    );
  }
  return (
    <>
      <p className="evgoing__ended">
        {t('Esse evento já terminou.')}{' '}
        {event.going ? (
          <>
            {t('Você foi.')}{' '}
            <button type="button" className="linkbtn" onClick={() => setStep('sorry')}>{t('Não fui')}</button>
          </>
        ) : event.missed ? (
          <>
            {t('Você disse que não foi.')}{' '}
            <button type="button" className="linkbtn" disabled={busy} onClick={() => void answer(true)}>{t('Eu fui')}</button>
          </>
        ) : null}
      </p>
      {canSayWent && !event.missed ? (
        <div className="evgo">
          <Button full loading={busy} onClick={() => void answer(true)}>{t('Eu fui')}</Button>
        </div>
      ) : null}
      {error}
    </>
  );
}
