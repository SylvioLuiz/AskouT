import { lazyWithReload } from '../lib/chunk-reload.ts';
import { haptic } from '../lib/haptics.ts';
import { Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BellIcon, BoltIcon, ChatIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, ClockIcon, HelpIcon, InfoIcon, LocationIcon, LockIcon, MapIcon, PlusIcon, RefreshIcon, RouteIcon, UserPlusIcon, UsersIcon, XIcon } from '../components/icons.tsx';
import { InviteFocusCard, NowFace, joinNames, useTick } from '../components/now-invite.tsx';
import type { NowPin } from '../components/now-map.tsx';
import { useUser } from '../auth.tsx';
import { Sheet } from '../components/agenda.tsx';
import { RingLoader } from '../components/ring-loader.tsx';
import { nowRadiusKm } from '../lib/now-radius.ts';
import { recentNowFix, rememberNowFix } from '../lib/now-fix.ts';
import { ChatButton } from '../components/chat-button.tsx';
import { InviteSheet } from '../components/invite.tsx';
import { NowListsSheet } from '../components/now-lists.tsx';
import { Avatar, Button, Confirm, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, Loading, Notice, PageHead, PageHeadSkeleton } from '../components/ui.tsx';
import { OfferBanner } from '../components/offer-banner.tsx';
import { api, apiBaseUrl, session } from '../client.ts';
import { backgroundLocationBridge, backgroundProblem, locationPermissionBridge, ownArrivalStep, shouldSendFix, type BackgroundProblem } from '../lib/background-arrival.ts';
import { arrivalTag, reopenClosedArrivals } from '../lib/live-arrival.ts';
import { nativePushBridge } from '../lib/push.ts';
import { useAsync, usePolling, useTitle } from '../hooks.ts';
import {
  announceFlashChange,
  distanceMeters,
  FLASH_CHANGED_EVENT,
  formatClock,
  FLASH_DEFAULT_MINUTES,
  formatFlashDuration,
  FLASH_NOTE_MAX,
  flashNoteProblem,
  flashRemainingShare,
  formatAge,
  formatApprox,
  formatDistance,
  formatKm,
  formatRemaining,
  geolocationMessage,
  minutesLeft,
} from '../lib/flash.ts';
import { initials } from '../lib/avatar.ts';
import { toApiError } from '../lib/errors.ts';
import { firstTime } from '../lib/celebrate.ts';
import { FLASH_PRIVACY_POINTS, flashNoticeSeen, markFlashNoticeSeen, safeStorage } from '../lib/hints.ts';
import type { PlacePin, RouteLine } from '../components/match-map.tsx';
import { MatchDestination, MatchPlaces } from '../components/match-destination.tsx';
import { placeCard, RadiusChips, ReplaceConfirm, useMorePlaces } from '../components/suggestions.tsx';
import { LiveBadge, MeetupSteps } from '../components/meetup-status.tsx';
import { MatchPlaceSearch } from '../components/match-place-search.tsx';
import { MAX_PLACES_ON_MAP, formatTravel, meetupStep, placeName, sortByFairness, suggestedFirst, type OpenSuggestion } from '../lib/flash.ts';
import { toCard } from '../lib/chat.ts';
import type { AvailableFriend, AvailableOrder, ExplorePlace, FlashInvite, FlashMatch, PublicProfile, SuggestionCard } from '../lib/types.ts';
import { Link, navigate, useSearch } from '../router.tsx';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { NowSkeleton } from '../components/skeletons.tsx';
import { OpenInMaps } from '../components/open-in-maps.tsx';
import { useRouteMode } from '../lib/route-mode.ts';
import { MeetAtCard, meetClock, minutesUntil } from '../components/meet-at.tsx';
import { MeetGroupCard, isGroupMatch, meetTitle } from '../components/meet-group.tsx';
import { useOnline } from '../components/online-presence.tsx';
import { showToast } from '../lib/toast.ts';

const POLL_MS = 10_000;
/** Durações oferecidas ao ligar o Flash (a API aceita de 5 min a 3 h). */
const DURATIONS: readonly { minutes: number; value: string; unit: string; label: string }[] = [
  { minutes: 30, value: '30', unit: 'min', label: t('30 minutos') },
  { minutes: 60, value: '1', unit: 'hora', label: t('1 hora') },
  { minutes: 120, value: '2', unit: 'horas', label: t('2 horas') },
  { minutes: 180, value: '3', unit: 'horas', label: t('3 horas') },
];

// O mapa (MapLibre) é pesado: só é baixado quando alguém abre um encontro.
const MatchMap = lazyWithReload(() => import('../components/match-map.tsx'));
const NowMap = lazyWithReload(() => import('../components/now-map.tsx'));

const ORDER_KEY = 'askout.now.order';
const NOW_CARD_KEY = 'askout.now.card-open';
const NOW_MAP_KEY = 'askout.now.friends-map-open';

/** Posição do aparelho para ordenar "mais perto". Se a pessoa negar ou demorar, o NOW liga sem ela. */
function approxPosition(): Promise<{ lat: number; lng: number } | undefined> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), 6000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        window.clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        window.clearTimeout(timer);
        resolve(undefined);
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 10 * 60_000 },
    );
  });
}

function savedOrder(): AvailableOrder | undefined {
  try {
    const v = safeStorage()?.getItem(ORDER_KEY);
    return v === 'near' || v === 'interaction' ? v : undefined;
  } catch {
    return undefined;
  }
}

type Feedback = { tone: 'ok' | 'error'; text: string } | undefined;

// ---------- Trava de idade ----------

// ---------- Tela do Flash ----------

export function FlashScreen() {
  useTitle(t('NOW'));
  return <FlashContent />;
}

function FlashContent() {
  const user = useUser();
  const status = useAsync(() => api.flashStatus(), []);
  const active = status.data?.active === true;
  const [order, setOrder] = useState<AvailableOrder | undefined>(savedOrder);
  const [listMeta, setListMeta] = useState<{ order: AvailableOrder; nearAvailable: boolean } | undefined>();
  const available = useAsync(
    () =>
      // Mesmo com o seu NOW desligado dá para ver quem está livre (sem distância): ajuda a decidir se vale ligar.
      api.flashAvailable(order).then((r) => {
        setListMeta({ order: r.order, nearAvailable: r.nearAvailable });
        return r.items;
      }),
    [active, order],
  );
  function chooseOrder(next: AvailableOrder) {
    setOrder(next);
    try {
      safeStorage()?.setItem(ORDER_KEY, next);
    } catch {
      // sem armazenamento: a escolha vale só nesta visita
    }
  }
  const invites = useAsync(() => api.flashInvites(), []);

  // Encontros aceitos: a posição exata de quem aceitou sair com você (só dessas pessoas).
  const matchIds = (invites.data?.matches ?? []).map((m) => m.id);
  const matchKey = matchIds.join(',');
  const matchViews = useAsync(
    // Encontro aceito continua mesmo depois que o NOW acaba: a posição segue até o encontro acabar.
    () => (matchIds.length > 0 ? Promise.all(matchIds.map((id) => api.flashMatch(id).catch(() => undefined))).then((r) => r.filter((m): m is FlashMatch => m !== undefined)) : Promise.resolve([] as FlashMatch[])),
    [matchKey],
  );
  useReopenLiveArrival(matchViews.data);
  // Encontros em que o amigo deixou você acompanhar a chegada dele (botão "Mostrar a chegada" na lista).
  const following = new Set((matchViews.data ?? []).filter((m) => m.themArrival).map((m) => m.inviteId));
  const share = useShareLocation(
    matchIds,
    () => {
      invites.reload();
      matchViews.reload();
    },
    // Ligou o NOW (ou tem encontro em andamento), a localização já liga. A posição exata só vai para quem você
    // aprovou (convite aceito), e continua depois que o NOW acaba até o encontro terminar.
    active || matchIds.length > 0,
  );

  const [minutes, setMinutes] = useState(FLASH_DEFAULT_MINUTES);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | undefined>();
  const [infoOpen, setInfoOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  // Aviso de "NOW ativado". `offerNote`: ligou sem recado, então o aviso pergunta se quer pôr um (e espera a resposta).
  const [started, setStarted] = useState<{ text: string; offerNote: boolean } | undefined>();
  const [mapFriend, setMapFriend] = useState<string | undefined>();
  // Mapa da página: aberto (grande) ou encolhido. Sem escolha da pessoa, abre grande quando há amigo no mapa.
  const [mapExpanded, setMapExpanded] = useState<boolean | undefined>();
  const mapRef = useRef<HTMLElement>(null);
  const [inviting, setInviting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [listsOpen, setListsOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  // Com encontro em andamento, o seu NOW vira uma barra fina embaixo dele; quem quiser abre o cartão (e a escolha fica).
  const [nowCardOpen, setNowCardOpen] = useState(() => safeStorage()?.getItem(NOW_CARD_KEY) === '1');
  function toggleNowCard() {
    const next = !nowCardOpen;
    setNowCardOpen(next);
    try {
      safeStorage()?.setItem(NOW_CARD_KEY, next ? '1' : '0');
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  // Com encontro em andamento, o mapa de você e os amigos também vira uma barra fina (o encontro já tem o mapa dele),
  // para não ficarem dois mapas na tela; quem quiser abre (e a escolha fica).
  const [friendsMapOpen, setFriendsMapOpen] = useState(() => safeStorage()?.getItem(NOW_MAP_KEY) === '1');
  function openFriendsMap(next: boolean) {
    setFriendsMapOpen(next);
    try {
      safeStorage()?.setItem(NOW_MAP_KEY, next ? '1' : '0');
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  }
  // Convites em foco: o resto da tela fica esmaecido até responder ou tocar fora.
  const [unfocused, setUnfocused] = useState<string>('');
  // Quando o foco começa (convite novo, ou o mapa fechou com convite esperando), a tela rola até o convite:
  // com a página rolada para baixo, só se veria a tela esmaecida.
  const inviteStackRef = useRef<HTMLDivElement>(null);
  const pendingInvites = (invites.data?.received ?? []).map((i) => i.id).join(',');
  useEffect(() => {
    if (!pendingInvites || pendingInvites === unfocused) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    inviteStackRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [pendingInvites, unfocused]);

  // O aviso de "NOW ativado" some sozinho depois de 3 segundos (menos quando pergunta do recado).
  useEffect(() => {
    if (!started || started.offerNote) return undefined;
    const timer = window.setTimeout(() => setStarted(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [started]);

  // O tempo restante e as listas se atualizam sozinhos.
  usePolling(() => {
    status.reload();
    invites.reload();
    available.reload();
    matchViews.reload();
  }, POLL_MS);

  // Convite respondido pelo aviso do topo (ou em outra aba): a tela acompanha.
  useEffect(() => {
    const onChange = () => {
      status.reload();
      invites.reload();
      available.reload();
    };
    window.addEventListener(FLASH_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(FLASH_CHANGED_EVENT, onChange);
  });

  // Toque em "Atualizar": o ícone gira enquanto as listas voltam (no mínimo um instante, para dar para ver que atualizou).
  const [refreshing, setRefreshing] = useState(false);
  const loadingAny = status.loading || invites.loading || available.loading || matchViews.loading;
  useEffect(() => {
    if (!refreshing || loadingAny) return;
    const timer = setTimeout(() => setRefreshing(false), 600);
    return () => clearTimeout(timer);
  }, [refreshing, loadingAny]);

  // Widget "Encontro ativo" do iPhone sem encontro: `/now?abrir=ligar` leva ao botão de ligar (a pessoa ainda escolhe
  // por quanto tempo) e `/now?abrir=convidar` abre o "Perguntar se está livre". Depois tira o pedido do endereço.
  const widgetIntent = useSearch().get('abrir');
  const goRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (widgetIntent !== 'ligar' && widgetIntent !== 'convidar') return;
    if (!status.data) return;
    navigate('/now', { replace: true });
    if (widgetIntent === 'convidar') {
      setAsking(true);
      return;
    }
    if (status.data.active) return;
    window.requestAnimationFrame(() => {
      const go = goRef.current;
      if (!go) return;
      go.scrollIntoView({ block: 'center', behavior: 'smooth' });
      go.focus({ preventScroll: true });
    });
  }, [widgetIntent, status.data]);

  function reloadAll() {
    status.reload();
    invites.reload();
    available.reload();
    matchViews.reload();
  }
  function refreshNow() {
    if (refreshing) return;
    setRefreshing(true);
    reloadAll();
  }

  const [explaining, setExplaining] = useState(false);

  // Primeira vez: explica quem vê e o que é compartilhado antes de ligar.
  function turnOn() {
    const problem = flashNoteProblem(note);
    setNoteError(problem);
    if (problem) return;
    if (!flashNoticeSeen(safeStorage())) {
      setExplaining(true);
      return;
    }
    void doTurnOn();
  }

  async function doTurnOn() {
    setBusy(true);
    setFeedback(undefined);
    try {
      const next = await api.flashOn(minutes, note.trim(), await approxPosition());
      status.setData(next);
      haptic('success');
      const until = next.expiresAt ? new Date(next.expiresAt) : new Date(Date.now() + minutes * 60_000);
      setStarted({ text: t('{duration}, até {time}', { duration: formatFlashDuration(minutes), time: until.toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) }), offerNote: !next.note });
      available.reload();
      announceFlashChange();
    } catch (failure) {
      const error = toApiError(failure);
      setNoteError(error.fields['note']);
      setFeedback({ tone: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  }

  const [extending, setExtending] = useState<30 | 60 | undefined>();
  async function extend(by: 30 | 60) {
    setExtending(by);
    setFeedback(undefined);
    try {
      const next = await api.flashExtend(by);
      status.setData(next);
      setPlusOpen(false);
      const until = next.expiresAt ? new Date(next.expiresAt).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) : '';
      setFeedback({ tone: 'ok', text: t('NOW estendido até {time}.', { time: until }) });
      announceFlashChange();
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setExtending(undefined);
    }
  }

  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  async function saveNote(value: string) {
    const problem = flashNoteProblem(value);
    setNoteError(problem);
    if (problem) return;
    setSavingNote(true);
    try {
      const next = await api.flashSetNote(value.trim());
      status.setData(next);
      setEditingNote(false);
      announceFlashChange();
    } catch (failure) {
      const error = toApiError(failure);
      setNoteError(error.fields['note'] ?? error.message);
    } finally {
      setSavingNote(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setFeedback(undefined);
    try {
      await api.flashOff();
      setConfirmOff(false);
      setNote('');
      reloadAll();
      announceFlashChange();
      setFeedback({
        tone: 'ok',
        text: (invites.data?.matches.length ?? 0) > 0 ? t('NOW desligado. Convites sem resposta foram cancelados; seus encontros continuam.') : t('NOW desligado. Seus convites foram cancelados.'),
      });
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  if (status.loading && !status.data) return (
    <>
      <NowSkeleton onHow={() => setInfoOpen(true)} />
      {infoOpen ? <HowItWorks onClose={() => setInfoOpen(false)} /> : null}
    </>
  );
  if (status.error && !status.data) return <ErrorState message={status.error.message} onRetry={status.reload} />;

  const howSheet = infoOpen ? <HowItWorks onClose={() => setInfoOpen(false)} /> : null;
  const askSheet = asking ? <AskSheet onClose={() => setAsking(false)} onFeedback={setFeedback} nowOn={new Set((available.data ?? []).map((f) => f.profile.userId))} /> : null;
  const listsSheet = listsOpen ? <NowListsSheet active={active} onClose={() => setListsOpen(false)} onFeedback={setFeedback} /> : null;
  const feedbackLine = feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null;

  if (!active) {
    const offFriends = available.data ?? [];
    return (
      <section className="nowoff" aria-label={t('Ligar o NOW')}>
        {feedbackLine}
        <OfferBanner />
        <MatchList matches={invites.data?.matches ?? []} views={matchViews.data} after following={following} sharing={share.state.phase === 'sharing'} onEnded={reloadAll} onFeedback={setFeedback} />
        {(invites.data?.matches.length ?? 0) > 0 ? (
          <div className="nowloc-row">
            {share.state.phase === 'sharing' ? (
              <span className="nowloc nowloc--on">
                <i aria-hidden="true" />
                {t('Localização ligada')}
              </span>
            ) : share.state.phase === 'asking' ? (
              <span className="nowloc">{t('Ligando a localização…')}</span>
            ) : (
              <button type="button" className="nowloc nowloc--off" onClick={share.start}>
                <LocationIcon />
                {share.state.phase === 'error' ? t('Tentar ligar a localização') : t('Ligar localização')}
              </button>
            )}
            {share.state.phase === 'error' ? <p className="muted nowcard__hint">{share.state.message}</p> : null}
          </div>
        ) : null}
        <header className="nowhead">
          <div>
            <h1 className="nowhead__title">
              NOW <BoltIcon filled />
            </h1>
            <p className="nowhead__sub">{t('Livre agora? Ligue o NOW para chamar amigos que também estão livres.')}</p>
          </div>
          <button type="button" className="nowhead__how" onClick={() => setInfoOpen(true)}>
            <HelpIcon />
            {t('Como funciona?')}
          </button>
        </header>

        {offFriends.length > 0 ? (
          <section className="nowfree" aria-labelledby="livres-off-titulo">
            <h2 id="livres-off-titulo" className="nowfree__title">
              {t('Com NOW ligado agora ({length})', { length: offFriends.length })}
            </h2>
            <ul className="nowfriends">
              {offFriends.map((f) => (
                <li key={f.profile.userId}>
                  <div className="nowfriend">
                    <span className={`nownote nownote--light${f.note ? '' : ' nownote--none'}`}>{f.note ?? '.'}</span>
                    <NowFace profile={f.profile} size={52} link />
                    <span className="nowfriend__name">{f.profile.username}</span>
                    <span className="nowfriend__detail">{f.invite?.direction === 'MATCHED' ? t('Encontro') : t('até {time}', { time: new Date(f.expiresAt).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) })}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="muted">{t('Ligue o seu NOW para chamar quem está livre.')}</p>
          </section>
        ) : null}

        <NowRadar me={user.profile} />

        <label className="nownote nownote--input">
          <span className="visually-hidden">{t('Recado (opcional)')}</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('No que você tá a fim? (opcional)')}
            maxLength={FLASH_NOTE_MAX + 20}
            autoComplete="off"
            aria-invalid={noteError ? true : undefined}
            aria-describedby={noteError ? 'now-note-error' : undefined}
          />
        </label>
        {noteError ? (
          <p className="nowoff__error" id="now-note-error" role="alert">
            {noteError}
          </p>
        ) : note !== '' ? (
          <p className="nowoff__count">
            {Array.from(note).length}/{FLASH_NOTE_MAX}
          </p>
        ) : null}

        <div className="nowdur" role="radiogroup" aria-label={t('Por quanto tempo você está livre?')}>
          {DURATIONS.map((d) => (
            <button key={d.minutes} type="button" role="radio" aria-checked={minutes === d.minutes} aria-label={d.label} className="nowdur__opt" onClick={() => setMinutes(d.minutes)}>
              {d.value} {d.unit}
            </button>
          ))}
        </div>

        <button ref={goRef} type="button" className="nowgo" disabled={busy} aria-busy={busy || undefined} onClick={turnOn}>
          <BoltIcon filled />
          {t('Ativar NOW por {duration}', { duration: formatFlashDuration(minutes) })}
        </button>
        <p className="nowoff__privacy">
          <LockIcon />
          {t('Só amigos veem. Localização exata só com quem você aprovar.')}
        </p>

        <button type="button" className="nowask" onClick={() => setAsking(true)}>
          <span className="nowask__icon" aria-hidden="true">
            <UsersIcon />
          </span>
          <span className="nowask__body">
            <strong>{t('Perguntar se está livre')}</strong>
            <span>{t('Mande um aviso para amigos. Quando ligarem o NOW, você fica sabendo.')}</span>
          </span>
          <ChevronRightIcon />
        </button>

        <button type="button" className="nowask" onClick={() => setListsOpen(true)}>
          <span className="nowask__icon" aria-hidden="true">
            <BellIcon />
          </span>
          <span className="nowask__body">
            <strong>{t('Listas de transmissão')}</strong>
            <span>{t('Monte grupos de amigos para avisar, com uma mensagem, quando estiver disponível.')}</span>
          </span>
          <ChevronRightIcon />
        </button>

        {explaining ? (
          <Sheet title={t('Antes de ligar o NOW')} onClose={() => setExplaining(false)}>
            <ul className="flashnotice">
              {FLASH_PRIVACY_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <Button
              full
              onClick={() => {
                markFlashNoticeSeen(safeStorage());
                setExplaining(false);
                void doTurnOn();
              }}
            >
              {t('Entendi, ligar o NOW')}
            </Button>
          </Sheet>
        ) : null}
        {howSheet}
        {askSheet}
        {listsSheet}
      </section>
    );
  }

  const received = invites.data?.received ?? [];
  const matches = invites.data?.matches ?? [];
  const friends = available.data ?? [];
  const empty = available.data !== undefined && friends.length === 0;
  const friendById = new Map(friends.map((f) => [f.profile.userId, f] as const));
  const focusKey = received.map((i) => i.id).join(',');
  // Com o mapa aberto, o convite aparece dentro da janela do mapa (o foco da tela ficaria por baixo dela).
  const focusing = received.length > 0 && unfocused !== focusKey;

  // Distância exata só de quem aceitou o convite e já enviou a posição.
  const exactById = new Map<string, { lat: number; lng: number; km: string }>();
  for (const m of matchViews.data ?? []) {
    const origin = m.me ?? share.mine;
    if (m.them) exactById.set(m.other.userId, { lat: m.them.lat, lng: m.them.lng, km: origin ? formatKm(distanceMeters(origin, m.them)) : '' });
  }
  const distanceOf = (f: AvailableFriend) => exactById.get(f.profile.userId)?.km || (f.approx ? formatApprox(f.approx, true) : '');


  // A linha embaixo do título diz o próximo passo, conforme o que está acontecendo.
  const nextStep =
    received.length > 0
      ? t('Te chamaram para sair: responda o convite abaixo.')
      : matches.length > 0
        ? t('Convite aceito! Abra o encontro para combinar o lugar.')
        : friends.length > 0
          ? t('Toque em um amigo livre para convidar.')
          : empty
            ? t('Seus amigos já veem que você está livre. Quem ligar o NOW aparece abaixo.')
            : t('Você está disponível agora.');

  const expiresAt = status.data?.expiresAt ?? null;
  const until = expiresAt ? new Date(expiresAt).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) : '';
  const left = expiresAt ? minutesLeft(expiresAt, Date.now()) : 0;

  return (
    <div className={`nowon${focusing ? ' nowon--focus' : ''}`}>
      {started ? (
        <div className="flashtoast" role="status">
          <span className="flashtoast__bolt">
            <BoltIcon filled />
          </span>
          <strong>{t('NOW ativado')}</strong>
          <span>{started.text}</span>
          {started.offerNote ? (
            <div className="flashtoast__note">
              <p>{t('Quer deixar um recado? Seus amigos veem no que você tá a fim.')}</p>
              <Button
                full
                onClick={() => {
                  setStarted(undefined);
                  setNoteDraft('');
                  setNoteError(undefined);
                  setEditingNote(true);
                }}
              >
                {t('Adicionar recado')}
              </Button>
              <Button full variant="quiet" onClick={() => setStarted(undefined)}>
                {t('Agora não')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <header className="nowhead">
        <div>
          <h1 className="nowhead__title">
            NOW <BoltIcon filled />
          </h1>
          <p className="nowhead__sub">{nextStep}</p>
        </div>
        <button type="button" className="nowhead__how" onClick={() => setInfoOpen(true)}>
          <HelpIcon />
          {t('Como funciona?')}
        </button>
      </header>
      {feedbackLine}

      {/* Convites primeiro: é o que pede resposta. */}
      {received.length > 0 ? (
        <>
          {focusing ? <button type="button" className="nowon__veil" aria-label={t('Voltar para a tela')} onClick={() => setUnfocused(focusKey)} /> : null}
          <div className="nowinv-stack" ref={inviteStackRef}>
            {received.map((invite) => (
              <InviteFocusCard key={invite.id} invite={invite} friend={friendById.get(invite.other.userId)} onDone={reloadAll} />
            ))}
          </div>
        </>
      ) : null}

      <MatchList matches={matches} views={matchViews.data} following={following} sharing={share.state.phase === 'sharing'} onEnded={reloadAll} onFeedback={setFeedback} />

      {matches.length > 0 ? (
        <button type="button" className={`nowfold${nowCardOpen ? ' nowfold--open' : ''}`} aria-expanded={nowCardOpen} aria-controls="seu-now" onClick={toggleNowCard}>
          <BoltIcon filled />
          <span>{nowCardOpen ? t('Seu NOW') : t('Seu NOW · {left}', { left: formatRemaining(left) })}</span>
          <ChevronDownIcon />
        </button>
      ) : null}
      {matches.length > 0 && !nowCardOpen ? null : (
      <section className={`nowcard${matches.length > 0 ? ' nowcard--folded' : ''}${started ? ' nowcard--fresh' : ''}${expiresAt && left <= 10 ? ' nowcard--ending' : ''}`} id="seu-now" aria-label={t('Seu NOW')}>
        <button type="button" className="nowcard__plus" aria-haspopup="menu" aria-expanded={plusOpen} aria-label={t('Estender o NOW')} disabled={left >= 179} onClick={() => setPlusOpen((o) => !o)}>
          <PlusIcon />
        </button>
        {plusOpen ? (
          <div className="nowcard__menu" role="menu">
            {([30, 60] as const).map((by) => (
              <button key={by} type="button" role="menuitem" disabled={extending !== undefined} aria-busy={extending === by || undefined} onClick={() => void extend(by)}>
                {by === 30 ? t('+30 min') : t('+1 hora')}
              </button>
            ))}
          </div>
        ) : null}
        <span className="nowcard__me">
          <button
            type="button"
            className={`nownote nownote--small nownote--edit${status.data?.note ? '' : ' nownote--add'}`}
            aria-label={status.data?.note ? t('Editar recado: {note}', { note: status.data.note }) : t('Adicionar recado')}
            onClick={() => {
              setNoteDraft(status.data?.note ?? '');
              setNoteError(undefined);
              setEditingNote(true);
            }}
          >
            {status.data?.note ?? t('+ Recado')}
          </button>
          <span className="nowcard__ring">
            <NowFace profile={user.profile} size={56} link />
          </span>
        </span>
        <div className="nowcard__info">
          <span className="nowcard__time">{expiresAt ? <NowClock expiresAt={expiresAt} /> : null}</span>
          <span className="nowcard__until">{t('NOW ativo · até {time}', { time: until })}</span>
          {share.state.phase === 'sharing' ? (
            <button type="button" className="nowloc nowloc--on" onClick={share.stop} title={t('Desligar a localização')}>
              <i aria-hidden="true" />
              {t('Localização ligada')}
            </button>
          ) : share.state.phase === 'asking' ? (
            <span className="nowloc">{t('Ligando a localização…')}</span>
          ) : (
            <button type="button" className="nowloc nowloc--off" onClick={share.start} title={share.state.phase === 'error' ? share.state.message : undefined}>
              <LocationIcon />
              {share.state.phase === 'error' ? t('Tentar ligar a localização') : t('Ligar localização')}
            </button>
          )}
          <button type="button" className="nowcard__stop" onClick={() => setConfirmOff(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
            </svg>
            {t('Parar o NOW')}
          </button>
        </div>
        {expiresAt ? <NowBar startsAt={status.data?.startsAt ?? null} expiresAt={expiresAt} /> : null}
      </section>
      )}
      {editingNote ? (
        <Sheet title={status.data?.note ? t('Editar recado') : t('Adicionar recado')} onClose={() => setEditingNote(false)}>
          <form
            className="nownote-edit"
            onSubmit={(e) => {
              e.preventDefault();
              void saveNote(noteDraft);
            }}
          >
            <label className="nownote nownote--input">
              <span className="visually-hidden">{t('Recado (opcional)')}</span>
              <input
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={t('No que você tá a fim?')}
                maxLength={FLASH_NOTE_MAX + 20}
                autoComplete="off"
                autoFocus
                aria-invalid={noteError ? true : undefined}
                aria-describedby={noteError ? 'now-note-edit-error' : undefined}
              />
            </label>
            {noteError ? (
              <p className="nowoff__error" id="now-note-edit-error" role="alert">
                {noteError}
              </p>
            ) : noteDraft !== '' ? (
              <p className="nowoff__count">
                {Array.from(noteDraft).length}/{FLASH_NOTE_MAX}
              </p>
            ) : null}
            <Button full type="submit" disabled={savingNote}>
              {t('Salvar')}
            </Button>
            {status.data?.note ? (
              <Button full variant="secondary" type="button" disabled={savingNote} onClick={() => void saveNote('')}>
                {t('Tirar recado')}
              </Button>
            ) : null}
          </form>
        </Sheet>
      ) : null}
      {share.state.phase === 'error' ? <p className="muted nowcard__hint">{share.state.message}</p> : null}
      <button type="button" className="nowask" onClick={() => setListsOpen(true)}>
        <span className="nowask__icon" aria-hidden="true">
          <BellIcon />
        </span>
        <span className="nowask__body">
          <strong>{t('Avisar uma lista')}</strong>
          <span>{t('Mande um aviso extra, com mensagem, só para um grupo de amigos.')}</span>
        </span>
        <ChevronRightIcon />
      </button>
      {confirmOff ? (
        <ConfirmDialog
          title={t('Parar o NOW?')}
          message={(invites.data?.matches.length ?? 0) > 0 ? t('Convites sem resposta serão cancelados. Seus encontros em andamento continuam, com a localização, até acabarem.') : t('Convites abertos serão cancelados.')}
          confirmLabel={t('Parar o NOW')}
          onConfirm={() => void turnOff()}
          onCancel={() => setConfirmOff(false)}
          busy={busy}
          danger
          error={feedback?.tone === 'error' ? feedback.text : undefined}
        />
      ) : null}

      {matches.length > 0 && (share.mine || friends.some((f) => exactById.has(f.profile.userId) || f.point)) ? (
        <button type="button" className={`nowfold${friendsMapOpen ? ' nowfold--open' : ''}`} aria-expanded={friendsMapOpen} aria-controls="mapa-amigos" onClick={() => openFriendsMap(!friendsMapOpen)}>
          <MapIcon />
          <span>{t('Você e seus amigos agora')}</span>
          <ChevronDownIcon />
        </button>
      ) : null}
      {matches.length > 0 && !friendsMapOpen ? null : (
      <div id="mapa-amigos" className={matches.length > 0 ? 'nowinline-fold' : undefined}>
      <NowPageMap
        sectionRef={mapRef}
        friends={friends}
        me={share.mine}
        exactById={exactById}
        selected={mapFriend}
        onSelect={setMapFriend}
        expanded={mapExpanded}
        onExpanded={setMapExpanded}
        distanceOf={distanceOf}
        onChanged={reloadAll}
        onFeedback={setFeedback}
      />
      </div>
      )}

      <section className="nowfree" aria-labelledby="livres-titulo">
        <div className="nowfree__row">
          <h2 id="livres-titulo" className="nowfree__title">
            {empty || available.data === undefined ? t('Amigos livres agora') : t('Amigos livres agora ({length})', { length: friends.length })}
          </h2>
          <button type="button" className={`nowfree__refresh${refreshing ? ' nowfree__refresh--busy' : ''}`} onClick={refreshNow} disabled={refreshing} aria-busy={refreshing || undefined}>
            <RefreshIcon />
            {refreshing ? t('Atualizando…') : t('Atualizar')}
          </button>
        </div>
        {available.loading && !available.data ? <Loading /> : null}
        {available.error && !available.data ? <ErrorState message={available.error.message} onRetry={available.reload} /> : null}
        {friends.length > 0 ? (
          <>
            <div className="nowsort" role="group" aria-label={t('Ordenar amigos')}>
              <button type="button" className="chip" aria-pressed={listMeta?.order === 'near'} disabled={listMeta !== undefined && !listMeta.nearAvailable} onClick={() => chooseOrder('near')}>
                {t('Mais perto')}
              </button>
              <button type="button" className="chip" aria-pressed={listMeta?.order === 'interaction'} onClick={() => chooseOrder('interaction')}>
                {t('Mais interação')}
              </button>
            </div>
            {listMeta && !listMeta.nearAvailable ? <p className="muted nowsort__hint">{t('Para ver quem está mais perto, libere a localização e ligue o NOW de novo.')}</p> : null}
            <ul className="nowfriends">
              {friends.map((f, i) => {
                const dir = f.invite?.direction;
                const state = dir === 'MATCHED' ? t('Encontro') : dir === 'SENT' ? t('Convidado') : dir === 'RECEIVED' ? t('Te chamou') : '';
                return (
                  // Entram em cascata (e quem fica livre depois entra sozinho), como gente chegando.
                  <li key={f.profile.userId} className="nowfriends__in" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
                    <button
                      type="button"
                      className="nowfriend"
                      onClick={() => {
                        setMapFriend(f.profile.userId);
                        setMapExpanded(true);
                        if (matches.length > 0 && !friendsMapOpen) openFriendsMap(true);
                        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                        // Espera o mapa abrir (quando estava recolhido) para rolar até ele.
                        requestAnimationFrame(() => mapRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }));
                      }}
                    >
                      <span className={`nownote nownote--light${f.note ? '' : ' nownote--none'}`}>{f.note ?? '.'}</span>
                      <NowFace profile={f.profile} size={52} />
                      <span className="nowfriend__name">{f.profile.username}</span>
                      <span className="nowfriend__detail">{[distanceOf(f), state].filter(Boolean).join(' · ') || ' '}</span>
                      <span className="visually-hidden">{t('Livre agora. Toque para convidar ou conversar.')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : empty ? (
          <div className="nowempty">
            <strong>{t('Ninguém livre por enquanto')}</strong>
            <span>{t('Deixe o NOW ligado: quem ligar aparece aqui. Para não ficar só esperando, pergunte a amigos se estão livres.')}</span>
          </div>
        ) : null}
        <button type="button" className="nowask nowask--dashed" onClick={() => setAsking(true)}>
          <UserPlusIcon />
          {t('Perguntar se está livre')}
        </button>
        {empty ? (
          <button type="button" className="nowfree__invite" onClick={() => setInviting(true)}>
            {t('Chamar amigos para o AskouT')}
          </button>
        ) : null}
      </section>

      {inviting ? <InviteSheet onClose={() => setInviting(false)} /> : null}
      {howSheet}
      {askSheet}
      {listsSheet}
    </div>
  );
}

// ---------- Peças da tela do NOW ----------

/** Radar decorativo da tela desligada: você no meio, um ponteiro girando e fotos ilustrativas em volta. */
function NowRadar({ me }: { me: PublicProfile }) {
  return (
    <div className="nowradar">
      <span className="nowradar__ring nowradar__ring--1" />
      <span className="nowradar__ring nowradar__ring--2" />
      <span className="nowradar__ring nowradar__ring--3" />
      <span className="nowradar__cross" />
      <span className="nowradar__sweep" />
      {/* Fotos ilustrativas: não são amigos disponíveis. */}
      {['a', 'b', 'c', 'd'].map((k) => (
        <span key={k} className={`nowradar__p nowradar__p--${k}`}>
          <img src={`/flash/${k}.jpg`} alt="" width="60" height="60" loading="lazy" decoding="async" />
        </span>
      ))}
      <span className="nowradar__me">
        <NowFace profile={me} size={84} link />
      </span>
    </div>
  );
}

function NowClock({ expiresAt }: { expiresAt: string }) {
  const now = useTick(1000);
  return <b className="nowcard__clock">{formatClock(Date.parse(expiresAt) - now)}</b>;
}

/** Barra fina na borda de baixo do cartão: o tempo que resta do NOW. */
function NowBar({ startsAt, expiresAt }: { startsAt: string | null; expiresAt: string }) {
  const now = useTick(1000);
  const share = flashRemainingShare(startsAt, expiresAt, now);
  return (
    <span className="nowcard__bar" role="progressbar" aria-label={t('Tempo restante do NOW')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
      <i style={{ width: `${Math.max(2, Math.round(share * 100))}%` }} />
    </span>
  );
}

/** "Como funciona?": as regras do NOW em poucas linhas. */
function HowItWorks({ onClose }: { onClose: () => void }) {
  // Primeiro o passo a passo, na ordem em que acontece; depois os detalhes.
  const rules: { icon: ReactNode; title: string; text: string }[] = [
    { icon: <BoltIcon filled />, title: t('1. Ligue o NOW'), text: t('Escolha por quanto tempo está livre e, se quiser, deixe um recado. Só amigos (quem se segue de volta) veem que você está livre.') },
    { icon: <UsersIcon />, title: t('2. Veja quem está livre'), text: t('Aparecem os amigos que também ligaram o NOW. Ninguém por perto? Toque em Perguntar se está livre.') },
    { icon: <CheckIcon />, title: t('3. Convide ou responda'), text: t('Toque num amigo e em Convidar para sair. O convite vale 15 minutos. Se alguém chamar você, toque em Bora! ou em Agora não.') },
    { icon: <MapIcon />, title: t('4. Encontrem-se'), text: t('Com o convite aceito, abre o encontro: vocês veem no mapa onde cada um está, escolhem um lugar e conversam.') },
    { icon: <ClockIcon />, title: t('Mais tempo ou parar'), text: t('No + do cartão dá para estender, e em Parar o NOW você desliga na hora.') },
    { icon: <ChatIcon />, title: t('Recado no balão'), text: t('O que você escrever aparece num balão na sua foto, só na tela do NOW e só para esses amigos.') },
    { icon: <LocationIcon />, title: t('Localização sob controle'), text: t('No mapa, seus amigos veem só a região aproximada (uns 3 km) de onde você ligou. A posição exata vai só para quem aceitar sair com você, e você pode escolher mandar só a aproximada.') },
    { icon: <UserPlusIcon />, title: t('Perguntar se está livre'), text: t('Mande um aviso para amigos que estão com o NOW desligado. Quando ligarem, você fica sabendo. Um pedido por amigo a cada 3 horas.') },
  ];
  return (
    <Sheet title={t('Como o NOW funciona')} onClose={onClose}>
      <ul className="nowhow">
        {rules.map((r) => (
          <li key={r.title}>
            <span className="nowhow__icon" aria-hidden="true">
              {r.icon}
            </span>
            <span>
              <strong>{r.title}</strong>
              <span>{r.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** "Perguntar se está livre": escolhe amigos e manda um aviso que abre o NOW deles. */
/** `nowOn`: amigos que já estão com o NOW ligado (e deixam você ver isso). Aparecem no fim, marcados, sem poder escolher. */
function AskSheet({ onClose, onFeedback, nowOn }: { onClose: () => void; onFeedback: (f: Feedback) => void; nowOn: ReadonlySet<string> }) {
  const friends = useAsync(() => api.friends(), []);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const list = (friends.data ?? [])
    .filter((p) => p.username.toLowerCase().includes(query.trim().toLowerCase()) || p.displayName.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(nowOn.has(a.userId)) - Number(nowOn.has(b.userId)));

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < 20 && !nowOn.has(id)) next.add(id);
      return next;
    });
  }

  async function send() {
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.flashAsk([...picked]);
      onFeedback(
        result.asked.length === 0
          ? { tone: 'error', text: t('Ninguém recebeu agora: quem já está com o NOW ligado ou já recebeu um pedido seu nas últimas 3 horas fica de fora.') }
          : { tone: 'ok', text: result.asked.length === 1 ? t('Pedido enviado. Quando ligar o NOW, você fica sabendo.') : t('Pedido enviado para {count} amigos. Quando ligarem o NOW, você fica sabendo.', { count: result.asked.length }) },
      );
      onClose();
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('Perguntar se está livre')} onClose={() => (busy ? undefined : onClose())}>
      <p className="muted nowask-lead">{t('Cada amigo escolhido recebe um aviso perguntando se você está livre agora. Quando ligar o NOW, você é avisado.')}</p>
      <Field label={t('Buscar amigo')} hideLabel placeholder={t('Buscar amigo')} value={query} onChange={setQuery} autoComplete="off" />
      {friends.loading && !friends.data ? <Loading /> : null}
      {friends.error && !friends.data ? <ErrorState message={friends.error.message} onRetry={friends.reload} /> : null}
      {friends.data && friends.data.length === 0 ? <EmptyState compact title={t('Você ainda não tem amigos no AskouT.')} /> : null}
      <ul className="nowpick">
        {list.map((p) =>
          nowOn.has(p.userId) ? (
            <li key={p.userId} className="nowpick__row nowpick__row--on">
              <NowFace profile={p} size={40} link />
              <span className="nowpick__item" aria-disabled="true">
                <span className="nowpick__name">
                  <strong>{p.username}</strong>
                  <span>{p.displayName}</span>
                </span>
                <span className="nowpick__on">
                  <BoltIcon filled />
                  {t('NOW ligado')}
                </span>
              </span>
            </li>
          ) : (
            <li key={p.userId} className="nowpick__row">
              <NowFace profile={p} size={40} link />
              <button type="button" className="nowpick__item" aria-pressed={picked.has(p.userId)} onClick={() => toggle(p.userId)}>
                <span className="nowpick__name">
                  <strong>{p.username}</strong>
                  <span>{p.displayName}</span>
                </span>
                <span className="nowpick__check" aria-hidden="true">
                  {picked.has(p.userId) ? <CheckIcon /> : null}
                </span>
              </button>
            </li>
          ),
        )}
      </ul>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button full loading={busy} disabled={picked.size === 0} onClick={() => void send()}>
        {picked.size <= 1 ? t('Perguntar') : t('Perguntar a {count} amigos', { count: picked.size })}
      </Button>
    </Sheet>
  );
}

/**
 * Mapa na própria página do NOW: você e os amigos livres (exatos para quem aceitou, aproximados para os outros).
 * Só com você no mapa, ele começa encolhido; o botão do canto abre e fecha. Tocar num amigo mostra o cartão dele
 * embaixo do mapa. Sem localização ligada e sem amigo no mapa, não aparece.
 */
function NowPageMap({
  sectionRef,
  friends,
  me,
  exactById,
  selected,
  onSelect,
  expanded,
  onExpanded,
  distanceOf,
  onChanged,
  onFeedback,
}: {
  sectionRef: React.RefObject<HTMLElement | null>;
  friends: readonly AvailableFriend[];
  me: { lat: number; lng: number } | undefined;
  exactById: Map<string, { lat: number; lng: number }>;
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
  expanded: boolean | undefined;
  onExpanded: (open: boolean) => void;
  distanceOf: (f: AvailableFriend) => string;
  onChanged: () => void;
  onFeedback: (f: Feedback) => void;
}) {
  const [mapFailed, setMapFailed] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const pins: NowPin[] = [];
  for (const f of friends) {
    const exact = exactById.get(f.profile.userId);
    const at = exact ?? f.point ?? undefined;
    if (!at) continue;
    const photo = f.profile.avatarUrl ? (f.profile.avatarUrl.startsWith('/') ? api.assetUrl(f.profile.avatarUrl) : f.profile.avatarUrl) : null;
    const distance = distanceOf(f);
    pins.push({ id: f.profile.userId, lat: at.lat, lng: at.lng, name: f.profile.username, photo, initials: initials(f.profile.username), exact: exact !== undefined, label: exact ? f.profile.username : `${f.profile.username}${distance ? ` · ${distance}` : ''}` });
  }
  if (mapFailed || (!me && pins.length === 0)) return null;
  const open = expanded ?? pins.length > 0;
  const chosen = friends.find((f) => f.profile.userId === selected);
  const hidden = friends.length - pins.length;
  return (
    <section ref={sectionRef} className="nowinline" aria-labelledby="nowinline-titulo">
      <h2 id="nowinline-titulo" className="nowinline__title">
        {pins.length > 0 ? t('Você e seus amigos agora') : t('Você no mapa')}
      </h2>
      <div className={`nowinline__box${open ? ' nowinline__box--open' : ''}`}>
        <Suspense fallback={<div className="matchmap matchmap--loading"><RingLoader size={56} label={t('Carregando o mapa')} /></div>}>
          <NowMap me={me} pins={pins} selected={selected} onSelect={onSelect} onFail={() => setMapFailed(true)} recenter={recenter} />
        </Suspense>
        <div className="nowinline__tools">
          <button type="button" className="nowinline__toggle" aria-expanded={open} aria-label={open ? t('Recolher o mapa') : t('Expandir o mapa')} onClick={() => onExpanded(!open)}>
            {open ? <CollapseIcon /> : <ExpandIcon />}
          </button>
          <button type="button" className="nowinline__toggle nowinline__center" aria-label={t('Centralizar o mapa')} onClick={() => setRecenter((n) => n + 1)}>
            <CenterIcon />
          </button>
        </div>
      </div>
      {chosen ? <MapFriendCard key={chosen.profile.userId} friend={chosen} exact={exactById.has(chosen.profile.userId)} distance={distanceOf(chosen)} onChanged={onChanged} onFeedback={onFeedback} onClose={() => onSelect(undefined)} /> : null}
      {pins.length > 0 ? (
        <p className="nowmap__legend">
          <span>
            <i className="nowmap__dot nowmap__dot--exact" aria-hidden="true" />
            {t('Exata: aceitou sair com você')}
          </span>
          <span>
            <i className="nowmap__dot nowmap__dot--approx" aria-hidden="true" />
            {t('Aproximada: região de uns 3 km')}
          </span>
        </p>
      ) : open ? (
        <p className="muted nowinline__hint">{t('Quando um amigo ligar o NOW, ele aparece aqui no mapa.')}</p>
      ) : null}
      {hidden > 0 ? <p className="muted nowinline__hint">{hidden === 1 ? t('1 amigo ligou sem localização e não aparece no mapa.') : t('{count} amigos ligaram sem localização e não aparecem no mapa.', { count: hidden })}</p> : null}
    </section>
  );
}

/** Abrir em tamanho grande (quatro cantos para fora). */
function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  );
}

/** Centralizar: mira (volta o mapa para você e os amigos). */
function CenterIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}

/** Recolher (quatro cantos para dentro). */
function CollapseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </svg>
  );
}

/** Onde procurar lugares para o convite: o meio do caminho se der para saber onde o amigo está; senão, onde você está. */
function inviteCenter(mine: { lat: number; lng: number } | undefined, theirs: { lat: number; lng: number } | undefined) {
  if (mine && theirs) return { lat: (mine.lat + theirs.lat) / 2, lng: (mine.lng + theirs.lng) / 2 };
  return mine ?? theirs;
}

/** Cartão sobre o mapa ao tocar num amigo: recado, distância e o que dá para fazer. */
function MapFriendCard({ friend, exact, distance, onChanged, onFeedback, onClose }: { friend: AvailableFriend; exact: boolean; distance: string; onChanged: () => void; onFeedback: (f: Feedback) => void; onClose: () => void }) {
  const [approx, setApprox] = useState(false);
  const [busy, setBusy] = useState(false);
  // Opcional: já convidar para um lugar. Sem ele, dá para sugerir depois na conversa.
  const [place, setPlace] = useState<SuggestionCard | undefined>();
  const [picking, setPicking] = useState(false);
  const { profile, invite } = friend;
  const left = minutesLeft(friend.expiresAt, Date.now());

  async function sendInvite() {
    setBusy(true);
    try {
      await api.flashInvite(profile.userId, approx, recentNowFix(), place);
      onFeedback({
        tone: 'ok',
        text: place
          ? t('Convite para {place} enviado para {username}. Vale por 15 minutos. Se aceitar, o lugar já chega sugerido na conversa.', { place: place.venueName, username: profile.username })
          : t('Convite enviado para {username}. Vale por 15 minutos. Se aceitar, o encontro aparece no topo da tela do NOW.', { username: profile.username }),
      });
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!invite) return;
    setBusy(true);
    try {
      await api.flashEnd(invite.id);
      onChanged();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nowfcard" role="group" aria-label={profile.username}>
      <button type="button" className="nowfcard__close" aria-label={t('Fechar')} onClick={onClose}>
        <XIcon />
      </button>
      <div className="nowfcard__top">
        <Link to={`/u/${encodeURIComponent(profile.username)}`} className="nowfcard__face" aria-label={t('Ver perfil de {name}', { name: profile.username })}>
          <NowFace profile={profile} size={52} />
        </Link>
        <span className="nowfcard__who">
          <strong>{profile.username}</strong>
          <span>{[distance || (exact ? t('localização exata') : ''), t('livre por mais {left}', { left: formatRemaining(left) })].filter(Boolean).join(' · ')}</span>
          {friend.note ? <span className="nowfcard__tag">{friend.note}</span> : null}
        </span>
      </div>
      {invite === null ? (
        <div className="nowfcard__prec" role="radiogroup" aria-label={t('Como mostrar sua localização')}>
          <button type="button" role="radio" aria-checked={!approx} onClick={() => setApprox(false)}>
            {t('Exata')}
          </button>
          <button type="button" role="radio" aria-checked={approx} onClick={() => setApprox(true)}>
            {t('Aproximada')}
          </button>
        </div>
      ) : null}
      {invite === null ? (
        place ? (
          <p className="nowfcard__place">
            <LocationIcon />
            <span>{t('Para: {place}', { place: place.venueName })}</span>
            <button type="button" className="linkbtn" onClick={() => setPlace(undefined)}>
              {t('Tirar')}
            </button>
          </p>
        ) : (
          <button type="button" className="linkbtn nowfcard__pick" onClick={() => setPicking(true)}>
            <LocationIcon /> {t('Já escolher um lugar (opcional)')}
          </button>
        )
      ) : null}
      {picking ? (
        <Sheet title={t('Convidar para um lugar')} onClose={() => setPicking(false)}>
          <MatchPlaceSearch
            center={inviteCenter(recentNowFix(), friend.point ?? undefined)}
            otherName={profile.username}
            busy={false}
            startOpen
            headless
            nearby
            hint={t('Escolha onde vocês vão. Se {name} aceitar, o lugar já chega sugerido na conversa. Se preferir, sugira depois.', { name: profile.username })}
            actionLabel={t('Escolher')}
            onSuggest={(p) => {
              setPlace(placeCard(p));
              setPicking(false);
            }}
          />
        </Sheet>
      ) : null}
      <div className="nowfcard__act">
        {invite?.direction === 'MATCHED' ? (
          <Link to={`/now/encontro/${invite.id}`} className="nowbtn nowbtn--yes">
            {t('Ver encontro')}
          </Link>
        ) : invite?.direction === 'SENT' ? (
          <button type="button" className="nowbtn nowbtn--no" disabled={busy} aria-busy={busy || undefined} onClick={() => void cancel()}>
            {t('Cancelar convite')}
          </button>
        ) : invite?.direction === 'RECEIVED' ? (
          <button type="button" className="nowbtn nowbtn--yes" onClick={onClose}>
            {t('Responder convite')}
          </button>
        ) : (
          <button type="button" className="nowbtn nowbtn--yes" disabled={busy} aria-busy={busy || undefined} onClick={() => void sendInvite()}>
            {t('Convidar para sair')}
          </button>
        )}
        <ChatButton userId={profile.userId} small label={t('Conversar')} />
      </div>
    </div>
  );
}

// ---------- Cartão do Flash ligado ----------

// ---------- Linhas ----------

function BlockAction({ profile, onDone, onFeedback }: { profile: PublicProfile; onDone: () => void; onFeedback: (f: Feedback) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function block() {
    setBusy(true);
    try {
      await api.block(profile.userId);
      onFeedback({ tone: 'ok', text: t('Você bloqueou {username}. Ele não vê mais você e vocês deixam de ser amigos.', { username: profile.username }) });
      onDone();
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
      setBusy(false);
      setAsking(false);
    }
  }

  if (!asking) {
    return (
      <Button small variant="quiet" onClick={() => setAsking(true)}>
        {t('Bloquear')}
      </Button>
    );
  }
  return (
    <Confirm
      question={t('Bloquear {username}? Vocês deixam de ser amigos e nenhum dos dois vê o outro.', { username: profile.username })}
      confirmLabel={t('Bloquear')}
      onConfirm={block}
      onCancel={() => setAsking(false)}
      busy={busy}
      danger
    />
  );
}

/** Escolha entre mostrar a localização exata ou só a aproximada (~3 km). */
function PrecisionPicker({ approx, onChange, text, disabled }: { approx: boolean; onChange: (approx: boolean) => void; text: string; disabled?: boolean }) {
  return (
    <div className="flashchoice">
      <p className="flashchoice__text">
        <LocationIcon />
        <span>{text}</span>
      </p>
      <div className="flashchoice__opts" role="radiogroup" aria-label={t('Como mostrar sua localização')}>
        <button type="button" role="radio" aria-checked={!approx} className="flashchoice__opt" disabled={disabled} onClick={() => onChange(false)}>
          <strong>{t('Exata')}</strong>
          <span>{t('Vê onde você está')}</span>
        </button>
        <button type="button" role="radio" aria-checked={approx} className="flashchoice__opt" disabled={disabled} onClick={() => onChange(true)}>
          <strong>{t('Aproximada')}</strong>
          <span>{t('Só a região, uns 3 km')}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Encontros aceitos, em destaque no topo da tela do NOW ("Rolando agora"): é o que está acontecendo, mais importante
 * que o seu NOW ligado. `after`: o NOW já acabou, mas o encontro continua (com a localização) até terminar; aí o
 * "Encerrar" fica à mão, porque é por aqui que a localização para.
 */
function MatchList({ matches, views, after, following, sharing = false, onEnded, onFeedback }: { matches: readonly FlashInvite[]; views: readonly FlashMatch[] | undefined; after?: boolean; following?: ReadonlySet<string>; sharing?: boolean; onEnded: () => void; onFeedback: (f: Feedback) => void }) {
  if (matches.length === 0) return null;
  return (
    <ul className="nowmatches" aria-label={t('Encontros em andamento')}>
      {matches.map((invite) => (
        <MeetupHero
          key={invite.id}
          invite={invite}
          view={views?.find((v) => v.inviteId === invite.id)}
          after={after === true}
          following={following?.has(invite.id) === true}
          sharing={sharing}
          compact={matches.length > 1}
          onEnded={onEnded}
          onFeedback={onFeedback}
        />
      ))}
    </ul>
  );
}

const HERO_PLACES = 3;

/** Moldura do mapa do encontro, com os mesmos botões de expandir e centralizar do mapa de você e os amigos. */
function HeroMapBox({ open, onOpen, onRecenter, children }: { open: boolean; onOpen: (open: boolean) => void; onRecenter: () => void; children: ReactNode }) {
  return (
    <div className={`herocard__map${open ? ' herocard__map--open' : ''}`}>
      {children}
      <div className="nowinline__tools">
        <button type="button" className="nowinline__toggle" aria-expanded={open} aria-label={open ? t('Recolher o mapa') : t('Expandir o mapa')} onClick={() => onOpen(!open)}>
          {open ? <CollapseIcon /> : <ExpandIcon />}
        </button>
        <button type="button" className="nowinline__toggle nowinline__center" aria-label={t('Centralizar o mapa')} onClick={onRecenter}>
          <CenterIcon />
        </button>
      </div>
    </div>
  );
}

/** Um encontro em andamento: vocês dois, as etapas, os lugares entre vocês (ou a rota até o lugar combinado) e a chegada. */
function MeetupHero({ invite, view, after, following, sharing, compact, onEnded, onFeedback }: { invite: FlashInvite; view: FlashMatch | undefined; after: boolean; following: boolean; sharing: boolean; compact: boolean; onEnded: () => void; onFeedback: (f: Feedback) => void }) {
  const viewer = useUser();
  // Encontro em grupo: o nome é o de todos os outros ("Bia e Caio").
  const groupMembers = invite.meet && invite.meet.members.length > 1 ? invite.meet.members : undefined;
  const name = groupMembers ? joinNames(groupMembers.map((p) => p.username)) : invite.other.username;
  const online = useOnline(invite.other.userId);
  const background = useBackgroundArrival(view, onEnded, sharing);
  // Primeira vez que este encontro aparece neste aparelho: os rostos se encontram (uma vez só por encontro).
  const [met] = useState(() => !after && firstTime('match', invite.id, safeStorage()));
  useEffect(() => {
    if (met) haptic('success');
  }, [met]);
  /** Confirmando: encerrar (o encontro aconteceu, com ou sem álbum) ou cancelar (não aconteceu, o amigo é avisado). */
  const [ending, setEnding] = useState<false | 'end' | 'cancel'>(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [mapFailed, setMapFailed] = useState(false);
  // Mapa do card: começa pequeno; os botões do canto ampliam e recentralizam, como no mapa de você e os amigos.
  const [mapOpen, setMapOpen] = useState(false);
  const [recenter, setRecenter] = useState(0);

  const dest = view?.destination ?? null;
  const bothShared = Boolean(view?.me && view?.them);
  const suggestions = useAsync(() => (bothShared && !dest && !compact ? api.flashSuggestions(invite.id, nowRadiusKm()) : Promise.resolve(undefined)), [invite.id, bothShared, dest === null, compact]);
  usePolling(suggestions.reload, 120_000, bothShared && !dest && !compact);
  const [mode, setMode] = useRouteMode();
  const routes = useAsync(() => (dest ? api.flashRoutes(invite.id, mode) : Promise.resolve(undefined)), [invite.id, mode, dest?.lat, dest?.lng]);
  usePolling(routes.reload, 30_000, dest !== null);

  async function end(album: boolean, cancel = false) {
    setBusy(true);
    setProblem(undefined);
    try {
      // "Cancelar encontro": o encontro não aconteceu (sem álbum) e o amigo é avisado do cancelamento.
      const done = cancel ? await api.flashCancel(invite.id) : await api.flashEnd(invite.id, album);
      setEnding(false);
      if (album && done.albumId) showToast(t('Álbum criado. Está em Álbuns, na aba Encontros.'), 2600);
      announceFlashChange();
      onEnded();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  const me = view?.me ? { lat: view.me.lat, lng: view.me.lng } : undefined;
  const them = view?.them ? { lat: view.them.lat, lng: view.them.lng } : undefined;
  const distance = me && them ? distanceMeters(me, them) : undefined;
  const step = meetupStep({ me: me ?? null, them: them ?? null, destination: dest });
  const left = minutesLeft(view?.expiresAt ?? invite.expiresAt, Date.now());
  const places = sortByFairness(suggestions.data?.items ?? []).slice(0, HERO_PLACES);
  const myLeg = routes.data?.me ?? null;
  const theirLeg = routes.data?.them ?? null;
  const eta = myLeg ? formatTravel(myLeg.durationS) : undefined;

  const title = dest
    ? t('Você e {name} vão a {place}', { name, place: dest.name })
    : after || groupMembers
      ? t('Encontro com {name} em andamento', { name })
      : t('{name} aceitou sair com você', { name });
  const where = !view?.them
    ? t('Ainda sem localização')
    : view.them.stale
      ? t('Sem sinal agora')
      : distance === undefined
        ? t('Localização recebida')
        : view.themApprox
          ? t('a uns {km} km', { km: Math.max(3, Math.round(distance / 1000)) })
          : t('a {distance}', { distance: formatDistance(distance) });
  const subtitle = online ? t('Online · {where}', { where }) : where;

  return (
    <li className={`herocard${met ? ' herocard--met' : ''}`}>
      <div className="herocard__top">
        <LiveBadge />
        {view?.meetAt && minutesUntil(view.meetAt.at) > 0 ? (
          <span className="herocard__left herocard__left--meet">
            {view.meetAt.confirmed || !view.meetAt.byMe
              ? t('às {time} · em {left}', { time: meetClock(view.meetAt.at), left: formatRemaining(minutesUntil(view.meetAt.at)) })
              : t('às {time} · esperando {name}', { time: meetClock(view.meetAt.at), name })}
          </span>
        ) : (
          <span className="herocard__left">{t('acaba em {left}', { left: formatRemaining(left) })}</span>
        )}
      </div>
      <div className="herocard__row">
        <span className="herocard__faces">
          <NowFace profile={viewer.profile} size={40} link />
          {groupMembers ? groupMembers.slice(0, 3).map((p) => <NowFace key={p.userId} profile={p} size={40} link />) : <NowFace profile={invite.other} size={40} online link />}
        </span>
        <Link to={`/now/encontro/${invite.id}`} className="herocard__who">
          <span className="herocard__text">
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </span>
          <ChevronRightIcon />
        </Link>
      </div>
      <MeetupSteps step={step} />

      {!compact && dest ? (
        <>
          {!mapFailed && (me || them) ? (
            <Suspense fallback={<div className="matchmap matchmap--loading" />}>
              <HeroMapBox open={mapOpen} onOpen={setMapOpen} onRecenter={() => setRecenter((n) => n + 1)}>
                <MatchMap
                  recenter={recenter}
                  me={me}
                  mePhoto={viewer.profile.avatarUrl}
                  others={them && view ? [{ id: invite.id, lat: them.lat, lng: them.lng, stale: view.them?.stale ?? false, initials: initials(name), photoUrl: invite.other.avatarUrl }] : []}
                  destination={{ lat: dest.lat, lng: dest.lng, name: dest.name }}
                  routes={{
                    ...(me && myLeg ? { me: { from: me, line: myLeg.line } } : {}),
                    ...(them && theirLeg ? { them: { from: them, line: theirLeg.line } } : {}),
                  }}
                  onFail={() => setMapFailed(true)}
                />
              </HeroMapBox>
            </Suspense>
          ) : null}
          {myLeg || theirLeg ? (
            <ul className="herocard__legs">
              <li>
                <span>{t('Você')}</span>
                <strong>{myLeg ? formatTravel(myLeg.durationS) : '—'}</strong>
              </li>
              <li>
                <span>{name}</span>
                <strong>{theirLeg ? formatTravel(theirLeg.durationS) : '—'}</strong>
              </li>
            </ul>
          ) : null}
          {dest ? (
            <div className="segtabs herocard__modes" role="tablist" aria-label={t('Como você vai')}>
              <button type="button" role="tab" aria-selected={mode === 'foot'} className="segtabs__tab" onClick={() => setMode('foot')}>
                {t('A pé')}
              </button>
              <button type="button" role="tab" aria-selected={mode === 'driving'} className="segtabs__tab" onClick={() => setMode('driving')}>
                {t('De carro')}
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {!compact && !dest && places.length > 0 ? (
        <div className="herocard__places">
          <p className="herocard__h">{t('Lugares entre vocês')}</p>
          {!mapFailed ? (
            <Suspense fallback={<div className="matchmap matchmap--loading" />}>
              <HeroMapBox open={mapOpen} onOpen={setMapOpen} onRecenter={() => setRecenter((n) => n + 1)}>
                <MatchMap
                  recenter={recenter}
                  me={me}
                  mePhoto={viewer.profile.avatarUrl}
                  others={them && view ? [{ id: invite.id, lat: them.lat, lng: them.lng, stale: view.them?.stale ?? false, initials: initials(name), photoUrl: invite.other.avatarUrl }] : []}
                  places={places.map((p) => ({ key: p.key, name: placeName(p), lat: p.lat, lng: p.lng }))}
                  onPick={() => navigate(`/now/encontro/${invite.id}`)}
                  onFail={() => setMapFailed(true)}
                />
              </HeroMapBox>
            </Suspense>
          ) : null}
          <ol className="herocard__list">
            {places.map((p, i) => (
              <li key={p.key}>
                <Link to={`/now/encontro/${invite.id}`} className="herocard__place">
                  <span className="sugcard__num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span>
                    <strong>{placeName(p)}</strong>
                    <span>{t('Você a {me} · {name} a {them}', { me: formatDistance(p.distanceFromMeM), name, them: formatDistance(p.distanceFromThemM) })}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="herocard__act">
        {dest ? (
          <OpenInMaps className="btn btn--primary btn--small herocard__main" mode="route" lat={dest.lat} lng={dest.lng} label={dest.name} travel={mode === 'driving' ? 'driving' : 'walking'}>
            {t('Abrir minha rota')}
          </OpenInMaps>
        ) : (
          <Link to={`/now/encontro/${invite.id}`} className="btn btn--primary btn--small herocard__main">
            {t('Ver lugares e combinar')}
          </Link>
        )}
        {view ? (
          <Link to={`/conversas/${view.conversationId}`} className="btn btn--secondary btn--small herocard__chat" aria-label={t('Conversar com {name}', { name })}>
            <ChatIcon />
          </Link>
        ) : null}
      </div>
      {view ? <ArrivalSwitch match={view} background={background} eta={eta} pill onChanged={onEnded} onFeedback={onFeedback} /> : null}
      <BackgroundHint background={background} name={name} />
      {following && !ending ? <ShowArrivalButton inviteId={invite.id} other={invite.other} /> : null}
      {/* Dá para encerrar ou cancelar a qualquer hora, com o NOW ainda ligado ou já acabado. */}
      {!ending && groupMembers ? (
        <div className="herocard__ends">
          <button type="button" className="nowmatches__end" onClick={() => setEnding('end')}>
            {t('Sair do encontro')}
          </button>
        </div>
      ) : !ending ? (
        <div className="herocard__ends">
          <button type="button" className="nowmatches__end" onClick={() => setEnding('end')} aria-label={t('Encerrar encontro com {name}', { name })}>
            {t('Encerrar encontro')}
          </button>
          <button type="button" className="nowmatches__end" onClick={() => setEnding('cancel')} aria-label={t('Cancelar encontro com {name}', { name })}>
            {t('Cancelar encontro')}
          </button>
        </div>
      ) : null}
      {ending ? (
        groupMembers ? (
          <LeaveGroupConfirm onLeave={(album) => void end(album)} onCancel={() => setEnding(false)} busy={busy} error={problem} />
        ) : ending === 'cancel' ? (
          <ConfirmDialog
            title={t('Cancelar o encontro com {name}?', { name })}
            message={t('{name} recebe um aviso e a localização dos dois deixa de ser compartilhada.', { name })}
            confirmLabel={t('Cancelar encontro')}
            cancelLabel={t('Voltar')}
            onConfirm={() => void end(false, true)}
            onCancel={() => setEnding(false)}
            busy={busy}
            danger
            error={problem}
          />
        ) : (
          <EndMeetupConfirm name={name} onEnd={(album) => void end(album)} onCancel={() => setEnding(false)} busy={busy} error={problem} />
        )
      ) : null}
    </li>
  );
}

/**
 * "Encerrar o encontro?" e, junto, se quer um álbum para as fotos. Por padrão, sem álbum: o botão principal encerra sem
 * criar; "Encerrar e criar álbum" cria o álbum dos dois (fica em Álbuns, na aba Encontros).
 */
function EndMeetupConfirm({ name, onEnd, onCancel, busy, error }: { name: string; onEnd: (album: boolean) => void; onCancel: () => void; busy: boolean; error?: string | undefined }) {
  const [picked, setPicked] = useState<boolean | undefined>();
  return (
    <Dialog
      title={t('Encerrar o encontro com {name}?', { name })}
      message={`${t('A localização dos dois deixa de ser compartilhada.')} ${t('Quer criar um álbum para as fotos deste encontro? Só vocês dois veem.')}`}
      onCancel={onCancel}
      busy={busy}
      error={error}
    >
      <Button full variant="danger" loading={busy && picked === false} disabled={busy} onClick={() => { setPicked(false); onEnd(false); }}>
        {t('Encerrar sem álbum')}
      </Button>
      <Button full variant="secondary" loading={busy && picked === true} disabled={busy} onClick={() => { setPicked(true); onEnd(true); }}>
        {t('Encerrar e criar álbum')}
      </Button>
      <Button full variant="quiet" onClick={onCancel} disabled={busy} autoFocus>
        {t('Cancelar')}
      </Button>
    </Dialog>
  );
}

/** Sair de um encontro em grupo: os outros continuam. Dá para criar o álbum com todo mundo que participou. */
function LeaveGroupConfirm({ onLeave, onCancel, busy, error }: { onLeave: (album: boolean) => void; onCancel: () => void; busy: boolean; error?: string | undefined }) {
  const [picked, setPicked] = useState<boolean | undefined>();
  return (
    <Dialog
      title={t('Sair do encontro?')}
      message={`${t('Sua localização deixa de ser compartilhada e os outros continuam.')} ${t('Quer criar um álbum para as fotos deste encontro? Só quem participou vê.')}`}
      onCancel={onCancel}
      busy={busy}
      error={error}
    >
      <Button full variant="danger" loading={busy && picked === false} disabled={busy} onClick={() => { setPicked(false); onLeave(false); }}>
        {t('Sair sem álbum')}
      </Button>
      <Button full variant="secondary" loading={busy && picked === true} disabled={busy} onClick={() => { setPicked(true); onLeave(true); }}>
        {t('Sair e criar álbum')}
      </Button>
      <Button full variant="quiet" onClick={onCancel} disabled={busy} autoFocus>
        {t('Cancelar')}
      </Button>
    </Dialog>
  );
}

/**
 * "Mostrar a chegada de {name}": o amigo deixou você acompanhar a chegada dele e você fechou o aviso (ou a Live
 * Activity no iPhone). Manda de novo para a bandeja / tela bloqueada, em silêncio, com o progresso de agora.
 */
function ShowArrivalButton({ inviteId, other, compact = false }: { inviteId: string; other: { userId: string; username: string }; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Feedback>();
  async function show() {
    setBusy(true);
    setNote(undefined);
    try {
      const bridge = nativePushBridge();
      if (!bridge) {
        setNote({ tone: 'error', text: t('A chegada aparece nas notificações do app do AskouT no celular.') });
        return;
      }
      if ((await bridge.liveActivityShowing?.(arrivalTag(inviteId, other.userId))) === true) {
        setNote({ tone: 'ok', text: t('A chegada de {name} já está na tela bloqueada.', { name: other.username }) });
        return;
      }
      const { reopened } = await api.flashReopenArrival(inviteId);
      setNote(
        reopened
          ? { tone: 'ok', text: t('Pronto: a chegada de {name} voltou para as notificações.', { name: other.username }) }
          : { tone: 'error', text: t('{name} ainda não mandou a posição, ou já chegou.', { name: other.username }) },
      );
    } catch (failure) {
      setNote({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="secondary" full={!compact} small={compact} loading={busy} onClick={() => void show()}>
        {compact ? t('Acompanhar') : t('Mostrar a chegada de {name} na notificação', { name: other.username })}
      </Button>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </>
  );
}

// ---------- Encontro ----------

/**
 * Com a chegada ligada, o app do celular continua mandando a posição com a tela bloqueada (ponte nativa, HTTP
 * nativo). No navegador não há ponte: o envio segue só com a tela aberta (useShareLocation).
 */
/** Já perguntou ao iPhone por estes encontros (vale para a sessão do app inteira, entre as telas do NOW). */
const reopenAsked = new Map<string, number>();

/**
 * iPhone: a pessoa fechou a Live Activity da chegada do amigo e voltou ao NOW (ou ao encontro): abre de novo, em
 * silêncio, depois de alguns segundos. Também ao voltar ao app com a tela aberta.
 */
function useReopenLiveArrival(matches: readonly FlashMatch[] | undefined): void {
  const key = (matches ?? []).filter((m) => m.themArrival).map((m) => m.inviteId).join(',');
  const ref = useRef(matches);
  ref.current = matches;
  useEffect(() => {
    if (key === '') return undefined;
    const run = () => {
      const bridge = nativePushBridge();
      const showing = bridge?.liveActivityShowing ? (tag: string) => bridge.liveActivityShowing!(tag) : undefined;
      void reopenClosedArrivals(ref.current ?? [], { showing, reopen: (id) => api.flashReopenArrival(id), asked: reopenAsked, nowMs: Date.now() });
    };
    run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [key]);
}

function useBackgroundArrival(match: FlashMatch | undefined, onEnded: () => void, sharing = false): BackgroundState {
  // Mostrando a chegada, ou só compartilhando a posição neste encontro: no app do celular a posição continua indo com a
  // tela bloqueada (como no Uber). Antes, só com a chegada ligada; compartilhando sem ela, o iPhone parava ao bloquear.
  const arrival = match?.meArrival === true;
  const active = arrival || (sharing && match !== undefined);
  const inviteId = match?.inviteId;
  const name = match?.other.username ?? '';
  const [problem, setProblem] = useState<BackgroundProblem>();
  const [battery, setBattery] = useState(false);
  // Muda para ligar o vigia de novo (deu a localização exata, ou voltou dos ajustes).
  const [attempt, setAttempt] = useState(0);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  // Para onde vai (lugar escolhido, ou onde o amigo está): a barra do aviso fixo mede quanto falta até lá.
  const targetRef = useRef<{ lat: number; lng: number; name: string | null } | undefined>(undefined);
  targetRef.current = match?.destination
    ? { lat: match.destination.lat, lng: match.destination.lng, name: match.destination.name }
    : match?.them
      ? { lat: match.them.lat, lng: match.them.lng, name: null }
      : undefined;
  useEffect(() => {
    const bridge = backgroundLocationBridge();
    if (!active || !bridge || !inviteId) return undefined;
    setProblem(undefined);
    let stop: (() => Promise<void>) | undefined;
    let cancelled = false;
    let last: { at: number; lat: number; lng: number } | undefined;
    let startM: number | undefined;
    let targetKey: string | undefined;
    const url = `${apiBaseUrl}/flash/matches/${encodeURIComponent(inviteId)}/location`;
    const title = arrival ? t('Mostrando sua chegada para {name}', { name }) : t('Compartilhando sua localização com {name}', { name });
    bridge
      .start({
        title,
        message: t('O AskouT manda sua posição até o encontro acabar ou você parar.'),
        onFix: (fix) => {
          const now = Date.now();
          // Só compartilhando (sem a chegada): com o app aberto quem envia é a tela; aqui, só em segundo plano.
          if (!arrival && typeof document !== 'undefined' && document.visibilityState === 'visible') return;
          if (!shouldSendFix(last, fix, now)) return;
          last = { at: now, lat: fix.lat, lng: fix.lng };
          const target = targetRef.current;
          if (arrival && target && bridge.progress && !cancelled) {
            // Trocou ou tirou o lugar: a barra recomeça do zero, como no aviso do amigo.
            const key = `${target.lat},${target.lng}`;
            if (key !== targetKey) startM = undefined;
            targetKey = key;
            const step = ownArrivalStep(startM, fix, target);
            startM = step.startM;
            const text = step.arrived
              ? target.name
                ? t('Você chegou em {place}', { place: target.name })
                : t('Você está bem perto de {name}', { name })
              : t('Chega em ~{minutes} min · {distance} até {place}', {
                  minutes: step.minutes,
                  distance: formatDistance(step.distanceM),
                  place: target.name ?? name,
                });
            void bridge.progress({ title, text, progress: step.progress, arrived: step.arrived });
          }
          const token = session.get();
          void bridge.put(url, token !== undefined ? { Authorization: `Bearer ${token}` } : {}, { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM }).then((status) => {
            // Encontro acabou: para de acompanhar (some o aviso fixo do Android).
            if (status === 404) {
              void stop?.();
              endedRef.current();
            }
          });
        },
        onError: (code) => {
          // No Android com a localização aproximada o serviço não roda: diz isso, em vez de só "sem permissão".
          void backgroundProblem(code, locationPermissionBridge()).then((p) => {
            if (!cancelled && p) setProblem(p);
          });
        },
      })
      .then((s) => {
        if (cancelled) void s();
        else stop = s;
      })
      .catch(() => {
        if (!cancelled) setProblem('denied');
      });
    // Economia de bateria do Android: em vários aparelhos para o serviço com a tela bloqueada.
    void bridge
      .batteryRestricted?.()
      .then((restricted) => {
        if (!cancelled) setBattery(restricted);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      void stop?.();
    };
  }, [active, arrival, inviteId, name, attempt]);
  // Voltou dos ajustes do celular: tenta de novo (a pessoa pode ter liberado a exata ou tirado a economia de bateria).
  useEffect(() => {
    if (!active || (!problem && !battery) || typeof document === 'undefined') return undefined;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Sem permissão: liga o vigia de novo. Só a bateria: basta perguntar de novo (o vigia segue ligado).
      if (problem) setAttempt((n) => n + 1);
      else
        void backgroundLocationBridge()
          ?.batteryRestricted?.()
          .then(setBattery)
          .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [active, problem, battery]);
  // A permissão veio depois de o vigia ligar (ex.: pedido do sistema na primeira vez): liga de novo quando a posição chega.
  const problemRef = useRef(problem);
  problemRef.current = problem;
  useEffect(() => {
    if (sharing && problemRef.current) setAttempt((n) => n + 1);
  }, [sharing]);
  return {
    available: backgroundLocationBridge() !== undefined,
    active: active && backgroundLocationBridge() !== undefined,
    denied: problem !== undefined,
    problem,
    battery,
    retry: () => setAttempt((n) => n + 1),
  };
}

type BackgroundState = {
  available: boolean;
  /** O vigia em segundo plano deveria estar ligado (app do celular, compartilhando ou mostrando a chegada). */
  active?: boolean;
  denied: boolean;
  problem?: BackgroundProblem;
  /** Android pode parar o app para economizar bateria. */
  battery?: boolean;
  retry?: () => void;
};

const BATTERY_TIP_KEY = 'askout:now-battery-tip';

/**
 * Por que a sua posição pode parar com o celular bloqueado, e o que fazer: localização aproximada (Android), sem
 * permissão, ou economia de bateria. Só no app do celular, enquanto a posição deveria seguir em segundo plano.
 */
function BackgroundHint({ background, name }: { background: BackgroundState; name: string }) {
  const [busy, setBusy] = useState(false);
  // Pediu a exata e o Android não deu (a pessoa recusou, ou ele não pergunta mais): só os ajustes resolvem.
  const [stillApprox, setStillApprox] = useState(false);
  const [batteryHidden, setBatteryHidden] = useState(() => safeStorage()?.getItem(BATTERY_TIP_KEY) === '1');
  if (!background.active) return null;
  const settings = () => void backgroundLocationBridge()?.openSettings();

  async function askPrecise() {
    const location = locationPermissionBridge();
    if (!location) return settings();
    setBusy(true);
    try {
      const result = await location.requestPrecise();
      if (result === 'precise') {
        setStillApprox(false);
        background.retry?.();
      } else setStillApprox(true);
    } finally {
      setBusy(false);
    }
  }

  if (background.problem === 'approximate') {
    return (
      <div className="notice notice--info bghint" role="status">
        <p>
          {stillApprox
            ? t('O celular continua com a localização aproximada. Em Ajustes, toque em Permissões > Localização e ative "Usar local exato".')
            : t('Com a localização aproximada do celular, {name} deixa de ver você quando a tela bloqueia.', { name })}
        </p>
        {stillApprox ? (
          <button type="button" className="linkbtn" onClick={settings}>
            {t('Abrir ajustes')}
          </button>
        ) : (
          <button type="button" className="linkbtn" disabled={busy} onClick={() => void askPrecise()}>
            {t('Usar localização exata')}
          </button>
        )}
      </div>
    );
  }
  if (background.problem === 'denied') {
    // Pede pelo sistema (se ele ainda pergunta); sem resposta, só os ajustes resolvem.
    const allow = async () => {
      const location = locationPermissionBridge();
      if (!location) return settings();
      setBusy(true);
      try {
        if ((await location.requestPrecise()) === 'off') settings();
        else background.retry?.();
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="notice notice--info bghint" role="status">
        <p>{t('Sem permissão de localização, sua posição só atualiza com o AskouT aberto.')}</p>
        <button type="button" className="linkbtn" disabled={busy} onClick={() => void allow()}>
          {t('Permitir localização')}
        </button>
      </div>
    );
  }
  if (background.battery && !batteryHidden) {
    return (
      <div className="notice notice--info bghint" role="status">
        <p>{t('A economia de bateria pode parar sua localização com a tela bloqueada, e {name} vê "sem sinal". Em Ajustes > Bateria, escolha "Sem restrição".', { name })}</p>
        <span className="bghint__act">
          <button type="button" className="linkbtn" onClick={settings}>
            {t('Abrir ajustes')}
          </button>
          <button
            type="button"
            className="linkbtn"
            onClick={() => {
              safeStorage()?.setItem(BATTERY_TIP_KEY, '1');
              setBatteryHidden(true);
            }}
          >
            {t('Agora não')}
          </button>
        </span>
      </div>
    );
  }
  return null;
}

/**
 * "Mostrar minha chegada": a outra pessoa acompanha, nas notificações do celular dela, quanto falta para você chegar
 * (como o carro chegando no Uber). Um interruptor só, no cartão do encontro da tela do NOW e no painel da página do
 * encontro. Precisa da localização exata; dá para desligar a qualquer hora.
 */
function ArrivalSwitch({ match, background, eta, pill = false, onChanged, onFeedback }: { match: FlashMatch; background: BackgroundState; eta?: string | undefined; pill?: boolean; onChanged: () => void; onFeedback: (f: Feedback) => void }) {
  const [busy, setBusy] = useState(false);
  const name = meetTitle(match);
  const on = match.meArrival === true;
  const blocked = match.meApprox === true && !on;

  async function set(share: boolean) {
    setBusy(true);
    try {
      await api.flashSetArrival(match.inviteId, share);
      onChanged();
      onFeedback({ tone: 'ok', text: share ? t('{name} vai acompanhar sua chegada pelas notificações.', { name }) : t('{name} não acompanha mais a sua chegada.', { name }) });
    } catch (failure) {
      onFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setBusy(false);
    }
  }

  const label = pill ? (on ? (eta ? t('{name} vê sua chegada · faltam {eta}', { name, eta }) : t('{name} vê sua chegada', { name })) : t('Mostrar minha chegada para {name}', { name })) : t('Sua chegada');
  const caption = blocked
    ? t('Precisa da localização exata')
    : on
        ? pill
          ? null
          : eta
            ? t('{name} vê nas notificações: faltam {eta}', { name, eta })
            : t('{name} vê nas notificações quanto falta', { name })
        : pill
          ? null
          : t('Quanto falta, nas notificações de {name}', { name });
  return (
    <div className={pill ? `arrivalpill${on ? ' arrivalpill--on' : ''}` : 'seerow'}>
      <span className={pill ? 'arrivalpill__icon' : 'seerow__icon seerow__icon--route'} aria-hidden="true">
        <RouteIcon />
      </span>
      <span className={pill ? 'arrivalpill__text' : 'seerow__text'}>
        <strong id={`chegada-${match.inviteId}${pill ? '-p' : ''}`}>{label}</strong>
        {caption ? <span className={pill ? '' : 'muted'}>{caption}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={`chegada-${match.inviteId}${pill ? '-p' : ''}`}
        className="switch switch--small"
        disabled={busy || blocked}
        onClick={() => void set(!on)}
      >
        <span className="switch__thumb" />
      </button>
    </div>
  );
}

/**
 * "O que {name} vê": a sua localização (ligada ou não, exata ou aproximada) e a sua chegada, cada uma numa linha com
 * interruptor. As explicações longas ficam no ⓘ.
 */
function WhatTheySee({
  match,
  share,
  background,
  precisionBusy,
  onPrecision,
  onChanged,
  onFeedback,
}: {
  match: FlashMatch;
  share: { state: ShareState; start: () => void; stop: () => void };
  background: BackgroundState;
  precisionBusy: boolean;
  onPrecision: (approx: boolean) => void;
  onChanged: () => void;
  onFeedback: (f: Feedback) => void;
}) {
  const name = meetTitle(match);
  const [info, setInfo] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const phase = share.state.phase;
  const sharing = phase === 'sharing';
  const approx = match.meApprox === true;
  const locationCaption =
    phase === 'asking'
      ? t('Ligando a localização…')
      : phase === 'error'
        ? share.state.phase === 'error'
          ? share.state.message
          : ''
        : !sharing
          ? t('Desligada: {name} não vê onde você está.', { name })
          : approx
            ? t('Só a região, uns 3 km')
            : share.state.phase === 'sharing' && share.state.accuracyM !== undefined
              ? t('Precisão de cerca de {accuracyM} m', { accuracyM: share.state.accuracyM })
              : t('Vê onde você está');
  return (
    <section className="seepanel" aria-labelledby="o-que-ve">
      <div className="seepanel__head">
        <h2 id="o-que-ve" className="seepanel__h">
          {t('O que {name} vê', { name })}
        </h2>
        <button type="button" className="seepanel__info" aria-label={t('Como funciona')} onClick={() => setInfo(true)}>
          <InfoIcon />
        </button>
      </div>
      <div className="seerow">
        <span className="seerow__icon seerow__icon--pin" aria-hidden="true">
          <LocationIcon />
        </span>
        <span className="seerow__text">
          <strong id="onde-voce-esta">{t('Onde você está')}</strong>
          <span className={phase === 'error' ? 'seerow__error' : 'muted'}>{locationCaption}</span>
          {phase === 'error' && backgroundLocationBridge() ? (
            <button type="button" className="linkbtn" onClick={() => void backgroundLocationBridge()?.openSettings()}>
              {t('Abrir ajustes')}
            </button>
          ) : null}
          <span className="seeprec" role="radiogroup" aria-label={t('Como mostrar sua localização')}>
            <button type="button" role="radio" aria-checked={!approx} disabled={precisionBusy} onClick={() => onPrecision(false)}>
              {t('Exata')}
            </button>
            <button type="button" role="radio" aria-checked={approx} disabled={precisionBusy} onClick={() => onPrecision(true)}>
              {t('Aproximada')}
            </button>
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={sharing}
          aria-labelledby="onde-voce-esta"
          className="switch switch--small"
          disabled={phase === 'asking'}
          onClick={() => (sharing ? setConfirmStop(true) : share.start())}
        >
          <span className="switch__thumb" />
        </button>
      </div>
      {confirmStop ? (
        <Confirm
          question={t('Parar de compartilhar sua localização? {name} deixa de ver onde você está.', { name })}
          confirmLabel={t('Parar')}
          onConfirm={() => {
            setConfirmStop(false);
            share.stop();
          }}
          onCancel={() => setConfirmStop(false)}
          danger
        />
      ) : null}
      <BackgroundHint background={background} name={name} />
      <ArrivalSwitch match={match} background={background} onChanged={onChanged} onFeedback={onFeedback} />
      {match.themArrival ? (
        <div className="seerow">
          <span className="seerow__icon seerow__icon--bell" aria-hidden="true">
            <BellIcon />
          </span>
          <span className="seerow__text">
            <strong>{t('{name} liberou a chegada', { name })}</strong>
            <span className="muted">{t('Aparece nas notificações do seu celular.')}</span>
          </span>
          <ShowArrivalButton inviteId={match.inviteId} other={match.other} compact />
        </div>
      ) : null}
      {info ? (
        <Sheet title={t('O que {name} vê', { name })} onClose={() => setInfo(false)}>
          <div className="seeinfo">
            <p>
              <strong>{t('Onde você está')}</strong>
              {t('Só {name} vê sua localização, só durante este encontro, e ela some quando ele acabar. Exata mostra onde você está; aproximada, só a região (uns 3 km).', { name })}
            </p>
            <p>
              <strong>{t('Sua chegada')}</strong>
              {match.destination
                ? t('Como o carro chegando no Uber: {name} acompanha nas notificações do celular quanto falta para você chegar ao lugar combinado.', { name })
                : t('Ainda não tem lugar combinado: {name} acompanha nas notificações do celular quanto falta para vocês se encontrarem, pela localização de um e do outro.', { name })}{' '}
              {background.available
                ? t('Pode bloquear o celular: o AskouT continua mandando sua posição até o encontro acabar ou você parar.')
                : t('Deixe o AskouT aberto no caminho para o tempo ir se atualizando.')}
            </p>
            {!background.available ? <p className="muted">{t('No navegador, a localização só é enviada com esta tela aberta.')}</p> : null}
          </div>
          <Button full onClick={() => setInfo(false)}>
            {t('Entendi')}
          </Button>
        </Sheet>
      ) : null}
    </section>
  );
}

type ShareState =
  | { phase: 'idle' }
  | { phase: 'asking' }
  | { phase: 'sharing'; accuracyM?: number; lastSentAt?: number }
  | { phase: 'error'; message: string };

const SEND_EVERY_MS = 10_000;
/**
 * Parado, o navegador (e às vezes o GPS) não dá posição nova, e o amigo passava a ver "sem sinal" (2 min sem envio,
 * POSITION_STALE_SECONDS na API). Com a tela aberta, manda de novo a cada 30 s: a última posição, se é recente, ou
 * uma lida na hora.
 */
const HEARTBEAT_MS = 30_000;
const HEARTBEAT_FRESH_MS = 45_000;

/** Acompanha a posição do aparelho e envia a cada encontro aceito. Só começa quando a pessoa toca no botão. */
function useShareLocation(inviteIds: readonly string[], onEnded: () => void, auto = false) {
  const [state, setState] = useState<ShareState>({ phase: 'idle' });
  const [mine, setMine] = useState<{ lat: number; lng: number } | undefined>();
  const watchId = useRef<number | undefined>(undefined);
  const lastSent = useRef(0);
  const lastFix = useRef<{ lat: number; lng: number; accuracyM: number; at: number } | undefined>(undefined);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const idsRef = useRef(inviteIds);
  idsRef.current = inviteIds;
  // Quem pede para parar não é religado sozinho.
  const stoppedByUser = useRef(false);

  function stop() {
    stoppedByUser.current = true;
    if (watchId.current !== undefined) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = undefined;
    setMine(undefined);
    setState({ phase: 'idle' });
  }

  function start(highAccuracy = true) {
    stoppedByUser.current = false;
    if (!('geolocation' in navigator)) {
      setState({ phase: 'error', message: geolocationMessage(undefined, window.isSecureContext) });
      return;
    }
    if (!window.isSecureContext) {
      setState({ phase: 'error', message: geolocationMessage(undefined, false) });
      return;
    }
    setState({ phase: 'asking' });
    lastSent.current = 0;
    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        setMine({ lat: latitude, lng: longitude });
        rememberNowFix({ lat: latitude, lng: longitude, accuracyM: Math.round(accuracy) });
        const now = Date.now();
        lastFix.current = { lat: latitude, lng: longitude, accuracyM: Math.round(accuracy), at: now };
        setState((current) => (current.phase === 'error' ? current : { phase: 'sharing', accuracyM: Math.round(accuracy), lastSentAt: current.phase === 'sharing' ? current.lastSentAt : undefined }));
        if (now - lastSent.current < SEND_EVERY_MS) return;
        send();
      },
      (failure) => {
        if (watchId.current !== undefined) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = undefined;
        // Computador sem GPS costuma estourar o tempo no modo preciso: tenta de novo no modo comum (Wi-Fi/rede).
        if (highAccuracy && failure.code !== 1) {
          start(false);
          return;
        }
        setState({ phase: 'error', message: geolocationMessage(failure.code, true, failure.message) });
      },
      { enableHighAccuracy: highAccuracy, maximumAge: highAccuracy ? 5_000 : 60_000, timeout: 20_000 },
    );
  }

  function send() {
    const fix = lastFix.current;
    if (!fix) return;
    lastSent.current = Date.now();
    // Sem nenhum encontro aceito não há para quem enviar: o ponto aparece só para você.
    Promise.allSettled(idsRef.current.map((id) => api.flashShareLocation(id, { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM }))).then((results) => {
      setState((current) => (current.phase === 'sharing' ? { ...current, lastSentAt: Date.now() } : current));
      if (results.some((r) => r.status === 'rejected' && toApiError(r.reason).code === 'NOT_FOUND')) endedRef.current();
    });
  }

  // Parado sem posição nova: reenvia a última (recente) para o amigo não ver "sem sinal".
  const sharingNow = state.phase === 'sharing';
  useEffect(() => {
    if (!sharingNow) return undefined;
    let reading = false;
    const timer = window.setInterval(() => {
      const fix = lastFix.current;
      const now = Date.now();
      if (!fix || now - lastSent.current < HEARTBEAT_MS || reading) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (now - fix.at <= HEARTBEAT_FRESH_MS) return send();
      reading = true;
      navigator.geolocation.getCurrentPosition(
        (position) => {
          reading = false;
          const { latitude, longitude, accuracy } = position.coords;
          lastFix.current = { lat: latitude, lng: longitude, accuracyM: Math.round(accuracy), at: Date.now() };
          if (watchId.current !== undefined) send();
        },
        () => {
          reading = false;
        },
        { enableHighAccuracy: false, maximumAge: HEARTBEAT_FRESH_MS, timeout: 15_000 },
      );
    }, 5_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharingNow]);

  // Começa sozinho (o navegador ainda pede a permissão do aparelho). Só é enviada para os encontros aceitos.
  useEffect(() => {
    if (auto && !stoppedByUser.current && state.phase === 'idle') start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, state.phase]);

  // Bloqueada no navegador: nenhum site consegue perguntar de novo. Quando a pessoa libera nas configurações, liga sozinho.
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    const perms = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (!perms?.query) return undefined;
    let status: PermissionStatus | undefined;
    let cancelled = false;
    const onChange = () => {
      if (status?.state === 'granted' && stateRef.current.phase === 'error' && !stoppedByUser.current) start();
    };
    perms
      .query({ name: 'geolocation' as PermissionName })
      .then((s) => {
        if (cancelled) return;
        status = s;
        s.addEventListener('change', onChange);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      status?.removeEventListener('change', onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Desligou (ex.: o NOW acabou): para de ler a posição e volta a ligar sozinho da próxima vez.
  useEffect(() => {
    if (auto) return;
    if (watchId.current !== undefined) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = undefined;
    stoppedByUser.current = false;
    setMine(undefined);
    setState({ phase: 'idle' });
  }, [auto]);

  useEffect(
    () => () => {
      if (watchId.current !== undefined) navigator.geolocation.clearWatch(watchId.current);
    },
    [],
  );

  return { state, mine, start: () => start(), stop };
}

export function MatchScreen({ inviteId }: { inviteId: string }) {
  useTitle(t('Encontro'));
  const viewer = useUser();
  const match = useAsync(() => api.flashMatch(inviteId), [inviteId]);
  usePolling(match.reload, 8_000);
  useReopenLiveArrival(match.data ? [match.data] : undefined);
  useTick(1000);

  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const share = useShareLocation([inviteId], match.reload, match.data !== undefined);
  const background = useBackgroundArrival(match.data, match.reload, share.state.phase === 'sharing');
  const [mapFailed, setMapFailed] = useState(false);
  const [pickedKey, setPickedKey] = useState<string | undefined>();
  const [mode, setMode] = useRouteMode();
  const [destBusy, setDestBusy] = useState(false);
  /** Com um local já combinado, a lista de lugares só abre ao tocar em "Sugerir outro lugar". */
  const [choosing, setChoosing] = useState(false);
  const [confirmSuggest, setConfirmSuggest] = useState<SuggestionCard | undefined>();
  /** O lugar que você acabou de mandar: a lista dá lugar a um cartão travado até a resposta ou "Mandar outra sugestão". */
  const [sentSuggestion, setSentSuggestion] = useState<{ id: string; place: string; replaces: string | undefined } | undefined>();
  // Busca pelo nome em "Lugares entre vocês": com texto, os lugares achados vão para o mapa.
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<readonly ExplorePlace[]>([]);
  const [precisionBusy, setPrecisionBusy] = useState(false);

  async function changePrecision(approx: boolean) {
    if (approx === (match.data?.meApprox === true)) return;
    setPrecisionBusy(true);
    setFeedback(undefined);
    try {
      await api.flashSetPrecision(inviteId, approx);
      match.reload();
      setFeedback({
        tone: 'ok',
        text: approx
          ? match.data?.meArrival
            ? t('Agora só a sua localização aproximada é mostrada, e sua chegada deixou de ser mostrada.')
            : t('Agora só a sua localização aproximada é mostrada.')
          : t('Agora sua localização exata é mostrada.'),
      });
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setPrecisionBusy(false);
    }
  }

  // Bares e eventos entre os dois: só quando os dois já compartilharam a localização.
  const bothShared = Boolean(match.data?.me && match.data?.them);
  const [radiusKm, setRadiusKm] = useState<number | null>(() => nowRadiusKm());
  const suggestions = useAsync(() => (bothShared ? api.flashSuggestions(inviteId, radiusKm) : Promise.resolve(undefined)), [inviteId, bothShared, radiusKm]);
  usePolling(suggestions.reload, 60_000, bothShared);
  // Rota de cada um até o lugar escolhido; some se ninguém escolheu.
  const dest = match.data?.destination ?? null;
  const routes = useAsync(() => (dest ? api.flashRoutes(inviteId, mode) : Promise.resolve(undefined)), [inviteId, mode, dest?.lat, dest?.lng]);
  usePolling(routes.reload, 20_000, dest !== null);

  // `before` no futuro: lê as últimas mensagens sem marcar a conversa como lida.
  // Suas sugestões ainda sem resposta no chat: o cartão do lugar mostra "Sugestão aberta" no lugar de "Sugerir no chat".
  const conversationId = match.data?.conversationId;
  const chat = useAsync(() => (conversationId ? api.messages(conversationId, { limit: 100, before: new Date(Date.now() + 86_400_000).toISOString() }) : Promise.resolve(undefined)), [conversationId]);
  usePolling(chat.reload, 15_000, conversationId !== undefined);
  // Sugestões sem resposta (suas e do amigo), da mais recente para a mais antiga: vão para o topo dos lugares entre vocês.
  const openSuggestions: OpenSuggestion[] = (chat.data?.messages ?? [])
    // Só as deste encontro: sugestões de encontros anteriores com a mesma pessoa ficam na conversa, mas não valem aqui.
    .flatMap((m) => (m.kind === 'SUGGESTION' && !m.deleted && m.response === null && m.suggestion && (!match.data?.startedAt || m.createdAt >= match.data.startedAt) ? [{ card: m.suggestion, mine: m.mine, at: m.createdAt }] : []))
    .sort((a, b) => b.at.localeCompare(a.at));

  const baseKeys = sortByFairness(suggestions.data?.items ?? []).slice(0, MAX_PLACES_ON_MAP).map((p) => p.key);
  const more = useMorePlaces(inviteId, suggestions.data?.radiusM, baseKeys);

  if (match.loading && !match.data && !match.error) return (<><PageHeadSkeleton subtitle back="/now" /><Loading shape="lines" rows={1} /><Loading shape="block" /></>);
  if (match.error && !match.data) {
    if (match.error.code === 'NOT_FOUND') {
      return (
        <>
          <PageHead title={t('Encontro')} back="/now" />
          <EmptyState
            title={t('Este encontro acabou')}
            action={
              <Link to="/now" className="btn btn--primary">
                {t('Voltar ao NOW')}
              </Link>
            }
          >
            {t('O encontro venceu ou alguém encerrou. A localização compartilhada já foi apagada.')}
          </EmptyState>
        </>
      );
    }
    return <ErrorState message={match.error.message} onRetry={match.reload} />;
  }
  const data = match.data as FlashMatch;

  async function endMatch(album: boolean) {
    setBusy(true);
    setFeedback(undefined);
    try {
      share.stop();
      const done = await api.flashEnd(inviteId, album);
      // Com álbum, já abre nele para pôr as fotos.
      navigate(album && done.albumId ? `/albuns/${encodeURIComponent(done.albumId)}` : '/now');
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
      setBusy(false);
    }
  }

  /** Sugerir um local é no chat: o cartão vai para a conversa e a pessoa segue para lá, onde o amigo aceita ou recusa. */
  function suggestInChat(card: SuggestionCard) {
    // No grupo, o lugar escolhido vale na hora para todos (todo mundo é avisado e pode trocar).
    if (isGroupMatch(data)) {
      void chooseForGroup(card);
      return;
    }
    // Já há local combinado: avisa antes que, se o amigo aceitar o novo, o atual deixa de valer.
    if (dest) setConfirmSuggest(card);
    else void deliverInChat(card);
  }

  /** Manda o lugar para a conversa e fica na página: o cartão passa a mostrar "Aguardando {name}". */
  async function deliverInChat(card: SuggestionCard) {
    setConfirmSuggest(undefined);
    setDestBusy(true);
    setFeedback(undefined);
    try {
      const message = await api.sendSuggestion(data.conversationId, card);
      chat.reload();
      setSentSuggestion({ id: message.id, place: card.venueName, replaces: dest?.name });
      setChoosing(false);
      setPickedKey(undefined);
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setDestBusy(false);
    }
  }

  async function chooseForGroup(card: SuggestionCard) {
    setDestBusy(true);
    setFeedback(undefined);
    try {
      await api.flashChooseDestination(inviteId, { name: card.venueName, lat: card.lat, lng: card.lng });
      match.reload();
      setChoosing(false);
      setPickedKey(undefined);
      setFeedback({ tone: 'ok', text: t('{place} é o lugar do encontro. Todos foram avisados.', { place: card.venueName }) });
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setDestBusy(false);
    }
  }

  async function clearDestination() {
    setDestBusy(true);
    try {
      await api.flashClearDestination(inviteId);
      match.reload();
    } catch (failure) {
      setFeedback({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setDestBusy(false);
    }
  }

  // Travada enquanto a sugestão que você mandou segue sem resposta (ainda fora da conversa carregada conta como aberta).
  const sentMessage = sentSuggestion ? chat.data?.messages.find((m) => m.id === sentSuggestion.id) : undefined;
  const sentLocked = sentSuggestion !== undefined && (sentMessage === undefined || (sentMessage.response === null && !sentMessage.deleted));
  const showList = (!dest || choosing) && !sentLocked;
  const ranked = suggestedFirst([...sortByFairness(suggestions.data?.items ?? []).slice(0, MAX_PLACES_ON_MAP), ...more.items], openSuggestions, share.mine ?? (data.me ? { lat: data.me.lat, lng: data.me.lng } : undefined), data.them ? { lat: data.them.lat, lng: data.them.lng } : undefined);
  const places = ranked.items;
  const placePins: PlacePin[] = searching ? found.map((p) => ({ key: p.key, name: p.name, lat: p.lat, lng: p.lng })) : places.map((p) => ({ key: p.key, name: placeName(p), lat: p.lat, lng: p.lng }));
  const left = minutesLeft(data.expiresAt, Date.parse(data.now));
  const them = data.them;
  const myPoint = share.mine ?? (data.me ? { lat: data.me.lat, lng: data.me.lng } : undefined);
  const themPoint = them ? { lat: them.lat, lng: them.lng } : undefined;
  const distance = them && myPoint ? distanceMeters(myPoint, them) : undefined;
  const step = meetupStep({ me: myPoint ?? null, them: themPoint ?? null, destination: dest });
  const group = isGroupMatch(data);
  const name = meetTitle(data);
  const sentCard =
    sentLocked && sentSuggestion ? (
      <section className="matchplaces" aria-labelledby="lugares-entre-voces">
        <h2 id="lugares-entre-voces" className="matchplaces__h">
          {sentSuggestion.replaces ? t('Mudança de local') : t('Lugares entre vocês')}
        </h2>
        <div className="sentplace" role="status">
          <span className="sentplace__icon" aria-hidden="true">
            <CheckIcon />
          </span>
          <p className="sentplace__title">
            {sentSuggestion.replaces ? t('Mudança para {place} enviada a {name}', { place: sentSuggestion.place, name }) : t('{place} foi para {name}', { place: sentSuggestion.place, name })}
          </p>
          <span className="tag tag--open">{t('Aguardando {name}', { name })}</span>
          <p className="muted">
            {sentSuggestion.replaces
              ? t('{name} recebe um aviso e responde no chat. Se aceitar, o encontro muda de {from} para {place}.', { name, from: sentSuggestion.replaces, place: sentSuggestion.place })
              : t('{name} recebe um aviso e responde no chat. Quando aceitar, o lugar vira o ponto de encontro de vocês.', { name })}
          </p>
        </div>
        <Button full variant="secondary" onClick={() => setSentSuggestion(undefined)}>
          {sentSuggestion.replaces ? t('Propor outra mudança') : t('Mandar outra sugestão')}
        </Button>
      </section>
    ) : null;
  const routeLines: { me?: RouteLine | undefined; them?: RouteLine | undefined } | undefined =
    dest && routes.data
      ? {
          ...(myPoint && routes.data.me ? { me: { from: myPoint, line: routes.data.me.line } } : {}),
          ...(them && routes.data.them ? { them: { from: { lat: them.lat, lng: them.lng }, line: routes.data.them.line } } : {}),
        }
      : undefined;

  return (
    <>
      <PageHead
        title={name}
        back="/now"
        subtitle={group ? t('Encontro NOW em grupo · acaba em {left}', { left: formatRemaining(left) }) : t('Encontro NOW · acaba em {left}', { left: formatRemaining(left) })}
        action={
          !confirmEnd ? (
            <button
              type="button"
              className="matchend"
              onClick={() => {
                setConfirmEnd(true);
              }}
            >
              {group ? t('Sair') : t('Encerrar')}
            </button>
          ) : undefined
        }
      />
      {confirmEnd ? (
        group ? (
          <LeaveGroupConfirm onLeave={(album) => void endMatch(album)} onCancel={() => setConfirmEnd(false)} busy={busy} error={feedback?.tone === 'error' ? feedback.text : undefined} />
        ) : (
          <EndMeetupConfirm name={name} onEnd={(album) => void endMatch(album)} onCancel={() => setConfirmEnd(false)} busy={busy} error={feedback?.tone === 'error' ? feedback.text : undefined} />
        )
      ) : null}
      {feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null}

      {group ? null : (
      <section className="whereis" aria-label={t('Onde {username} está', { username: name })}>
        <LiveBadge />
        <Link to={`/u/${encodeURIComponent(data.other.username)}`} className="whereis__face" aria-label={t('Ver perfil de {name}', { name: data.other.username })}>
          <Avatar profile={data.other} size={56} />
        </Link>
        {!them ? (
          <>
            <p className="whereis__main">{t('Ainda sem localização')}</p>
            <p className="muted">{t('{name} ainda não compartilhou. Assim que compartilhar, a distância aparece aqui.', { name })}</p>
          </>
        ) : them.stale ? (
          <>
            <p className="whereis__main">{t('Sem sinal')}</p>
            <p className="muted">{t('A última localização de {name} foi {when}. Ela volta quando o sinal voltar.', { name, when: formatAge(them.updatedAt, data.now) })}</p>
          </>
        ) : (
          <>
            <p className="whereis__main">
              {distance === undefined
                ? t('Localização recebida')
                : data.themApprox
                  ? t('a uns {km} km de você', { km: Math.max(3, Math.round(distance / 1000)) })
                  : t('a {distance} de você', { distance: formatDistance(distance) })}
            </p>
            <p className="muted">{t('Atualizado {when}.', { when: formatAge(them.updatedAt, data.now) })}{data.themApprox ? t(' Localização aproximada (uns 3 km).') : ''}{distance === undefined ? t(' Compartilhe a sua para ver a distância.') : ''}</p>
          </>
        )}
        <MeetupSteps step={step} />
      </section>
      )}

      <MeetGroupCard match={data} onChanged={match.reload} onFeedback={setFeedback} />

      <MeetAtCard match={data} otherName={name} onChanged={match.reload} onFeedback={setFeedback} />

      {!mapFailed && (them || myPoint || (group && (data.members ?? []).some((m) => m.position))) ? (
        <Suspense fallback={<div className="matchmap matchmap--loading"><RingLoader size={72} label={t('Carregando o mapa')} /></div>}>
          <MatchMap
            me={myPoint}
            mePhoto={viewer.profile.avatarUrl}
            others={
              group
                ? (data.members ?? []).flatMap((m) => (m.position ? [{ id: m.profile.userId, lat: m.position.lat, lng: m.position.lng, stale: m.position.stale, initials: initials(m.profile.username), photoUrl: m.profile.avatarUrl }] : []))
                : them
                  ? [{ id: inviteId, lat: them.lat, lng: them.lng, stale: them.stale, initials: initials(name), photoUrl: data.other.avatarUrl }]
                  : []
            }
            places={showList ? placePins : []}
            selectedKey={pickedKey}
            onPick={setPickedKey}
            destination={dest && !showList ? { lat: dest.lat, lng: dest.lng, name: dest.name } : undefined}
            routes={showList ? undefined : routeLines}
            onFail={() => setMapFailed(true)}
          />
        </Suspense>
      ) : null}

      {sentCard && !dest ? (
        sentCard
      ) : dest && !showList ? (
        <>
          <MatchDestination match={data} mode={mode} onMode={setMode} me={routes.data?.me} them={routes.data?.them} routesLoading={routes.loading} busy={destBusy} onClear={() => void clearDestination()} />
          {sentCard ?? (
            <button type="button" className="placesfold" onClick={() => setChoosing(true)}>
              <span>
                <strong>{t('Lugares entre vocês')}</strong>
                <span className="muted">{t('Quer mudar o local? Ver as opções')}</span>
              </span>
              <ChevronDownIcon />
            </button>
          )}
        </>
      ) : (
        <MatchPlaces
          bothShared={bothShared}
          loading={suggestions.loading}
          error={suggestions.error && suggestions.error.code !== 'CONFLICT' ? suggestions.error.message : undefined}
          suggestions={suggestions.data}
          places={dest ? places.filter((p) => placeName(p) !== dest.name) : places}
          otherName={name}
          selectedKey={pickedKey}
          busy={destBusy}
          onSelect={setPickedKey}
          onChoose={(item) => suggestInChat(toCard(item))}
          openKeys={ranked.mine}
          theirKeys={ranked.theirs}
          changing={dest?.name}
          changingAt={dest ? { lat: dest.lat, lng: dest.lng } : undefined}
          more={suggestions.data && suggestions.data.items.length > 0 ? more : undefined}
          searching={searching}
          search={
            <MatchPlaceSearch
              inline
              center={myPoint ?? themPoint}
              me={myPoint}
              them={themPoint}
              otherName={name}
              busy={destBusy}
              placeholder={t('Já tem um lugar? Busque pelo nome')}
              actionLabel={dest ? t('Propor mudança') : t('Mandar')}
              onSearching={setSearching}
              onResults={setFound}
              onSuggest={(p) => suggestInChat(placeCard(p))}
            />
          }
          radius={
            <RadiusChips
              value={radiusKm}
              radiusM={suggestions.data?.radiusM}
              onChange={(km) => {
                setRadiusKm(km);
                setPickedKey(undefined);
              }}
            />
          }
          footer={
            dest ? (
              <Button small variant="quiet" onClick={() => { setChoosing(false); setPickedKey(undefined); }}>
                {t('Voltar ao local combinado')}
              </Button>
            ) : null
          }
        />
      )}

      {confirmSuggest && dest ? (
        <Sheet title={t('Mudar o local?')} onClose={() => setConfirmSuggest(undefined)}>
          <ReplaceConfirm place={dest.name} next={confirmSuggest.venueName} otherName={name} busy={destBusy} onCancel={() => setConfirmSuggest(undefined)} onConfirm={() => void deliverInChat(confirmSuggest)} />
        </Sheet>
      ) : null}

      <WhatTheySee match={data} share={share} background={background} precisionBusy={precisionBusy} onPrecision={(approx) => void changePrecision(approx)} onChanged={match.reload} onFeedback={setFeedback} />

      <div className="stack">
        <Link to={`/conversas/${data.conversationId}`} className="btn btn--secondary btn--full">
          <ChatIcon /> {t('Abrir a conversa')}
        </Link>
        {confirmEnd ? null : (
          <Button
            variant="quiet"
            full
            onClick={() => {
              setConfirmEnd(true);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            {group ? t('Sair do encontro') : t('Encerrar encontro')}
          </Button>
        )}
        {group ? null : <BlockAction profile={data.other} onDone={() => navigate('/now')} onFeedback={setFeedback} />}
      </div>
    </>
  );
}
